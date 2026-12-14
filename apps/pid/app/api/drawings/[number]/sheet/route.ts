import { readFile } from "node:fs/promises"
import { join } from "node:path"

import { api } from "@capitcalc/backend/api"
import { errorResponse } from "@capitcalc/backend/server"

import { pid } from "@/lib/backend"

const FILE = /^[A-Z0-9-]+\.svg$/

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")

/**
 * A generated sheet, for a signed-in session only. Its value labels are driven by the database, as
 * SmartPlant's are: a label a later data drop changed shows the drop's value.
 */
export async function GET(_request: Request, ctx: RouteContext<"/api/drawings/[number]/sheet">) {
  const { number } = await ctx.params
  try {
    const [file, drops] = await Promise.all([pid.backend.query(api.pid.sheetFile, { number }), pid.backend.query(api.pid.dropList, {})])
    if (!FILE.test(file)) return Response.json({ error: "bad sheet file" }, { status: 500 })
    let svg = await readFile(join(process.cwd(), "drawings", file), "utf8")
    for (const change of drops.filter((d) => d.status === "applied").flatMap((d) => d.changes.filter((c) => c.drawing === number))) {
      const label = new RegExp(`(data-key="${escape(change.tag)}:${escape(change.key)}"[^>]*>)([^<]*)`, "g")
      svg = svg.replace(label, (_, open: string, text: string) => open + text.replace(String(change.from), String(change.to)))
    }
    return new Response(svg, {
      headers: { "content-type": "image/svg+xml", "cache-control": "private, no-cache" },
    })
  } catch (error) {
    return errorResponse(error)
  }
}
