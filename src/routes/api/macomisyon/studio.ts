import { createFileRoute } from "@tanstack/react-router"

export const Route = createFileRoute("/api/macomisyon/studio")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const { handleStudioRequest } = await import("~/server/studio.server")
        return handleStudioRequest(request)
      },
    },
  },
})
