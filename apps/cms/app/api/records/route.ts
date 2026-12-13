import { api } from "@capitcalc/backend/api"
import { errorResponse } from "@capitcalc/backend/server"

import { cms } from "@/lib/backend"

/** The check sheets and punch items of one tag (?tag=) or one sub-system (?subsystem=). */
export async function GET(request: Request) {
  const params = new URL(request.url).searchParams
  const tag = params.get("tag")
  const subsystem = params.get("subsystem")
  if (!tag === !subsystem) return Response.json({ error: "give a tag or a subsystem" }, { status: 400 })
  try {
    const result = await cms.backend.query(api.cms.records, tag ? { scope: "tag", id: tag } : { scope: "subsystem", id: subsystem! })
    return Response.json(result, { headers: { "cache-control": "no-store" } })
  } catch (error) {
    return errorResponse(error)
  }
}
