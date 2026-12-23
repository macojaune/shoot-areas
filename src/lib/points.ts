/**
 * Calibrated on effort across every ZIKAK source: an account or a social comment is worth 3,
 * about 1 per euro spent. The whole scale lives here. Changing an amount only affects later actions:
 * the journal keeps what each past action earned.
 */
export const pointsScale = {
  account_created: 3,
  place_published: 5,
  review_published: 3,
  /** Added to the review when it comes with at least one image. */
  review_photos: 1,
} as const

export function formatPoints(amount: number) {
  return `${amount.toLocaleString("fr-FR")} ZIKAK`
}
