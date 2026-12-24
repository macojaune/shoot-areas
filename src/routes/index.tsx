import { createFileRoute, Link } from "@tanstack/react-router"
import { ArrowRight, Tag } from "lucide-react"
import { Badge } from "~/components/ui/badge"
import { Button } from "~/components/ui/button"
import { PlaceCard } from "~/components/place-card"
import { PlaceMap } from "~/components/place-map"
import { FeaturedSpot } from "~/components/featured-spot"
import { selectHomePlaces } from "~/lib/home-places"
import { shareHead } from "~/lib/share"
import {
  listCategories,
  listPlaces,
} from "~/server/places"

export const Route = createFileRoute("/")({
  head: () => shareHead("home"),
  loader: async () => {
    const [allPlaces, categories] = await Promise.all([
      listPlaces({ data: {} }),
      listCategories(),
    ])
    return { allPlaces, categories }
  },
  component: HomePage,
})

function HomePage() {
  const { allPlaces, categories } = Route.useLoaderData()
  const { featuredPlace, otherRecentPlaces, morePlaces } = selectHomePlaces(allPlaces)

  return (
    <main>
      <section className="border-b border-line bg-sun">
        <div className="mx-auto grid max-w-7xl items-center gap-8 px-5 py-8 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] lg:gap-12 lg:py-12">
          <div className="flex flex-col justify-center gap-6">
            <div className="space-y-4">
              <h1 className="display-title max-w-3xl text-[clamp(2.6rem,7vw,4.5rem)]">
                Trouve le spot de ton prochain shoot
              </h1>
              <p className="max-w-xl text-lg font-medium leading-7">
                Repère des lieux pour tes photos, vidéos et tournages. Vérifie
                l’accès, la lumière et les conditions sur place avant de partir.
              </p>
            </div>
            <Button asChild size="lg" className="self-start">
              <Link to="/spots">
                Explorer les spots
                <ArrowRight className="button-arrow size-5" aria-hidden="true" />
              </Link>
            </Button>
          </div>

          {featuredPlace ? (
            <FeaturedSpot key={featuredPlace.id} place={featuredPlace} />
          ) : (
            <div className="border border-line bg-paper p-6 sm:p-8">
              <p className="section-title text-3xl">Le prochain spot à documenter peut être le tien.</p>
              <Button asChild className="mt-6">
                <Link to="/nouveau-lieu">Partager un premier repérage</Link>
              </Button>
            </div>
          )}
        </div>
      </section>

      <section className="border-b border-line bg-surface">
        <div className="mx-auto grid max-w-7xl gap-4 px-5 py-7 md:grid-cols-[minmax(13rem,0.35fr)_1fr] md:items-center">
          <div>
            <h2 className="section-title text-2xl">Explorer par catégorie</h2>
            <p className="mt-2 text-sm leading-6 text-muted">
              Commence par l’ambiance que tu veux créer.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {categories.map((category) => (
              <Badge
                key={category.slug}
                asChild
                className={
                  "bg-lagoon/15 hover:bg-lagoon/30"
                }
              >
                <Link
                  to="/spots"
                  search={{ category: category.slug }}
                >
                  <Tag className="size-3.5" aria-hidden="true" />
                  {category.title}
                </Link>
              </Badge>
            ))}
          </div>
        </div>
      </section>

      {otherRecentPlaces.length > 0 ? (
        <section className="mx-auto max-w-7xl px-5 py-12">
          <h2 className="section-title mb-6 text-4xl">Autres spots récents</h2>
          <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
            {otherRecentPlaces.map((place) => (
              <PlaceCard key={place.id} place={place} />
            ))}
          </div>
        </section>
      ) : null}

      <section className="border-y border-line bg-ink text-paper">
        <div className="mx-auto grid max-w-7xl gap-10 px-5 py-14 md:grid-cols-2 md:py-18">
          <div>
            <h2 className="section-title text-3xl text-paper">Tu as pris ça où ?</h2>
            <p className="mt-4 max-w-xl leading-7 text-paper/75">
              Le sentier qui descend à la rivière, l’heure où le soleil passe
              entre les palmiers… Retrouve les conseils de celles et ceux qui
              ont déjà posé leur appareil sur place.
            </p>
          </div>
          <div className="md:border-l md:border-paper/30 md:pl-10">
            <h2 className="section-title text-3xl text-paper">Tu connais le coin ?</h2>
            <p className="mt-4 max-w-xl leading-7 text-paper/75">
              Une passerelle fermée, une fresque repeinte ? Raconte ce qui a
              changé sur la fiche du spot. Même si le lieu a disparu, tes photos
              d’archives ont leur place ici.
            </p>
          </div>
        </div>
      </section>

      <PlaceMap places={allPlaces} />

      {morePlaces.length > 0 ? (
        <section className="mx-auto max-w-7xl px-5 py-12">
          <h2 className="section-title mb-6 text-4xl">D’autres spots à explorer</h2>
          <div className="grid gap-5 min-[380px]:grid-cols-2 sm:gap-6 lg:grid-cols-3">
            {morePlaces.map((place) => (
              <PlaceCard key={place.id} place={place} compact />
            ))}
          </div>
          <div className="mt-8 flex justify-center">
            <Button asChild size="lg">
              <Link to="/spots" search={{}}>
                Voir plus
                <ArrowRight className="button-arrow size-5" aria-hidden="true" />
              </Link>
            </Button>
          </div>
        </section>
      ) : null}

      <section className="border-t border-line bg-surface">
        <div className="mx-auto flex max-w-7xl flex-col gap-5 px-5 py-12 md:flex-row md:items-end md:justify-between">
          <div>
            <h2 className="section-title text-4xl">Partager un repérage</h2>
            <p className="mt-2 max-w-2xl text-muted">
              Partage un lieu que tu connais et les détails utiles pour y préparer un shoot.
            </p>
          </div>
          <Button asChild variant="outline">
            <Link to="/nouveau-lieu">Ajouter un spot</Link>
          </Button>
        </div>
      </section>
    </main>
  )
}
