import { moderationActionSchema, moderationListSchema } from "./admin-contract"
import { isAdminMachineAuthorized, listModerationItems, moderateItem } from "./admin.server"

function json(data: unknown, status = 200) {
  return Response.json(data, { status, headers: { "Cache-Control": "no-store" } })
}

export async function handleAdminApiRequest(request: Request) {
  if (!isAdminMachineAuthorized(request.headers.get("authorization"))) {
    return Response.json({ error: "Jeton d'administration invalide ou absent." }, {
      status: 401,
      headers: { "Cache-Control": "no-store", "WWW-Authenticate": 'Bearer realm="shootareas-admin"' },
    })
  }

  if (request.method === "GET") {
    const params = new URL(request.url).searchParams
    const before = params.get("before")
    const parsed = moderationListSchema.safeParse({
      resource: params.get("resource"),
      before: before === null ? undefined : Number(before),
    })
    if (!parsed.success) return json({ error: "Paramètres de liste invalides." }, 400)
    return json(await listModerationItems(parsed.data))
  }

  if (request.method !== "POST") {
    return Response.json({ error: "Méthode non autorisée." }, {
      status: 405,
      headers: { "Cache-Control": "no-store", Allow: "GET, POST" },
    })
  }

  const body: unknown = await request.json().catch(() => null)
  const parsed = moderationActionSchema.safeParse(body)
  if (!parsed.success) return json({ error: "Action de modération invalide." }, 400)
  const result = await moderateItem(parsed.data)
  return result ? json(result) : json({ error: "Élément introuvable." }, 404)
}
