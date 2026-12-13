import { sessionView } from "@/lib/personas"
import { currentPersona } from "@/lib/session"

export async function GET() {
  return Response.json(sessionView(await currentPersona()), {
    headers: { "cache-control": "no-store" },
  })
}
