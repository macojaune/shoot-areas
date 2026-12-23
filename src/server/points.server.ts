import { clerkClient } from "@clerk/tanstack-react-start/server"
import { and, eq, gt, isNull, sql } from "drizzle-orm"
import { dailyPointsLimits, pointsScale } from "~/lib/points"
import { getOptionalAuth } from "~/server/auth.server"
import { db } from "~/server/db/client"
import {
  memberAccounts,
  placeReviewImages,
  placeReviews,
  places,
  pointEntries,
  pointSettings,
} from "~/server/db/schema"

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0]
type Entry = typeof pointEntries.$inferInsert

const DAY_MS = 24 * 60 * 60_000

/** The people running the site do not collect points on it. */
export function earnsPoints(userId: string) {
  return !(process.env.ADMIN_CLERK_USER_IDS ?? "").split(",").some((id) => id.trim() === userId)
}

/** The unique reference makes a second award for the same action a no-op. */
async function insertEntries(transaction: Transaction, entries: Entry[]) {
  if (entries.length === 0) return 0
  const inserted = await transaction
    .insert(pointEntries)
    .values(entries)
    .onConflictDoNothing({ target: pointEntries.reference })
    .returning({ amount: pointEntries.amount })
  return inserted.reduce((total, entry) => total + entry.amount, 0)
}

async function reachedDailyLimit(transaction: Transaction, userId: string, kind: keyof typeof dailyPointsLimits) {
  const [row] = await transaction
    .select({ count: sql<number>`count(*)` })
    .from(pointEntries)
    .where(and(
      eq(pointEntries.clerkUserId, userId),
      eq(pointEntries.kind, kind),
      gt(pointEntries.amount, 0),
      gt(pointEntries.createdAt, new Date(Date.now() - DAY_MS).toISOString()),
    ))
  return Number(row?.count ?? 0) >= dailyPointsLimits[kind]
}

function accountEntry(userId: string, createdAt: string): Entry {
  return {
    reference: `account:${userId}`,
    clerkUserId: userId,
    kind: "account_created",
    amount: pointsScale.account_created,
    resource: "accounts",
    createdAt,
  }
}

function placeEntry(place: { id: number; userId: string; createdAt: string }, note: Entry["note"] = null): Entry {
  return {
    reference: `place:${place.id}`,
    clerkUserId: place.userId,
    kind: "place_published",
    amount: note ? 0 : pointsScale.place_published,
    note,
    resource: "places",
    resourceId: place.id,
    createdAt: place.createdAt,
  }
}

function reviewEntries(
  review: { id: number; userId: string; hasPhotos: boolean; createdAt: string },
  note: Entry["note"] = null
): Entry[] {
  const common = {
    clerkUserId: review.userId,
    note,
    resource: "reviews" as const,
    resourceId: review.id,
    createdAt: review.createdAt,
  }
  const entries: Entry[] = [{
    ...common,
    reference: `review:${review.id}`,
    kind: "review_published",
    amount: note ? 0 : pointsScale.review_published,
  }]
  if (review.hasPhotos) entries.push({
    ...common,
    reference: `review:${review.id}:photos`,
    kind: "review_photos",
    amount: note ? 0 : pointsScale.review_photos,
  })
  return entries
}

/** Call inside the transaction that publishes the place. Returns the points earned. */
export async function awardPlace(transaction: Transaction, place: { id: number; userId: string }) {
  if (!earnsPoints(place.userId)) return 0
  const limited = await reachedDailyLimit(transaction, place.userId, "place_published")
  return insertEntries(transaction, [
    placeEntry({ ...place, createdAt: new Date().toISOString() }, limited ? "daily_limit" : null),
  ])
}

/** Call inside the transaction that publishes the review. Returns the points earned. */
export async function awardReview(
  transaction: Transaction,
  review: { id: number; userId: string; placeOwnerId: string; hasPhotos: boolean }
) {
  if (!earnsPoints(review.userId)) return 0
  let note: Entry["note"] = null
  if (review.placeOwnerId === review.userId) note = "own_place"
  else if (await reachedDailyLimit(transaction, review.userId, "review_published")) note = "daily_limit"
  return insertEntries(transaction, reviewEntries({ ...review, createdAt: new Date().toISOString() }, note))
}

/** Hiding takes back what the content earned, restoring gives it back. */
export async function adjustPointsAfterModeration(
  transaction: Transaction,
  content: { resource: "places" | "reviews"; id: number; hidden: boolean }
) {
  const entries = await transaction
    .select()
    .from(pointEntries)
    .where(and(eq(pointEntries.resource, content.resource), eq(pointEntries.resourceId, content.id)))
  const [first] = entries
  if (!first) return

  const current = entries.reduce((total, entry) => total + entry.amount, 0)
  const earned = entries
    .filter((entry) => entry.kind !== "content_hidden" && entry.kind !== "content_restored")
    .reduce((total, entry) => total + entry.amount, 0)
  const amount = (content.hidden ? 0 : earned) - current
  if (amount === 0) return

  await transaction.insert(pointEntries).values({
    reference: `${content.resource}:${content.id}:moderation:${entries.length}`,
    clerkUserId: first.clerkUserId,
    kind: content.hidden ? "content_hidden" : "content_restored",
    amount,
    resource: content.resource,
    resourceId: content.id,
    createdAt: new Date().toISOString(),
  })
}

async function journalStartedAt() {
  const [row] = await db
    .select({ value: pointSettings.value })
    .from(pointSettings)
    .where(eq(pointSettings.key, "journal_started_at"))
  if (!row) throw new Error("La date de début du journal des points est absente.")
  return row.value
}

/**
 * Clerk creates the accounts, so the first signed-in page view records them.
 * Accounts older than the journal are noted without points: see the backfill.
 */
export async function registerCurrentAccountHandler() {
  const { userId } = await getOptionalAuth()
  if (!userId) return

  const [known] = await db
    .select({ id: memberAccounts.clerkUserId })
    .from(memberAccounts)
    .where(eq(memberAccounts.clerkUserId, userId))
  if (known) return

  const user = await clerkClient().users.getUser(userId)
  const accountCreatedAt = new Date(user.createdAt).toISOString()
  const account = db
    .insert(memberAccounts)
    .values({ clerkUserId: userId, accountCreatedAt, firstSeenAt: new Date().toISOString() })
    .onConflictDoNothing()
  if (!earnsPoints(userId) || accountCreatedAt < await journalStartedAt()) {
    await account
    return
  }
  // A batch is one transaction, without holding it open across several round trips.
  await db.batch([
    account,
    db.insert(pointEntries)
      .values(accountEntry(userId, accountCreatedAt))
      .onConflictDoNothing({ target: pointEntries.reference }),
  ])
}

/** null when this member does not take part. */
export async function getPointsTotal(userId: string) {
  if (!earnsPoints(userId)) return null
  const [row] = await db
    .select({ total: sql<number>`coalesce(sum(${pointEntries.amount}), 0)` })
    .from(pointEntries)
    .where(eq(pointEntries.clerkUserId, userId))
  return Number(row?.total ?? 0)
}

function isoFromSqlite(value: string) {
  return new Date(value.includes("T") ? value : `${value.replace(" ", "T")}Z`).toISOString()
}

/**
 * Finds visible content and accounts that never went through the journal.
 * Daily limits are not applied to the past. Nothing is written without `apply`.
 */
export async function backfillPoints(
  options: { apply: boolean; accounts?: { id: string; createdAt: number }[] }
) {
  return db.transaction(async (transaction) => {
    const known = new Set(
      (await transaction.select({ reference: pointEntries.reference }).from(pointEntries)).map((row) => row.reference)
    )
    const accounts = new Map(
      (await transaction.select().from(memberAccounts)).map((row) => [row.clerkUserId, row.accountCreatedAt])
    )
    for (const account of options.accounts ?? []) accounts.set(account.id, new Date(account.createdAt).toISOString())

    const placeRows = await transaction.select().from(places)
    const owners = new Map(placeRows.map((place) => [place.id, place]))
    const reviewRows = await transaction.select().from(placeReviews).where(isNull(placeReviews.hiddenAt))
    const withPhotos = new Set(
      (await transaction.select({ id: placeReviewImages.reviewId }).from(placeReviewImages)).map((row) => row.id)
    )

    const candidates: Entry[] = [
      ...[...accounts].map(([id, createdAt]) => accountEntry(id, createdAt)),
      ...placeRows
        .filter((place) => !place.hiddenAt)
        .map((place) => placeEntry({
          id: place.id, userId: place.createdByClerkId, createdAt: isoFromSqlite(place.createdAt),
        })),
      ...reviewRows.flatMap((review) => {
        // Same rule as a live action, where photos never earn points on their own.
        if (known.has(`review:${review.id}`)) return []
        const own = owners.get(review.placeId)?.createdByClerkId === review.createdByClerkId
        return reviewEntries({
          id: review.id,
          userId: review.createdByClerkId,
          hasPhotos: withPhotos.has(review.id),
          createdAt: isoFromSqlite(review.createdAt),
        }, own ? "own_place" : null)
      }),
    ].filter((entry) => !known.has(entry.reference))

    const missing = candidates
      .filter((entry) => earnsPoints(entry.clerkUserId))
      .sort((left, right) => left.createdAt.localeCompare(right.createdAt))

    if (options.apply) {
      const firstSeenAt = new Date().toISOString()
      for (const [clerkUserId, accountCreatedAt] of accounts) {
        await transaction
          .insert(memberAccounts)
          .values({ clerkUserId, accountCreatedAt, firstSeenAt })
          .onConflictDoNothing()
      }
      for (const entry of missing) await insertEntries(transaction, [entry])
    }

    const byKind: Record<string, { entries: number; points: number }> = {}
    for (const entry of missing) {
      const line = (byKind[entry.kind] ??= { entries: 0, points: 0 })
      line.entries += 1
      line.points += entry.amount
    }
    return {
      applied: options.apply,
      members: new Set(missing.map((entry) => entry.clerkUserId)).size,
      points: missing.reduce((total, entry) => total + entry.amount, 0),
      byKind,
      excludedEntries: candidates.length - missing.length,
    }
  })
}
