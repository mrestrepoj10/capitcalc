import "server-only"

import { appBackend, authRoutes } from "@capitcalc/backend/server"

/** The P&ID's own backend: its Convex functions, its key, its session cookie. */
export const pid = {
  backend: appBackend("pid"),
  auth: authRoutes("pid"),
}
