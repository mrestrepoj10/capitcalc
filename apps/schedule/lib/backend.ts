import "server-only"

import { appBackend, authRoutes, errorResponse } from "@capitcalc/backend/server"

/** Primavera's own backend: its Convex functions, its key, its session cookie. */
export const schedule = {
  backend: appBackend("schedule"),
  auth: authRoutes("schedule"),
}

const noStore = { "cache-control": "no-store" }

/** A read for the signed-in caller; a refusal keeps the backend's status and message. */
export async function read(load: () => Promise<unknown>): Promise<Response> {
  try {
    return Response.json(await load(), { headers: noStore })
  } catch (error) {
    return errorResponse(error)
  }
}
