"use client"

import { useEffect, useRef, useState, useSyncExternalStore } from "react"

const noSubscribe = () => () => {}
/** False until the page has hydrated, so a click never lands on an inert server-rendered button. */
export function useHydrated() {
  return useSyncExternalStore(noSubscribe, () => true, () => false)
}

/** What the browser may know about a session. Never the cookie value. */
export type SessionView =
  | { state: "signed-out" }
  | { state: "signed-in"; persona: string; displayName: string; canSubmit: boolean; canApprove: boolean }

export const PERSONA_OPTIONS = [
  { key: "package-engineer", label: "Package engineer" },
  { key: "project-reviewer", label: "Project reviewer" },
  { key: "approver", label: "Approver" },
  { key: "planner", label: "Planner" },
] as const

/**
 * The app's own sign-out and quick sign-in, for the shell's commands (see usePanel). One app
 * per page, so one slot. Both go through the app's own server; the shell never sees a code or
 * a session.
 */
export const sessionControl: {
  signOut: (() => Promise<void>) | null
  signIn: ((persona: string) => Promise<{ changed: boolean; displayName: string }>) | null
} = { signOut: null, signIn: null }

const post = (path: string, body?: unknown) =>
  fetch(path, {
    method: "POST",
    credentials: "include",
    ...(body === undefined ? {} : { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
  })

/**
 * The framed app opens its own /signin popup; the popup posts a one-time code to windows on
 * this same origin only, and the app's server redeems it for its session cookie. A popup the
 * workspace opened for a persona switch reaches this frame the same way, so the listener stays
 * up for the life of the page and accepts a code only from this app's own origin.
 */
export function usePopupSignIn(messageType: string, onSession: (session: SessionView) => void) {
  const [error, setError] = useState<string | null>(null)
  const latest = useRef(onSession)
  useEffect(() => {
    latest.current = onSession
  })
  /** The app's own sign-in and sign-out run one at a time, in the order they were asked for. */
  const queue = useRef<Promise<unknown>>(Promise.resolve())
  const serial = <T,>(task: () => Promise<T>): Promise<T> => {
    const run = queue.current.then(task, task)
    queue.current = run.catch(() => null)
    return run
  }

  /** Redeems a one-time code with this app's server, which sets its partitioned session cookie. */
  async function exchange(code: string): Promise<SessionView | null> {
    const res = await post("/api/auth/exchange", { code })
    return res.ok ? ((await res.json()) as SessionView) : null
  }

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return
      const data = event.data as { type?: unknown; code?: unknown }
      if (data?.type !== messageType || typeof data.code !== "string") return
      const code = data.code
      setError(null)
      // The session this code replaces ends in the same step, so no sign-out can land after it.
      void serial(async () => {
        await post("/api/auth/signout")
        const session = await exchange(code)
        if (!session) return setError("Sign-in failed. Try again.")
        latest.current(session)
      })
    }
    window.addEventListener("message", onMessage)
    return () => window.removeEventListener("message", onMessage)
  }, [messageType])

  function signIn() {
    setError(null)
    const popup = window.open("/signin", `${messageType}-popup`, "popup,width=440,height=560")
    if (!popup) setError("The browser blocked the sign-in window.")
  }

  /** Ends the session with the app's own server. */
  function signOut() {
    return serial(async () => {
      await post("/api/auth/signout")
      latest.current({ state: "signed-out" })
    })
  }

  /**
   * Quick sign-in, asked by the shell: the sign-in window's own two calls, made by this frame.
   * The app's server mints a one-time code for the persona and redeems it for its session
   * cookie, partitioned under the site that frames it; the code never leaves this frame. A
   * session for another persona is ended with the server first; one for this persona is kept.
   */
  function signInAs(persona: string) {
    return serial(async () => {
      const current = (await (await fetch("/api/session", { credentials: "include" })).json()) as SessionView
      if (current.state === "signed-in" && current.persona === persona) return { changed: false, displayName: current.displayName }
      if (current.state === "signed-in") await post("/api/auth/signout")
      const minted = await post("/api/auth/code", { persona })
      if (!minted.ok) throw new Error(`the app's server refused the sign-in (${minted.status})`)
      const session = await exchange(((await minted.json()) as { code: string }).code)
      if (session?.state !== "signed-in") throw new Error("the app's server refused the sign-in code")
      setError(null)
      latest.current(session)
      return { changed: true, displayName: session.displayName }
    })
  }

  useEffect(() => {
    sessionControl.signOut = signOut
    sessionControl.signIn = signInAs
    return () => {
      sessionControl.signOut = null
      sessionControl.signIn = null
    }
  })
  return { signIn, signOut, error }
}

/**
 * Hand the one-time code to this app's own frame. Opened by the frame, the opener is that
 * frame. Opened by the workspace for a persona switch, the frame is one of the opener's
 * frames. The target origin is this app's, so the browser delivers the code to no other window:
 * never to the workspace, never to another app.
 */
function deliverCode(messageType: string, code: string) {
  const opener = window.opener as Window
  const message = { type: messageType, code }
  opener.postMessage(message, window.location.origin)
  for (let i = 0; i < opener.length; i++) opener[i]!.postMessage(message, window.location.origin)
}

/**
 * The popup's logic: mint a code with the app's own server, deliver it, close. A `persona` in
 * the URL is a login hint (the persona the presenter picked in the workspace), never a
 * credential: the app's server still mints the code, and only this app's frame receives it.
 */
export function useSignInChoice(messageType: string, product: string) {
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const hydrated = useHydrated()

  async function choose(persona: string) {
    if (!window.opener) return setError(`Open this window from the ${product} panel.`)
    setBusy(persona)
    const res = await fetch("/api/auth/code", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ persona }),
    })
    if (!res.ok) {
      setBusy(null)
      return setError("Sign-in failed. Try again.")
    }
    const { code } = (await res.json()) as { code: string }
    deliverCode(messageType, code)
    window.close()
  }

  const hinted = useRef(false)
  useEffect(() => {
    if (!hydrated || hinted.current) return
    hinted.current = true
    const hint = new URLSearchParams(window.location.search).get("persona")
    if (PERSONA_OPTIONS.some((p) => p.key === hint)) void choose(hint!)
  })

  return { choose, error, busy, hydrated }
}

/** The popup page: pick a demo persona, hand the code to the app's frame, close. */
export function PersonaPicker({ product, messageType }: { product: string; messageType: string }) {
  const { choose, error, busy, hydrated } = useSignInChoice(messageType, product)

  return (
    <main className="pims flex min-h-svh flex-col">
      <div className="flex h-11 items-center bg-[var(--pims-bar)] px-4 text-[15px] text-white">{product}</div>
      <div className="flex flex-col gap-3 p-6">
        <h1 className="text-[18px] font-semibold">Sign in</h1>
        <p className="text-[var(--pims-muted)]">Choose the account to continue with.</p>
        <div className="flex flex-col gap-2">
          {PERSONA_OPTIONS.map((p) => (
            <button
              key={p.key}
              type="button"
              onClick={() => choose(p.key)}
              disabled={!hydrated || busy !== null}
              aria-busy={busy === p.key || undefined}
              className="h-9 rounded-[3px] border border-[var(--pims-accent)] bg-white px-3 text-left text-[14px] text-[var(--pims-accent)] hover:bg-[var(--pims-hover)] aria-busy:bg-[var(--pims-hover)]"
            >
              {p.label}
            </button>
          ))}
        </div>
        {error && <p className="text-[var(--pims-danger)]">{error}</p>}
      </div>
    </main>
  )
}
