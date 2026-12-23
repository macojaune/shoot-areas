import { z } from "zod"
import type { ZikakConfig } from "./config"

/**
 * retry: the channel or the network failed, nothing is wrong with the payload.
 * identity: ZIKAK does not know who this member is yet.
 * blocked: refused, a person has to look at it.
 */
export type FailureKind = "retry" | "identity" | "blocked"

export class ZikakError extends Error {
  constructor(readonly code: string, readonly kind: FailureKind) {
    super(code)
  }
}

export type ClerkIdentity = {
  id: string
  username: string | null
  emailAddresses: { emailAddress: string; verification: { status: string | null } | null }[]
}

const maxResponseBytes = 16_384

const resolutionSchema = z.object({
  application_id: z.string(),
  subject_id: z.string(),
  can_sync_points: z.boolean(),
})

const receiptSchema = z.object({
  batch_id: z.string(),
  application_id: z.string(),
  applied: z.literal(true),
  entries_count: z.number().int(),
  applied_at: z.string(),
})

async function readJson(response: Response): Promise<unknown> {
  const reader = response.body?.getReader()
  if (!reader) throw new Error("Missing body")
  const chunks: Uint8Array[] = []
  let size = 0
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > maxResponseBytes) {
      await reader.cancel()
      throw new Error("Oversized body")
    }
    chunks.push(value)
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"))
}

export function createZikakClient(config: ZikakConfig, fetcher: typeof fetch = fetch) {
  async function post<T>(path: string, body: string, schema: z.ZodType<T>): Promise<T> {
    let response: Response
    try {
      response = await fetcher(`${config.origin}/api/integrations/v1/${path}`, {
        method: "POST",
        redirect: "error",
        signal: AbortSignal.timeout(10_000),
        headers: { Authorization: `Bearer ${config.token}`, "Content-Type": "application/json" },
        body,
      })
    } catch {
      throw new ZikakError("NETWORK", "retry")
    }

    if (!response.ok) {
      const body = await readJson(response).catch(() => null)
      if (response.status === 409 && body && typeof body === "object" && "error" in body &&
        body.error === "identity_unresolved") {
        throw new ZikakError("IDENTITY_UNRESOLVED", "identity")
      }
      // Credentials, address and availability problems concern the channel, not this member.
      const channel = response.status >= 500 || [401, 403, 404, 408, 429].includes(response.status)
      throw new ZikakError(`HTTP_${response.status}`, channel ? "retry" : "blocked")
    }

    // An unreadable answer leaves the outcome unknown: the same request goes again.
    const parsed = schema.safeParse(await readJson(response).catch(() => null))
    if (!parsed.success) throw new ZikakError("INVALID_RESPONSE", "retry")
    return parsed.data
  }

  return {
    /** Only a server-side Clerk response may feed this, never a browser value. */
    async resolveMember(user: ClerkIdentity) {
      const result = await post("subjects/resolve", JSON.stringify({
        subject_id: user.id,
        ...(user.username ? { username: user.username, display_name: user.username.slice(0, 80) } : {}),
        emails: user.emailAddresses.slice(0, 10).map((email) => ({
          address: email.emailAddress,
          verified: email.verification?.status === "verified",
          verification_source: "clerk",
        })),
        identities: [],
      }), resolutionSchema)
      if (result.application_id !== config.applicationId || result.subject_id !== user.id) {
        throw new ZikakError("INVALID_RESPONSE", "retry")
      }
      return result.can_sync_points
    },

    async sendBatch(batch: { id: string; payload: string; entries: number }) {
      const receipt = await post("point-batches", batch.payload, receiptSchema)
      if (receipt.application_id !== config.applicationId || receipt.batch_id !== batch.id ||
        receipt.entries_count !== batch.entries) {
        throw new ZikakError("INVALID_RESPONSE", "retry")
      }
      return receipt
    },
  }
}

export type ZikakClient = ReturnType<typeof createZikakClient>
