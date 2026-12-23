/// <reference types="vite/client" />
import { ClerkProvider, Show, UserButton, useUser } from "@clerk/tanstack-react-start"
import { CircleUserRound } from "lucide-react"
import { frFR } from "@clerk/localizations"
import {
  HeadContent,
  Link,
  Outlet,
  Scripts,
  createRootRoute,
} from "@tanstack/react-router"
import { useServerFn } from "@tanstack/react-start"
import { PostHogProvider, usePostHog } from "@posthog/react"
import * as React from "react"
import appCss from "~/styles/app.css?url"
import { Button } from "~/components/ui/button"
import { registerCurrentAccount } from "~/server/points"
import { NavigationFeedback } from "~/components/navigation-feedback"
import { isClerkClientConfigured } from "~/lib/clerk"

export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      {
        title: "Shootareas",
      },
      {
        name: "description",
        content: "Trouve le spot de ton prochain shooting photo ou vidéo.",
      },
    ],
    links: [
      { rel: "stylesheet", href: appCss },
      { rel: "icon", type: "image/svg+xml", href: "/favicon.svg" },
      { rel: "shortcut icon", href: "/favicon.ico" },
      { rel: "apple-touch-icon", href: "/apple-touch-icon.png" },
    ],
  }),
  component: RootComponent,
  notFoundComponent: () => (
      <main className="mx-auto max-w-3xl px-5 py-20 text-center">
        <h1 className="display-title text-5xl">Spot introuvable</h1>
        <p className="mt-4 text-muted">Cette page n'existe pas encore.</p>
        <Button asChild className="mt-8">
          <Link to="/">Retour à l'accueil</Link>
        </Button>
      </main>
  ),
})

function RootComponent() {
  return (
    <RootDocument>
      <Outlet />
    </RootDocument>
  )
}

function RootDocument({ children }: { children: React.ReactNode }) {
  const clerkConfigured = isClerkClientConfigured()
  const posthogToken = import.meta.env.VITE_PUBLIC_POSTHOG_PROJECT_TOKEN ?? ""
  const posthogHost =
    import.meta.env.VITE_PUBLIC_POSTHOG_HOST || "https://eu.i.posthog.com"

  return (
    <html lang="fr">
      <head>
        <HeadContent />
      </head>
      <body>
        <PostHogProvider
          apiKey={posthogToken}
          options={{
            api_host: posthogHost,
            ui_host: "https://eu.posthog.com",
            defaults: "2025-05-24",
            capture_exceptions: true,
            debug: import.meta.env.DEV,
          }}
        >
        <MaybeClerkProvider enabled={clerkConfigured}>
          <div className="min-h-screen bg-paper text-ink">
            <NavigationFeedback />
            <header className="border-b border-line bg-surface">
              <div className="mx-auto flex max-w-7xl items-center justify-between gap-2 px-5 py-4 sm:gap-4">
                <Link
                  to="/"
                  className="flex min-w-0 items-center gap-2 text-xl min-[400px]:text-2xl sm:gap-2.5 sm:text-3xl"
                >
                  <img
                    src="/favicon.svg"
                    alt=""
                    aria-hidden="true"
                    className="size-6 shrink-0 sm:size-8"
                  />
                  <span className="brand-mark truncate">Shootareas</span>
                </Link>
                <nav aria-label="Navigation principale" className="flex items-center gap-2">
                  <Link to="/spots" className="hidden px-3 py-2 font-bold hover:underline sm:inline-flex">
                    Explorer les spots
                  </Link>
                  <Button asChild variant="secondary" className="whitespace-nowrap px-3 text-sm sm:px-4 sm:text-base">
                    <Link to="/nouveau-lieu">Ajouter un spot</Link>
                  </Button>
                  <AccountMenu clerkConfigured={clerkConfigured} />
                </nav>
              </div>
            </header>
            {children}
            <footer className="border-t border-line bg-ink px-5 py-8 text-paper">
              <div className="mx-auto max-w-7xl">
                <p className="mb-7 text-center text-sm text-paper/80">
                  Projet cadré sans trépied par{" "}
                  <a
                    href="https://macojaune.com"
                    className="font-semibold underline decoration-sun underline-offset-4 hover:text-sun"
                  >
                    macojaune
                  </a>
                  .
                </p>
                <div className="grid gap-6 md:grid-cols-3 md:items-center">
                  <nav
                    aria-label="Navigation du pied de page"
                    className="order-2 flex flex-wrap justify-center gap-x-4 gap-y-2 text-sm font-semibold md:order-1 md:justify-start"
                  >
                    <Link to="/">Accueil</Link>
                    <Link to="/nouveau-lieu">Ajouter un spot</Link>
                    <Link to="/a-propos">À propos</Link>
                    <Link to="/contact">Contact</Link>
                    <Link to="/mentions-legales">Mentions légales</Link>
                  </nav>
                  <p className="brand-mark order-1 text-center text-3xl md:order-2 md:text-4xl">
                    Shootareas <span className="font-sans text-base">© 2026</span>
                  </p>
                  <p className="order-3 text-center text-sm leading-6 text-paper/70 md:text-right">
                    Le carnet communautaire pour trouver, partager et préparer les
                    spots qui font déjà le cadre.
                  </p>
                </div>
              </div>
            </footer>
          </div>
          {clerkConfigured ? <PostHogUserIdentifier /> : null}
          {clerkConfigured ? <AccountRegistration /> : null}
        </MaybeClerkProvider>
        </PostHogProvider>
        <Scripts />
      </body>
    </html>
  )
}

function MaybeClerkProvider({
  enabled,
  children,
}: {
  enabled: boolean
  children: React.ReactNode
}) {
  if (!enabled) return <>{children}</>
  return (
    <ClerkProvider
      localization={frFR}
      signInUrl="/sign-in"
      signUpUrl="/sign-up"
      signInFallbackRedirectUrl="/"
      signUpFallbackRedirectUrl="/"
      afterSignOutUrl="/"
    >
      {children}
    </ClerkProvider>
  )
}

function AccountMenu({ clerkConfigured }: { clerkConfigured: boolean }) {
  if (!clerkConfigured) return null

  return (
    <Show when="signed-in">
      <UserButton>
        <UserButton.MenuItems>
          <UserButton.Link
            href="/profil"
            label="Profil de contribution"
            labelIcon={<CircleUserRound className="size-4" aria-hidden="true" />}
          />
        </UserButton.MenuItems>
      </UserButton>
    </Show>
  )
}

/**
 * Identifies the authenticated Clerk user in PostHog so that client-side
 * sessions and server-side events can be correlated by the same distinct ID.
 * Rendered only when Clerk is configured and inside the ClerkProvider.
 */
function PostHogUserIdentifier() {
  const { isLoaded, isSignedIn, user } = useUser()
  const posthog = usePostHog()

  React.useEffect(() => {
    if (!isLoaded || !posthog) return

    if (isSignedIn && user) {
      posthog.identify(user.id)
    }
  }, [isLoaded, isSignedIn, user?.id, posthog])

  return null
}

/** Records the account once Clerk has signed the member in. Safe to repeat. */
function AccountRegistration() {
  const { user } = useUser()
  const userId = user?.id
  const register = useServerFn(registerCurrentAccount)

  React.useEffect(() => {
    if (!userId) return
    // A failure stays silent: the next page load tries again.
    void register().catch(() => undefined)
  }, [userId, register])

  return null
}
