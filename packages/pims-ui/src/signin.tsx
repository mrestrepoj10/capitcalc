"use client"

import { useState, useSyncExternalStore } from "react"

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
 * The framed app opens its own /signin popup; the popup posts a one-time code back to
 * this same origin only, and the app's server redeems it for its session cookie.
 */
export function usePopupSignIn(messageType: string, onSession: (session: SessionView) => void) {
  const [error, setError] = useState<string | null>(null)

  function signIn() {
    setError(null)
    const popup = window.open("/signin", `${messageType}-popup`, "popup,width=440,height=560")
    if (!popup) return setError("The browser blocked the sign-in window.")
    const onMessage = async (event: MessageEvent) => {
      if (event.origin !== window.location.origin || event.source !== popup) return
      const data = event.data as { type?: unknown; code?: unknown }
      if (data?.type !== messageType || typeof data.code !== "string") return
      window.removeEventListener("message", onMessage)
      const res = await fetch("/api/auth/exchange", {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ code: data.code }),
      })
      if (!res.ok) return setError("Sign-in failed. Try again.")
      onSession((await res.json()) as SessionView)
    }
    window.addEventListener("message", onMessage)
  }

  async function signOut() {
    await fetch("/api/auth/signout", { method: "POST", credentials: "include" })
    onSession({ state: "signed-out" })
  }

  return { signIn, signOut, error }
}

/** The popup page: pick a demo persona, hand the code to the opener, close. */
export function PersonaPicker({ product, messageType }: { product: string; messageType: string }) {
  const [error, setError] = useState<string | null>(null)
  const hydrated = useHydrated()

  async function choose(persona: string) {
    if (!window.opener) return setError(`Open this window from the ${product} panel.`)
    const res = await fetch("/api/auth/code", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ persona }),
    })
    if (!res.ok) return setError("Sign-in failed. Try again.")
    const { code } = (await res.json()) as { code: string }
    // Only this app's own frame (same origin) can receive the code.
    ;(window.opener as Window).postMessage({ type: messageType, code }, window.location.origin)
    window.close()
  }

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
              disabled={!hydrated}
              className="h-9 rounded-[3px] border border-[var(--pims-accent)] bg-white px-3 text-left text-[14px] text-[var(--pims-accent)] hover:bg-[var(--pims-hover)]"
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
