export const siteHosts = {
  dev: "dev-shootareas.marvinl.com",
  prod: "shootareas.marvinl.com",
}

export function siteEnvironment(hostname: string | undefined) {
  if (hostname === siteHosts.prod) return "prod"
  if (hostname === siteHosts.dev) return "dev"
  return "other"
}
