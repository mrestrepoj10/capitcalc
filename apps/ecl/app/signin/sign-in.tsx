"use client"

import { PERSONA_OPTIONS, useSignInChoice } from "@capitcalc/pims-ui"

import { SIGNIN_MESSAGE } from "@/lib/signin"

/** The popup: pick a demo persona, hand a one-time code to this app's frame, close. */
export function SignIn() {
  const { choose, error, busy, hydrated } = useSignInChoice(SIGNIN_MESSAGE, "ECL")

  return (
    <main className="flex min-h-svh flex-col bg-background text-[13px]">
      <div className="flex h-10 items-center border-b border-border px-4 font-medium tracking-tight">Engineering Class Library</div>
      <div className="flex flex-col gap-3 p-6">
        <h1 className="text-[17px] font-semibold">Sign in</h1>
        <p className="text-muted-foreground">Choose the account to continue with.</p>
        <div className="flex flex-col gap-2">
          {PERSONA_OPTIONS.map((p) => (
            <button
              key={p.key}
              type="button"
              onClick={() => choose(p.key)}
              disabled={!hydrated || busy !== null}
              className="h-9 rounded-md border border-border-strong bg-background px-3 text-left transition-[background-color,transform] duration-150 hover:bg-muted active:scale-[0.99]"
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
