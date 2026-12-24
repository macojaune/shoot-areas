import { readFileSync } from "node:fs"
import { createRequire } from "node:module"
import { and, eq, isNull } from "drizzle-orm"
import opentype, { type Font } from "opentype.js"
import sharp from "sharp"
import { places } from "./db/schema"

const resolve = createRequire(import.meta.url).resolve
const display = opentype.parse(readFileSync(resolve("@fontsource/fraunces/files/fraunces-latin-900-normal.woff")).buffer)
const sans = opentype.parse(readFileSync(resolve("@fontsource/space-grotesk/files/space-grotesk-latin-700-normal.woff")).buffer)
const ink = "#171717"
const paper = "#fffaf2"
const maxBytes = 10 * 1024 * 1024

// Never fetch arbitrary contributor URLs, signed objects or redirects from the server.
export function publicPhoto(value: string) {
  const url = URL.parse(value)
  if (!url || url.protocol !== "https:" || url.username || url.password || url.search || url.hash ||
    !/\.(avif|png|jpe?g|webp)$/i.test(url.pathname)) return false
  if (url.host === "cdn.macojaune.com") return url.pathname.startsWith("/pictures/")
  const base = URL.parse(process.env.R2_PUBLIC_URL ?? "")
  const env = process.env.R2_ENVIRONMENT
  return (env === "dev" || env === "prod") && base?.origin === url.origin &&
    url.pathname.startsWith(`${base.pathname.replace(/\/+$/, "")}/${env}/spots/`)
}

async function loadPhoto(url: string) {
  const response = await fetch(url, { signal: AbortSignal.timeout(3000), redirect: "error" })
  const size = Number(response.headers.get("content-length"))
  if (!response.ok || !size || size > maxBytes || !/^image\/(avif|jpeg|png|webp)\b/i.test(response.headers.get("content-type") ?? "")) {
    await response.body?.cancel()
    return
  }
  const image = sharp(await response.arrayBuffer(), { limitInputPixels: 40_000_000 })
  const { format } = await image.metadata()
  if (!format || !["jpeg", "png", "webp", "heif"].includes(format)) return
  return image.rotate().resize(488, 490, { fit: "cover" }).png().toBuffer()
}

// Only paths enter the SVG. This also keeps the lettering identical on headless servers.
function lettering(font: Font, text: string, x: number, y: number, size: number, width: number) {
  let value = text.trim().slice(0, 100)
  if (font.getAdvanceWidth(value, size) > width) {
    while (value && font.getAdvanceWidth(value + "…", size) > width) value = value.slice(0, -1)
    value = value.trimEnd() + "…"
  }
  return `<path d="${font.getPath(value, x, y, size).toPathData(1)}"/>`
}

function headline(title: string) {
  for (const size of [82, 72, 62, 54]) {
    const lines = [""]
    for (const word of title.trim().slice(0, 160).split(/\s+/)) {
      const last = lines.length - 1
      const next = (lines[last] + " " + word).trim()
      if (lines[last] && display.getAdvanceWidth(next, size) > 540) lines.push(word)
      else lines[last] = next
    }
    if (size > 54 && (lines.length > 3 || lines.some(line => display.getAdvanceWidth(line, size) > 540))) continue
    if (lines.length > 4) lines[3] += "…"
    const shown = lines.slice(0, 4)
    return shown.map((line, i) =>
      lettering(display, line, 64, 352 + (i - (shown.length - 1) / 2) * size, size, 540)
    ).join("")
  }
}

const landscape = `
  <rect width="488" height="490" fill="#ffb17a"/>
  <circle cx="305" cy="193" r="115" fill="#fff1b7"/>
  <path fill="#d95d39" d="M0 245L114 154 233 237 351 191 488 130V350H0Z"/>
  <path fill="#096b61" d="M0 142L93 196 161 267 278 304 391 234 488 214V367H0Z"/>
  <path fill="#2bb3a3" d="M0 305H488V490H0Z"/>
  <path stroke="#fff1b7" stroke-width="8" d="M247 321h112m-132 23h86m-21 27h93m-130 21h70"/>
  <path fill="#173832" d="M0 259Q57 234 140 333L239 376Q73 392 0 441ZM488 362Q423 397 380 436L197 490H488Z"/>
  <path fill="none" stroke="#fffaf2" stroke-width="7" d="M38 99V38H99M389 38H450V99M38 391V452H99M389 452H450V391"/>`

export async function renderCard(title: string, subtitle: string, photo?: Buffer, credit?: string) {
  const frame = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630">
    <rect width="1200" height="630" fill="#f8c537"/>
    <g fill="${ink}">
      <g transform="translate(53 51) scale(1.45)">
        <path d="M32 7c11.6 0 21 9.1 21 20.4 0 15.7-21 29.6-21 29.6S11 43.1 11 27.4C11 16.1 20.4 7 32 7Z"/>
        <circle cx="32" cy="27" r="12" fill="${paper}"/><circle cx="32" cy="27" r="5.4"/>
        <circle cx="45" cy="14" r="5" fill="#2bb3a3"/><path fill="#d95d39" d="M14 49h36v8H14z"/>
      </g>
      ${lettering(display, "Shootareas", 149, 115, 59, 450)}
      ${headline(title)}
      <path d="M65 513H593" stroke="${ink}" stroke-width="3"/>
      ${lettering(sans, subtitle, 65, 570, 32, 528)}
      <rect x="637" y="46" width="528" height="565"/>
      <rect x="626" y="35" width="528" height="565" fill="${paper}" stroke="${ink}" stroke-width="4"/>
      <g transform="translate(646 55)">${photo ? "" : landscape}</g>
      ${lettering(sans, credit ? "© " + credit : "shootareas.marvinl.com", 648, 582, 24, 480)}
    </g>
  </svg>`)
  return sharp(frame).composite(photo ? [{ input: photo, left: 646, top: 55 }] : []).jpeg({ quality: 90 }).toBuffer()
}

async function placeCard(id: number) {
  const { db } = await import("./db/client")
  const { hydratePlaces } = await import("./places.server")
  const [place] = await hydratePlaces(await db.select().from(places)
    .where(and(eq(places.id, id), isNull(places.hiddenAt))).limit(1))
  if (!place) return
  for (const image of place.images.filter(image => publicPhoto(image.externalUrl)).slice(0, 2)) {
    const photo = await loadPhoto(image.externalUrl).catch(() => undefined)
    if (photo) return renderCard(place.title, place.city, photo, image.creditName)
  }
  return renderCard(place.title, place.city)
}

export async function shareImage(file: string) {
  const match = /^([1-9]\d{0,14})\.jpg$/.exec(file)
  const card = file === "home.jpg" ? await renderCard("Trouve le spot de ton prochain shoot", "Photo, vidéo et tournage")
    : file === "spots.jpg" ? await renderCard("Explore les spots photo et vidéo", "La carte des repérages")
    : match ? await placeCard(Number(match[1])) : null
  if (!card) return new Response(null, { status: 404 })
  return new Response(new Uint8Array(card), {
    headers: { "Content-Type": "image/jpeg", "Cache-Control": "public, max-age=300" },
  })
}
