import { createServerFn } from "@tanstack/react-start"
import { getRequest, getRequestUrl, setResponseHeader } from "@tanstack/react-start/server"
import { moderationActionSchema, moderationListSchema } from "./admin-contract"

export const getAdminItems = createServerFn({ method: "GET" })
  .inputValidator((input: unknown) => moderationListSchema.parse(input))
  .handler(async ({ data }) => {
    const { listAdminUiItems } = await import("./admin.server")
    setResponseHeader("Cache-Control", "no-store")
    return listAdminUiItems(data)
  })

export const changeAdminVisibility = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => moderationActionSchema.parse(input))
  .handler(async ({ data }) => {
    const { moderateAdminUiItem } = await import("./admin.server")
    setResponseHeader("Cache-Control", "no-store")
    const origin = getRequestUrl({ xForwardedHost: true, xForwardedProto: true }).origin
    return moderateAdminUiItem(data, getRequest(), origin)
  })
