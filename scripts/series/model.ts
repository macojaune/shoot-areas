import { z } from "zod"
import type { Series } from "./catalog"
import { seriesDraft } from "../../src/lib/series-draft"

const field = z.string().max(6000).default("")
export const noteSchema = z.strictObject({
  memory: field,
  title: field,
  description: field,
  city: field,
  country: field,
  address: field,
  accessNotes: field,
  bestLight: field,
  bestPeriod: field,
  maps: field,
  photos: z.array(z.string().max(400)).max(20).default([]),
  access: z.enum(["unknown", "public", "private"]).default("unknown"),
  state: z.enum(["open", "later", "skip", "ready", "linked"]).default("open"),
})
export type Note = z.infer<typeof noteSchema>
export const sheetSchema = z.strictObject({
  revision: z.number().int().nonnegative(),
  notes: z.record(z.string().regex(/^[a-z0-9-]+$/), z.array(noteSchema).min(1).max(100)),
})
export type Sheet = z.infer<typeof sheetSchema>
export const emptyNote = () => noteSchema.parse({})

// Local suggestions are separate from notes in progress.
export const leadsSchema = z.record(
  z.string().regex(/^[a-z0-9-]+:(?:[1-9]\d?|100)$/),
  z.strictObject({
    title: z.string().trim().min(1).max(200),
    city: z.string().trim().max(120).default(""),
    country: z.string().trim().max(120).default(""),
    detail: z.string().trim().max(500).default(""),
  })
)
export type Leads = z.infer<typeof leadsSchema>

export function pointOf(text: string) {
  // A Maps /@... camera position is not the selected landmark.
  let input = text.trim()
  if (/^https?:/i.test(input)) {
    try {
      const url = new URL(input)
      if (!/^(?:www\.|maps\.)?google\.(?:com|fr)$/.test(url.hostname)) return null
      const pairs = Array.from(url.pathname.matchAll(/!3d(-?[\d.]+)!4d(-?[\d.]+)/g))
      if (pairs.length > 1) return null
      const p = pairs[0]
      input = p ? p[1] + "," + p[2] : url.searchParams.get("query") ?? url.searchParams.get("q") ?? ""
    } catch {
      return null
    }
  }
  const match = input.match(/^(-?\d+(?:\.\d+)?)\s*[,;]\s*(-?\d+(?:\.\d+)?)$/)
  if (!match || Math.abs(Number(match[1])) > 90 || Math.abs(Number(match[2])) > 180) return null
  return { latitude: match[1]!, longitude: match[2]! }
}

export function asDraft(series: Series, note: Note) {
  if (note.access === "private" || note.state !== "ready") throw Error("Lieu non validé")
  const point = pointOf(note.maps)
  if (note.maps.trim() && !point) throw Error("Coordonnées à vérifier")
  const images = note.photos.map((id) => {
    const photo = series.photos.find((p) => p.id === id)
    if (!photo) throw Error("Photo absente de la série")
    return {
      externalUrl: photo.full,
      creditName: "Macojaune",
      creditUrl: "https://macojaune.com/series/" + series.slug,
      caption: "",
    }
  })
  return seriesDraft.parse({
    version: 1,
    title: note.title,
    description: note.description,
    country: note.country,
    city: note.city,
    address: note.address,
    accessNotes: note.accessNotes,
    bestLight: note.bestLight,
    bestPeriod: note.bestPeriod,
    images,
    isPublicPlace: note.access === "public",
    ...(point ?? { latitude: "", longitude: "" }),
  })
}

export const clues: Record<string, string> = {
  "david-drumeau-maison-victoire": "Maison Victoire",
  "danse-centre-des-arts": "Centre des arts et de la culture, Pointe-à-Pitre",
  "chez-dolmare": "Chez Dolmare, Lauricisque",
  "octavia-green-hostel": "Green Hostel, Pointe-à-Pitre",
  "grande-anse-trois-rivieres": "Plage de Grande Anse, Trois-Rivières",
  "syldie-ombrages": "Plage de galets, Vieux-Habitants",
  "jardins-de-balata": "Jardin de Balata, Martinique",
  "joranie-maison-de-la-mangrove": "Maison de la mangrove",
  "joranie-relais-du-moulin": "Le Relais du Moulin",
  "kingmaax-grosse-montagne": "Grosse Montagne, Lamentin",
  "joranie-jardin-botanique": "Jardin botanique",
  "kimouno-basse-terre": "Basse-Terre",
  "joranie-kiabi": "Pointe-à-Pitre",
  "joranie-defile-abymes": "Les Abymes",
}
