// Sign-in for every source app: the popup asks its app's server for a one-time code,
// the framed app redeems it once for a session. Both live here, so a code is single-use
// across every server instance (a mutation is one serializable transaction).
import { v } from "convex/values"

import { mutation, query } from "./_generated/server"
import { fail, findSession, isPersona, PERSONAS, randomToken, requireServer, sha256 } from "./access"
import { appName } from "./schema"

const CODE_TTL_MS = 60_000
const SESSION_TTL_MS = 8 * 60 * 60 * 1000

export const mintCode = mutation({
  args: { app: appName, key: v.string(), persona: v.string() },
  handler: async (ctx, { app, key, persona }) => {
    await requireServer(app, key)
    if (!isPersona(persona)) return fail("invalid", "unknown persona")
    const code = randomToken()
    await ctx.db.insert("auth_codes", {
      app,
      persona,
      codeHash: await sha256(code),
      expiresAt: Date.now() + CODE_TTL_MS,
      spentAt: null,
    })
    return code
  },
})

export const redeemCode = mutation({
  args: { app: appName, key: v.string(), code: v.string() },
  handler: async (ctx, { app, key, code }) => {
    await requireServer(app, key)
    const now = Date.now()
    const codeHash = await sha256(code)
    const row = await ctx.db
      .query("auth_codes")
      .withIndex("by_hash", (q) => q.eq("codeHash", codeHash))
      .first()
    if (!row || row.app !== app || row.spentAt !== null || row.expiresAt < now || !isPersona(row.persona)) {
      return fail("unauthenticated", "code invalid, expired or already used")
    }
    await ctx.db.patch(row._id, { spentAt: now })
    const token = randomToken()
    await ctx.db.insert("auth_sessions", {
      app,
      persona: row.persona,
      tokenHash: await sha256(token),
      expiresAt: now + SESSION_TTL_MS,
    })
    return { token, persona: row.persona, displayName: PERSONAS[row.persona], maxAgeSeconds: SESSION_TTL_MS / 1000 }
  },
})

export const endSession = mutation({
  args: { app: appName, key: v.string(), session: v.string() },
  handler: async (ctx, { app, key, session }) => {
    await requireServer(app, key)
    const tokenHash = await sha256(session)
    const row = await ctx.db
      .query("auth_sessions")
      .withIndex("by_hash", (q) => q.eq("tokenHash", tokenHash))
      .first()
    if (row && row.app === app) await ctx.db.delete(row._id)
  },
})

/** The session behind a cookie, or null. Never returns the token. */
export const whoami = query({
  args: { app: appName, key: v.string(), session: v.string() },
  handler: async (ctx, { app, key, session }) => {
    await requireServer(app, key)
    const found = await findSession(ctx, app, session)
    if (!found) return null
    return {
      persona: found.persona,
      displayName: found.displayName,
      canSubmit: found.can("submit"),
      canApprove: found.can("approve"),
    }
  },
})
