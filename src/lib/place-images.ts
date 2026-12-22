import { isSocialUrl } from "~/components/spot-media"
import type { PlaceListItem, SpotImage } from "~/server/places"

export function getSpotImageSource(image: Pick<SpotImage, "externalUrl" | "previewUrl">) {
  return image.previewUrl || (isSocialUrl(image.externalUrl) ? null : image.externalUrl)
}

export function selectPlaceThumbnail(place: PlaceListItem) {
  for (const image of place.images) {
    const src = getSpotImageSource(image)
    if (src) return { ...image, src }
  }
  return null
}
