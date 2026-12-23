import { clerkClient } from "@clerk/tanstack-react-start/server"
import { and, count, eq, isNull, notInArray, sql } from "drizzle-orm"
import { isClerkConfigured } from "~/lib/clerk"
import { placeImages, placeReviewImages, placeReviews, places } from "./db/schema"

let accountCache: { expires: number; value: Promise<number | null> } | undefined

async function fetchAccountCount() {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([
      clerkClient().users.getCount(),
      new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), 1500)
      }),
    ])
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

function accountCount() {
  if (!isClerkConfigured(process.env.VITE_CLERK_PUBLISHABLE_KEY, process.env.CLERK_SECRET_KEY)) {
    return null
  }
  if (!accountCache || accountCache.expires <= Date.now()) {
    accountCache = { expires: Date.now() + 180_000, value: fetchAccountCount() }
  }
  return accountCache.value
}

function photoFields(images: typeof placeImages | typeof placeReviewImages, prefix: string) {
  return {
    id: sql<string>`${prefix} || ${images.id}`.as("photo_id"),
    slug: places.slug,
    title: places.title,
    city: places.city,
    image: images.externalUrl,
    creditName: images.creditName,
    creditUrl: images.creditUrl,
  }
}

async function studioPage(offset: number, limit: number) {
  const { db } = await import("./db/client")
  const admins = (process.env.ADMIN_CLERK_USER_IDS ?? "").split(",").map(id => id.trim()).filter(Boolean)
  const visiblePlace = isNull(places.hiddenAt)
  const visibleReview = and(visiblePlace, isNull(placeReviews.hiddenAt))
  const [images, accounts, reviews, spots] = await Promise.all([
    db.select(photoFields(placeImages, "spot-"))
      .from(placeImages)
      .innerJoin(places, eq(places.id, placeImages.placeId))
      .where(visiblePlace)
      .unionAll(
        db.select(photoFields(placeReviewImages, "contribution-"))
          .from(placeReviewImages)
          .innerJoin(placeReviews, eq(placeReviews.id, placeReviewImages.reviewId))
          .innerJoin(places, eq(places.id, placeReviews.placeId))
          .where(visibleReview)
      )
      .orderBy(sql`photo_id`),
    accountCount(),
    admins.length ? db.select({ value: count() }).from(placeReviews)
      .innerJoin(places, eq(places.id, placeReviews.placeId))
      .where(and(visibleReview, notInArray(placeReviews.createdByClerkId, admins))) : null,
    admins.length ? db.$count(places, and(visiblePlace, notInArray(places.createdByClerkId, admins))) : null,
  ])

  const r2 = URL.parse(process.env.R2_PUBLIC_URL ?? "")
  const photos = images.filter(({ image }) => {
    const url = URL.parse(image)
    return url?.protocol === "https:" && !url.username && !url.password &&
      (url.host === "cdn.macojaune.com" || url.host === r2?.host) &&
      /\.(webp|jpe?g)$/i.test(url.pathname)
  })
  const end = offset + limit
  return {
    photos: photos.slice(offset, end),
    total: photos.length,
    nextOffset: end < photos.length ? end : null,
    counts: { accounts, reviews: reviews?.[0]?.value ?? null, spots },
  }
}

function integer(params: URLSearchParams, name: string, fallback: number) {
  const values = params.getAll(name)
  if (!values.length) return fallback
  if (values.length !== 1 || !/^\d+$/.test(values[0] ?? "")) return NaN
  return Number(values[0])
}

export async function handleStudioRequest(request: Request) {
  const params = new URL(request.url).searchParams
  const offset = integer(params, "offset", 0)
  const limit = integer(params, "limit", 12)
  if (!Number.isSafeInteger(offset) || !Number.isInteger(limit) || limit < 1 || limit > 48) {
    return Response.json({ error: "Pagination invalide." }, { status: 400 })
  }
  try {
    return Response.json(await studioPage(offset, limit), {
      headers: { "Cache-Control": "public, max-age=60" },
    })
  } catch {
    return Response.json({ error: "Erreur interne." }, { status: 500 })
  }
}
