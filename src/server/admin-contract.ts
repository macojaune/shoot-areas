import { z } from "zod"

export const moderationResourceSchema = z.enum(["places", "reviews"])

const recordIdSchema = z.number().int().positive()

export const moderationListSchema = z.strictObject({
  resource: moderationResourceSchema,
  before: recordIdSchema.optional(),
})

export const moderationActionSchema = z.strictObject({
  resource: moderationResourceSchema,
  id: recordIdSchema,
  action: z.enum(["hide", "restore"]),
  dryRun: z.boolean().default(false),
})

export type ModerationList = z.infer<typeof moderationListSchema>
export type ModerationAction = z.infer<typeof moderationActionSchema>
export type ModerationResource = z.infer<typeof moderationResourceSchema>
