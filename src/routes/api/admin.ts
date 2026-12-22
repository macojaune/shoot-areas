import { createFileRoute } from "@tanstack/react-router"

export const Route = createFileRoute("/api/admin")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const { handleAdminApiRequest } = await import("~/server/admin-http.server")
        return handleAdminApiRequest(request)
      },
      POST: async ({ request }) => {
        const { handleAdminApiRequest } = await import("~/server/admin-http.server")
        return handleAdminApiRequest(request)
      },
    },
  },
})
