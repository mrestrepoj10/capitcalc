"use client"

import { PERSONA_OPTIONS, useSignInChoice } from "@capitcalc/pims-ui"

import { SIGNIN_MESSAGE } from "@/lib/signin"

/** The popup: pick a demo persona, hand a one-time code to this app's frame, close. */
export function SignIn() {
  const { choose, error, busy, hydrated } = useSignInChoice(SIGNIN_MESSAGE, "Primavera")

  return (
    <main className="flex min-h-svh flex-col bg-[var(--p6-panel)]">
      <div className="flex h-10 items-center bg-[var(--p6-band)] px-4 text-[13px] text-[var(--p6-band-text)]">
        <span className="font-semibold">Primavera</span>
        <span className="ml-1.5 opacity-80">P6 EPPM</span>
      </div>
      <div className="m-6 flex flex-col gap-3 rounded-[3px] border border-[var(--p6-border)] bg-white p-5">
        <h1 className="text-[15px] font-semibold">Sign in</h1>
        <p className="text-[var(--p6-muted)]">Choose the account to continue with.</p>
        <div className="flex flex-col gap-1.5">
          {PERSONA_OPTIONS.map((p) => (
            <button
              key={p.key}
              type="button"
              onClick={() => choose(p.key)}
              disabled={!hydrated || busy !== null}
              aria-busy={busy === p.key || undefined}
              className="press hoverable h-8 rounded-[3px] border border-[var(--p6-border-strong)] bg-white px-3 text-left text-[13px] disabled:opacity-60"
            >
              {p.label}
            </button>
          ))}
        </div>
        {error && <p className="text-[var(--p6-bad-text)]">{error}</p>}
      </div>
    </main>
  )
}
