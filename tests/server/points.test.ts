import { afterAll, beforeAll, beforeEach, describe, expect, mock, test } from "bun:test"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { asc, eq } from "drizzle-orm"
import { migrate } from "drizzle-orm/libsql/migrator"
import type { ClerkIdentity } from "../../src/server/zikak/client"

let viewerId: string | null = "user_alice"
let clerkDown = false
const accountDates = new Map<string, number>()
mock.module("@clerk/tanstack-react-start/server", () => ({
  auth: async () => ({ isAuthenticated: Boolean(viewerId), userId: viewerId }),
  clerkClient: () => ({
    users: {
      getUser: async (id: string) => {
        if (clerkDown) throw new Error("Clerk unavailable")
        return {
          id, username: id.replace("user_", ""), firstName: null, lastName: null, imageUrl: "", publicMetadata: {},
          createdAt: accountDates.get(id) ?? Date.now(),
        }
      },
    },
  }),
}))
const events: { event: string; distinctId: string; properties: Record<string, unknown> }[] = []
mock.module("../../src/utils/posthog-server", () => ({
  getPostHogClient: () => ({
    capture: (payload: typeof events[number]) => events.push(payload),
    flush: async () => {},
  }),
}))

const directory = await mkdtemp(join(tmpdir(), "shootareas-points-tests-"))
const savedEnv = { ...process.env }
process.env.DATABASE_URL = `file:${join(directory, "test.db")}`
process.env.VITE_CLERK_PUBLISHABLE_KEY = `pk_test_${"a".repeat(32)}`
process.env.CLERK_SECRET_KEY = `sk_test_${"a".repeat(32)}`

const { db } = await import("../../src/server/db/client")
const schema = await import("../../src/server/db/schema")
const places = await import("../../src/server/places.server")
const points = await import("../../src/server/points.server")
const { moderateItem } = await import("../../src/server/admin.server")
const { getZikakConfig } = await import("../../src/server/zikak/config")
const { runSyncPass } = await import("../../src/server/zikak/worker")
const { getSyncStatus, retryMembers } = await import("../../src/server/zikak/outbox")
const { pointsScale } = await import("../../src/lib/points")
const ACCOUNT = pointsScale.account_created
const PLACE = pointsScale.place_published
const PHOTO_REVIEW = pointsScale.review_published + pointsScale.review_photos

const config = { origin: "https://zikak.example", applicationId: "shootareas-dev", token: "t".repeat(43) }
const image = { externalUrl: "https://images.example/photo.jpg" }

const publishPlace = (title = "Repérage de recette") => places.createPlaceHandler({
  title, description: "Lieu fictif de recette avec un accès dégagé et une lumière douce.",
  country: "Guadeloupe", city: "Le Gosier", latitude: null, longitude: null,
  accessibilityLevel: 3, crowdLevel: 2, isPublicPlace: true, categorySlugs: [], images: [],
})
const publishReview = (placeId: number, images: { externalUrl: string }[] = []) => places.createSpotReviewHandler({
  placeId, rating: 4, content: "Retour fictif de recette.", accessibilityLevel: null,
  crowdLevel: null, isPublicPlace: null, images,
})
const journal = () => db.select().from(schema.pointEntries).orderBy(asc(schema.pointEntries.id))
const batches = () => db.select().from(schema.pointBatches)

/** In-memory ZIKAK following the V1 contract: receipts, unique references, no negative balance. */
function createFakeZikak() {
  const receipts = new Map<string, { body: string; receipt: object }>()
  const references = new Set<string>()
  const balances = new Map<string, number>()
  const pending = new Set<string>()
  const requests: { path: string; body: string }[] = []
  const state = { offline: false, loseNextAnswer: false, status: 0 }
  const fetcher = (async (input: string | URL | Request, init?: RequestInit) => {
    const path = new URL(String(input)).pathname.replace("/api/integrations/v1/", "")
    const body = String(init?.body)
    requests.push({ path, body })
    if (state.offline) throw new Error("offline")
    if (state.status) return Response.json({ error: "refused" }, { status: state.status })
    const data = JSON.parse(body)
    if (path === "subjects/resolve") {
      const linked = !pending.has(data.subject_id)
      if (linked && !balances.has(data.subject_id)) balances.set(data.subject_id, 0)
      return Response.json({
        resolution_id: "r1", application_id: config.applicationId, subject_id: data.subject_id,
        status: linked ? "linked" : "pending", can_sync_points: linked, reason: "test", revision: 1,
      })
    }
    const known = receipts.get(data.batch_id)
    if (known) return known.body === body ? Response.json(known.receipt) : Response.json({ error: "conflict" }, { status: 409 })
    const next = new Map(balances)
    for (const entry of data.entries) {
      if (references.has(entry.reference)) return Response.json({ error: "conflict" }, { status: 409 })
      if (!next.has(entry.subject_id) || pending.has(entry.subject_id)) {
        return Response.json({ error: "identity_unresolved", subject_id: entry.subject_id }, { status: 409 })
      }
      next.set(entry.subject_id, next.get(entry.subject_id)! + entry.amount)
      if (next.get(entry.subject_id)! < 0) return Response.json({ error: "negative" }, { status: 422 })
    }
    for (const [subject, balance] of next) balances.set(subject, balance)
    for (const entry of data.entries) references.add(entry.reference)
    const receipt = {
      batch_id: data.batch_id, application_id: config.applicationId, applied: true,
      entries_count: data.entries.length, applied_at: new Date().toISOString(),
    }
    receipts.set(data.batch_id, { body, receipt })
    if (state.loseNextAnswer) {
      state.loseNextAnswer = false
      throw new Error("connection lost after commit")
    }
    return Response.json(receipt)
  }) as typeof fetch
  return { fetcher, balances, pending, requests, state, receipts }
}

const getUser = async (id: string): Promise<ClerkIdentity> => ({
  id, username: id.replace("user_", ""),
  emailAddresses: [{ emailAddress: `${id}@example.test`, verification: { status: "verified" } }],
})

beforeAll(async () => {
  await migrate(db, { migrationsFolder: new URL("../../drizzle", import.meta.url).pathname })
})

beforeEach(async () => {
  viewerId = "user_alice"
  events.length = 0
  clerkDown = false
  accountDates.clear()
  delete process.env.ADMIN_CLERK_USER_IDS
  await db.$client.executeMultiple(`
    DROP TRIGGER IF EXISTS reject_points;
    DELETE FROM point_entries; DELETE FROM point_batches; DELETE FROM point_sync_members; DELETE FROM member_accounts;
    DELETE FROM point_settings WHERE key = 'zikak_application_id';
    UPDATE point_settings SET value = '2026-01-01T00:00:00.000Z' WHERE key = 'journal_started_at';
    DELETE FROM place_review_images; DELETE FROM place_reviews; DELETE FROM place_images; DELETE FROM places;
  `)
})

afterAll(async () => {
  db.$client.close()
  await rm(directory, { recursive: true, force: true })
  for (const key of ["DATABASE_URL", "VITE_CLERK_PUBLISHABLE_KEY", "CLERK_SECRET_KEY", "ADMIN_CLERK_USER_IDS"]) {
    if (savedEnv[key] === undefined) delete process.env[key]
    else process.env[key] = savedEnv[key]
  }
})

describe("local journal", () => {
  test("counts committed contributions, published images and actual gains without identities or input text", async () => {
    const place = await publishPlace("Confidentiel")
    viewerId = "user_bob"
    await publishReview(place.id, [image, image])
    await expect(publishReview(place.id)).rejects.toThrow("déjà publié")
    expect(events.map(e => e.event)).toEqual([
      "spot_created_server", "zikak_earned", "review_submitted_server", "image_added", "zikak_earned",
    ])
    expect(events[1]?.properties.amount).toBe(PLACE)
    expect(events[3]?.properties.image_count).toBe(2)
    expect(events[4]?.properties.amount).toBe(PHOTO_REVIEW)
    expect(new Set(events.map(e => e.distinctId)).size).toBe(2)
    expect(JSON.stringify(events)).not.toMatch(/user_|Confidentiel|confidentiel|images.example|Retour fictif|Guadeloupe/)
  })

  test("places, reviews and photos earn points once, without any ZIKAK configuration", async () => {
    const place = await publishPlace()
    expect(place.pointsEarned).toBe(pointsScale.place_published)
    viewerId = "user_bob"
    const review = await publishReview(place.id, [image])
    expect(review.pointsEarned).toBe(pointsScale.review_published + pointsScale.review_photos)
    await expect(publishReview(place.id)).rejects.toThrow("déjà publié")
    viewerId = "user_carol"
    expect((await publishReview(place.id)).pointsEarned).toBe(pointsScale.review_published)
    expect((await journal()).map(({ reference, clerkUserId }) => [reference, clerkUserId])).toEqual([
      [`place:${place.id}`, "user_alice"],
      [`review:${review.id}`, "user_bob"],
      [`review:${review.id}:photos`, "user_bob"],
      [`review:${review.id + 1}`, "user_carol"],
    ])
    viewerId = "user_bob"
    expect((await places.getProfileDashboardHandler()).points).toBe(PHOTO_REVIEW)
  })

  test("the action and its points commit together or not at all", async () => {
    await db.$client.execute("CREATE TRIGGER reject_points BEFORE INSERT ON point_entries BEGIN SELECT RAISE(ABORT, 'test'); END;")
    await expect(publishPlace()).rejects.toThrow()
    expect(await db.select().from(schema.places)).toHaveLength(0)
  })

  test("a second award for the same action is ignored", async () => {
    const place = await publishPlace()
    expect(await db.transaction((tx) => points.awardPlace(tx, { id: place.id, userId: "user_alice" }))).toBe(0)
    expect(await journal()).toHaveLength(1)
  })

  test("a review on your own spot is published without points", async () => {
    const place = await publishPlace()
    expect((await publishReview(place.id, [image])).pointsEarned).toBe(0)
    expect((await journal()).slice(1)).toMatchObject([{ amount: 0, note: "own_place" }, { amount: 0, note: "own_place" }])
  })

  test("every contribution earns points, without a daily limit", async () => {
    for (let index = 0; index < 12; index += 1) {
      expect((await publishPlace()).pointsEarned).toBe(PLACE)
    }
  })

  test("site administrators do not collect points", async () => {
    process.env.ADMIN_CLERK_USER_IDS = "user_other, user_alice"
    expect((await publishPlace()).pointsEarned).toBe(0)
    await points.registerCurrentAccountHandler()
    expect(await journal()).toHaveLength(0)
    expect(events.map(e => e.event)).toEqual(["spot_created_server", "account_created"])
    expect((await places.getProfileDashboardHandler()).points).toBeNull()
  })

  test("an account counts once and older accounts wait for the backfill", async () => {
    await Promise.all([points.registerCurrentAccountHandler(), points.registerCurrentAccountHandler()])
    await points.registerCurrentAccountHandler()
    expect(await journal()).toMatchObject([{ reference: "account:user_alice", amount: pointsScale.account_created }])
    viewerId = "user_old"
    accountDates.set("user_old", Date.parse("2025-06-01"))
    await points.registerCurrentAccountHandler()
    expect(await journal()).toHaveLength(1)
    expect(events.map(e => e.event)).toEqual(["account_created", "zikak_earned"])
    expect(await db.select().from(schema.memberAccounts)).toHaveLength(2)
    viewerId = null
    await points.registerCurrentAccountHandler()
    expect(await db.select().from(schema.memberAccounts)).toHaveLength(2)
    viewerId = "user_new"
    clerkDown = true
    await expect(points.registerCurrentAccountHandler()).rejects.toThrow()
    clerkDown = false
    await points.registerCurrentAccountHandler()
    expect(await journal()).toHaveLength(2)
  })

  test("hiding takes points back once, restoring returns them, other members keep theirs", async () => {
    const place = await publishPlace()
    viewerId = "user_bob"
    const review = await publishReview(place.id, [image])
    const total = async (id: string) => points.getPointsTotal(id)
    const act = (resource: "places" | "reviews", id: number, action: "hide" | "restore", dryRun = false) =>
      moderateItem({ resource, id, action, dryRun })

    await act("places", place.id, "hide", true)
    expect(await total("user_alice")).toBe(PLACE)
    await act("places", place.id, "hide")
    await act("places", place.id, "hide")
    expect(await total("user_alice")).toBe(0)
    expect(await total("user_bob")).toBe(PHOTO_REVIEW)
    await act("places", place.id, "restore")
    await act("places", place.id, "restore")
    await act("places", place.id, "hide")
    await act("places", place.id, "restore")
    expect(await total("user_alice")).toBe(PLACE)
    await act("reviews", review.id, "hide")
    expect(await total("user_bob")).toBe(0)
    await act("reviews", review.id, "restore")
    expect(await total("user_bob")).toBe(PHOTO_REVIEW)
  })

  test("the backfill simulates by default, then applies once", async () => {
    process.env.ADMIN_CLERK_USER_IDS = "user_admin"
    const [start, visible, hidden] = await db.insert(schema.places).values([
      ["Départ", "user_admin", null], ["Visible", "user_bob", null], ["Masqué", "user_bob", "2026-02-01"],
    ].map(([title, createdByClerkId, hiddenAt]) => ({
      title: title!, slug: title!, description: "Fictif", country: "Guadeloupe", city: "Le Gosier",
      createdByClerkId: createdByClerkId!, hiddenAt, createdAt: "2025-12-01 10:00:00",
    }))).returning()
    const [review] = await db.insert(schema.placeReviews).values({
      placeId: start!.id, createdByClerkId: "user_bob", rating: 5, content: "Fictif",
    }).returning()
    await db.insert(schema.placeReviewImages).values({ reviewId: review!.id, externalUrl: image.externalUrl, creditName: "Bob" })
    const accounts = [{ id: "user_bob", createdAt: Date.parse("2025-11-01") }, { id: "user_admin", createdAt: 0 }]

    const plan = await points.backfillPoints({ apply: false, accounts })
    expect(plan).toMatchObject({ applied: false, members: 1, points: ACCOUNT + PLACE + PHOTO_REVIEW, excludedEntries: 2 })
    expect(JSON.stringify(plan)).not.toContain("user_")
    expect(await journal()).toHaveLength(0)
    expect(await db.select().from(schema.memberAccounts)).toHaveLength(0)

    expect(await points.backfillPoints({ apply: true, accounts })).toMatchObject({ applied: true, points: ACCOUNT + PLACE + PHOTO_REVIEW })
    expect((await journal()).map(({ reference }) => reference)).toEqual([
      "account:user_bob", `place:${visible!.id}`, `review:${review!.id}`, `review:${review!.id}:photos`,
    ])
    expect((await journal())[1]!.createdAt).toBe("2025-12-01T10:00:00.000Z")
    expect(await points.backfillPoints({ apply: true, accounts })).toMatchObject({ points: 0, members: 0 })
    expect((await journal()).some(({ reference }) => reference === `place:${hidden!.id}`)).toBe(false)
  })
})

describe("sending to ZIKAK", () => {
  test("is off by default and rejects unsafe settings without revealing them", () => {
    const env = {
      ZIKAK_SYNC_ENABLED: "true", ZIKAK_API_ORIGIN: config.origin, ZIKAK_APPLICATION_ID: "shootareas-dev",
      ZIKAK_INTEGRATION_TOKEN: config.token, CLERK_SECRET_KEY: "sk_test_x",
    } as unknown as NodeJS.ProcessEnv
    expect(getZikakConfig({ ...env, ZIKAK_SYNC_ENABLED: undefined })).toBeNull()
    expect(getZikakConfig(env)).toEqual(config)
    for (const override of [
      { ZIKAK_API_ORIGIN: "http://zikak.example" },
      { ZIKAK_API_ORIGIN: "http://127.0.0.1:18087" },
      { ZIKAK_API_ORIGIN: "https://zikak.example/path" },
      { ZIKAK_APPLICATION_ID: "shootareas-prod" },
      { CLERK_SECRET_KEY: "sk_live_x" },
      { ZIKAK_INTEGRATION_TOKEN: "secret-too-short" },
    ]) {
      expect(() => getZikakConfig({ ...env, ...override })).toThrow("Configuration ZIKAK invalide")
      try { getZikakConfig({ ...env, ...override }) } catch (error) {
        expect(String(error)).not.toContain("secret-too-short")
      }
    }
    expect(getZikakConfig({ ...env, ZIKAK_APPLICATION_ID: "shootareas-local", ZIKAK_API_ORIGIN: "http://127.0.0.1:18087" })).not.toBeNull()
  })

  test("resolves the identity first, then sends one batch per member without emails or zero amounts", async () => {
    const zikak = createFakeZikak()
    const place = await publishPlace()
    await publishReview(place.id)
    viewerId = "user_bob"
    await publishReview(place.id, [image])
    await runSyncPass(db, config, { fetch: zikak.fetcher, getUser })
    expect(Object.fromEntries(zikak.balances)).toEqual({ user_alice: PLACE, user_bob: PHOTO_REVIEW })
    expect(zikak.requests.map(({ path }) => path)).toEqual([
      "subjects/resolve", "point-batches", "subjects/resolve", "point-batches",
    ])
    expect(zikak.requests[1]!.body).not.toContain("@")
    await runSyncPass(db, config, { fetch: zikak.fetcher, getUser })
    expect(zikak.requests).toHaveLength(4)
    expect(await getSyncStatus(db)).toMatchObject({ journal: { waitingEntries: 0, sentPoints: PLACE + PHOTO_REVIEW }, waitingMembers: [] })
  })

  test("an outage never blocks publishing and a lost answer is replayed without double credit", async () => {
    const zikak = createFakeZikak()
    let now = Date.now()
    const pass = () => runSyncPass(db, config, { fetch: zikak.fetcher, getUser, now: () => now })
    zikak.state.offline = true
    await publishPlace()
    await pass()
    expect((await publishPlace()).pointsEarned).toBe(PLACE)
    expect(await batches()).toHaveLength(0)
    await pass()
    expect(zikak.requests).toHaveLength(1)

    zikak.state.offline = false
    zikak.state.loseNextAnswer = true
    now += 3_600_000
    await pass()
    const [frozen] = await batches()
    expect(frozen!.sentAt).toBeNull()
    await publishPlace()
    now += 3_600_000
    await pass()
    await pass()
    expect(zikak.balances.get("user_alice")).toBe(3 * PLACE)
    const sent = zikak.requests.filter(({ path }) => path === "point-batches").map(({ body }) => body)
    expect(sent[0]).toBe(frozen!.payload)
    expect(sent[1]).toBe(frozen!.payload)
    expect(zikak.receipts.size).toBe(2)
  })

  test("an unresolved member waits without a batch while others go through", async () => {
    const zikak = createFakeZikak()
    zikak.pending.add("user_alice")
    let now = Date.now()
    const pass = () => runSyncPass(db, config, { fetch: zikak.fetcher, getUser, now: () => now })
    await publishPlace()
    viewerId = "user_bob"
    await publishPlace()
    await pass()
    expect(zikak.balances.get("user_bob")).toBe(PLACE)
    expect((await batches()).map(({ clerkUserId }) => clerkUserId)).toEqual(["user_bob"])
    expect((await getSyncStatus(db)).waitingMembers).toEqual([
      { status: "identity_pending", errorCode: "IDENTITY_PENDING", members: 1 },
    ])
    zikak.pending.clear()
    now += 3_600_000
    await pass()
    expect(zikak.balances.get("user_alice")).toBe(PLACE)

    // The link is removed on the ZIKAK side afterwards: back to identity, same frozen batch.
    zikak.pending.add("user_alice")
    viewerId = "user_alice"
    await publishPlace()
    await pass()
    const [frozen] = (await batches()).filter(({ sentAt }) => !sentAt)
    zikak.pending.clear()
    now += 3_600_000
    await pass()
    expect(zikak.balances.get("user_alice")).toBe(2 * PLACE)
    expect(zikak.requests.at(-1)!.body).toBe(frozen!.payload)
  })

  test("a refused withdrawal blocks only its member until a person retries", async () => {
    const zikak = createFakeZikak()
    const pass = () => runSyncPass(db, config, { fetch: zikak.fetcher, getUser })
    const place = await publishPlace()
    await pass()
    zikak.balances.set("user_alice", 4)
    await moderateItem({ resource: "places", id: place.id, action: "hide", dryRun: false })
    viewerId = "user_bob"
    await publishPlace()
    await pass()
    expect(zikak.balances.get("user_bob")).toBe(PLACE)
    expect((await getSyncStatus(db)).waitingMembers).toEqual([{ status: "blocked", errorCode: "HTTP_422", members: 1 }])
    const count = zikak.requests.length
    await pass()
    expect(zikak.requests).toHaveLength(count)
    zikak.balances.set("user_alice", PLACE)
    expect(await retryMembers(db)).toBe(1)
    await pass()
    expect(zikak.balances.get("user_alice")).toBe(0)
  })

  test("a rejected credential stops the pass and recovers by itself", async () => {
    const zikak = createFakeZikak()
    let now = Date.now()
    await publishPlace()
    viewerId = "user_bob"
    await publishPlace()
    zikak.state.status = 401
    await runSyncPass(db, config, { fetch: zikak.fetcher, getUser, now: () => now })
    expect(zikak.requests).toHaveLength(1)
    zikak.state.status = 0
    now += 3_600_000
    await runSyncPass(db, config, { fetch: zikak.fetcher, getUser, now: () => now })
    expect([...zikak.balances.values()]).toEqual([PLACE, PLACE])
  })

  test("concurrent workers send each batch once and a crashed lease is taken over", async () => {
    const zikak = createFakeZikak()
    const dependencies = { fetch: zikak.fetcher, getUser }
    await publishPlace()
    await runSyncPass(db, config, dependencies)
    await publishPlace()
    await db.update(schema.pointSyncMembers).set({ claimId: "crashed", leaseUntil: Date.now() + 60_000 })
    await runSyncPass(db, config, dependencies)
    expect(zikak.balances.get("user_alice")).toBe(PLACE)
    await runSyncPass(db, config, { ...dependencies, now: () => Date.now() + 61_000 })
    expect(zikak.balances.get("user_alice")).toBe(2 * PLACE)
    expect(await db.select().from(schema.pointSyncMembers).where(eq(schema.pointSyncMembers.status, "ready"))).toHaveLength(1)
  })

  test("a journal cannot be sent under a second application", async () => {
    const zikak = createFakeZikak()
    await publishPlace()
    await runSyncPass(db, config, { fetch: zikak.fetcher, getUser })
    await expect(runSyncPass(db, { ...config, applicationId: "shootareas-prod" }, { fetch: zikak.fetcher, getUser }))
      .rejects.toThrow("déjà liée")
  })
})
