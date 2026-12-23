import { afterAll, beforeAll, expect, mock, test } from "bun:test"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { migrate } from "drizzle-orm/libsql/migrator"
import { placeImages, placeReviewImages, placeReviews, places } from "../../src/server/db/schema"

const getCount = mock(async () => { throw new Error("Clerk indisponible") })
mock.module("@clerk/tanstack-react-start/server", () => ({
  clerkClient: () => ({ users: { getCount } }),
}))

const directory = await mkdtemp(join(tmpdir(), "shootareas-studio-"))
const env = {
  DATABASE_URL: `file:${join(directory, "test.db")}`,
  ADMIN_CLERK_USER_IDS: "user_admin, user_editor ",
  R2_PUBLIC_URL: "https://media.example/photos",
  VITE_CLERK_PUBLISHABLE_KEY: `pk_test_${"a".repeat(32)}`,
  CLERK_SECRET_KEY: `sk_test_${"a".repeat(32)}`,
}
const previous = { ...process.env }
Object.assign(process.env, env)
const { db } = await import("../../src/server/db/client")
const { handleStudioRequest } = await import("../../src/server/studio.server")
const request = (query = "") =>
  handleStudioRequest(new Request("https://example.org/api/macomisyon/studio" + query))

const cdn = "https://cdn.macojaune.com"
const credit = { creditName: "Macojaune", creditUrl: "https://macojaune.com/series/secret-spot" }

beforeAll(async () => {
  await migrate(db, { migrationsFolder: new URL("../../drizzle", import.meta.url).pathname })
  const place = {
    title: "Plage", city: "Deshaies", country: "Guadeloupe", description: "Description",
    address: "Privé", accessNotes: "Privé", latitude: 16, longitude: -61, createdByClerkId: "user_member",
  }
  await db.insert(places).values([
    { ...place, slug: "plage", createdByClerkId: "user_editor" },
    { ...place, slug: "cache", hiddenAt: "2026-01-01" },
    { ...place, slug: "sans-photo" },
  ])
  await db.insert(placeImages).values([
    `${cdn}/a.jpg`, "https://cdn.macojaune.com.example/a.jpg", `${cdn}/b.webp`,
    "http://cdn.macojaune.com/c.jpg", `${cdn}/a.png?x=.jpg`, "https://instagram.com/p/test",
  ].map(externalUrl => ({ placeId: 1, externalUrl, ...credit })))
  await db.insert(placeImages).values({ placeId: 2, externalUrl: `${cdn}/hidden.jpg`, ...credit })
  const review = { placeId: 1, rating: 5, content: "Privé", createdByClerkId: "user_member" }
  await db.insert(placeReviews).values([
    review,
    { ...review, createdByClerkId: "user_other", hiddenAt: "2026-01-01" },
    { ...review, placeId: 2 },
    { ...review, createdByClerkId: "user_admin" },
  ])
  await db.insert(placeReviewImages).values([1, 2, 3].map(reviewId => ({
    reviewId, externalUrl: `https://media.example/photos/${reviewId}.jpeg`, ...credit,
  })))
})

afterAll(async () => {
  db.$client.close()
  await rm(directory, { recursive: true, force: true })
  for (const key of Object.keys(env)) {
    if (previous[key] === undefined) delete process.env[key]
    else process.env[key] = previous[key]
  }
})

test("paginates only eligible photos and exposes only public fields despite Clerk failure", async () => {
  const response = await request("?limit=2")
  expect(response.status).toBe(200)
  expect(response.headers.get("Cache-Control")).toBe("public, max-age=60")
  const fields = { title: "Plage", city: "Deshaies", slug: "plage", ...credit }
  const counts = { accounts: null, reviews: 1, spots: 1 }
  const first = await response.json()
  expect(first).toEqual({
    photos: [
      { ...fields, id: "contribution-1", image: "https://media.example/photos/1.jpeg" },
      { ...fields, id: "spot-1", image: `${cdn}/a.jpg` },
    ],
    total: 3, nextOffset: 2, counts,
  })
  expect(await (await request(`?offset=${first.nextOffset}&limit=2`)).json()).toEqual({
    photos: [{ ...fields, id: "spot-3", image: `${cdn}/b.webp` }],
    total: 3, nextOffset: null, counts,
  })
  expect(getCount).toHaveBeenCalledTimes(1)
})

test("rejects malformed or out-of-range pagination", async () => {
  for (const query of ["offset=-1", "offset=1.5", "offset=9007199254740992", "limit=", "limit=0",
    "limit=49", "limit=1e1", "limit=1&limit=2"]) {
    const response = await request("?" + query)
    expect(response.status).toBe(400)
    expect(await response.json()).toEqual({ error: "Pagination invalide." })
  }
})

test("returns unknown counts when configuration is absent", async () => {
  process.env.ADMIN_CLERK_USER_IDS = " , "
  delete process.env.CLERK_SECRET_KEY
  try {
    const page = await (await request()).json()
    expect(page.counts).toEqual({ accounts: null, reviews: null, spots: null })
    expect(page.photos).toHaveLength(3)
  } finally {
    Object.assign(process.env, env)
  }
})
