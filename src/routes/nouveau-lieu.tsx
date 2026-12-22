import { createFileRoute } from "@tanstack/react-router"
import { useState } from "react"
import { PlaceForm } from "~/components/place-form"
import { seriesDraft, type SeriesDraft } from "~/lib/series-draft"
import { requireUser } from "~/server/auth"
import { getCurrentContributorProfile } from "~/server/contributor"
import { listCategories, listPlaces } from "~/server/places"

export const Route = createFileRoute("/nouveau-lieu")({
  validateSearch: (search: Record<string, unknown>): { import?: "serie" } =>
    search.import === "serie" ? { import: "serie" } : {},
  beforeLoad: async ({ location }) => await requireUser({ data: { returnTo: location.href } }),
  loader: async () => {
    const [categories, contributorProfile, places] = await Promise.all([
      listCategories(),
      getCurrentContributorProfile(),
      listPlaces({ data: {} }),
    ])
    const existingPlaces = places.map(({ id, title, slug, city, country, latitude, longitude }) => ({
      id,
      title,
      slug,
      city,
      country,
      latitude,
      longitude,
    }))
    return { categories, contributorProfile, existingPlaces }
  },
  component: NewPlacePage,
})

function NewPlacePage() {
  const { categories, contributorProfile, existingPlaces } = Route.useLoaderData()
  const importing = Route.useSearch().import === "serie"
  const [draft, setDraft] = useState<SeriesDraft>()
  const [error, setError] = useState("")

  async function loadDraft(file: File) {
    try {
      if (file.size > 256 * 1024) throw Error()
      setDraft(seriesDraft.parse(JSON.parse(await file.text())))
      setError("")
    } catch {
      setError("Choisis une fiche JSON validée depuis une série, pas le fichier de notes privées.")
    }
  }

  return (
    <main className="mx-auto max-w-5xl px-5 py-10">
      <div className="mb-8 max-w-3xl space-y-3">
        <h1 className="display-title text-5xl">Ajouter un spot</h1>
        <p className="text-lg leading-8 text-muted">
          Le plus important est de donner les infos qu'on ne trouve pas en regardant seulement une carte :
          accès, lumière, affluence, contraintes et crédits des images.
        </p>
      </div>
      {importing && !draft ? (
        <section className="space-y-4 border border-line bg-white p-6">
          <label htmlFor="serie-file" className="section-title block text-2xl">
            Importer une fiche Macojaune
          </label>
          <p>
            Choisis la fiche téléchargée pour ce lieu. Tu pourras vérifier chaque champ et chaque crédit avant
            de publier.
          </p>
          <input
            id="serie-file"
            type="file"
            accept=".json,application/json"
            className="block w-full file:mr-3 file:border file:bg-sun file:px-3 file:py-2 file:font-bold"
            onChange={(event) => {
              const file = event.currentTarget.files?.[0]
              if (file) void loadDraft(file)
              event.currentTarget.value = ""
            }}
          />
          {error && (
            <p role="alert" className="text-red-800">
              {error}
            </p>
          )}
        </section>
      ) : (
        <>
          {importing && draft && (
            <p className="mb-6 border border-line bg-sun/20 p-4" role="status">
              Brouillon Macojaune chargé. Vérifie le point, les conditions d’accès, les deux niveaux sur 5 et
              les droits des photos avant de publier.
            </p>
          )}
          <PlaceForm
            key={importing ? "series" : "blank"}
            initialDraft={importing ? draft : undefined}
            categories={categories}
            contributorProfile={contributorProfile}
            existingPlaces={existingPlaces}
          />
        </>
      )}
    </main>
  )
}
