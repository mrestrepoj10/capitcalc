"use client"

import { useEffect, useRef, useState } from "react"
import {
  createPanelClient,
  PanelId,
  type PanelClient,
  type PanelStatus,
} from "@capitcalc/contract"

import { Button } from "@/components/ui/button"
import type { SessionView } from "@/lib/personas"

const PANEL_ID = PanelId.parse("register")
import { SIGNIN_MESSAGE } from "@/lib/signin-message"

type UpdateResult = { status: number; message: string } | null

function statusOf(session: SessionView): PanelStatus {
  return {
    auth:
      session.state === "signed-in"
        ? { state: "signed-in", persona: { displayName: session.displayName } }
        : { state: "signed-out" },
    health: "ok",
  }
}

export function RegisterPanel({
  shellOrigin,
  initialSession,
  initialRemarks,
}: {
  shellOrigin: string | null
  initialSession: SessionView
  initialRemarks: string | null
}) {
  const [session, setSession] = useState(initialSession)
  const [remarks, setRemarks] = useState(initialRemarks ?? "")
  const [draft, setDraft] = useState(initialRemarks ?? "")
  const [result, setResult] = useState<UpdateResult>(null)
  const [error, setError] = useState<string | null>(null)
  const client = useRef<PanelClient | null>(null)

  useEffect(() => {
    if (!shellOrigin || window.parent === window) return
    const c = createPanelClient({ id: PANEL_ID, shellOrigin })
    c.send("panel.hello", {
      id: PANEL_ID,
      title: "Asset Register",
      kind: "live",
      subscribes: ["context.select"],
      contractVersions: [1],
    })
    client.current = c
  }, [shellOrigin])

  useEffect(() => {
    client.current?.send("panel.status", statusOf(session))
  }, [session])

  async function adopt(next: SessionView) {
    setSession(next)
    setResult(null)
    if (next.state === "signed-in") {
      const res = await fetch("/api/remarks", { credentials: "include" })
      const value = res.ok
        ? ((await res.json()) as { remarks: string }).remarks
        : ""
      setRemarks(value)
      setDraft(value)
    }
  }

  function signIn() {
    setError(null)
    const popup = window.open(
      "/signin",
      "capitcalc-register-signin",
      "popup,width=420,height=520"
    )
    if (!popup) return setError("The browser blocked the sign-in window.")
    const onMessage = async (event: MessageEvent) => {
      if (event.origin !== window.location.origin || event.source !== popup)
        return
      const data = event.data as { type?: unknown; code?: unknown }
      if (data?.type !== SIGNIN_MESSAGE || typeof data.code !== "string") return
      window.removeEventListener("message", onMessage)
      const res = await fetch("/api/auth/exchange", {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ code: data.code }),
      })
      if (!res.ok) return setError("Sign-in failed. Try again.")
      await adopt((await res.json()) as SessionView)
    }
    window.addEventListener("message", onMessage)
  }

  async function signOut() {
    await fetch("/api/auth/signout", { method: "POST", credentials: "include" })
    await adopt({ state: "signed-out" })
  }

  async function save(event: React.FormEvent) {
    event.preventDefault()
    const res = await fetch("/api/remarks", {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ remarks: draft }),
    })
    const body = (await res.json()) as { remarks?: string; error?: string }
    setResult({
      status: res.status,
      message: res.ok ? "Saved" : (body.error ?? "Refused"),
    })
    if (res.ok && body.remarks !== undefined) setRemarks(body.remarks)
  }

  return (
    <div className="flex max-w-md flex-col gap-4 text-sm">
      <header className="flex items-center justify-between gap-2">
        <h1 className="font-medium">Asset Register</h1>
        {session.state === "signed-in" ? (
          <div className="flex items-center gap-2">
            <span data-testid="auth-state">
              Signed in as {session.displayName}
            </span>
            <Button variant="outline" size="sm" onClick={signOut}>
              Sign out
            </Button>
          </div>
        ) : (
          <Button size="sm" onClick={signIn}>
            Sign in
          </Button>
        )}
      </header>
      {error && <p className="text-destructive">{error}</p>}
      {session.state === "signed-in" ? (
        <form onSubmit={save} className="flex flex-col gap-2">
          <label htmlFor="remarks" className="text-muted-foreground">
            Remarks{" "}
            <span className="text-xs">(current: {remarks || "empty"})</span>
          </label>
          <input
            id="remarks"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            className="h-8 rounded-md border px-2"
          />
          <div className="flex items-center gap-3">
            <Button type="submit" size="sm" variant="secondary">
              Update
            </Button>
            {result && (
              <span data-testid="update-result" data-status={result.status}>
                {result.status} {result.message}
              </span>
            )}
          </div>
        </form>
      ) : (
        <p className="text-muted-foreground" data-testid="auth-state">
          Signed out
        </p>
      )}
    </div>
  )
}
