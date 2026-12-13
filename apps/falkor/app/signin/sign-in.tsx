"use client"

import { PERSONA_OPTIONS, useSignInChoice } from "@capitcalc/pims-ui"

import { SIGNIN_MESSAGE } from "@/lib/signin"

/** The popup: pick a demo persona, hand a one-time code to this app's frame, close. */
export function SignIn() {
  const { choose, error, busy, hydrated } = useSignInChoice(SIGNIN_MESSAGE, "Falkor Surface")

  return (
    <main className="flex min-h-svh flex-col bg-bg text-[13px]">
      <div className="flex h-10 items-center border-b border-line px-4 font-medium tracking-tight">Surface</div>
      <div className="flex flex-col gap-3 p-6">
        <h1 className="text-[17px] font-semibold">Sign in</h1>
        <p className="text-muted-fg">Choose the account to continue with.</p>
        <div className="flex flex-col gap-2">
          {PERSONA_OPTIONS.map((p) => (
            <button
              key={p.key}
              type="button"
              onClick={() => choose(p.key)}
              disabled={!hydrated || busy !== null}
              className="h-9 rounded-md border border-line-strong bg-surface px-3 text-left transition-colors hover:bg-hover active:scale-[0.99]"
            >
              {p.label}
            </button>
          ))}
        </div>
        {error && <p className="text-red">{error}</p>}
      </div>
    </main>
  )
}
