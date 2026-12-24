import { createFileRoute, Link, notFound, useRouter } from "@tanstack/react-router"
import {
  ArrowLeft,
  Building2,
  MapPinned,
  MapPin,
  Navigation,
  Tag,
} from "lucide-react"
import { usePostHog } from "@posthog/react"
import * as React from "react"
import { Badge } from "~/components/ui/badge"
import { Button } from "~/components/ui/button"
import { Card } from "~/components/ui/card"
import { FavoriteButton } from "~/components/favorite-button"
import { SpotGallery } from "~/components/spot-gallery"
import {
  ContributorIdentity,
  RatingSummary,
  SpotReviews,
} from "~/components/spot-reviews"
import { formatPoints } from "~/lib/points"
import { shareHead } from "~/lib/share"
import { navigationUrl } from "~/lib/utils"
import { getPlaceBySlug } from "~/server/places"

export const Route = createFileRoute("/lieux/$slug")({
  head: ({ loaderData }) => loaderData ? shareHead(loaderData.place) : {},
  loader: async ({ params }) => {
    const place = await getPlaceBySlug({ data: { slug: params.slug } })
    if (!place) throw notFound()
    return { place }
  },
  notFoundComponent: () => (
    <main className="mx-auto max-w-3xl px-5 py-16 text-center">
      <h1 className="display-title text-5xl">Spot introuvable</h1>
      <p className="mt-3 text-muted">Ce spot n'existe pas ou n'est plus publié.</p>
      <Button asChild className="mt-8">
        <Link to="/">Retour à l'accueil</Link>
      </Button>
    </main>
  ),
  component: PlacePage,
})

function PlacePointsNotice() {
  const router = useRouter()
  const [amount, setAmount] = React.useState(0)
  React.useEffect(() => {
    const { pointsEarned, ...state } = router.history.location.state
    if (!pointsEarned) return
    setAmount(pointsEarned)
    // Keep the router's entry and scroll position, but consume the notice once.
    window.history.replaceState(state, "")
  }, [router])

  return amount > 0 ? (
    <p role="status" className="mt-3 text-sm font-semibold text-lagoon-dark">
      Ton spot est publié. +{formatPoints(amount)}.
    </p>
  ) : null
}

function PlacePage() {
  const { place } = Route.useLoaderData()
  const posthog = usePostHog()

  // Capture spot_viewed once when the component mounts (top of the funnel)
  React.useEffect(() => {
    posthog.capture('spot_viewed', {
      spot_slug: place.slug,
      spot_country: place.country,
      spot_city: place.city,
      category_count: place.categories.length,
      has_location: place.latitude !== null && place.longitude !== null,
      review_count: place.reviewCount,
    })
    // We intentionally run this only once on mount — a pageview-style event
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const navUrl = navigationUrl(place.latitude, place.longitude)

  return (
    <main className="mx-auto max-w-7xl px-5 pt-4 pb-12 lg:pt-6">
      <Button asChild variant="ghost">
        <Link to="/">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Retour
        </Link>
      </Button>

      <PlacePointsNotice key={place.id} />

      <header className="mt-3 grid gap-4 lg:grid-cols-[minmax(0,1fr)_auto] lg:gap-x-8">
        <div className="min-w-0 space-y-3">
          <h1 className="display-title wrap-break-word text-[clamp(2.4rem,5vw,4rem)]">
            {place.title}
          </h1>
          <p className="flex items-start gap-2 text-lg font-semibold text-muted">
            <MapPin className="mt-1 size-5 shrink-0" aria-hidden="true" />
            {[place.address, place.city, place.country].filter(Boolean).join(", ")}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-x-6 gap-y-3 lg:col-span-2">
          <div className="flex flex-wrap items-center gap-2" aria-label="Localisation">
            <span className="mr-1 inline-flex items-center gap-1.5 text-sm font-bold text-muted">
              <MapPinned className="size-4" aria-hidden="true" />
              Région
            </span>
            <Badge asChild className="hover:bg-paper">
              <Link to="/spots" search={{ country: place.country }}>
                <MapPinned className="size-3.5" aria-hidden="true" />
                {place.country}
              </Link>
            </Badge>
            <Badge asChild className="hover:bg-paper">
              <Link to="/spots" search={{ country: place.country, city: place.city }}>
                <Building2 className="size-3.5" aria-hidden="true" />
                {place.city}
              </Link>
            </Badge>
          </div>
          {place.categories.length > 0 ? (
            <div className="flex flex-wrap items-center gap-2" aria-label="Catégories">
              <span className="mr-1 inline-flex items-center gap-1.5 text-sm font-bold text-muted">
                <Tag className="size-4" aria-hidden="true" />
                Catégories
              </span>
              {place.categories.map((category) => (
                <Badge
                  key={category.slug}
                  asChild
                  className="bg-lagoon/15 hover:bg-lagoon/30"
                >
                  <Link to="/spots" search={{ category: category.slug }}>
                    {category.title}
                  </Link>
                </Badge>
              ))}
            </div>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-3 empty:hidden lg:col-start-2 lg:row-start-1 lg:max-w-72 lg:justify-end lg:self-center">
          <FavoriteButton
            placeId={place.id}
            initialValue={place.isFavoritedByViewer}
          />
          {navUrl ? (
            <Button asChild variant="secondary">
              <a
                href={navUrl}
                target="_blank"
                rel="noreferrer"
                onClick={() =>
                  posthog.capture('spot_navigation_clicked', {
                    spot_slug: place.slug,
                    spot_country: place.country,
                    spot_city: place.city,
                  })
                }
              >
                <Navigation className="h-5 w-5" aria-hidden="true" />
                Y aller
              </a>
            </Button>
          ) : null}

          {place.reviewCount > 0 ? (
            <RatingSummary averageRating={place.averageRating} reviewCount={place.reviewCount} />
          ) : null}
        </div>
      </header>

      <div className="mt-7 grid items-start gap-8 lg:grid-cols-[minmax(0,1.9fr)_minmax(21rem,1fr)] lg:gap-10">
        <section aria-label="Informations du spot" className="grid min-w-0 gap-6 wrap-anywhere">
          <Card className="grid gap-4 p-5 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="section-title text-2xl">L’avis de l’éclaireur·euse</h2>
              <ContributorIdentity contributor={place.creator} label="Éclaireur·euse" />
            </div>
            <p className="max-w-prose whitespace-pre-wrap text-lg leading-8">
              {place.description}
            </p>
          </Card>

          <Card className="grid gap-5 p-5 sm:p-6">
            <dl className="flex flex-wrap justify-between gap-x-5 gap-y-3 border-b border-line pb-5 sm:justify-start sm:gap-x-12">
              <Metric title="Accessibilité" value={`${place.accessibilityLevel}/5`} />
              <Metric title="Affluence" value={`${place.crowdLevel}/5`} />
              <Metric title="Type" value={place.isPublicPlace ? "Public" : "À vérifier"} />
            </dl>
            <InfoBlock title="Accès et terrain" content={place.accessNotes} />
            <div className="grid gap-5 sm:grid-cols-2">
              <InfoBlock title="Lumière" content={place.bestLight} />
              <InfoBlock title="Meilleure période" content={place.bestPeriod} />
            </div>
          </Card>
        </section>

        <aside aria-label="Photos et sources du spot" className="min-w-0">
          <SpotGallery key={place.id} images={place.images} title={place.title} />
        </aside>
      </div>

      <div className="mt-10 max-w-5xl">
        <SpotReviews
          placeId={place.id}
          reviews={place.reviews}
          averageRating={place.averageRating}
          reviewCount={place.reviewCount}
        />
      </div>
    </main>
  )
}

function Metric({ title, value }: { title: string; value: string }) {
  return (
    <div>
      <dt className="text-sm font-semibold text-muted">{title}</dt>
      <dd className="section-title mt-1 text-2xl">{value}</dd>
    </div>
  )
}

function InfoBlock({
  title,
  content,
}: {
  title: string
  content: string | null
}) {
  return (
    <div>
      <h2 className="section-title text-xl">{title}</h2>
      <p className="mt-2 whitespace-pre-wrap leading-7 text-muted">
        {content || "Non précisé pour le moment."}
      </p>
    </div>
  )
}
