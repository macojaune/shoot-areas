import { z } from "zod"

export type ZikakConfig = { origin: string; applicationId: string; token: string }

const schema = z.object({
  ZIKAK_API_ORIGIN: z.url(),
  ZIKAK_APPLICATION_ID: z.enum(["shootareas-local", "shootareas-dev", "shootareas-prod"]),
  ZIKAK_INTEGRATION_TOKEN: z.string().regex(/^[A-Za-z0-9_-]{32,128}$/),
})

/**
 * null means switched off. Errors name the faulty setting, never its value.
 * The application must match the Clerk instance: member IDs differ between them.
 */
export function getZikakConfig(env: NodeJS.ProcessEnv): ZikakConfig | null {
  if (env.ZIKAK_SYNC_ENABLED !== "true") return null

  const parsed = schema.safeParse(env)
  if (!parsed.success) {
    throw new Error(`Configuration ZIKAK invalide : ${parsed.error.issues.map((issue) => issue.path.join(".")).join(", ")}.`)
  }
  const applicationId = parsed.data.ZIKAK_APPLICATION_ID
  const url = new URL(parsed.data.ZIKAK_API_ORIGIN)
  const localServer = applicationId === "shootareas-local" && url.protocol === "http:" &&
    ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
  if ((url.protocol !== "https:" && !localServer) || url.username || url.password ||
    url.pathname !== "/" || url.search || url.hash) {
    throw new Error("Configuration ZIKAK invalide : ZIKAK_API_ORIGIN doit être une origine HTTPS.")
  }
  const liveClerk = env.CLERK_SECRET_KEY?.startsWith("sk_live_") ?? false
  if (liveClerk !== (applicationId === "shootareas-prod")) {
    throw new Error("Configuration ZIKAK invalide : ZIKAK_APPLICATION_ID ne correspond pas à l’instance Clerk.")
  }
  return { origin: url.origin, applicationId, token: parsed.data.ZIKAK_INTEGRATION_TOKEN }
}
