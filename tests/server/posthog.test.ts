import { expect, mock, test } from "bun:test"

const headers = new Headers()
mock.module("@tanstack/react-start/server", () => ({ getRequest: () => ({ headers }) }))
const { getPostHogClient } = await import("../../src/utils/posthog-server")

test("the server skips analytics when consent is missing, denied or overridden by privacy headers", () => {
  expect(getPostHogClient()).toBeNull()
  headers.set("X-Shootareas-Analytics", "0")
  expect(getPostHogClient()).toBeNull()
  headers.set("X-Shootareas-Analytics", "1")
  for (const header of ["DNT", "Sec-GPC"]) {
    headers.set(header, "1")
    expect(getPostHogClient()).toBeNull()
    headers.delete(header)
  }
})
