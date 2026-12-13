import { readFile } from "node:fs/promises"
import { join } from "node:path"

import { api } from "@capitcalc/backend/api"
import { errorResponse } from "@capitcalc/backend/server"

import { pid } from "@/lib/backend"

const FILE = /^[A-Z0-9-]+\.svg$/

/** A generated sheet, for a signed-in session only. */
export async function GET(_request: Request, ctx: RouteContext<"/api/drawings/[number]/sheet">) {
  const { number } = await ctx.params
  try {
    const file = await pid.backend.query(api.pid.sheetFile, { number })
    if (!FILE.test(file)) return Response.json({ error: "bad sheet file" }, { status: 500 })
    const svg = await readFile(join(process.cwd(), "drawings", file))
    return new Response(new Uint8Array(svg), {
      headers: { "content-type": "image/svg+xml", "cache-control": "private, max-age=300" },
    })
  } catch (error) {
    return errorResponse(error)
  }
}
