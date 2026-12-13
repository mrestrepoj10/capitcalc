import { isSameOrigin } from "@capitcalc/backend/server"

import { json, withSession } from "@/lib/backend"

const TOKEN_URL = "https://developer.api.autodesk.com/authentication/v2/token"
const REFRESH_MARGIN_MS = 5 * 60_000

let cached: { accessToken: string; expiresAt: number } | null = null

/**
 * A 2-legged APS token that can only read viewables, for this app's own page and a
 * signed-in session. It travels only in this response body and the viewer's request
 * headers to APS: never a URL, a contract message or a log line.
 */
export async function GET() {
  if (!(await isSameOrigin())) return json({ error: "same-origin only" }, { status: 403 })
  return withSession(async () => {
    if (!cached || cached.expiresAt - REFRESH_MARGIN_MS < Date.now()) {
      const id = process.env.APS_CLIENT_ID
      const secret = process.env.APS_CLIENT_SECRET
      if (!id || !secret) return json({ error: "the model service is not configured" }, { status: 503 })
      const response = await fetch(TOKEN_URL, {
        method: "POST",
        headers: { Authorization: `Basic ${btoa(`${id}:${secret}`)}`, "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ grant_type: "client_credentials", scope: "viewables:read" }),
        cache: "no-store",
      }).catch(() => null)
      if (!response?.ok) {
        console.error(`APS token request failed: ${response ? response.status : "network error"}`)
        return json({ error: "the model service is unavailable" }, { status: 503 })
      }
      const body = (await response.json()) as { access_token: string; expires_in: number }
      cached = { accessToken: body.access_token, expiresAt: Date.now() + body.expires_in * 1000 }
    }
    return json({ accessToken: cached.accessToken, expiresInSeconds: Math.floor((cached.expiresAt - Date.now()) / 1000) })
  })
}
