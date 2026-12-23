import { clerkClient } from "@clerk/tanstack-react-start/server"
import type { db as Database } from "../db/client"
import { createZikakClient, ZikakError } from "./client"
import type { ZikakConfig } from "./config"
import { bindApplication, enrollMembers, syncNextMember } from "./outbox"

const intervalMs = 30_000
const maxMembersPerPass = 20

async function getUser(userId: string) {
  try {
    return await clerkClient().users.getUser(userId)
  } catch (error) {
    const missing = error && typeof error === "object" && "status" in error && error.status === 404
    throw missing ? new ZikakError("CLERK_ACCOUNT_MISSING", "blocked") : new ZikakError("CLERK_UNAVAILABLE", "retry")
  }
}

/** One pass over the queue. It stops on the first channel failure instead of hammering ZIKAK. */
export async function runSyncPass(db: typeof Database, config: ZikakConfig, dependencies: {
  getUser?: typeof getUser
  fetch?: typeof fetch
  now?: () => number
} = {}) {
  await bindApplication(db, config.applicationId)
  await enrollMembers(db)
  const client = createZikakClient(config, dependencies.fetch)
  for (let index = 0; index < maxMembersPerPass; index += 1) {
    const result = await syncNextMember({
      db, client, applicationId: config.applicationId,
      getUser: dependencies.getUser ?? getUser, now: dependencies.now,
    })
    if (result === "idle" || result === "retry") return
  }
}

/** Rows survive restarts and leases keep several instances apart. */
export function startSyncWorker(db: typeof Database, config: ZikakConfig) {
  let running = false
  async function tick() {
    if (running) return
    running = true
    try {
      await runSyncPass(db, config)
    } catch {
      // Details could hold member data. `bun run points status` shows the recorded codes.
      console.warn("ZIKAK : envoi des points interrompu, nouvelle tentative dans 30 secondes.")
    } finally {
      running = false
    }
  }
  const timer = setInterval(tick, intervalMs)
  timer.unref()
  void tick()
  return () => clearInterval(timer)
}
