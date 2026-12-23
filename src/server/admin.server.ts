import { createHash, timingSafeEqual } from "node:crypto"
import { desc, eq, lt } from "drizzle-orm"
import type { ModerationAction, ModerationList } from "./admin-contract"
import { getOptionalAuth } from "./auth.server"
import { db } from "./db/client"
import { placeReviews, places } from "./db/schema"
import { adjustPointsAfterModeration } from "./points.server"

const PAGE_SIZE = 30

export async function getAdminAccess() {
  const { isAuthenticated, userId } = await getOptionalAuth()
  if (!isAuthenticated || !userId) return "anonymous"

  const allowedIds = (process.env.ADMIN_CLERK_USER_IDS ?? "").split(",").map((id) => id.trim())
  return allowedIds.includes(userId) ? "allowed" : "forbidden"
}

export function isSameOriginAdminRequest(request: Request, origin: string) {
  const fetchSite = request.headers.get("sec-fetch-site")
  return (!fetchSite || fetchSite === "same-origin") && request.headers.get("origin") === origin
}

export function isAdminMachineAuthorized(authorization: string | null) {
  // Keep the bearer credential outside Clerk's token namespaces.
  const credential = authorization?.match(/^Bearer sarea_([a-z0-9][a-z0-9_-]{0,62})\.([A-Za-z0-9_-]{43})$/i)
  const registry = process.env.ADMIN_TOKEN_HASHES
  if (!credential || !registry) return false

  const [, machine, secret] = credential
  if (!machine || !secret) return false

  let hashes: unknown
  try {
    hashes = JSON.parse(registry)
  } catch {
    return false
  }
  if (!hashes || typeof hashes !== "object" || Array.isArray(hashes) || !Object.hasOwn(hashes, machine)) {
    return false
  }

  const expected = (hashes as Record<string, unknown>)[machine]
  if (typeof expected !== "string" || !/^[0-9a-f]{64}$/i.test(expected)) return false

  const actual = createHash("sha256").update(secret).digest()
  return timingSafeEqual(actual, Buffer.from(expected, "hex"))
}

function paginate<T extends { id: number }>(rows: T[]) {
  const items = rows.slice(0, PAGE_SIZE)
  return { items, nextBefore: rows.length > PAGE_SIZE ? items.at(-1)!.id : null }
}

export async function listModerationItems(input: ModerationList) {
  if (input.resource === "places") {
    const rows = await db.select({
      id: places.id,
      title: places.title,
      slug: places.slug,
      city: places.city,
      country: places.country,
      createdByClerkId: places.createdByClerkId,
      createdAt: places.createdAt,
      hiddenAt: places.hiddenAt,
    })
      .from(places)
      .where(input.before ? lt(places.id, input.before) : undefined)
      .orderBy(desc(places.id))
      .limit(PAGE_SIZE + 1)
    return { resource: "places" as const, ...paginate(rows) }
  }

  const rows = await db.select({
    id: placeReviews.id,
    content: placeReviews.content,
    rating: placeReviews.rating,
    createdByClerkId: placeReviews.createdByClerkId,
    createdAt: placeReviews.createdAt,
    hiddenAt: placeReviews.hiddenAt,
    placeId: places.id,
    placeTitle: places.title,
    placeSlug: places.slug,
    placeHiddenAt: places.hiddenAt,
  })
    .from(placeReviews)
    .innerJoin(places, eq(places.id, placeReviews.placeId))
    .where(input.before ? lt(placeReviews.id, input.before) : undefined)
    .orderBy(desc(placeReviews.id))
    .limit(PAGE_SIZE + 1)
  return { resource: "reviews" as const, ...paginate(rows) }
}

export async function moderateItem(input: ModerationAction) {
  const table = input.resource === "places" ? places : placeReviews
  const where = eq(table.id, input.id)
  const hidden = input.action === "hide"

  return db.transaction(async (transaction) => {
    const [current] = await transaction.select({ hiddenAt: table.hiddenAt }).from(table).where(where)
    if (!current) return null

    const wasHidden = current.hiddenAt !== null
    const wouldChange = wasHidden !== hidden
    if (wouldChange && !input.dryRun) {
      await transaction.update(table)
        .set({ hiddenAt: hidden ? new Date().toISOString() : null })
        .where(where)
      await adjustPointsAfterModeration(transaction, { resource: input.resource, id: input.id, hidden })
    }

    return {
      ...input,
      wasHidden,
      hidden: input.dryRun ? wasHidden : hidden,
      wouldChange,
      changed: wouldChange && !input.dryRun,
    }
  })
}

export async function listAdminUiItems(input: ModerationList) {
  const access = await getAdminAccess()
  if (access !== "allowed") return { access }

  return { access, page: await listModerationItems(input) }
}

export async function moderateAdminUiItem(input: ModerationAction, request: Request, origin: string) {
  if (!isSameOriginAdminRequest(request, origin) || await getAdminAccess() !== "allowed") {
    return { error: "Accès à la modération refusé." }
  }

  const result = await moderateItem(input)
  return result ? { result } : { error: "Élément introuvable." }
}
