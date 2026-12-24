import { createFileRoute } from "@tanstack/react-router"

export const Route = createFileRoute("/api/partage/$image")({
  server: {
    handlers: {
      GET: async ({ params }) => {
        const { shareImage } = await import("~/server/share-image.server")
        return shareImage(params.image)
      },
    },
  },
})
