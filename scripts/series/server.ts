import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { join, resolve } from "node:path"
import { catalog } from "./catalog"
import { leadsSchema, sheetSchema, type Sheet } from "./model"

const folder = resolve(process.env.SHOOTAREAS_NOTES_DIR ?? join(homedir(), ".local/share/shootareas"))
const file = join(folder, "series.json")
const leads = join(folder, "pistes.json")
const read = (): Sheet =>
  existsSync(file) ? sheetSchema.parse(JSON.parse(readFileSync(file, "utf8"))) : { revision: 0, notes: {} }

if (process.argv.includes("--notes")) {
  console.log(JSON.stringify(read(), null, 2))
  process.exit(0)
}

const library = catalog(
  resolve(process.env.MACOJAUNE_REPO ?? join(homedir(), "Documents/DEV/macojaune-web")),
  process.env.MACOJAUNE_REF
)
const stats = {
  commit: library.commit,
  series: library.series.length,
  photos: library.series.reduce((sum, s) => sum + s.photos.length, 0),
}
if (process.argv.includes("--check")) {
  console.log(JSON.stringify(stats))
  process.exit(0)
}
const port = Number(process.env.SHOOTAREAS_SERIES_PORT || 3847)
const host = "127.0.0.1:" + port
const origin = "http://" + host
const build = await Bun.build({
  entrypoints: [join(import.meta.dir, "review.tsx")],
  target: "browser",
  minify: true,
  define: { "process.env.NODE_ENV": JSON.stringify("production") },
})
if (!build.success || !build.outputs[0]) throw new AggregateError(build.logs)
const client = await build.outputs[0].text()
const css = readFileSync(join(import.meta.dir, "style.css"), "utf8")
const page =
  '<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Repérages · Macojaune</title><link rel="stylesheet" href="/style.css"></head><body><main id="root">Ouverture des séries…</main><script src="/app.js"></script></body></html>'
const encoded = JSON.stringify(library)
const policy = [
  "default-src 'self'",
  "base-uri 'none'",
  "frame-ancestors 'none'",
  "object-src 'none'",
  "style-src 'self' https://fonts.googleapis.com",
  "font-src https://fonts.gstatic.com",
  "img-src https://cdn.macojaune.com 'self'",
  "form-action 'none'",
].join("; ")
const headers = {
  "Content-Security-Policy": policy,
  "Cache-Control": "no-store",
  "Referrer-Policy": "no-referrer",
  "Cross-Origin-Resource-Policy": "same-origin",
  "X-Content-Type-Options": "nosniff",
}
const send = (body: string, type: string) =>
  new Response(body, { headers: { ...headers, "content-type": type + ";charset=utf-8" } })
const json = (v: unknown) => send(JSON.stringify(v), "application/json")
mkdirSync(folder, { recursive: true, mode: 0o700 })
read()
Bun.serve({
  hostname: "127.0.0.1",
  port,
  maxRequestBodySize: 8 * 1024 * 1024,
  async fetch(req) {
    const path = new URL(req.url).pathname
    if (
      req.headers.get("host") !== host ||
      (req.headers.has("origin") && req.headers.get("origin") !== origin)
    ) {
      return new Response(null, { status: 403 })
    }
    if (req.method === "GET") {
      if (path === "/") return send(page, "text/html")
      if (path === "/app.js") return send(client, "text/javascript")
      if (path === "/style.css") return send(css, "text/css")
      if (path === "/catalog") return send(encoded, "application/json")
      if (path === "/notes") return json(read())
      if (path === "/pistes") {
        try {
          return json(existsSync(leads) ? leadsSchema.parse(JSON.parse(readFileSync(leads, "utf8"))) : {})
        } catch {
          return new Response(null, { status: 422 })
        }
      }
    }
    if (req.method === "PUT" && path === "/notes") {
      if (req.headers.get("origin") !== origin || req.headers.get("content-type") !== "application/json") {
        return new Response(null, { status: 403 })
      }
      const result = sheetSchema.safeParse(await req.json().catch(() => null))
      if (!result.success) return new Response(null, { status: 422 })
      // Synchronous compare + atomic replace. A stale tab cannot overwrite another session.
      const current = read()
      if (current.revision !== result.data.revision) return new Response(null, { status: 409 })
      const revision = current.revision + 1
      const next = JSON.stringify({ revision, notes: result.data.notes }, null, 2)
      if (Buffer.byteLength(next) > 8 * 1024 * 1024) return new Response(null, { status: 413 })
      writeFileSync(file + ".tmp", next, { mode: 0o600 })
      renameSync(file + ".tmp", file)
      return json({ revision })
    }
    return new Response(null, { status: 404 })
  },
})
console.log(JSON.stringify({ ...stats, url: origin, file }))
