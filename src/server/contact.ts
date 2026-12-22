import { createServerFn } from "@tanstack/react-start"

export const isContactAvailable = createServerFn({ method: "GET" }).handler(async () => {
  const { getContactConfig } = await import("./contact.server")
  return getContactConfig(process.env) !== null
})
