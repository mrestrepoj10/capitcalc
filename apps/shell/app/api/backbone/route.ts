// The tag command bar's index: tags and aliases from the backbone. The shell's server asks
// Convex with its own key (SHELL_SERVER_KEY), which never leaves this server; the browser
// gets the index and nothing else. Held in memory for ten minutes.
import type { IndexPayload } from "@/lib/search"

const TTL_MS = 10 * 60_000
let cached: { at: number; payload: Promise<IndexPayload> } | null = null

async function load(): Promise<IndexPayload> {
  const url = process.env.CONVEX_URL
  const key = process.env.SHELL_SERVER_KEY
  if (!url || !key) throw new Error("CONVEX_URL and SHELL_SERVER_KEY must be set for the shell's search")
  const response = await fetch(`${url}/api/query`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ path: "backbone:searchIndex", args: { key }, format: "json" }),
    cache: "no-store",
  })
  const body = (await response.json()) as { status: "success"; value: IndexPayload } | { status: "error"; errorMessage: string }
  if (body.status !== "success") throw new Error(`backbone:searchIndex refused: ${body.errorMessage}`)
  return body.value
}

export async function GET() {
  if (!cached || Date.now() - cached.at > TTL_MS) {
    const payload = load()
    cached = { at: Date.now(), payload }
    payload.catch(() => (cached = null))
  }
  try {
    return Response.json(await cached.payload, { headers: { "cache-control": "private, max-age=600" } })
  } catch (error) {
    console.error(error instanceof Error ? error.message : "backbone index failed")
    return Response.json({ error: "the backbone is unavailable" }, { status: 502 })
  }
}
