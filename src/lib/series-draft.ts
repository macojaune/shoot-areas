import { z } from "zod"

// A note is private. Only the chosen public fields belong in a publication draft.
const field = z.string().max(6000)
const point = (limit: number) =>
  z
    .string()
    .refine((value) => value === "" || (/^-?\d+(?:\.\d+)?$/.test(value) && Math.abs(Number(value)) <= limit))
export const seriesDraft = z
  .strictObject({
    version: z.literal(1),
    title: field,
    description: field,
    country: field,
    city: field,
    address: field,
    latitude: point(90),
    longitude: point(180),
    accessNotes: field,
    bestLight: field,
    bestPeriod: field,
    isPublicPlace: z.boolean(),
    images: z
      .array(
        z.strictObject({
          externalUrl: z.url().startsWith("https://cdn.macojaune.com/pictures/runs/"),
          creditName: z.literal("Macojaune"),
          creditUrl: z.url().regex(/^https:\/\/macojaune\.com\/series\/[a-z0-9-]+$/),
          caption: field,
        })
      )
      .max(20),
  })
  .refine((value) => Boolean(value.latitude) === Boolean(value.longitude))

export type SeriesDraft = z.infer<typeof seriesDraft>
