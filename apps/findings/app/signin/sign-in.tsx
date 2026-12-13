"use client"

import { PERSONA_OPTIONS, useHydrated } from "@capitcalc/pims-ui"
import { useState } from "react"

import { SIGNIN_MESSAGE } from "@/lib/signin"

/** The popup: pick a demo persona, hand a one-time code to the opener on this origin, close. */
export function SignIn() {
  const [error, setError] = useState<string | null>(null)
  const hydrated = useHydrated()

  async function choose(persona: string) {
    if (!window.opener) return setError("Open this window from the Validation findings panel.")
    const res = await fetch("/api/auth/code", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ persona }),
    })
    if (!res.ok) return setError("Sign-in failed. Try again.")
    const { code } = (await res.json()) as { code: string }
    // Only this app's own frame (same origin) can receive the code.
    ;(window.opener as Window).postMessage({ type: SIGNIN_MESSAGE, code }, window.location.origin)
    window.close()
  }

  return (
    <main className="flex min-h-svh flex-col bg-background text-[13px]">
      <div className="flex h-10 items-center border-b border-border px-4 font-medium tracking-tight">Validation findings</div>
      <div className="flex flex-col gap-3 p-6">
        <h1 className="text-[15px] font-semibold">Sign in</h1>
        <p className="text-muted-foreground">Choose the account to continue with.</p>
        <div className="flex flex-col gap-2">
          {PERSONA_OPTIONS.map((p) => (
            <button
              key={p.key}
              type="button"
              onClick={() => choose(p.key)}
              disabled={!hydrated}
              className="press hover-muted h-9 rounded-md border border-border-strong bg-background px-3 text-left"
            >
              {p.label}
            </button>
          ))}
        </div>
        {error && <p className="text-warn">{error}</p>}
      </div>
    </main>
  )
}
