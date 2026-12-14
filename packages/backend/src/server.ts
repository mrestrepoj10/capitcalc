// Server-side glue for a source app's Next.js server: its session cookie, and calls to
// its own Convex functions with its server key and the caller's session. Import only
// from route handlers and server components.
import "server-only"

import { ConvexHttpClient } from "convex/browser"
import { ConvexError } from "convex/values"
import type { FunctionArgs, FunctionReference, FunctionReturnType } from "convex/server"
import { cookies, headers } from "next/headers"

import { api } from "../convex/_generated/api.js"
import type { AppName } from "../convex/access"

export type { AppName }

const STATUS = { unauthenticated: 401, forbidden: 403, invalid: 400, not_found: 404, conflict: 409 } as const

/** A refusal from the app's own backend, with the HTTP status it maps to. */
export class BackendError extends Error {
  constructor(
    readonly status: number,
    message: string
  ) {
    super(message)
  }
}

function asBackendError(error: unknown): BackendError {
  if (error instanceof BackendError) return error
  if (error instanceof ConvexError) {
    const data = error.data as { code?: keyof typeof STATUS; message?: string }
    return new BackendError(STATUS[data.code ?? "invalid"] ?? 400, data.message ?? "refused")
  }
  if (error instanceof Error && error.message.includes("ArgumentValidationError")) return new BackendError(400, "invalid request")
  console.error(error)
  return new BackendError(502, "the service is unavailable")
}

export function errorResponse(error: unknown): Response {
  const e = asBackendError(error)
  return Response.json({ error: e.message }, { status: e.status, headers: { "cache-control": "no-store" } })
}

type Scoped<F extends FunctionReference<"query" | "mutation">> = Omit<FunctionArgs<F>, "key" | "session">

const cookieAttributes = { path: "/", httpOnly: true, secure: true, sameSite: "none", partitioned: true } as const

export function appBackend(app: AppName) {
  const cookieName = `${app}_session`
  const key = () => {
    const value = process.env[`${app.toUpperCase()}_SERVER_KEY`]
    if (!value) throw new Error(`${app.toUpperCase()}_SERVER_KEY is not set`)
    return value
  }
  const client = () => {
    const url = process.env.CONVEX_URL
    if (!url) throw new Error("CONVEX_URL is not set")
    return new ConvexHttpClient(url, { logger: false })
  }
  const session = async () => (await cookies()).get(cookieName)?.value ?? null
  const scoped = async () => {
    const token = await session()
    if (!token) throw new BackendError(401, "sign in first")
    return { key: key(), session: token }
  }

  return {
    async mintCode(persona: string): Promise<string> {
      try {
        return await client().mutation(api.auth.mintCode, { app, key: key(), persona })
      } catch (error) {
        throw asBackendError(error)
      }
    },

    /** Redeem a one-time code and set the app's partitioned session cookie. */
    async signIn(code: string) {
      try {
        const result = await client().mutation(api.auth.redeemCode, { app, key: key(), code })
        ;(await cookies()).set({ name: cookieName, value: result.token, ...cookieAttributes, maxAge: result.maxAgeSeconds })
        return { persona: result.persona, displayName: result.displayName }
      } catch (error) {
        throw asBackendError(error)
      }
    },

    async signOut() {
      const token = await session()
      if (token) await client().mutation(api.auth.endSession, { app, key: key(), session: token })
      ;(await cookies()).set({ name: cookieName, value: "", ...cookieAttributes, maxAge: 0 })
    },

    async whoami() {
      const token = await session()
      if (!token) return null
      return client().query(api.auth.whoami, { app, key: key(), session: token })
    },

    /** A function this app's server calls on its own authority, with its key and no session. */
    async system<F extends FunctionReference<"mutation">>(ref: F, args: Omit<FunctionArgs<F>, "key">): Promise<FunctionReturnType<F>> {
      try {
        return await client().mutation(ref, { ...args, key: key() } as FunctionArgs<F>)
      } catch (error) {
        throw asBackendError(error)
      }
    },

    /** A read this app's server makes on its own authority, with its key and no session. */
    async systemQuery<F extends FunctionReference<"query">>(ref: F, args: Omit<FunctionArgs<F>, "key">): Promise<FunctionReturnType<F>> {
      try {
        return await client().query(ref, { ...args, key: key() } as FunctionArgs<F>)
      } catch (error) {
        throw asBackendError(error)
      }
    },

    async query<F extends FunctionReference<"query">>(ref: F, args: Scoped<F>): Promise<FunctionReturnType<F>> {
      try {
        return await client().query(ref, { ...args, ...(await scoped()) } as FunctionArgs<F>)
      } catch (error) {
        throw asBackendError(error)
      }
    },

    async mutation<F extends FunctionReference<"mutation">>(ref: F, args: Scoped<F>): Promise<FunctionReturnType<F>> {
      try {
        return await client().mutation(ref, { ...args, ...(await scoped()) } as FunctionArgs<F>)
      } catch (error) {
        throw asBackendError(error)
      }
    },
  }
}

/** State-changing endpoints answer only the app's own pages, never a cross-site caller. */
export async function isSameOrigin(): Promise<boolean> {
  return (await headers()).get("sec-fetch-site") === "same-origin"
}

/** What the browser may know about its session. Never the cookie value. */
export async function sessionView(app: AppName) {
  const me = await appBackend(app).whoami()
  return me ? ({ state: "signed-in", ...me } as const) : ({ state: "signed-out" } as const)
}

const noStore = { "cache-control": "no-store" }

/** The four sign-in endpoints every source app serves, bound to that app. */
export function authRoutes(app: AppName) {
  const backend = appBackend(app)
  const body = async (request: Request) => (await request.json().catch(() => null)) as Record<string, unknown> | null
  return {
    /** Called by the sign-in popup. Returns a one-time code valid for 60 seconds. */
    async code(request: Request) {
      if (!(await isSameOrigin())) return Response.json({ error: "same-origin only" }, { status: 403 })
      const persona = (await body(request))?.persona
      if (typeof persona !== "string") return Response.json({ error: "unknown persona" }, { status: 400 })
      try {
        return Response.json({ code: await backend.mintCode(persona) }, { headers: noStore })
      } catch (error) {
        return errorResponse(error)
      }
    },
    /** Called by the framed app with the code the popup handed it. Sets the session cookie. */
    async exchange(request: Request) {
      if (!(await isSameOrigin())) return Response.json({ error: "same-origin only" }, { status: 403 })
      const code = (await body(request))?.code
      if (typeof code !== "string" || code.length > 256) return Response.json({ error: "code invalid, expired or already used" }, { status: 401 })
      try {
        await backend.signIn(code)
        return Response.json(await sessionView(app), { headers: noStore })
      } catch (error) {
        return errorResponse(error)
      }
    },
    async signout() {
      if (!(await isSameOrigin())) return Response.json({ error: "same-origin only" }, { status: 403 })
      await backend.signOut()
      return Response.json({ state: "signed-out" }, { headers: noStore })
    },
    async session() {
      return Response.json(await sessionView(app), { headers: noStore })
    },
  }
}
