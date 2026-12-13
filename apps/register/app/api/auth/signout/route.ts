import { clearSession, isSameOrigin } from "@/lib/session"

export async function POST() {
  if (!(await isSameOrigin()))
    return Response.json({ error: "same-origin only" }, { status: 403 })
  await clearSession()
  return Response.json({ state: "signed-out" })
}
