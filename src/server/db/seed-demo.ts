import { createClient } from "@libsql/client"
import { eq } from "drizzle-orm"
import { drizzle } from "drizzle-orm/libsql"
import { migrate } from "drizzle-orm/libsql/migrator"
import { lstat, open } from "node:fs/promises"
import { join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { contributorProfiles, placeFavorites, placeReviews, places } from "./schema"

export const demoDatabaseFile = "shootareas-fixtures.db"
const applicationId = 0x53414658 // SAF X, identifier for the Shootareas fixture database.
const projectDirectory = fileURLToPath(new URL("../../../", import.meta.url))
const migrationsFolder = join(projectDirectory, "drizzle")

const linaId = "fixture_shootareas_lina"
const noeId = "fixture_shootareas_noe"
const profiles = [
  { clerkUserId: linaId, bio: "Profil fictif de Lina, repérages en bord de mer." },
  { clerkUserId: noeId, bio: "Profil fictif de Noé, repérages en ville et en forêt." },
]

const spots = [
  {
    title: "[Démo] Belvédère des Alizés",
    slug: "demo-belvedere-des-alizes",
    description: "Repérage fictif d’un belvédère côtier pour essayer la carte et la fiche spot.",
    country: "Guadeloupe",
    city: "Le Moule",
    latitude: 16.3353,
    longitude: -61.3468,
    accessNotes: "Les coordonnées sont illustratives. Vérifiez le terrain avant tout déplacement.",
    bestLight: "Matin",
    accessibilityLevel: 3,
    crowdLevel: 2,
    createdByClerkId: linaId,
  },
  {
    title: "[Démo] Passage des Façades",
    slug: "demo-passage-des-facades",
    description: "Repérage urbain fictif pour tester un spot aux lignes graphiques.",
    country: "Guadeloupe",
    city: "Pointe-à-Pitre",
    latitude: 16.2382,
    longitude: -61.5312,
    accessNotes: "Les coordonnées sont illustratives. Vérifiez le terrain avant tout déplacement.",
    bestLight: "Fin d’après-midi",
    accessibilityLevel: 4,
    crowdLevel: 4,
    createdByClerkId: noeId,
  },
  {
    title: "[Démo] Clairière des Fougères",
    slug: "demo-clairiere-des-fougeres",
    description: "Repérage fictif en forêt pour tester les informations pratiques sur une fiche.",
    country: "Guadeloupe",
    city: "Petit-Bourg",
    latitude: 16.1773,
    longitude: -61.6781,
    accessNotes: "Les coordonnées sont illustratives. Vérifiez le terrain avant tout déplacement.",
    bestLight: "Mi-journée",
    accessibilityLevel: 2,
    crowdLevel: 1,
    createdByClerkId: linaId,
  },
]

export async function seedDemoDatabase(directory: string) {
  const path = join(directory, demoDatabaseFile)
  let created = false
  try {
    const file = await open(path, "wx", 0o600)
    await file.close()
    created = true
  } catch (error) {
    if (!(error && typeof error === "object" && "code" in error && error.code === "EEXIST")) {
      throw error
    }
  }

  const file = await lstat(path)
  if (!file.isFile() || file.nlink !== 1) {
    throw new Error("La cible doit être un fichier SQLite dédié, sans lien.")
  }
  const client = createClient({ url: `file:${path}` })
  try {
    if (created) await client.execute(`PRAGMA application_id = ${applicationId}`)
    const marker = await client.execute("PRAGMA application_id")
    if (marker.rows[0]?.[0] !== applicationId) {
      throw new Error("Le fichier existant ne porte pas la marque de la base fictive Shootareas.")
    }

    await client.execute("PRAGMA foreign_keys = ON")
    const db = drizzle(client)
    await migrate(db, { migrationsFolder })

    await db.transaction(async (tx) => {
      await tx.insert(contributorProfiles).values(profiles).onConflictDoNothing({
        target: contributorProfiles.clerkUserId,
      })

      for (const [index, spot] of spots.entries()) {
        await tx.insert(places).values(spot).onConflictDoNothing({ target: places.slug })
        const [record] = await tx.select({ id: places.id, owner: places.createdByClerkId })
          .from(places).where(eq(places.slug, spot.slug))
        if (!record || record.owner !== spot.createdByClerkId) {
          throw new Error(`Le slug ${spot.slug} est déjà utilisé par un autre profil.`)
        }

        const visitor = spot.createdByClerkId === linaId ? noeId : linaId
        await tx.insert(placeReviews).values({
          placeId: record.id,
          createdByClerkId: visitor,
          rating: index === 1 ? 3 : 5,
          content: "Avis fictif pour tester l’affichage des retours de repérage.",
        }).onConflictDoNothing({ target: [placeReviews.placeId, placeReviews.createdByClerkId] })
        await tx.insert(placeFavorites).values({
          placeId: record.id,
          createdByClerkId: visitor,
        }).onConflictDoNothing({ target: [placeFavorites.placeId, placeFavorites.createdByClerkId] })
      }
    })
  } finally {
    client.close()
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.env.NODE_ENV === "production" || process.argv.slice(2).join(" ") !== "--apply") {
    throw new Error("Exécutez le seed hors mode production, avec l’option --apply.")
  }

  await seedDemoDatabase(projectDirectory)
  console.log(`Données fictives disponibles dans ${demoDatabaseFile}.`)
}
