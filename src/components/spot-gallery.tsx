import { ExternalLink, X, ZoomIn } from "lucide-react"
import * as React from "react"
import { getSocialPlatformLabel } from "~/components/spot-media"
import { Button } from "~/components/ui/button"
import { getSpotImageSource } from "~/lib/place-images"
import type { SpotImage } from "~/server/places"

export function SpotGallery({ images, title }: { images: SpotImage[]; title: string }) {
  const [selectedImage, setSelectedImage] = React.useState<{ image: SpotImage; src: string } | null>(null)
  const [failedSources, setFailedSources] = React.useState<Set<string>>(() => new Set())
  const dialogRef = React.useRef<HTMLDialogElement>(null)
  const photos = []
  const links = []

  for (const image of images) {
    const src = getSpotImageSource(image)
    if (src && !failedSources.has(src)) photos.push({ image, src })
    else links.push(image)
  }

  React.useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog || !selectedImage) return
    dialog.showModal()
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = "hidden"
    return () => {
      dialog.close()
      document.body.style.overflow = previousOverflow
    }
  }, [selectedImage])

  function markUnavailable(src: string) {
    setFailedSources((current) => new Set(current).add(src))
  }

  if (images.length === 0) {
    return <p className="border-y border-line py-4 text-sm text-muted">Aucune photo publiée pour ce spot.</p>
  }

  const first = photos[0]?.image
  const sharedCredit = first && photos.length > 1 && photos.every(({ image }) =>
    image.creditName === first.creditName && image.creditUrl === first.creditUrl
  )

  return (
    <div id="galerie" className="grid min-w-0 scroll-mt-5 gap-6 wrap-anywhere">
      {photos.length > 0 ? (
        <section aria-labelledby="gallery-title">
          <div className="mb-4 flex items-center justify-between gap-3">
            <h2 id="gallery-title" className="section-title text-2xl">Photos du spot</h2>
            <span className="text-sm font-bold text-muted">{photos.length} photo{photos.length > 1 ? "s" : ""}</span>
          </div>
          <div className={photos.length === 2 || photos.length === 4
            ? "grid grid-cols-2 gap-3"
            : "grid grid-cols-3 gap-3"
          }>
            {photos.map(({ image, src }, index) => (
              <figure key={image.id} className={photos.length === 1 ? "col-span-full min-w-0" : "min-w-0"}>
                <button
                  type="button"
                  className="group relative block w-full cursor-zoom-in overflow-hidden border border-line bg-paper text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
                  aria-label={`Agrandir ${image.caption || `la photo ${index + 1} de ${title}`}`}
                  onClick={() => setSelectedImage({ image, src })}
                >
                  <img
                    src={src}
                    alt={image.caption || title}
                    className={photos.length === 1 ? "max-h-80 w-full object-contain" : "aspect-square w-full object-cover"}
                    loading="lazy"
                    onError={() => markUnavailable(src)}
                  />
                  <span className="absolute right-2 bottom-2 grid size-7 place-items-center border border-line bg-sun text-ink opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100">
                    <ZoomIn className="size-4" aria-hidden="true" />
                  </span>
                </button>
                {image.caption || !sharedCredit ? (
                  <figcaption className="mt-1.5 grid gap-1 text-sm">
                    {image.caption ? <span className="font-semibold">{image.caption}</span> : null}
                    {!sharedCredit ? <span className="text-xs text-muted"><PhotoCredit image={image} /></span> : null}
                  </figcaption>
                ) : null}
              </figure>
            ))}
          </div>
          {sharedCredit ? (
            <p className="mt-3 text-sm text-muted"><PhotoCredit image={first} plural /></p>
          ) : null}
        </section>
      ) : null}
      {links.length > 0 ? (
        <section aria-labelledby="gallery-links-title">
          <h2 id="gallery-links-title" className="section-title mb-3 text-2xl">Publications et sources</h2>
          <ul className="divide-y divide-line border-y border-line">
            {links.map((image) => {
              const platform = getSocialPlatformLabel(image.externalUrl)
              return (
                <li key={image.id}>
                  <a
                    href={image.externalUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="flex items-center justify-between gap-4 px-3 py-3 hover:bg-sun/25 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ink"
                  >
                    <span className="min-w-0">
                      <span className="block wrap-break-word font-bold">
                        {platform ? `Voir sur ${platform}` : "Ouvrir la source"}
                      </span>
                      <span className="block wrap-break-word text-sm text-muted">
                        {image.caption ? `${image.caption} · ` : ""}{image.creditName}
                      </span>
                    </span>
                    <ExternalLink className="size-4 shrink-0" aria-hidden="true" />
                  </a>
                </li>
              )
            })}
          </ul>
        </section>
      ) : null}
      <dialog
        ref={dialogRef}
        className="fixed inset-0 m-auto max-h-[calc(100dvh-2.5rem)] w-[calc(100%-2.5rem)] max-w-5xl overflow-auto bg-surface p-0 text-ink backdrop:bg-ink/85"
        aria-label={`Agrandissement de ${selectedImage?.image.caption || title}`}
        onCancel={() => setSelectedImage(null)}
        onClick={(event) => {
          if (event.target !== event.currentTarget) return
          const bounds = event.currentTarget.getBoundingClientRect()
          if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) {
            setSelectedImage(null)
          }
        }}
      >
        {selectedImage ? (
          <div className="grid gap-3 p-4 md:p-5">
            <div className="flex items-center justify-between gap-4">
              <p className="min-w-0 wrap-break-word font-bold">{selectedImage.image.caption || title}</p>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label="Fermer l’aperçu"
                onClick={() => setSelectedImage(null)}
              >
                <X className="size-5" aria-hidden="true" />
              </Button>
            </div>
            <img
              src={selectedImage.src}
              alt={selectedImage.image.caption || title}
              className="max-h-[70vh] w-full object-contain"
            />
            <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
              <span className="text-muted"><PhotoCredit image={selectedImage.image} /></span>
              <a
                href={selectedImage.image.externalUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-2 font-bold underline underline-offset-2"
              >
                Voir l’original
                <ExternalLink className="size-4" aria-hidden="true" />
              </a>
            </div>
          </div>
        ) : null}
      </dialog>
    </div>
  )
}

function PhotoCredit({ image, plural = false }: { image: SpotImage; plural?: boolean }) {
  return (
    <>
      {plural ? "Photos de " : "Photo de "}{image.creditUrl ? (
        <a href={image.creditUrl} target="_blank" rel="noreferrer" className="underline underline-offset-2 hover:text-ink">
          {image.creditName}
        </a>
      ) : image.creditName}
    </>
  )
}
