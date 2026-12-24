import { createIsomorphicFn } from "@tanstack/react-start"
import { getRequestUrl } from "@tanstack/react-start/server"

const hostname = createIsomorphicFn()
  .server(() => getRequestUrl({ xForwardedHost: true }).hostname)
  .client(() => window.location.hostname)

type Spot = { id: number; slug: string; title: string; city: string; country: string }

export function shareHead(page: "home" | "spots" | Spot) {
  const origin = hostname() === "dev-shootareas.marvinl.com"
    ? "https://dev-shootareas.marvinl.com"
    : "https://shootareas.marvinl.com"
  const { title, description, path, image, alt } = typeof page === "object"
    ? {
        title: `${page.title} · Shootareas`,
        description: `Prépare ton shoot à ${page.city}, ${page.country}. Découvre les photos, l’accès et les conseils de lumière pour ce spot.`,
        path: `/lieux/${encodeURIComponent(page.slug)}`,
        image: page.id,
        alt: `${page.title} à ${page.city} · Shootareas`,
      }
    : page === "spots"
      ? {
          title: "Tous les spots photo et vidéo · Shootareas",
          description: "Explore la carte et filtre les spots par territoire, ville ou ambiance pour trouver ton prochain décor.",
          path: "/spots",
          image: "spots",
          alt: "Shootareas · Explore les spots photo et vidéo",
        }
      : {
          title: "Shootareas · Trouve le spot de ton prochain shoot",
          description: "Repère des lieux pour tes photos, vidéos et tournages. Vérifie l’accès, la lumière et les conditions sur place avant de partir.",
          path: "/",
          image: "home",
          alt: "Shootareas · Trouve le spot de ton prochain shoot",
        }
  const canonical = origin + path
  const url = `${origin}/api/partage/${image}.jpg`
  return {
    links: [{ rel: "canonical", href: canonical }],
    meta: [
      { title },
      { name: "description", content: description },
      { property: "og:type", content: "website" },
      { property: "og:locale", content: "fr_FR" },
      { property: "og:site_name", content: "Shootareas" },
      { property: "og:title", content: title },
      { property: "og:description", content: description },
      { property: "og:url", content: canonical },
      { property: "og:image", content: url },
      { property: "og:image:type", content: "image/jpeg" },
      { property: "og:image:width", content: "1200" },
      { property: "og:image:height", content: "630" },
      { property: "og:image:alt", content: alt },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:title", content: title },
      { name: "twitter:description", content: description },
      { name: "twitter:image", content: url },
      { name: "twitter:image:alt", content: alt },
    ],
  }
}
