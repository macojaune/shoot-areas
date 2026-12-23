import { createServerFn } from "@tanstack/react-start"

export const registerCurrentAccount = createServerFn({ method: "POST" }).handler(async () => {
  const { registerCurrentAccountHandler } = await import("~/server/points.server")
  await registerCurrentAccountHandler()
})
