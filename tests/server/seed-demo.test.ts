import { expect, test } from "bun:test"
import { createClient } from "@libsql/client"
import { mkdtemp, rm, symlink } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { demoDatabaseFile, seedDemoDatabase } from "../../src/server/db/seed-demo"

test("crée les fixtures reliées et conserve les données lors d’une seconde exécution", async () => {
  const directory = await mkdtemp(join(tmpdir(), "shootareas-fixtures-test-"))
  try {
    await seedDemoDatabase(directory)
    const client = createClient({ url: `file:${join(directory, demoDatabaseFile)}` })
    try {
      await client.execute("UPDATE places SET title = '[Démo] Titre édité' WHERE slug = 'demo-passage-des-facades'")
      await seedDemoDatabase(directory)

      const { rows } = await client.execute(
        `SELECT p.slug, p.title, p.latitude, p.longitude, r.rating
         FROM places p
         INNER JOIN contributor_profiles c ON c.clerk_user_id = p.created_by_clerk_id
         INNER JOIN place_favorites f ON f.place_id = p.id
         INNER JOIN place_reviews r ON r.place_id = p.id AND r.created_by_clerk_id = f.created_by_clerk_id
         INNER JOIN contributor_profiles visitor ON visitor.clerk_user_id = f.created_by_clerk_id
         ORDER BY p.slug`
      )
      expect(rows).toHaveLength(3)
      expect(rows.every((row) => typeof row.latitude === "number" && typeof row.longitude === "number")).toBe(true)
      expect(rows.find((row) => row.slug === "demo-passage-des-facades")?.title).toBe("[Démo] Titre édité")
      expect((await client.execute("PRAGMA foreign_key_check")).rows).toHaveLength(0)
    } finally {
      client.close()
    }
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test("refuse une base existante non marquée et un lien vers une autre base", async () => {
  const directory = await mkdtemp(join(tmpdir(), "shootareas-fixtures-refusal-"))
  const existingPath = join(directory, demoDatabaseFile)
  const client = createClient({ url: `file:${existingPath}` })
  try {
    await client.execute("CREATE TABLE real_data (id INTEGER PRIMARY KEY)")
    await client.execute("INSERT INTO real_data VALUES (42)")
    await expect(seedDemoDatabase(directory)).rejects.toThrow("ne porte pas la marque")
    expect((await client.execute("SELECT id FROM real_data")).rows[0]?.id).toBe(42)
    expect((await client.execute("SELECT name FROM sqlite_master WHERE name = 'places'")).rows).toHaveLength(0)
    client.close()
    await rm(existingPath)
    await symlink(join(directory, "autre.db"), existingPath)
    await expect(seedDemoDatabase(directory)).rejects.toThrow("sans lien")
  } finally {
    client.close()
    await rm(directory, { recursive: true, force: true })
  }
})
