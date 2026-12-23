import { randomUUID } from "node:crypto"
import { and, asc, eq, inArray, isNull, ne, or, sql } from "drizzle-orm"
import type { db as Database } from "../db/client"
import { pointBatches, pointEntries, pointSettings, pointSyncMembers } from "../db/schema"
import { type ClerkIdentity, type FailureKind, type ZikakClient, ZikakError } from "./client"

const maxBatchEntries = 500
const leaseMs = 120_000
const maxDelayMs = 60 * 60_000

type Db = typeof Database
type Dependencies = {
  db: Db
  applicationId: string
  client: ZikakClient
  getUser: (userId: string) => Promise<ClerkIdentity>
  now?: () => number
}

const unsentEntry = sql`exists (
  select 1 from ${pointEntries} left join ${pointBatches} on ${pointBatches.id} = ${pointEntries.batchId}
  where ${pointEntries.clerkUserId} = ${pointSyncMembers.clerkUserId}
    and ${pointEntries.amount} <> 0 and ${pointBatches.sentAt} is null
)`

/**
 * A database belongs to one ZIKAK application for good. Sending the same
 * journal under another name would credit everything twice.
 */
export async function bindApplication(db: Db, applicationId: string) {
  await db.insert(pointSettings).values({ key: "zikak_application_id", value: applicationId }).onConflictDoNothing()
  const [bound] = await db.select().from(pointSettings).where(eq(pointSettings.key, "zikak_application_id"))
  if (bound?.value !== applicationId) {
    throw new Error("Cette base est déjà liée à une autre application ZIKAK.")
  }
}

/** Members who have entries waiting get a queue row. */
export async function enrollMembers(db: Db) {
  await db.run(sql`insert or ignore into ${pointSyncMembers} (clerk_user_id)
    select distinct ${pointEntries.clerkUserId} from ${pointEntries}
    where ${pointEntries.batchId} is null and ${pointEntries.amount} <> 0`)
}

async function claimMember(db: Db, now: number) {
  const next = db
    .select({ id: pointSyncMembers.clerkUserId })
    .from(pointSyncMembers)
    .where(and(
      ne(pointSyncMembers.status, "blocked"),
      sql`${pointSyncMembers.nextAttemptAt} <= ${now}`,
      sql`${pointSyncMembers.leaseUntil} <= ${now}`,
      unsentEntry,
    ))
    .orderBy(asc(pointSyncMembers.nextAttemptAt), asc(pointSyncMembers.clerkUserId))
    .limit(1)
  const [member] = await db
    .update(pointSyncMembers)
    .set({ claimId: randomUUID(), leaseUntil: now + leaseMs, attempts: sql`${pointSyncMembers.attempts} + 1` })
    .where(inArray(pointSyncMembers.clerkUserId, next))
    .returning()
  return member
}

/** Reuses the batch already frozen for this member, otherwise freezes a new one. */
async function getBatch(db: Db, applicationId: string, member: typeof pointSyncMembers.$inferSelect, now: number) {
  return db.transaction(async (transaction) => {
    const [owned] = await transaction
      .select({ id: pointSyncMembers.clerkUserId })
      .from(pointSyncMembers)
      .where(and(
        eq(pointSyncMembers.clerkUserId, member.clerkUserId),
        eq(pointSyncMembers.claimId, member.claimId!),
      ))
    if (!owned) return null

    const [frozen] = await transaction
      .select()
      .from(pointBatches)
      .where(and(eq(pointBatches.clerkUserId, member.clerkUserId), isNull(pointBatches.sentAt)))
    if (frozen) {
      const { entries } = JSON.parse(frozen.payload) as { entries: unknown[] }
      return { id: frozen.id, payload: frozen.payload, entries: entries.length }
    }

    const entries = await transaction
      .select()
      .from(pointEntries)
      .where(and(
        eq(pointEntries.clerkUserId, member.clerkUserId),
        isNull(pointEntries.batchId),
        ne(pointEntries.amount, 0),
      ))
      .orderBy(asc(pointEntries.id))
      .limit(maxBatchEntries)
    if (entries.length === 0) return null

    const id = randomUUID()
    const payload = JSON.stringify({
      batch_id: id,
      entries: entries.map((entry) => ({
        reference: entry.reference,
        subject_id: entry.clerkUserId,
        amount: entry.amount,
        reason: entry.kind,
        occurred_at: entry.createdAt,
      })),
    })
    await transaction.insert(pointBatches).values({
      id, applicationId, clerkUserId: member.clerkUserId, payload, createdAt: new Date(now).toISOString(),
    })
    await transaction
      .update(pointEntries)
      .set({ batchId: id })
      .where(inArray(pointEntries.id, entries.map((entry) => entry.id)))
    return { id, payload, entries: entries.length }
  })
}

export type SyncResult = "idle" | "sent" | FailureKind

/** Handles one member: identity first, then one immutable batch. */
export async function syncNextMember({ db, applicationId, client, getUser, now = Date.now }: Dependencies): Promise<SyncResult> {
  const member = await claimMember(db, now())
  if (!member) return "idle"

  const release = (values: Partial<typeof pointSyncMembers.$inferInsert>) => db
    .update(pointSyncMembers)
    .set({ claimId: null, leaseUntil: 0, ...values })
    .where(and(
      eq(pointSyncMembers.clerkUserId, member.clerkUserId),
      eq(pointSyncMembers.claimId, member.claimId!),
    ))

  try {
    if (!member.linkedAt) {
      if (!await client.resolveMember(await getUser(member.clerkUserId))) {
        throw new ZikakError("IDENTITY_PENDING", "identity")
      }
      await db.update(pointSyncMembers)
        .set({ linkedAt: new Date(now()).toISOString() })
        .where(eq(pointSyncMembers.clerkUserId, member.clerkUserId))
    }

    const batch = await getBatch(db, applicationId, member, now())
    if (batch) {
      const receipt = await client.sendBatch(batch)
      await db.update(pointBatches)
        .set({ receipt: JSON.stringify(receipt), sentAt: new Date(now()).toISOString() })
        .where(eq(pointBatches.id, batch.id))
    }
    await release({ status: "ready", attempts: 0, nextAttemptAt: 0, errorCode: null })
    return "sent"
  } catch (error) {
    const failure = error instanceof ZikakError ? error : new ZikakError("UNEXPECTED", "retry")
    const base = failure.kind === "identity" ? 60_000 : 5_000
    await release({
      status: failure.kind === "retry" ? "waiting" : failure.kind === "identity" ? "identity_pending" : "blocked",
      nextAttemptAt: now() + Math.min(maxDelayMs, base * 2 ** Math.min(member.attempts, 10)),
      errorCode: failure.code,
      ...(failure.kind === "identity" ? { linkedAt: null } : {}),
    })
    return failure.kind
  }
}

/** For a person who has fixed the recorded cause. Frozen batches keep their ID and content. */
export async function retryMembers(db: Db) {
  const rows = await db
    .update(pointSyncMembers)
    .set({ status: "ready", attempts: 0, nextAttemptAt: 0, errorCode: null })
    .where(ne(pointSyncMembers.status, "ready"))
    .returning({ id: pointSyncMembers.clerkUserId })
  return rows.length
}

/** Totals only: no member can be recognised from this. */
export async function getSyncStatus(db: Db) {
  const [journal] = await db
    .select({
      entries: sql<number>`count(*)`,
      points: sql<number>`coalesce(sum(${pointEntries.amount}), 0)`,
      waitingEntries: sql<number>`coalesce(sum(${pointEntries.amount} <> 0 and ${pointBatches.sentAt} is null), 0)`,
      sentPoints: sql<number>`coalesce(sum(case when ${pointBatches.sentAt} is not null then ${pointEntries.amount} else 0 end), 0)`,
    })
    .from(pointEntries)
    .leftJoin(pointBatches, eq(pointBatches.id, pointEntries.batchId))
  const members = await db
    .select({ status: pointSyncMembers.status, errorCode: pointSyncMembers.errorCode, members: sql<number>`count(*)` })
    .from(pointSyncMembers)
    .where(or(unsentEntry, ne(pointSyncMembers.status, "ready")))
    .groupBy(pointSyncMembers.status, pointSyncMembers.errorCode)
  return { journal, waitingMembers: members }
}
