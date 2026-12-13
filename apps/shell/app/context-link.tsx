"use client"

// The context link (RFP 3.2 step 5): a URL that reopens the workspace on the same use case and
// selection. It carries those two things only, never a token or a session; whoever opens it signs
// in to each panel themselves, and each panel decides what that person may see.
import { SelectionTarget, type BrokerSnapshot } from "@capitcalc/contract"
import { Link2 } from "lucide-react"
import { useEffect, useLayoutEffect, useRef, useState } from "react"

import { USE_CASES, type UseCaseId } from "@/lib/layout"

import styles from "./context-link.module.css"

const KINDS = ["tag", "system", "document", "activity"] as const
/** How long a restored selection waits for every panel's hello before it is sent anyway. */
const RESTORE_WAIT_MS = 15_000

export interface ContextLink {
  uc: UseCaseId | null
  target: SelectionTarget | null
}

export function contextHref(base: string, uc: UseCaseId, target: SelectionTarget | null): string {
  const url = new URL(base)
  url.search = ""
  url.hash = ""
  url.searchParams.set("uc", uc)
  if (target) url.searchParams.set(target.kind, target.id)
  return url.toString()
}

export function readContextLink(search: string): ContextLink {
  const params = new URLSearchParams(search)
  const ucParam = params.get("uc")
  const uc = USE_CASES.find((u) => u.id === ucParam)?.id ?? null
  for (const kind of KINDS) {
    const parsed = SelectionTarget.safeParse({ kind, id: params.get(kind) ?? "" })
    if (parsed.success) return { uc, target: parsed.data }
  }
  return { uc, target: null }
}

/**
 * Opens the use case a link names before the first paint, then sends its selection once every
 * registered panel has said hello, so no panel misses it. The address bar is cleaned afterwards.
 */
export function useRestoreContext({
  snapshot,
  onUseCase,
  onSelect,
}: {
  snapshot: BrokerSnapshot
  onUseCase: (uc: UseCaseId) => void
  onSelect: (target: SelectionTarget) => void
}) {
  const waiting = useRef<SelectionTarget | null>(null)
  const [timedOut, setTimedOut] = useState(false)

  useLayoutEffect(() => {
    const link = readContextLink(window.location.search)
    if (!link.uc && !link.target) return
    window.history.replaceState(null, "", window.location.pathname)
    if (link.uc) onUseCase(link.uc)
    if (link.target) {
      waiting.current = link.target
      setTimeout(() => setTimedOut(true), RESTORE_WAIT_MS)
    }
    // Read once, on load; the address bar is clean afterwards, so a second run finds nothing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const allConnected = snapshot.panels.length > 0 && snapshot.panels.every((p) => p.state.phase !== "waiting")
  useEffect(() => {
    const target = waiting.current
    if (!target || !(allConnected || timedOut)) return
    waiting.current = null
    onSelect(target)
  }, [allConnected, timedOut, onSelect])
}

/** The header button: copies the link to the current context and shows it. */
export function ShareContext({ uc, target }: { uc: UseCaseId; target: SelectionTarget | null }) {
  const [href, setHref] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const open = href !== null

  useEffect(() => {
    if (!open) return
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !root.current?.contains(e.target as Node)) setHref(null)
    }
    addEventListener("pointerdown", close, true)
    addEventListener("keydown", close)
    return () => {
      removeEventListener("pointerdown", close, true)
      removeEventListener("keydown", close)
    }
  }, [open])

  function share() {
    if (open) return setHref(null)
    const next = contextHref(window.location.href, uc, target)
    setHref(next)
    setCopied(false)
    navigator.clipboard?.writeText(next).then(
      () => setCopied(true),
      () => setCopied(false)
    )
  }

  const useCase = USE_CASES.find((u) => u.id === uc)!
  return (
    <div className={styles.share} ref={root}>
      <button type="button" className={`${styles.button} pressable`} onClick={share} aria-expanded={open} data-testid="context-link-button">
        <Link2 size={14} aria-hidden />
        Share context
      </button>
      <div className={`pop ${styles.pop}`} data-hidden={open ? undefined : ""} role="dialog" aria-label="Context link" data-testid="context-link">
        <div className="pop-head">
          <b>{copied ? "Link copied" : "Context link"}</b>
        </div>
        <input readOnly value={href ?? ""} onFocus={(e) => e.currentTarget.select()} className={`${styles.url} mono`} aria-label="Context link" data-testid="context-link-url" />
        <p className={styles.note}>
          Opens {useCase.name}
          {target ? (
            <>
              {" "}
              on {target.kind} <span className="mono">{target.id}</span>
            </>
          ) : null}
          . No sign-in travels with it: whoever opens it signs in to each panel, which shows only what they may see.
        </p>
      </div>
    </div>
  )
}
