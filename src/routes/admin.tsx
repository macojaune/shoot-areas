import { createFileRoute, Link, useRouter } from "@tanstack/react-router"
import { useServerFn } from "@tanstack/react-start"
import { useState } from "react"
import { Button } from "~/components/ui/button"
import { changeAdminVisibility, getAdminItems } from "~/server/admin"
import {
  moderationListSchema,
  type ModerationList as ModerationSearch,
  type ModerationResource,
} from "~/server/admin-contract"

export const Route = createFileRoute("/admin")({
  validateSearch: (search): ModerationSearch => {
    const resource = search.resource === "reviews" ? "reviews" : "places"
    const result = moderationListSchema.safeParse({ resource, before: search.before })
    return result.success ? result.data : { resource }
  },
  loaderDeps: ({ search }) => search,
  loader: ({ deps }) => getAdminItems({ data: deps }),
  gcTime: 0,
  headers: () => ({ "Cache-Control": "no-store" }),
  head: () => ({ meta: [{ title: "Modération — Shootareas" }, { name: "robots", content: "noindex" }] }),
  component: AdminPage,
})

function AdminPage() {
  const data = Route.useLoaderData()

  return (
    <main className="mx-auto max-w-5xl px-4 py-10 sm:px-6">
      <h1 className="font-display text-4xl font-semibold">Modération</h1>
      {data.access === "anonymous" && (
        <div className="mt-6 space-y-4">
          <p>Connecte-toi avec ton compte d’administration pour accéder à la modération.</p>
          <Button asChild>
            <Link to="/sign-in/$" params={{ _splat: "" }} search={{ redirect_url: "/admin" }}>Se connecter</Link>
          </Button>
        </div>
      )}
      {data.access === "forbidden" && (
        <p className="mt-6">Ton compte n’a pas accès à la modération.</p>
      )}
      {data.access === "allowed" && data.page && <ModerationList page={data.page} />}
    </main>
  )
}

type AdminPageData = NonNullable<Awaited<ReturnType<typeof getAdminItems>>["page"]>

function ModerationList({ page }: { page: AdminPageData }) {
  const router = useRouter()
  const { before } = Route.useSearch()
  const changeVisibility = useServerFn(changeAdminVisibility)
  const [pendingId, setPendingId] = useState<number | null>(null)
  const [feedback, setFeedback] = useState<{ message: string; error: boolean } | null>(null)

  async function changeItem(id: number, title: string, hidden: boolean, parentHidden: boolean) {
    setPendingId(id)
    setFeedback(null)
    try {
      const response = await changeVisibility({
        data: { id, resource: page.resource, action: hidden ? "restore" : "hide", dryRun: false },
      })
      if (response.error) {
        setFeedback({ message: response.error, error: true })
        return
      }

      await router.invalidate()
      let message = "Masquage enregistré."
      if (hidden) {
        message = parentHidden
          ? "Avis rétabli. Il reste invisible tant que le lieu est masqué."
          : "Visibilité rétablie."
      }
      setFeedback({ message: `${title} — ${message}`, error: false })
    } catch {
      setFeedback({ message: "Impossible de terminer l’opération. Réessaie.", error: true })
    } finally {
      setPendingId(null)
    }
  }

  const resources: { value: ModerationResource; label: string }[] = [
    { value: "places", label: "Lieux" },
    { value: "reviews", label: "Avis" },
  ]

  return (
    <div className="mt-6 space-y-5">
      <nav className="flex flex-wrap gap-2" aria-label="Contenu à modérer">
        {resources.map(({ value, label }) => (
          <Button key={value} variant={page.resource === value ? "primary" : "outline"} asChild>
            <Link to="/admin" search={{ resource: value }} preload={false}
              aria-current={page.resource === value ? "page" : undefined}>
              {label}
            </Link>
          </Button>
        ))}
      </nav>
      <div role="status">{feedback && !feedback.error && feedback.message}</div>
      {feedback?.error && <p role="alert">{feedback.message}</p>}
      {page.items.length === 0 && <p>{page.resource === "places" ? "Aucun lieu à afficher." : "Aucun avis à afficher."}</p>}
      {page.items.length > 0 && (
        <ul className="divide-y divide-line border border-line bg-surface">
          {page.items.map((item) => {
            const review = "placeTitle" in item ? item : null
            const title = "title" in item ? item.title : `Avis sur ${item.placeTitle}`
            return (
              <li key={item.id} className="flex flex-col items-start gap-3 p-4 sm:flex-row sm:justify-between sm:p-5">
                <div className="min-w-0 space-y-1">
                  <h2 className="break-words font-semibold">{title}</h2>
                  <p className="break-words text-sm">
                    {"city" in item ? `${item.city}, ${item.country}` : `${item.rating}/5`} · #{item.id}
                    {" · "}{item.hiddenAt ? "Masqué" : review?.placeHiddenAt ? "Lieu masqué" : "Publié"}
                  </p>
                  {review && <p className="whitespace-pre-wrap break-words">{review.content}</p>}
                </div>
                <Button type="button" variant="outline" aria-label={`${item.hiddenAt ? "Rétablir" : "Masquer"} ${title}, numéro ${item.id}`}
                  disabled={pendingId !== null}
                  onClick={() => void changeItem(item.id, title, Boolean(item.hiddenAt), Boolean(review?.placeHiddenAt))}>
                  {pendingId === item.id ? "En cours…" : item.hiddenAt ? "Rétablir" : "Masquer"}
                </Button>
              </li>
            )
          })}
        </ul>
      )}
      {(before || page.nextBefore) && (
        <nav className="flex flex-wrap gap-2" aria-label="Pagination">
          {before && (
            <Button asChild variant="outline">
              <Link to="/admin" search={{ resource: page.resource }} preload={false}>Première page</Link>
            </Button>
          )}
          {page.nextBefore && (
            <Button asChild variant="outline">
              <Link to="/admin" search={{ resource: page.resource, before: page.nextBefore }} preload={false}>Page suivante</Link>
            </Button>
          )}
        </nav>
      )}
    </div>
  )
}
