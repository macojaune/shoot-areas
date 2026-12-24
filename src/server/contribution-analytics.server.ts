import { getPostHogClient } from "~/utils/posthog-server"
import { siteEnvironment } from "~/lib/site"

type Contribution =
  | { action: "account_created"; pointsEarned: number }
  | { action: "spot_created_server" | "review_submitted_server"; pointsEarned: number; imageCount: number; placeId: number }

/** Call only after a successful transaction. The ID ties together this action's events only. */
export async function captureContribution(data: Contribution) {
  try {
    const client = getPostHogClient()
    if (!client) return
    const distinctId = crypto.randomUUID()
    const environment = siteEnvironment(process.env.COOLIFY_FQDN)
    const capture = (event: string, properties: Record<string, number | string>) =>
      client.capture({
        distinctId,
        event,
        properties: { ...properties, environment, $process_person_profile: false, $geoip_disable: true },
      })
    if (data.action === "account_created") {
      capture(data.action, {})
    } else {
      capture(data.action, { place_id: data.placeId, image_count: data.imageCount })
      if (data.imageCount > 0) capture("image_added", { source: data.action, image_count: data.imageCount })
    }
    if (data.pointsEarned > 0) capture("zikak_earned", { source: data.action, amount: data.pointsEarned })
    await client.flush()
  } catch {
    // An analytics failure must not make a committed contribution look unsuccessful.
    console.warn("L’événement de contribution PostHog n’a pas pu être envoyé.")
  }
}
