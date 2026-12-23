/**
 * Calibrated on the existing ZIKAK rules: a social comment is worth 3 points,
 * a photo session 30. The whole scale lives here. Changing an amount only affects later actions:
 * the journal keeps what each past action earned.
 */
export const pointsScale = {
  account_created: 3,
  place_published: 10,
  review_published: 5,
  /** Added to the review when it comes with at least one image. */
  review_photos: 3,
} as const

/** Rewarded actions per member over 24 rolling hours. Beyond that, content is still published. */
export const dailyPointsLimits = {
  place_published: 5,
  review_published: 10,
} as const

export function formatPoints(amount: number) {
  return `${amount.toLocaleString("fr-FR")} point${Math.abs(amount) > 1 ? "s" : ""}`
}
