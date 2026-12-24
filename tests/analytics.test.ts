import { expect, test } from "bun:test"
import { cleanEvent } from "../src/lib/analytics"

const location = new URL("https://shootareas.marvinl.com/eclaireurs/user_private?query=private#private")
const raw = {
  uuid: "example",
  event: "spots_filtered",
  properties: {
    distinct_id: "user_private", $current_url: location.href, $referrer: "private",
    $initial_person_info: "private", query: "private", has_query: true, by_country: "private", result_count: 7,
  },
  $set: { email: "private" },
  $set_once: { $initial_pathname: "private" },
}

test("sends only allowed measurements and anonymous routes", () => {
  const event = cleanEvent(raw, location)
  expect(event?.properties).toMatchObject({
    $pathname: "/eclaireurs/:userId", has_query: true, result_count: 7, $process_person_profile: false, environment: "prod",
  })
  expect(JSON.stringify(event)).not.toContain("private")
  expect(cleanEvent(raw, new URL("https://example.test/lieux/private"))?.properties.$pathname).toBe("/lieux/:slug")
  for (const event of ["$identify", "$autocapture", "$exception", "unknown", "toString"]) {
    expect(cleanEvent({ ...raw, event }, location)).toBeNull()
  }
})

test("labels DEV separately from unknown origins", () => {
  expect(cleanEvent(raw, new URL("https://dev-shootareas.marvinl.com"))?.properties.environment).toBe("dev")
  expect(cleanEvent(raw, new URL("https://example.test"))?.properties.environment).toBe("other")
})
