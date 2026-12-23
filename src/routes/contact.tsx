import { createFileRoute, Link } from "@tanstack/react-router"
import { useEffect, useRef, useState, type FormEvent } from "react"
import { Button } from "~/components/ui/button"
import { Input } from "~/components/ui/input"
import { Label } from "~/components/ui/label"
import { Textarea } from "~/components/ui/textarea"
import { contactFallbackUrl, contactTopics } from "~/lib/contact"
import { isContactAvailable } from "~/server/contact"

export const Route = createFileRoute("/contact")({
  head: () => ({
    meta: [
      { title: "Contact et signalements | Shootareas" },
      { name: "description", content: "Contacter Shootareas pour une question ou signaler un contenu." },
    ],
  }),
  validateSearch: (search: Record<string, unknown>): { motif?: "report" | "privacy" } => ({
    motif: search.motif === "report" || search.motif === "privacy" ? search.motif : undefined,
  }),
  loader: () => isContactAvailable(),
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { handleContactRequest } = await import("~/server/contact.server")
        return handleContactRequest(request)
      },
    },
  },
  component: ContactPage,
})

function ContactPage() {
  const available = Route.useLoaderData()
  const { motif } = Route.useSearch()
  return (
    <main className="mx-auto max-w-3xl px-5 py-12 md:py-16">
      <h1 className="display-title text-5xl md:text-6xl">Contacter Shootareas</h1>
      <p className="mt-5 max-w-xl text-lg leading-8 text-muted">
        Posez une question, signalez un contenu ou faites une demande liée à vos données.
      </p>
      {available ? <ContactForm key={motif} initialTopic={motif ?? "general"} /> : (
        <p className="mt-8 border border-line bg-surface p-5">
          Le formulaire est momentanément indisponible.
        </p>
      )}
      <p className="mt-6 text-sm leading-6 text-muted">
        Si le formulaire est indisponible, vous pouvez{" "}
        <a
          href={contactFallbackUrl}
          className="font-semibold text-ink underline decoration-clay underline-offset-4"
        >
          écrire à macojaune sur Telegram
        </a>
        . Précisez que votre message concerne Shootareas.
      </p>
    </main>
  )
}

type ContactStatus = "idle" | "sending" | "sent" | "invalid" | "limited" | "unavailable"

function ContactForm({ initialTopic }: { initialTopic: keyof typeof contactTopics }) {
  const [topic, setTopic] = useState(initialTopic)
  const [status, setStatus] = useState<ContactStatus>("idle")
  const [ready, setReady] = useState(false)
  const submitting = useRef(false)
  const statusRef = useRef<HTMLParagraphElement>(null)

  useEffect(() => setReady(true), [])
  useEffect(() => {
    if (status !== "idle" && status !== "sending") statusRef.current?.focus()
  }, [status])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (submitting.current) return

    const form = event.currentTarget
    const fields = Object.fromEntries(new FormData(form))
    submitting.current = true
    setStatus("sending")

    try {
      const response = await fetch(form.action, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ spot: "", ...fields }),
      })
      if (response.ok && (await response.json()).code === "sent") {
        form.reset()
        setTopic(initialTopic)
        setStatus("sent")
      } else if (response.status === 429) {
        setStatus("limited")
      } else {
        setStatus(response.status === 400 ? "invalid" : "unavailable")
      }
    } catch {
      setStatus("unavailable")
    } finally {
      submitting.current = false
    }
  }

  const messages = {
    idle: "",
    sending: "Envoi en cours…",
    sent: "Votre message a été transmis.",
    invalid: "Vérifiez votre adresse e-mail, votre message et, pour un signalement, la référence du contenu.",
    limited: "Trop de tentatives. Réessayez dans quelques minutes ou utilisez le contact de secours.",
    unavailable: "L’envoi est momentanément indisponible. Réessayez plus tard ou utilisez le contact de secours.",
  }

  return (
    <form method="post" action="/contact" onSubmit={submit} className="ph-no-capture ph-mask mt-8 border border-line bg-surface p-5 sm:p-8">
      <fieldset disabled={status === "sending"} className="grid gap-5">
        <div className="grid gap-2">
          <Label htmlFor="contact-topic">Motif</Label>
          <select
            id="contact-topic"
            name="topic"
            value={topic}
            onChange={(event) => {
              const nextTopic = event.currentTarget.value
              if (nextTopic === "general" || nextTopic === "report" || nextTopic === "privacy") setTopic(nextTopic)
            }}
            className="h-12 w-full border border-line bg-surface px-3 text-base outline-none focus:ring-2 focus:ring-sun"
          >
            {Object.entries(contactTopics).map(([value, label]) => (
              <option key={value} value={value}>{label}</option>
            ))}
          </select>
        </div>
        {topic === "report" && (
          <div className="grid gap-2">
            <Label htmlFor="contact-spot">Lien ou nom du contenu signalé</Label>
            <Input id="contact-spot" name="spot" maxLength={500} required />
          </div>
        )}
        <div className="grid gap-2">
          <Label htmlFor="contact-email">Votre adresse e-mail</Label>
          <Input id="contact-email" name="email" type="email" autoComplete="email" maxLength={254} required />
        </div>
        <div className="grid gap-2">
          <Label htmlFor="contact-message">Votre message</Label>
          <Textarea id="contact-message" name="message" minLength={10} maxLength={3000} required />
        </div>
        <div hidden>
          <label htmlFor="contact-website">Site web</label>
          <input id="contact-website" name="website" tabIndex={-1} autoComplete="off" />
        </div>
        <p className="text-sm leading-6 text-muted">
          Votre adresse sert à répondre à votre demande. Consultez les{" "}
          <Link to="/mentions-legales" className="font-semibold text-ink underline underline-offset-4">
            mentions légales
          </Link>
          .
        </p>
        <Button type="submit" disabled={!ready || status === "sending"} className="w-full sm:w-fit">
          {status === "sending" ? "Envoi en cours…" : "Envoyer le message"}
        </Button>
      </fieldset>
      <noscript>
        <p className="mt-4">Activez JavaScript pour envoyer le formulaire ou utilisez le contact de secours ci-dessous.</p>
      </noscript>
      <p ref={statusRef} role="status" tabIndex={-1} className={status === "idle" ? "sr-only" : "mt-4 text-sm"}>
        {messages[status]}
      </p>
    </form>
  )
}
