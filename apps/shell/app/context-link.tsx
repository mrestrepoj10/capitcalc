"use client"

// The context link (RFP 3.2 step 5): a URL that reopens the workspace on the same use case and
// selection. It carries those two things only, never a token or a session; whoever opens it signs
// in to each panel themselves, and each panel decides what that person may see.
import { SelectionTarget, type BrokerSnapshot } from "@capitcalc/contract"
import { Popover, PopoverContent, PopoverDescription, PopoverTitle, PopoverTrigger } from "@ui-sdk/react/popover"
import { Link2 } from "lucide-react"
import { useEffect, useLayoutEffect, useRef, useState } from "react"

import { USE_CASES, type UseCase, type UseCaseId } from "@/lib/layout"
import { kindLabel, sameTarget, type Pills } from "@/lib/pills"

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

/** The newest context, current or recent, of a kind the use case's link carries; none while no context is held. */
export function linkTarget(useCase: UseCase, { current, recent }: Pills): SelectionTarget | null {
  if (!current) return null
  for (const pill of [current, ...recent]) {
    if (pill?.target && (!useCase.linkKinds || useCase.linkKinds.includes(pill.target.kind))) return pill.target
  }
  return null
}

/** The header button: copies the link to the use case's context and names what it carries. */
export function ShareContext({ uc, pills, onOpen }: { uc: UseCaseId; pills: Pills; onOpen?: () => void }) {
  const [href, setHref] = useState("")
  const [copied, setCopied] = useState(false)

  const useCase = USE_CASES.find((u) => u.id === uc)!
  const target = linkTarget(useCase, pills)
  const current = pills.current?.target ?? null
  const passedOver = current && !sameTarget(current, target) ? current : null
  return (
    <Popover
      onOpenChange={(open) => {
        if (!open) return
        onOpen?.()
        const next = contextHref(window.location.href, uc, target)
        setHref(next)
        setCopied(false)
        navigator.clipboard?.writeText(next).then(
          () => setCopied(true),
          () => setCopied(false)
        )
      }}
    >
      <PopoverTrigger className={`${styles.button} pressable`} data-testid="context-link-button" data-guide="share">
        <Link2 size={14} aria-hidden />
        Share context
      </PopoverTrigger>
      <PopoverContent className={`kit-pop ${styles.pop}`} side="bottom" align="end" sideOffset={6} data-testid="context-link">
        <PopoverTitle className={styles.title}>{copied ? "Link copied" : "Context link"}</PopoverTitle>
        <p className={styles.carries} data-testid="context-link-target">
          {target ? (
            <>
              {useCase.name} on {kindLabel(target)} <span className="ctx-token mono">{target.id}</span>
            </>
          ) : (
            <>{useCase.name}, no selection</>
          )}
        </p>
        <input readOnly value={href} onFocus={(e) => e.currentTarget.select()} className={`${styles.url} mono`} aria-label="Context link" data-testid="context-link-url" />
        <PopoverDescription className={styles.note}>
          {passedOver && (
            <>
              {kindLabel(passedOver)[0]!.toUpperCase() + kindLabel(passedOver).slice(1)} <span className="mono">{passedOver.id}</span> is left out: {useCase.name} links to what is outstanding for a
              tag or a sub-system.{" "}
            </>
          )}
          No sign-in travels with it: whoever opens it signs in to each panel, which shows only what they may see.
        </PopoverDescription>
      </PopoverContent>
    </Popover>
  )
}
