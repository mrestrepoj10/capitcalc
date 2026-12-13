import "server-only"

import { createHmac, randomBytes, timingSafeEqual } from "node:crypto"
import { cookies, headers } from "next/headers"
import { z } from "zod"

import { PersonaKey, personas } from "@/lib/personas"

const SESSION_COOKIE = "register_session"
const CODE_TTL_MS = 60_000
const SESSION_TTL_S = 8 * 60 * 60

const Code = z.object({
  kind: z.literal("code"),
  persona: PersonaKey,
  exp: z.number(),
  nonce: z.string(),
})
const Session = z.object({
  kind: z.literal("session"),
  persona: PersonaKey,
  exp: z.number(),
  sid: z.string(),
})

function secret(): Buffer {
  const value = process.env.REGISTER_SESSION_SECRET
  if (!value || value.length < 32)
    throw new Error(
      "REGISTER_SESSION_SECRET is missing or shorter than 32 chars"
    )
  return Buffer.from(value)
}

function sign(body: string): Buffer {
  return createHmac("sha256", secret()).update(body).digest()
}

function seal(payload: z.infer<typeof Code> | z.infer<typeof Session>): string {
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url")
  return `${body}.${sign(body).toString("base64url")}`
}

function unseal<T extends z.ZodType<{ exp: number }>>(
  token: string,
  schema: T
): z.infer<T> | null {
  const [body, mac, extra] = token.split(".")
  if (!body || !mac || extra !== undefined) return null
  const given = Buffer.from(mac, "base64url")
  const expected = sign(body)
  if (given.length !== expected.length || !timingSafeEqual(given, expected))
    return null
  let json: unknown
  try {
    json = JSON.parse(Buffer.from(body, "base64url").toString())
  } catch {
    return null
  }
  const parsed = schema.safeParse(json)
  if (!parsed.success || parsed.data.exp < Date.now()) return null
  return parsed.data
}

// Spent one-time codes. Process memory is enough on one dev server; a deployment
// with several instances needs a shared store (Convex) to make reuse impossible.
const spent: Map<string, number> = ((
  globalThis as { __registerSpentCodes?: Map<string, number> }
).__registerSpentCodes ??= new Map())

export function mintCode(persona: PersonaKey): string {
  return seal({
    kind: "code",
    persona,
    exp: Date.now() + CODE_TTL_MS,
    nonce: randomBytes(16).toString("base64url"),
  })
}

/** Redeem a one-time code and set the partitioned session cookie. Returns the persona or null. */
export async function redeemCode(code: string): Promise<PersonaKey | null> {
  const claim = unseal(code, Code)
  if (!claim || spent.has(claim.nonce)) return null
  const now = Date.now()
  for (const [nonce, exp] of spent) if (exp < now) spent.delete(nonce)
  spent.set(claim.nonce, claim.exp)

  const token = seal({
    kind: "session",
    persona: claim.persona,
    exp: now + SESSION_TTL_S * 1000,
    sid: randomBytes(16).toString("base64url"),
  })
  ;(await cookies()).set({
    name: SESSION_COOKIE,
    value: token,
    ...cookieAttributes,
    maxAge: SESSION_TTL_S,
  })
  return claim.persona
}

export async function clearSession() {
  ;(await cookies()).set({
    name: SESSION_COOKIE,
    value: "",
    ...cookieAttributes,
    maxAge: 0,
  })
}

export async function currentPersona(): Promise<PersonaKey | null> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value
  return token ? (unseal(token, Session)?.persona ?? null) : null
}

export async function currentAccess() {
  const persona = await currentPersona()
  return persona ? personas[persona].access : null
}

/** Auth endpoints answer only the app's own pages, never a cross-site caller. */
export async function isSameOrigin(): Promise<boolean> {
  return (await headers()).get("sec-fetch-site") === "same-origin"
}

const cookieAttributes = {
  path: "/",
  httpOnly: true,
  secure: true,
  sameSite: "none",
  partitioned: true,
} as const
