import { expect, test } from "bun:test"
import { asDraft, emptyNote, leadsSchema, pointOf, sheetSchema } from "../scripts/series/model"
import { seriesDraft } from "../src/lib/series-draft"
import { getSafeAuthRedirect } from "../src/lib/auth-redirect"

const series = {
  slug: "test",
  title: "Recette",
  description: "Exemple",
  cover: 0,
  date: "2025-03-15",
  photos: [
    {
      id: "sample",
      full: "https://cdn.macojaune.com/pictures/runs/exemple/detail-1280.webp",
      display: "",
      thumb: "",
    },
  ],
}
const note = {
  ...emptyNote(),
  title: "Exemple",
  country: "Guadeloupe",
  state: "ready" as const,
  memory: "Note confidentielle",
  photos: ["sample"],
}

test("les pistes locales sont distinctes par lieu et ne fournissent ni note ni géolocalisation", () => {
  const proposal = { title: "Parc" }
  const leads = leadsSchema.parse({ "exemple:1": proposal, "exemple:2": { title: "Port" } })
  expect(leads["exemple:2"]?.title).toBe("Port")
  expect(leadsSchema.safeParse({ "exemple:0": proposal }).success).toBe(false)
  for (const attr of ["memory", "latitude", "maps", "access", "state"]) {
    expect(leadsSchema.safeParse({ "exemple:1": { ...proposal, [attr]: "x" } }).success).toBe(false)
  }
})

test("les coordonnées du repère ont priorité sur le centre de la carte", () => {
  const selected = { latitude: "16.1", longitude: "-61.2" }
  expect(pointOf("https://www.google.com/maps/place/X/@14.2,-61.1,17z/data=!3d16.1!4d-61.2")).toEqual(
    selected
  )
  expect(pointOf("https://maps.google.fr/?q=16.1%2C-61.2")).toEqual(selected)
  expect(pointOf("16.1, -61.2")).toEqual(selected)
  for (const input of [
    "https://www.google.com/maps/@14.2,-61.1,17z",
    "https://maps.app.goo.gl/x",
    "91,0",
    "1,-200",
    "https://example.net/?q=12,34",
    "0,12abc",
  ])
    expect(pointOf(input)).toBeNull()
})

test("le fichier public ne transporte ni notes privées ni autres photos", () => {
  const result = asDraft(series, note)
  expect(result.images[0]?.creditUrl).toBe("https://macojaune.com/series/test")
  expect(result.images).toHaveLength(1)
  expect(result.isPublicPlace).toBe(false)
  expect(JSON.stringify(result)).not.toContain(note.memory)
  expect(seriesDraft.safeParse({ ...result, memory: "non" }).success).toBe(false)
  expect(
    seriesDraft.safeParse({
      ...result,
      images: [{ ...result.images[0], externalUrl: "https://example.org/a" }],
    }).success
  ).toBe(false)
  expect(seriesDraft.safeParse({ ...result, latitude: "10" }).success).toBe(false)
  expect(seriesDraft.safeParse({ revision: 1, notes: { test: [note] } }).success).toBe(false)
  expect(getSafeAuthRedirect("/nouveau-lieu?import=serie")).toBe("/nouveau-lieu?import=serie")
})

test("les notes multiples sont conservées et les lieux privés ou en attente restent locaux", () => {
  const data = { revision: 2, notes: { test: [note, { ...note, title: "Autre lieu" }] } }
  expect(sheetSchema.parse(data)).toEqual(data)
  expect(() => asDraft(series, { ...note, access: "private" })).toThrow()
  expect(() => asDraft(series, { ...note, state: "open" })).toThrow()
  expect(() => asDraft(series, { ...note, photos: ["autre"] })).toThrow()
  expect(() => asDraft(series, { ...note, maps: "https://maps.app.goo.gl/x" })).toThrow()
})
