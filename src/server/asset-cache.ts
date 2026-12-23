import { definePlugin } from "nitro"

export default definePlugin((nitro) => {
  nitro.hooks.hook("response", (response, event) => {
    // During a rolling deploy the previous container can miss a new chunk.
    // A cached 404 would keep the page broken after the rollout completes.
    if (response.status === 404 && new URL(event.req.url).pathname.startsWith("/assets/")) {
      response.headers.set("Cache-Control", "no-store")
    }
  })
})
