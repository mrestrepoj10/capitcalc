// Who may call an app's functions, and what each persona may do there. Every public
// function takes the app's server key (only that app's server holds it) and, for data,
// the session token from the app's own cookie. A token is stored only as its hash.
import { ConvexError, v, type Infer } from "convex/values"

import type { QueryCtx } from "./_generated/server"
import type { appName } from "./schema"

export type AppName = Infer<typeof appName>

export const PERSONAS = {
  "package-engineer": "Package engineer",
  "project-reviewer": "Project reviewer",
  approver: "Approver",
  planner: "Planner",
} as const
export type Persona = keyof typeof PERSONAS
export const isPersona = (p: string): p is Persona => p in PERSONAS

type Permission = "read" | "submit" | "approve"

/** Each app grants its own rights. The shell never sees or decides these. */
export const RIGHTS: Record<AppName, Record<Persona, Permission[]>> = {
  register: {
    "package-engineer": ["read", "submit"],
    "project-reviewer": ["read"],
    approver: ["read", "approve"],
    planner: ["read"],
  },
  docs: {
    "package-engineer": ["read"],
    "project-reviewer": ["read"],
    approver: ["read"],
    planner: ["read"],
  },
  twin: {
    "package-engineer": ["read"],
    "project-reviewer": ["read"],
    approver: ["read"],
    planner: ["read"],
  },
  // Falkor Surface reads the committed seed through its own server; every persona may view it.
  falkor: {
    "package-engineer": ["read"],
    "project-reviewer": ["read"],
    approver: ["read"],
    planner: ["read"],
  },
  // The class library is read-only reference data served from the ECL's own server.
  ecl: {
    "package-engineer": ["read"],
    "project-reviewer": ["read"],
    approver: ["read"],
    planner: ["read"],
  },
  // Completions: the engineer completes check sheets and raises punch items; a completion
  // takes effect only when an approver accepts it, and never the person who submitted it.
  cms: {
    "package-engineer": ["read", "submit"],
    "project-reviewer": ["read"],
    approver: ["read", "submit", "approve"],
    planner: ["read"],
  },
  // Validation findings: the engineer proposes a validated value, an approver decides it, and
  // never the one who proposed it. The decision changes no source record.
  findings: {
    "package-engineer": ["read", "submit"],
    "project-reviewer": ["read"],
    approver: ["read", "submit", "approve"],
    planner: ["read"],
  },
  // Material tracking: a materials coordinator (the engineer or the planner) escalates a
  // constraint; an approver records the mitigation agreed with the stakeholders, and never on
  // an escalation they raised. Nothing here changes a source record.
  tracking: {
    "package-engineer": ["read", "submit"],
    "project-reviewer": ["read"],
    approver: ["read", "submit", "approve"],
    planner: ["read", "submit"],
  },
  // Primavera: the package engineer and the planner record progress (actual dates and percent
  // complete) on the current schedule; the reviewer and the approver read it. The baseline and the
  // what-if are read-only projects for everyone.
  schedule: {
    "package-engineer": ["read", "submit"],
    "project-reviewer": ["read"],
    approver: ["read"],
    planner: ["read", "submit"],
  },
  // P&ID edits belong to the engineering company that owns the database (RFP 3.4 step 6).
  pid: {
    "package-engineer": ["read"],
    "project-reviewer": ["read"],
    approver: ["read"],
    planner: ["read"],
  },
}

export type ErrorCode = "unauthenticated" | "forbidden" | "invalid" | "not_found" | "conflict"
export const fail = (code: ErrorCode, message: string): never => {
  throw new ConvexError({ code, message })
}

export const serverArgs = { key: v.string() }
export const sessionArgs = { key: v.string(), session: v.string() }

const encoder = new TextEncoder()

export async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(text))
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("")
}

export function randomToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32))
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")
}

/** The caller is this app's server (or the shell's): its key matches the one set on the deployment. */
export async function requireServer(app: AppName | "shell", key: string): Promise<void> {
  const expected = process.env[`${app.toUpperCase()}_SERVER_KEY`]
  if (!expected || expected.length < 32) fail("unauthenticated", `${app} server key is not configured`)
  const [a, b] = await Promise.all([sha256(key), sha256(expected!)])
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  if (diff !== 0) fail("unauthenticated", "unknown caller")
}

export interface Session {
  persona: Persona
  displayName: string
  can: (permission: Permission) => boolean
}

export async function findSession(ctx: QueryCtx, app: AppName, token: string): Promise<Session | null> {
  const tokenHash = await sha256(token)
  const row = await ctx.db
    .query("auth_sessions")
    .withIndex("by_hash", (q) => q.eq("tokenHash", tokenHash))
    .first()
  if (!row || row.app !== app || row.expiresAt < Date.now() || !isPersona(row.persona)) return null
  const persona = row.persona
  return { persona, displayName: PERSONAS[persona], can: (p) => RIGHTS[app][persona].includes(p) }
}

/** Server key, then a live session of this app. Every data function starts here. */
export async function authorize(
  ctx: QueryCtx,
  app: AppName,
  args: { key: string; session: string },
  permission: Permission = "read"
): Promise<Session> {
  await requireServer(app, args.key)
  const session = await findSession(ctx, app, args.session)
  if (!session) return fail("unauthenticated", "sign in first")
  if (!session.can(permission)) {
    const refusal = {
      read: "your role cannot open this",
      submit: `your role (${session.displayName}) has read-only access`,
      approve: `your role (${session.displayName}) cannot approve changes`,
    }
    return fail("forbidden", refusal[permission])
  }
  return session
}
