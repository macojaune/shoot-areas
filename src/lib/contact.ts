import { z } from "zod"

export const contactTopics = {
  general: "Question ou suggestion",
  report: "Signaler un contenu",
  privacy: "Demande sur mes données",
}

export const contactFallbackUrl = "https://t.me/macojaune"

export const contactSchema = z.object({
  topic: z.enum(["general", "report", "privacy"]),
  email: z.string().trim().max(254).pipe(z.email()),
  message: z.string().trim().min(10).max(3000),
  spot: z.string().trim().max(500),
  website: z.string().max(200).optional(),
}).superRefine(({ topic, spot }, context) => {
  if (topic === "report" && !spot) {
    context.addIssue({
      code: "custom",
      path: ["spot"],
      message: "Indiquez le lien ou le nom du contenu à signaler.",
    })
  }
})
