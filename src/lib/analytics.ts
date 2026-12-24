import posthog, { type CaptureResult } from "posthog-js"
import { siteEnvironment } from "./site"

const token = import.meta.env.VITE_PUBLIC_POSTHOG_PROJECT_TOKEN ?? ""
const host = import.meta.env.VITE_PUBLIC_POSTHOG_HOST || "https://eu.i.posthog.com"
const visitId = typeof window !== "undefined" ? crypto.randomUUID() : undefined

// Public project settings only. The HTML and client come from the same Vite build.
export const analyticsMeta = token ? [
  { name: "posthog-project-token", content: token },
  { name: "posthog-host", content: host },
] : []

const fields = {
  $pageview: [],
  spot_viewed: ["place_id", "has_location", "category_count", "review_count"],
  spot_navigation_clicked: ["place_id"],
  spots_filtered: ["has_query", "by_category", "by_country", "by_city", "by_sort", "result_count"],
  outbound_link_clicked: [],
  macomisyon_clicked: [],
  contributor_profile_updated: ["social_link_count", "has_bio"],
} as const

// Never pass a slug, Clerk ID, arbitrary URL path, fragment or search string to PostHog.
function pagePath(path: string) {
  if (path.startsWith("/lieux/")) return "/lieux/:slug"
  if (path.startsWith("/eclaireurs/")) return "/eclaireurs/:userId"
  if (/^\/(sign-in|sign-up)(\/|$)/.test(path)) return "/auth"
  return ["/", "/spots", "/nouveau-lieu", "/profil", "/admin", "/contact", "/a-propos", "/mentions-legales"]
    .includes(path) ? path : "/other"
}

export function cleanEvent(event: CaptureResult | null, location: Pick<Location, "origin" | "pathname" | "hostname">) {
  if (!event || !Object.hasOwn(fields, event.event)) return null
  const { uuid, timestamp, properties } = event
  const pathname = pagePath(location.pathname)
  const safe: Record<string, unknown> = {
    token: properties.token,
    environment: siteEnvironment(location.hostname),
    distinct_id: visitId,
    $process_person_profile: false,
    $geoip_disable: true,
    $current_url: location.origin + pathname,
    $pathname: pathname,
    $lib: "web",
  }
  for (const key of fields[event.event as keyof typeof fields]) {
    const value = properties[key]
    if (typeof value === "boolean" || Number.isSafeInteger(value)) safe[key] = value
  }
  return { uuid, event: event.event, timestamp, properties: safe }
}

// Initialise before the first route's effects, including direct visits to a spot.
if (typeof window !== "undefined" && token && !posthog.__loaded &&
  !(navigator as Navigator & { globalPrivacyControl?: boolean }).globalPrivacyControl) {
  posthog.init(token, {
    api_host: host,
    defaults: "2025-05-24",
    persistence: "memory",
    person_profiles: "never",
    respect_dnt: true,
    ip: false,
    autocapture: false,
    capture_pageview: "history_change",
    capture_pageleave: false,
    capture_exceptions: false,
    capture_performance: false,
    disable_session_recording: true,
    disable_surveys: true,
    disable_external_dependency_loading: true,
    advanced_disable_flags: true,
    save_referrer: false,
    request_batching: false,
    before_send: event => cleanEvent(event, window.location),
  })
}

export function analyticsHeaders() {
  return { "X-Shootareas-Analytics": posthog.__loaded && !posthog.has_opted_out_capturing() ? "1" : "0" }
}

export function captureOutboundLink(target: EventTarget | null) {
  const link = target instanceof Element ? target.closest("a") : null
  if (!link || link.dataset.directions || link.origin === window.location.origin ||
    !["https:", "http:"].includes(link.protocol)) return
  posthog.capture(link.dataset.macomisyon ? "macomisyon_clicked" : "outbound_link_clicked", {}, { send_instantly: true })
}

export { posthog }
