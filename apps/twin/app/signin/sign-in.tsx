"use client"

import { PERSONA_OPTIONS, useSignInChoice } from "@capitcalc/pims-ui"
import { Box } from "lucide-react"

import { SIGNIN_MESSAGE } from "@/lib/signin"

/** The popup: pick a demo persona, hand a one-time code to this app's frame, close. */
export function SignIn() {
  const { choose, error, busy, hydrated } = useSignInChoice(SIGNIN_MESSAGE, "3D Model")

  return (
    <main className="flex min-h-svh flex-col bg-[var(--background)]">
      <div className="flex h-11 items-center gap-2 border-b border-[var(--border)] bg-white px-4 text-[14px] font-medium">
        <Box className="size-4" aria-hidden /> 3D Model
      </div>
      <div className="flex flex-col gap-3 p-6">
        <h1 className="text-[17px] font-semibold">Sign in</h1>
        <p className="text-[var(--muted-foreground)]">Choose the account to continue with.</p>
        <div className="flex flex-col gap-2">
          {PERSONA_OPTIONS.map((p) => (
            <button
              key={p.key}
              type="button"
              onClick={() => choose(p.key)}
              disabled={!hydrated || busy !== null}
              className="h-9 rounded-md border border-[var(--border-strong)] bg-white px-3 text-left text-[13px] transition-colors hover:bg-[var(--muted)] active:scale-[0.99]"
            >
              {p.label}
            </button>
          ))}
        </div>
        {error && <p className="text-[#c0271f]">{error}</p>}
      </div>
    </main>
  )
}
