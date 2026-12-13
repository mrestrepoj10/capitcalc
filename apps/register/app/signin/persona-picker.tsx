"use client"

import { useState } from "react"

import { SIGNIN_MESSAGE } from "@/lib/signin-message"
import { Button } from "@/components/ui/button"
import { PersonaKey, type Persona } from "@/lib/personas"

export function PersonaPicker({
  personas,
}: {
  personas: Record<PersonaKey, Persona>
}) {
  const [error, setError] = useState<string | null>(null)

  async function choose(persona: PersonaKey) {
    if (!window.opener)
      return setError("Open this window from the Asset Register panel.")
    const res = await fetch("/api/auth/code", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ persona }),
    })
    if (!res.ok) return setError("Sign-in failed. Try again.")
    const { code } = (await res.json()) as { code: string }
    // Only this app's own frame (same origin) can receive the code.
    ;(window.opener as Window).postMessage(
      { type: SIGNIN_MESSAGE, code },
      window.location.origin
    )
    window.close()
  }

  return (
    <div className="flex flex-col gap-2">
      {PersonaKey.options.map((key) => {
        const persona = personas[key]
        return (
          <Button
            key={key}
            variant="outline"
            disabled={!persona.available}
            onClick={() => choose(key)}
            className="justify-between"
          >
            <span>{persona.displayName}</span>
            <span className="text-xs text-muted-foreground">
              {persona.available
                ? persona.access === "write"
                  ? "write"
                  : "read-only"
                : "later"}
            </span>
          </Button>
        )
      })}
      {error && <p className="text-destructive">{error}</p>}
    </div>
  )
}
