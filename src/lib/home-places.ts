import { selectPlaceThumbnail } from "~/lib/place-images"
import type { PlaceListItem } from "~/server/places"

const recentCount = 3
const catalogCount = 6

export function selectHomePlaces(places: PlaceListItem[]) {
  const featuredPlace = places.find(selectPlaceThumbnail) ?? places[0]
  const remaining = places.filter((place) => place.id !== featuredPlace?.id)
  const otherRecentPlaces = remaining.slice(0, recentCount)
  const catalog = remaining.slice(recentCount)

  // Sample the whole catalog, including older places from before the latest batch.
  const step = (catalog.length - 1) / (catalogCount - 1)
  const morePlaces = catalog.length <= catalogCount
    ? catalog
    : Array.from({ length: catalogCount }, (_, index) => catalog[Math.round(index * step)]!)

  return { featuredPlace, otherRecentPlaces, morePlaces }
}
