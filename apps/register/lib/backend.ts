import "server-only"

import { appBackend, authRoutes } from "@capitcalc/backend/server"

/** The Asset Register's own backend: its Convex functions, its key, its session cookie. */
export const register = {
  backend: appBackend("register"),
  auth: authRoutes("register"),
}

export const SIGNIN_MESSAGE = "capitcalc-register.signin-code"
