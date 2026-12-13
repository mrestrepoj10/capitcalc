import { readFile } from "node:fs/promises"
import { join } from "node:path"

import { api } from "@capitcalc/backend/api"
import { errorResponse } from "@capitcalc/backend/server"

import { docs } from "@/lib/backend"

const FILE = /^[A-Z0-9-]+-\d+\.png$/

/** A preview page image, for a signed-in session only. */
export async function GET(_request: Request, ctx: RouteContext<"/api/preview/[number]/[page]">) {
  const { number, page } = await ctx.params
  try {
    const file = await docs.backend.query(api.docs.previewPage, { number, page: Number(page) })
    if (!FILE.test(file)) return Response.json({ error: "bad preview file" }, { status: 500 })
    const bytes = await readFile(join(process.cwd(), "previews", file))
    return new Response(new Uint8Array(bytes), {
      headers: { "content-type": "image/png", "cache-control": "private, max-age=300" },
    })
  } catch (error) {
    return errorResponse(error)
  }
}
