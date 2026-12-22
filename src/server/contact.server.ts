import { isIP } from "node:net"
import { z } from "zod"
import { contactSchema, contactTopics } from "~/lib/contact"

const emailSchema = z.string().trim().max(254).pipe(z.email())
const maxBodyBytes = 32 * 1024
const limitWindowMs = 15 * 60_000
const globalLimit = 60
const clientLimit = 5

export function getContactConfig(env: NodeJS.ProcessEnv) {
  if (env.CONTACT_EMAIL_ENABLED !== "true") return null

  const apiKey = env.BREVO_API_KEY?.trim()
  const from = emailSchema.safeParse(env.CONTACT_FROM_EMAIL)
  const to = emailSchema.safeParse(env.CONTACT_TO_EMAIL)
  if (!apiKey || !from.success || !to.success) return null

  return { apiKey, from: from.data, to: to.data }
}

export function createContactRateLimit() {
  let expiresAt = 0
  let total = 0
  const clients = new Map<string, number>()

  return (key: string, now = Date.now()) => {
    if (now >= expiresAt) {
      expiresAt = now + limitWindowMs
      total = 0
      clients.clear()
    }

    const count = clients.get(key) ?? 0
    if (total >= globalLimit || count >= clientLimit) {
      return Math.ceil((expiresAt - now) / 1000)
    }

    total += 1
    clients.set(key, count + 1)
    return 0
  }
}

const rateLimit = createContactRateLimit()

function isSameOrigin(request: Request) {
  const fetchSite = request.headers.get("sec-fetch-site")
  if (fetchSite !== null) return fetchSite === "same-origin"
  return request.headers.get("origin") === new URL(request.url).origin
}

async function readContactBody(request: Request): Promise<unknown> {
  if (Number(request.headers.get("content-length")) > maxBodyBytes || !request.body) {
    throw new Error("Invalid body size")
  }

  const reader = request.body.getReader()
  const decoder = new TextDecoder("utf-8", { fatal: true })
  let size = 0
  let body = ""
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > maxBodyBytes) {
        await reader.cancel()
        throw new Error("Invalid body size")
      }
      body += decoder.decode(value, { stream: true })
    }
    return JSON.parse(body + decoder.decode())
  } finally {
    reader.releaseLock()
  }
}

function escapeHtml(text: string) {
  return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
}

function response(status: number, code: string, headers?: Record<string, string>) {
  return Response.json({ code }, { status, headers: { "Cache-Control": "no-store", ...headers } })
}

export async function handleContactRequest(
  request: Request,
  options: {
    env?: NodeJS.ProcessEnv
    fetch?: (url: string, init: RequestInit) => Promise<Response>
    limit?: ReturnType<typeof createContactRateLimit>
  } = {}
) {
  if (!isSameOrigin(request)) return response(403, "invalid")
  const mediaType = request.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase()
  if (mediaType !== "application/json") return response(415, "invalid")

  const env = options.env ?? process.env
  const config = getContactConfig(env)
  if (!config) return response(503, "unavailable")

  let input: unknown
  try {
    input = await readContactBody(request)
  } catch {
    return response(400, "invalid")
  }

  const result = contactSchema.safeParse(input)
  if (!result.success || result.data.website) return response(400, "invalid")
  const { topic, email, message, spot } = result.data

  const ipHeader = env.CONTACT_CLIENT_IP_HEADER?.trim().toLowerCase()
  const ip = ipHeader && /^[a-z0-9-]+$/.test(ipHeader) ? request.headers.get(ipHeader)?.trim() : undefined
  const key = ip && isIP(ip) ? `ip:${ip}` : `email:${email.toLowerCase()}`
  const retryAfter = (options.limit ?? rateLimit)(key)
  if (retryAfter) return response(429, "limited", { "Retry-After": String(retryAfter) })

  const textContent = [
    `Motif : ${contactTopics[topic]}`,
    `E-mail de réponse : ${email}`,
    ...(topic === "report" ? [`Contenu signalé : ${spot}`] : []),
    "",
    message,
  ].join("\n")

  try {
    const result = await (options.fetch ?? fetch)("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(8_000),
      headers: { "api-key": config.apiKey, "Content-Type": "application/json" },
      body: JSON.stringify({
        sender: { email: config.from, name: "Shootareas" },
        to: [{ email: config.to }],
        replyTo: { email },
        subject: `[Shootareas] ${contactTopics[topic]}`,
        textContent,
        htmlContent: `<p>${escapeHtml(textContent).replaceAll("\n", "<br>")}</p>`,
      }),
    })
    if (result.status === 201) return response(200, "sent")
    console.warn("Shootareas contact: Brevo rejected the request", result.status)
  } catch {
    console.warn("Shootareas contact: Brevo request failed")
  }
  return response(503, "unavailable")
}
