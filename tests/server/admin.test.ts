import { afterAll, beforeAll, beforeEach, expect, mock, test } from "bun:test"
import { createHash, randomBytes } from "node:crypto"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { migrate } from "drizzle-orm/libsql/migrator"

const origin = "https://shootareas.example"
const directory = await mkdtemp(join(tmpdir(), "shootareas-admin-tests-"))
const savedEnv = {
  DATABASE_URL: process.env.DATABASE_URL,
  VITE_CLERK_PUBLISHABLE_KEY: process.env.VITE_CLERK_PUBLISHABLE_KEY,
  CLERK_SECRET_KEY: process.env.CLERK_SECRET_KEY,
  ADMIN_TOKEN_HASHES: process.env.ADMIN_TOKEN_HASHES,
  ADMIN_CLERK_USER_IDS: process.env.ADMIN_CLERK_USER_IDS,
}
const machineSecret = randomBytes(32).toString("base64url")
const machineToken = `sarea_test-agent.${machineSecret}`
const testRegistry = {
  "test-agent": createHash("sha256").update(machineSecret).digest("hex"),
}
const publishableKey = `pk_test_${"a".repeat(32)}`
const secretKey = `sk_test_${"a".repeat(32)}`

let viewerId: string | null = null
mock.module("@clerk/tanstack-react-start/server", () => ({
  auth: async () => ({ isAuthenticated: Boolean(viewerId), userId: viewerId }),
  clerkClient: () => ({ users: { getUser: async () => { throw new Error("Clerk unavailable in this test") } } }),
}))

process.env.DATABASE_URL = `file:${join(directory, "test.db")}`
const { db } = await import("../../src/server/db/client")
const schema = await import("../../src/server/db/schema")
const admin = await import("../../src/server/admin.server")
const { handleAdminApiRequest } = await import("../../src/server/admin-http.server")
const places = await import("../../src/server/places.server")
const contributor = await import("../../src/server/contributor.server")

beforeAll(async () => {
  await migrate(db, { migrationsFolder: new URL("../../drizzle", import.meta.url).pathname })
})

beforeEach(async () => {
  viewerId = null
  process.env.VITE_CLERK_PUBLISHABLE_KEY = publishableKey
  process.env.CLERK_SECRET_KEY = secretKey
  delete process.env.ADMIN_TOKEN_HASHES
  delete process.env.ADMIN_CLERK_USER_IDS
  for (const table of [
    schema.placeReviewImages, schema.placeReviews, schema.placeImages, schema.placeFavorites, schema.places,
  ]) {
    await db.delete(table)
  }
})

afterAll(async () => {
  db.$client.close()
  await rm(directory, { recursive: true, force: true })
  for (const [key, value] of Object.entries(savedEnv)) {
    if (value === undefined) delete process.env[key]
    else process.env[key] = value
  }
})

function api(token?: string, body?: unknown, search = "resource=places") {
  const headers = new Headers()
  if (token) headers.set("Authorization", `Bearer ${token}`)
  if (body !== undefined) headers.set("Content-Type", "application/json")
  return handleAdminApiRequest(new Request(`${origin}/api/admin?${search}`, {
    headers,
    method: body === undefined ? "GET" : "POST",
    body: body === undefined ? undefined : JSON.stringify(body),
  }))
}

async function seedPlace(slug: string, createdByClerkId = "user_author") {
  const [place] = await db.insert(schema.places).values({
    title: slug,
    slug,
    description: "Lieu fictif de modération",
    country: "Guadeloupe",
    city: "Le Gosier",
    latitude: 16.21,
    longitude: -61.49,
    isPublicPlace: false,
    createdByClerkId,
  }).returning()
  return place!
}

async function seedReview(placeId: number, rating: number, createdByClerkId: string) {
  const [review] = await db.insert(schema.placeReviews).values({
    placeId,
    rating,
    content: "Avis fictif de modération.",
    createdByClerkId,
  }).returning()
  return review!
}

test("UI access denies guests and unlisted Clerk IDs on reads and writes", async () => {
  const place = await seedPlace("spot")
  const list = { resource: "places" } as const
  const action = { ...list, id: place.id, action: "hide", dryRun: false } as const
  const sameOrigin = new Request(`${origin}/_serverFn/test`, {
    method: "POST",
    headers: { Origin: origin, "Sec-Fetch-Site": "same-origin" },
  })

  expect(await admin.listAdminUiItems(list)).toEqual({ access: "anonymous" })
  expect(await admin.moderateAdminUiItem(action, sameOrigin, origin)).toHaveProperty("error")
  viewerId = "user_operator"
  expect(await admin.listAdminUiItems(list)).toEqual({ access: "forbidden" })
  expect(await admin.moderateAdminUiItem(action, sameOrigin, origin)).toHaveProperty("error")
  expect((await places.listPlacesHandler()).map(({ id }) => id)).toEqual([place.id])

  process.env.ADMIN_CLERK_USER_IDS = " user_another, user_operator "
  expect(await admin.listAdminUiItems(list)).toMatchObject({ access: "allowed" })
  expect((await api()).status).toBe(401)
  for (const headers of [{ Origin: "https://other.example" }, { Origin: origin, "Sec-Fetch-Site": "cross-site" }, {}]) {
    const request = new Request(`${origin}/_serverFn/test`, { method: "POST", headers })
    expect(await admin.moderateAdminUiItem(action, request, origin)).toHaveProperty("error")
  }
  expect(await places.getPlaceBySlugHandler({ slug: place.slug })).not.toBeNull()
  expect(await admin.moderateAdminUiItem(action, sameOrigin, origin)).toMatchObject({ result: { changed: true } })
  expect(await places.getPlaceBySlugHandler({ slug: place.slug })).toBeNull()
  delete process.env.ADMIN_CLERK_USER_IDS
  expect(await admin.moderateAdminUiItem({ ...action, action: "restore" }, sameOrigin, origin)).toHaveProperty("error")
})

test("API rejects missing, unknown, misconfigured and revoked machine credentials", async () => {
  expect((await api(machineToken)).status).toBe(401)
  process.env.ADMIN_TOKEN_HASHES = "malformed"
  expect((await api(machineToken)).status).toBe(401)
  process.env.ADMIN_TOKEN_HASHES = JSON.stringify({ "test-agent": machineSecret })
  expect((await api(machineToken)).status).toBe(401)
  process.env.ADMIN_TOKEN_HASHES = JSON.stringify(testRegistry)
  for (const token of [undefined, `sarea_other-agent.${machineSecret}`, `sarea_test-agent.${randomBytes(32).toString("base64url")}`]) {
    const response = await api(token, { resource: "places", id: 1, action: "hide" })
    expect(response.status).toBe(401)
    expect(response.headers.get("cache-control")).toBe("no-store")
  }
  expect((await api(machineToken)).status).toBe(200)
  process.env.ADMIN_TOKEN_HASHES = "{}"
  expect((await api(machineToken, { resource: "places", id: 1, action: "hide" })).status).toBe(401)
})

test("API paginates moderation records and validates actions before any write", async () => {
  process.env.ADMIN_TOKEN_HASHES = JSON.stringify(testRegistry)
  const first = await seedPlace("premier")
  await db.insert(schema.places).values(Array.from({ length: 30 }, (_, index) => ({
    title: `Lieu ${index}`, slug: `lieu-${index}`, description: "Lieu fictif",
    country: "Guadeloupe", city: "Le Gosier", createdByClerkId: "user_author",
  })))
  const page = await (await api(machineToken)).json()
  expect(page.items).toHaveLength(30)
  expect(page.nextBefore).toBe(page.items.at(-1).id)
  expect(await (await api(machineToken, undefined, `resource=places&before=${page.nextBefore}`)).json()).toMatchObject({
    items: [{ id: first.id }], nextBefore: null,
  })
  expect((await api(machineToken, undefined, "resource=places&before=-1")).status).toBe(400)
  for (const body of [
    { resource: "places", id: first.id, action: "delete" },
    { resource: "places", id: first.id, action: "hide", dryRun: "false" },
    { resource: "places", id: first.id, action: "hide", title: "Tentative d’édition" },
  ]) {
    expect((await api(machineToken, body)).status).toBe(400)
  }
  expect((await api(machineToken, { resource: "places", id: 999_999, action: "hide" })).status).toBe(404)
  expect((await places.listPlacesHandler()).map(({ id }) => id)).toContain(first.id)
})

test("moderation preserves content and consistently filters public and personal reads", async () => {
  process.env.ADMIN_TOKEN_HASHES = JSON.stringify(testRegistry)
  const place = await seedPlace("spot")
  const otherPlace = await seedPlace("autre-spot", "user_other")
  const hiddenReview = await seedReview(place.id, 5, "user_reviewer")
  const keptReview = await seedReview(place.id, 2, "user_regular")
  await seedReview(otherPlace.id, 3, "user_other")
  await db.insert(schema.placeReviewImages).values({
    reviewId: hiddenReview.id, externalUrl: "https://images.example/review.jpg", creditName: "Auteur fictif",
  })
  await db.insert(schema.placeFavorites).values({ placeId: place.id, createdByClerkId: "user_reviewer" })

  delete process.env.VITE_CLERK_PUBLISHABLE_KEY
  delete process.env.CLERK_SECRET_KEY
  expect(await places.getPlaceBySlugHandler({ slug: place.slug })).toMatchObject({ reviewCount: 2, averageRating: 3.5 })
  expect(await contributor.getContributorProfileByUserIdHandler("user_reviewer")).not.toBeNull()
  expect((await places.listPlacesHandler({ sort: "rating" }))[0]?.id).toBe(place.id)

  const hideReview = { resource: "reviews", id: hiddenReview.id, action: "hide" }
  expect(await (await api(machineToken, { ...hideReview, dryRun: true })).json()).toMatchObject({
    hidden: false, wouldChange: true, changed: false,
  })
  expect(await places.getPlaceBySlugHandler({ slug: place.slug })).toMatchObject({ reviewCount: 2 })
  expect(await (await api(machineToken, hideReview)).json()).toMatchObject({ hidden: true, changed: true })
  expect(await (await api(machineToken, hideReview)).json()).toMatchObject({ hidden: true, changed: false })
  expect(await places.getPlaceBySlugHandler({ slug: place.slug })).toMatchObject({
    reviews: [{ id: keptReview.id }], reviewCount: 1, averageRating: 2, images: [],
  })
  expect((await places.listPlacesHandler({ sort: "rating" }))[0]?.id).toBe(otherPlace.id)
  expect((await places.listPlacesHandler({ query: "spot", sort: "images" })).every(({ images }) => images.length === 0)).toBe(true)
  expect(await contributor.getContributorProfileByUserIdHandler("user_reviewer")).toBeNull()
  expect(await places.getPublicContributorDashboardHandler({ userId: "user_author" })).toMatchObject({
    spots: [{ id: place.id, images: [] }],
  })

  const hidePlace = { resource: "places", id: place.id, action: "hide" }
  expect(await (await api(machineToken, hidePlace)).json()).toMatchObject({ changed: true })
  expect((await places.listPlacesHandler()).map(({ id }) => id)).toEqual([otherPlace.id])
  expect(await places.getPlaceBySlugHandler({ slug: place.slug })).toBeNull()
  expect(await places.getPublicContributorDashboardHandler({ userId: "user_author" })).toBeNull()
  expect(await contributor.getContributorProfileByUserIdHandler("user_regular")).toBeNull()
  const listing = await (await api(machineToken, undefined, "resource=reviews")).json()
  expect(listing.items).toEqual(expect.arrayContaining([
    expect.objectContaining({ id: hiddenReview.id, hiddenAt: expect.any(String), placeHiddenAt: expect.any(String) }),
    expect.objectContaining({ id: keptReview.id, hiddenAt: null, placeHiddenAt: expect.any(String) }),
  ]))

  process.env.VITE_CLERK_PUBLISHABLE_KEY = publishableKey
  process.env.CLERK_SECRET_KEY = secretKey
  viewerId = "user_reviewer"
  await expect(places.togglePlaceFavoriteHandler({ placeId: place.id })).rejects.toThrow("n'existe plus")
  await expect(places.createSpotReviewHandler({
    placeId: place.id, rating: 5, content: "Avis fictif de recette", accessibilityLevel: null,
    crowdLevel: null, isPublicPlace: null, images: [],
  })).rejects.toThrow("n'existe plus")
  expect(await places.getProfileDashboardHandler()).toMatchObject({ favorites: [], stats: { reviewCount: 0 } })

  expect(await (await api(machineToken, { ...hidePlace, action: "restore" })).json()).toMatchObject({ changed: true })
  expect(await places.getPlaceBySlugHandler({ slug: place.slug })).toMatchObject({ reviewCount: 1, isFavoritedByViewer: true })
  expect(await (await api(machineToken, { ...hideReview, action: "restore" })).json()).toMatchObject({ changed: true })
  expect(await places.getPlaceBySlugHandler({ slug: place.slug })).toMatchObject({
    reviewCount: 2, averageRating: 3.5, images: [{ externalUrl: "https://images.example/review.jpg" }],
  })
  expect(await places.getProfileDashboardHandler()).toMatchObject({ favorites: [{ id: place.id }], stats: { reviewCount: 1 } })
})

test("CLI returns JSON and a dry run uses the API without changing visibility", async () => {
  process.env.ADMIN_TOKEN_HASHES = JSON.stringify(testRegistry)
  const place = await seedPlace("spot-cli")
  const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: handleAdminApiRequest })
  async function runCli(command: string[], token = machineToken) {
    const proc = Bun.spawn([process.execPath, "scripts/admin.ts", ...command], {
      stdout: "pipe",
      env: {
        ...process.env,
        SHOOTAREAS_ADMIN_URL: server.url.origin,
        SHOOTAREAS_ADMIN_TOKEN: token,
      },
    })
    const [exit, output] = await Promise.all([proc.exited, new Response(proc.stdout).json()])
    return { exit, output }
  }
  try {
    expect(await runCli(["list", "places"])).toMatchObject({ exit: 0, output: { items: [{ id: place.id }] } })
    expect(await runCli(["hide", "places", String(place.id), "--dry-run"])).toMatchObject({
      exit: 0, output: { changed: false, wouldChange: true },
    })
    expect((await places.listPlacesHandler()).map(({ id }) => id)).toEqual([place.id])
    expect(await runCli(["hide", "places", String(place.id)])).toMatchObject({ exit: 0, output: { changed: true } })
    expect(await places.listPlacesHandler()).toEqual([])
    expect(await runCli(["restore", "places", String(place.id)], "revoked")).toMatchObject({
      exit: 1, output: { error: expect.stringContaining("401") },
    })
  } finally {
    await server.stop(true)
  }
})
