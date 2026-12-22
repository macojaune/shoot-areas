import { Link } from "@tanstack/react-router"
import { ArrowRight, MapPin } from "lucide-react"
import { useState } from "react"
import { Badge } from "~/components/ui/badge"
import { SpotLink } from "~/components/spot-link"
import { Card } from "~/components/ui/card"
import { selectPlaceThumbnail } from "~/lib/place-images"
import type { PlaceListItem } from "~/server/places"

export function PlaceCard({ place, compact = false }: { place: PlaceListItem; compact?: boolean }) {
  const image = selectPlaceThumbnail(place)
  const [failedSrc, setFailedSrc] = useState<string>()

  return (
    <Card className="flex h-full flex-col overflow-hidden">
      {image && image.src !== failedSrc ? (
        <figure className="border-b border-line">
          <Link
            to="/lieux/$slug"
            params={{ slug: place.slug }}
            className="block focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-sun"
          >
            <img
              src={image.src}
              alt={image.caption || place.title}
              className="aspect-[4/3] w-full object-cover"
              loading="lazy"
              onError={() => setFailedSrc(image.src)}
            />
          </Link>
          <figcaption className="wrap-anywhere bg-paper px-3 py-2 text-xs text-muted sm:px-5">
            Photo de {image.creditUrl ? (
              <a href={image.creditUrl} target="_blank" rel="noreferrer" className="underline underline-offset-2 hover:text-ink">
                {image.creditName}
              </a>
            ) : image.creditName}
          </figcaption>
        </figure>
      ) : null}
      {compact ? (
        <Link
          to="/lieux/$slug"
          params={{ slug: place.slug }}
          className="group flex grow flex-col justify-between gap-3 p-3 wrap-anywhere hover:bg-sun/20 focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-ink sm:p-5"
        >
          <h3 className="section-title text-lg sm:text-2xl">{place.title}</h3>
          <div className="flex items-center justify-between gap-2 text-xs font-semibold text-muted sm:text-sm">
            <span>{place.city}, {place.country}</span>
            <ArrowRight className="size-4 shrink-0 text-ink group-hover:text-clay" aria-hidden="true" />
          </div>
        </Link>
      ) : (
        <div className="flex grow flex-col gap-4 p-5">
          <div className="space-y-2">
            <h3 className="section-title wrap-break-word text-2xl">{place.title}</h3>
            <p className="flex items-center gap-2 text-sm font-semibold text-muted">
              <MapPin className="h-4 w-4" aria-hidden="true" />
              {place.city}, {place.country}
            </p>
            <p className="line-clamp-3 text-sm leading-6 text-muted">
              {place.description}
            </p>
          </div>
          {place.categories.length > 0 ? (
            <div className="flex flex-wrap gap-2">
              {place.categories.slice(0, 3).map((category) => (
                <Badge key={category.slug} asChild className="bg-lagoon/15 hover:bg-lagoon/30">
                  <Link to="/spots" search={{ category: category.slug }}>{category.title}</Link>
                </Badge>
              ))}
            </div>
          ) : null}
          <SpotLink slug={place.slug} className="mt-auto w-full justify-between" />
        </div>
      )}
    </Card>
  )
}
