import { definePlugin } from "nitro"
import { getZikakConfig, type ZikakConfig } from "./config"

/** Starts the sending worker with the server. Its absence or failure never affects the site. */
export default definePlugin((nitro) => {
  let config: ZikakConfig | null
  try {
    config = getZikakConfig(process.env)
  } catch (error) {
    console.warn(`${error instanceof Error ? error.message : "Configuration ZIKAK invalide."} Aucun envoi.`)
    return
  }
  if (!config) return

  const enabled = config
  void Promise.all([import("../db/client"), import("./worker")])
    .then(([{ db }, { startSyncWorker }]) => {
      nitro.hooks.hook("close", startSyncWorker(db, enabled))
      console.log(`ZIKAK : envoi des points actif pour ${enabled.applicationId}.`)
    })
    .catch(() => console.warn("ZIKAK : démarrage de l’envoi impossible."))
})
