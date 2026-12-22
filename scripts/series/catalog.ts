import { execFileSync } from "node:child_process"
import { z } from "zod"

const run = z.object({
  slug: z.string().regex(/^[a-z0-9-]+$/),
  title: z.string(),
  date: z.coerce.date(),
  description: z.string(),
  coverImage: z.string().optional(),
  gallery: z.array(z.object({ src: z.string() })),
  products: z
    .array(
      z.object({
        gallery: z.array(z.object({ src: z.string() })).optional(),
        images: z.array(z.string()).optional(),
      })
    )
    .default([]),
})
type Variant = { webp: Array<{ src: string; width: number }> }
type Manifest = Record<string, { thumb: Variant; card: Variant; detail: Variant }>

function variant(group: Variant, target: number) {
  const match = group.webp.find((entry) => entry.width >= target) ?? group.webp.at(-1)
  if (!match?.src.startsWith("https://cdn.macojaune.com/pictures/runs/")) {
    throw Error("Variante Macojaune introuvable")
  }
  return match.src
}

// Read committed data only. Do not execute code from the portfolio checkout.
export function catalog(directory: string, ref = "origin/main") {
  const git = (...args: string[]) =>
    execFileSync("git", ["-C", directory, ...args], {
      encoding: "utf8",
      maxBuffer: 80 * 1024 * 1024,
    })
  const commit = git("rev-parse", "--verify", "--end-of-options", ref + "^{commit}").trim()
  const source = git("show", commit + ":generated/run-image-manifest.ts")
  const manifest: Manifest = JSON.parse(source.slice(source.indexOf("{"), source.lastIndexOf("}") + 1))
  const files = git("ls-tree", "-r", "--name-only", commit, "content/runs")
    .split("\n")
    .filter((f) => f.endsWith(".md"))
  const series = files
    .flatMap((file) => {
      const raw = git("show", commit + ":" + file)
      const header = /^---\r?\n([\s\S]+?)\r?\n---(?:\r?\n|$)/.exec(raw)?.[1]
      if (!header) throw Error("Métadonnées manquantes dans " + file)
      const data = Bun.YAML.parse(header) as Record<string, unknown>
      if (data.status !== "published") return []
      const item = run.parse(data)
      // Same order and deduplication as getSeriesGalleryTiles in Macojaune.
      const products = item.products.flatMap((p) =>
        p.gallery?.length ? p.gallery.map((i) => i.src) : p.images ?? []
      )
      const ids = [...new Set(products.length ? products : item.gallery.map((i) => i.src))]
      const photos = ids.map((id) => {
        const media = manifest[id]
        if (!media) throw Error("Photo absente du manifeste : " + id)
        return {
          id,
          thumb: variant(media.thumb, 320),
          display: variant(media.card, 768),
          full: variant(media.detail, 1280),
        }
      })
      return [
        {
          slug: item.slug,
          title: item.title,
          date: item.date.toISOString().slice(0, 10),
          description: item.description
            .replace(/\[([^\]]+)\]\(https?:[^)]+\)/g, "$1")
            .replace(/\[https?:[^\]]+\]/g, ""),
          cover: Math.max(0, ids.indexOf(item.coverImage ?? "")),
          photos,
        },
      ]
    })
    .sort((a, b) => b.date.localeCompare(a.date))
  if (new Set(series.map((item) => item.slug)).size !== series.length) throw Error("Série en double")
  return { commit, series }
}

export type Catalog = ReturnType<typeof catalog>
export type Series = Catalog["series"][number]
