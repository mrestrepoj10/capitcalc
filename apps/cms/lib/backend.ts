import "server-only"

import { appBackend, authRoutes } from "@capitcalc/backend/server"

/** The CMS's own backend: its Convex functions, its key, its session cookie. */
export const cms = {
  backend: appBackend("cms"),
  auth: authRoutes("cms"),
}

export const SIGNIN_MESSAGE = "capitcalc-cms.signin-code"
