import { parseArgs } from "node:util"
import { moderationActionSchema, moderationListSchema } from "../src/server/admin-contract"

const usage = [
  "bun run admin list <places|reviews> [--before <id>]",
  "bun run admin <hide|restore> <places|reviews> <id> [--dry-run]",
]

function getApiUrl() {
  const configuredUrl = process.env.SHOOTAREAS_ADMIN_URL
  if (!configuredUrl) throw new Error("SHOOTAREAS_ADMIN_URL doit être configurée.")

  const url = URL.parse(configuredUrl)
  const isLoopback = url && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
  if (!url || url.username || url.password || (url.protocol !== "https:" && !(isLoopback && url.protocol === "http:"))) {
    throw new Error("SHOOTAREAS_ADMIN_URL doit utiliser HTTPS ou HTTP sur la boucle locale.")
  }
  return new URL("/api/admin", url)
}

async function main() {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      before: { type: "string" },
      "dry-run": { type: "boolean" },
      help: { type: "boolean", short: "h" },
    },
  })

  if (values.help) return { usage }
  const [command, resource, id] = positionals
  let list
  let action
  if (command === "list" && positionals.length === 2 && !values["dry-run"]) {
    const parsed = moderationListSchema.safeParse({
      resource,
      before: values.before === undefined ? undefined : Number(values.before),
    })
    if (parsed.success) list = parsed.data
  } else if (positionals.length === 3 && values.before === undefined) {
    const parsed = moderationActionSchema.safeParse({
      resource,
      id: Number(id),
      action: command,
      dryRun: values["dry-run"] ?? false,
    })
    if (parsed.success) action = parsed.data
  }
  if (!list && !action) throw new Error("Commande invalide. Consulte bun run admin --help.")

  const token = process.env.SHOOTAREAS_ADMIN_TOKEN
  if (!token) throw new Error("SHOOTAREAS_ADMIN_TOKEN doit être configuré.")

  const url = getApiUrl()
  if (list) {
    url.searchParams.set("resource", list.resource)
    if (list.before !== undefined) url.searchParams.set("before", String(list.before))
  }

  const response = await fetch(url, {
    method: action ? "POST" : "GET",
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/json",
      ...(action && { "Content-Type": "application/json" }),
    },
    body: action ? JSON.stringify(action) : undefined,
    redirect: "error",
    signal: AbortSignal.timeout(15_000),
  }).catch(() => { throw new Error("L’API de modération est injoignable.") })

  const result: unknown = await response.json().catch(() => null)
  if (!response.ok) {
    const error = result && typeof result === "object" && "error" in result && typeof result.error === "string"
      ? result.error
      : "L’API de modération a refusé la requête."
    throw new Error(`HTTP ${response.status} — ${error}`)
  }
  if (!result || typeof result !== "object") throw new Error("Réponse JSON invalide de l’API de modération.")
  return result
}

try {
  console.log(JSON.stringify(await main()))
} catch (error) {
  console.log(JSON.stringify({ error: error instanceof Error ? error.message : "Erreur inattendue." }))
  process.exitCode = 1
}
