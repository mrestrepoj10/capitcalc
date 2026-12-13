import "server-only"

import { appBackend, authRoutes } from "@capitcalc/backend/server"

/** The DMS's own backend: its Convex functions, its key, its session cookie. */
export const docs = {
  backend: appBackend("docs"),
  auth: authRoutes("docs"),
}
