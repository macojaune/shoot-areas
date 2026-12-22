import { expect, test } from "bun:test"
import { selectHomePlaces } from "../src/lib/home-places"
import type { PlaceListItem } from "../src/server/places"

function spot(id: number, url?: string) {
  return {
    id,
    images: url ? [{ externalUrl: url, previewUrl: null }] : [],
  } as PlaceListItem
}

test("l’accueil garde trois nouveautés distinctes même si la première photo arrive plus loin", () => {
  const places = [
    spot(1, "https://www.instagram.com/p/exemple/"),
    spot(2),
    spot(3, "https://example.com/spot.webp"),
    spot(4),
    spot(5),
  ]
  const { featuredPlace, otherRecentPlaces, morePlaces } = selectHomePlaces(places)
  expect(featuredPlace?.id).toBe(3)
  expect(otherRecentPlaces.map(p => p.id)).toEqual([1, 2, 4])
  expect(morePlaces.map(p => p.id)).toEqual([5])
})

test("de zéro à dix spots, chaque fiche apparaît une seule fois", () => {
  for (let count = 0; count <= 10; count++) {
    const places = Array.from({ length: count }, (_, i) => spot(i))
    const { featuredPlace, otherRecentPlaces, morePlaces } = selectHomePlaces(places)
    expect([featuredPlace, ...otherRecentPlaces, ...morePlaces].filter(Boolean)).toEqual(places)
  }
})

test("la sélection de six autres lieux va jusqu’aux archives sans répéter les nouveautés", () => {
  const places = Array.from({ length: 35 }, (_, i) => spot(i))
  const { featuredPlace, otherRecentPlaces, morePlaces } = selectHomePlaces(places)
  expect(featuredPlace?.id).toBe(0)
  expect(otherRecentPlaces).toHaveLength(3)
  expect(morePlaces).toHaveLength(6)
  expect(morePlaces.at(-1)).toBe(places.at(-1))
  expect(new Set([featuredPlace, ...otherRecentPlaces, ...morePlaces]).size).toBe(10)
})
