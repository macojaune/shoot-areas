import { afterAll, expect, test } from "bun:test"
import sharp from "sharp"
import { publicPhoto, renderCard, shareImage } from "../../src/server/share-image.server"

const original = { ...process.env }
afterAll(() => {
  for (const key of ["R2_PUBLIC_URL", "R2_ENVIRONMENT"]) {
    if (original[key] === undefined) delete process.env[key]
    else process.env[key] = original[key]
  }
})

test("only unsigned photos from the public gallery and current R2 environment qualify", () => {
  process.env.R2_PUBLIC_URL = "https://media.example/public"
  process.env.R2_ENVIRONMENT = "dev"
  expect(publicPhoto("https://cdn.macojaune.com/pictures/run/a.webp")).toBe(true)
  expect(publicPhoto("https://media.example/public/dev/spots/user/a.jpg")).toBe(true)
  for (const url of [
    "https://media.example/public/prod/spots/user/a.jpg",
    "http://cdn.macojaune.com/pictures/a.png",
    "https://cdn.macojaune.com.invalid/pictures/a.jpg",
    "https://cdn.macojaune.com/pictures/a.jpg?signature=test",
    "https://cdn.macojaune.com/pictures/a.svg",
    "https://user@cdn.macojaune.com/pictures/a.jpg",
    "https://127.0.0.1/a.jpg",
  ]) expect(publicPhoto(url)).toBe(false)
})

test("social cards are JPEGs, including long place names without a photo", async () => {
  for (const file of ["home.jpg", "spots.jpg"]) {
    const response = await shareImage(file)
    expect(response.headers.get("content-type")).toBe("image/jpeg")
    expect(await sharp(await response.arrayBuffer()).metadata()).toMatchObject({
      width: 1200, height: 630, format: "jpeg",
    })
  }
  const title = "Îlet & plage <du sud> ".repeat(20)
  const fallback = await renderCard(title, "Saint-François")
  expect(await sharp(fallback).metadata()).toMatchObject({ width: 1200, height: 630 })
  expect((await shareImage("untrusted.jpg")).status).toBe(404)
})
