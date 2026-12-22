import { describe, expect, mock, test } from "bun:test"
import { createContactRateLimit, handleContactRequest } from "../../src/server/contact.server"

const origin = "https://shootareas.example"
const config = {
  CONTACT_EMAIL_ENABLED: "true",
  BREVO_API_KEY: "mock-key",
  CONTACT_FROM_EMAIL: "sender@example.com",
  CONTACT_TO_EMAIL: "owner@example.com",
}
const message = {
  topic: "general",
  email: " visitor@example.com ",
  message: " Un exemple de message envoyé à Shootareas. ",
  spot: "",
}

function request(data: unknown = message, headers: Record<string, string> = {}) {
  return new Request(`${origin}/contact`, {
    method: "POST",
    body: JSON.stringify(data),
    headers: { origin, "content-type": "application/json", ...headers },
  })
}

describe("contact public", () => {
  test("envoie un signalement vers le destinataire configuré et échappe le contenu HTML", async () => {
    const fetch = mock(async (_url: string, _init: RequestInit) => new Response(null, { status: 201 }))
    const response = await handleContactRequest(request({
      ...message,
      topic: "report",
      spot: "/lieux/test",
      message: " Une mention <b>à vérifier</b> & corriger. ",
      to: "other@example.com",
    }), { env: config, fetch, limit: createContactRateLimit() })

    expect(await response.json()).toEqual({ code: "sent" })
    expect(fetch).toHaveBeenCalledTimes(1)
    const [url, init] = fetch.mock.calls[0]!
    expect(url).toBe("https://api.brevo.com/v3/smtp/email")
    expect(new Headers(init.headers).get("api-key")).toBe("mock-key")
    expect(JSON.parse(String(init.body))).toMatchObject({
      sender: { email: "sender@example.com", name: "Shootareas" },
      to: [{ email: "owner@example.com" }],
      replyTo: { email: "visitor@example.com" },
      subject: "[Shootareas] Signaler un contenu",
      textContent: expect.stringContaining("/lieux/test"),
      htmlContent: expect.stringContaining("&lt;b&gt;à vérifier&lt;/b&gt; &amp; corriger."),
    })
  })

  test("refuse les formulaires incomplets, trop longs, hors origine ou marqués par le piège", async () => {
    const fetch = mock(async () => new Response(null, { status: 201 }))
    const options = { env: config, fetch }
    const requests = [
      request({ ...message, email: "no-address" }),
      request({ ...message, message: "  trop peu  " }),
      request({ ...message, topic: "report", spot: "  " }),
      request({ ...message, topic: "unknown" }),
      request({ ...message, website: "non-vide" }),
      request({ ...message, message: "a".repeat(3001) }),
      request({ ...message, extra: "a".repeat(32 * 1024) }),
      request(message, { origin: "https://different.example" }),
      request(message, { "sec-fetch-site": "same-site" }),
      request(message, { "content-type": "text/plain" }),
    ]
    for (const [index, input] of requests.entries()) {
      expect((await handleContactRequest(input, options)).status).toBe(
        index < 7 ? 400 : index < 9 ? 403 : 415
      )
    }
    expect(fetch).not.toHaveBeenCalled()
  })

  test("limite les envois par IP via la passerelle déclarée et réinitialise la fenêtre", async () => {
    const fetch = mock(async () => new Response(null, { status: 201 }))
    let time = 0
    const limit = createContactRateLimit()
    const options = {
      env: { ...config, CONTACT_CLIENT_IP_HEADER: "x-contact-ip" },
      fetch,
      limit: (key: string) => limit(key, time),
    }
    const submit = (index: number) => handleContactRequest(request({
      ...message, email: `visitor-${index}@example.com`,
    }, { "x-contact-ip": "203.0.113.8" }), options)
    for (let index = 0; index < 5; index++) expect((await submit(index)).status).toBe(200)
    const blocked = await submit(6)
    expect(blocked.status).toBe(429)
    expect(blocked.headers.get("retry-after")).toBe("900")
    expect(fetch).toHaveBeenCalledTimes(5)
    time += 15 * 60_000
    expect((await submit(7)).status).toBe(200)
  })

  test("applique un plafond commun et renvoie l’indisponibilité sans appel si désactivé", async () => {
    const limit = createContactRateLimit()
    for (let index = 0; index < 60; index++) expect(limit(`client-${index}`, 0)).toBe(0)
    expect(limit("autre-client", 0)).toBe(900)

    const fetch = mock(async () => new Response(null, { status: 201 }))
    for (const env of [{}, { ...config, CONTACT_TO_EMAIL: "incorrect" }]) {
      const response = await handleContactRequest(request(), { env, fetch })
      expect(response.status).toBe(503)
      expect(await response.json()).toEqual({ code: "unavailable" })
    }
    expect(fetch).not.toHaveBeenCalled()
  })

  test("renvoie l’indisponibilité sans relance automatique si Brevo refuse", async () => {
    const fetch = mock(async () => new Response("mock provider error", { status: 429 }))
    const result = await handleContactRequest(request(), {
      env: config, fetch, limit: createContactRateLimit(),
    })
    expect(result.status).toBe(503)
    expect(await result.json()).toEqual({ code: "unavailable" })
    expect(fetch).toHaveBeenCalledTimes(1)
  })
})
