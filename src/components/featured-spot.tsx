import { Link } from "@tanstack/react-router"
import { MapPin } from "lucide-react"
import { useState } from "react"
import { SpotLink } from "~/components/spot-link"
import { selectPlaceThumbnail } from "~/lib/place-images"
import type { PlaceListItem } from "~/server/places"

export function FeaturedSpot({ place }: { place: PlaceListItem }) {
  const image = selectPlaceThumbnail(place)
  const [failedSrc, setFailedSrc] = useState<string>()
  const showImage = image && image.src !== failedSrc

  return (
    <article className="featured-spot min-w-0 overflow-hidden border border-line bg-ink text-paper">
      {showImage ? (
        <figure>
          <Link
            to="/lieux/$slug"
            params={{ slug: place.slug }}
            className="block overflow-hidden focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-sun"
          >
            <img
              src={image.src}
              alt={image.caption || place.title}
              className="aspect-[4/3] w-full object-cover sm:aspect-video lg:aspect-[4/3]"
              fetchPriority="high"
              onError={() => setFailedSrc(image.src)}
            />
          </Link>
          <figcaption className="border-b border-paper/20 px-5 py-2 text-sm text-paper/80">
            Photo de {image.creditUrl ? (
              <a href={image.creditUrl} target="_blank" rel="noreferrer" className="underline underline-offset-4 hover:text-sun">
                {image.creditName}
              </a>
            ) : image.creditName}
          </figcaption>
        </figure>
      ) : null}
      <div className="p-5 sm:p-6">
        <h2 className="section-title wrap-break-word text-3xl leading-tight text-paper sm:text-4xl">{place.title}</h2>
        <p className="mt-3 flex items-start gap-2 text-sm font-medium text-paper/80">
          <MapPin className="mt-0.5 size-4 shrink-0 text-sun" aria-hidden="true" />
          {place.city}, {place.country}
        </p>
        <p className="mt-4 line-clamp-2 text-base leading-7 text-paper/85">
          {place.description}
        </p>
        {place.categories.length > 0 ? (
          <ul aria-label="Ambiances du spot" className="mt-4 flex flex-wrap gap-x-4 gap-y-2 text-sm font-medium text-sun">
            {place.categories.slice(0, 3).map((category) => (
              <li key={category.slug}>{category.title}</li>
            ))}
          </ul>
        ) : null}
        <div className="mt-5 border-t border-paper/25 pt-5">
          <SpotLink slug={place.slug} variant="secondary" className="w-full justify-between focus-visible:outline-paper sm:px-5" />
        </div>
      </div>
    </article>
  )
}
