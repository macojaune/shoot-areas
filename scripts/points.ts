import { parseArgs } from "node:util"

const usage = [
  "bun run points status",
  "bun run points backfill [--apply --target <base>]",
  "bun run points retry --target <base>",
]

/** Shown before any write, so a wrong .env cannot change another database unnoticed. */
function getTarget() {
  const url = process.env.DATABASE_URL
  if (!url) throw new Error("DATABASE_URL doit être configurée.")
  return url.startsWith("file:") ? url.slice("file:".length) : new URL(url).host
}

async function listClerkAccounts() {
  const { isClerkServerConfigured } = await import("../src/server/auth.server")
  if (!isClerkServerConfigured()) return undefined
  const { clerkClient } = await import("@clerk/tanstack-react-start/server")
  const accounts: { id: string; createdAt: number }[] = []
  while (true) {
    const page = await clerkClient().users.getUserList({
      limit: 500, offset: accounts.length, orderBy: "+created_at",
    })
    accounts.push(...page.data.map(({ id, createdAt }) => ({ id, createdAt })))
    if (page.data.length === 0 || accounts.length >= page.totalCount) return accounts
  }
}

async function main() {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: { apply: { type: "boolean" }, target: { type: "string" }, help: { type: "boolean", short: "h" } },
  })
  const [command] = positionals
  const writes = command === "retry" || (command === "backfill" && Boolean(values.apply))
  if (values.help) return { usage }
  if (positionals.length !== 1 || !["status", "backfill", "retry"].includes(command ?? "") ||
    (values.apply && command !== "backfill")) {
    throw new Error("Commande invalide. Consulte bun run points --help.")
  }

  const target = getTarget()
  if (writes && values.target !== target) {
    throw new Error(`Écriture refusée. La base visée est ${target} : confirme-la avec --target.`)
  }

  const { db } = await import("../src/server/db/client")
  try {
    const { getSyncStatus, retryMembers } = await import("../src/server/zikak/outbox")
    if (command === "status") return { target, ...await getSyncStatus(db) }
    if (command === "retry") return { target, retriedMembers: await retryMembers(db) }

    const { backfillPoints } = await import("../src/server/points.server")
    const accounts = await listClerkAccounts()
    return {
      target,
      clerkAccounts: accounts ? accounts.length : "non consultés, Clerk n’est pas configuré",
      ...await backfillPoints({ apply: Boolean(values.apply), accounts }),
    }
  } finally {
    db.$client.close()
  }
}

try {
  console.log(JSON.stringify(await main(), null, 2))
} catch (error) {
  console.log(JSON.stringify({ error: error instanceof Error ? error.message : "Erreur inattendue." }))
  process.exitCode = 1
}
