"use client"

import type { PanelState } from "@capitcalc/contract"
import { useEffect, useState, type PointerEvent } from "react"

import { MoveGrip, noNativeDrag } from "@/app/move"
import { PanelMenu, type PanelActions } from "@/app/panel-menus"
import { Address } from "@/app/sources"
import { Tip } from "@/app/tip"
import type { PanelEntry } from "@/app/workspace"
import type { Chip } from "@/lib/context"
import type { Health } from "@/lib/presence"

/** What the app reports about its session. The shell decides nothing here. */
export function authOf(state: PanelState | undefined): { key: string; label: string; initials: string; title: string } {
  if (!state || state.phase === "waiting") return { key: "waiting", label: "Connecting", initials: "", title: "Waiting for the app's hello" }
  if (state.phase === "refused") return { key: "refused", label: `Refused: ${state.reason}`, initials: "!", title: state.reason }
  const auth = state.status?.auth
  if (!auth) return { key: "waiting", label: "Connected", initials: "", title: "Connected; the app has not reported its session yet" }
  if (auth.state === "signed-in") {
    const name = auth.persona.displayName
    const initials = name
      .split(/\s+/)
      .map((w) => w[0]?.toUpperCase())
      .join("")
      .slice(0, 2)
    return { key: "signed-in", label: name, initials, title: `Signed in as ${name}, as the app reports` }
  }
  if (auth.state === "no-access") return { key: "no-access", label: "No access", initials: "!", title: "The app refuses this user" }
  return { key: "signed-out", label: "Signed out", initials: "?", title: "Sign in inside the panel" }
}

function age(ms: number): string {
  const min = Math.round(ms / 60_000)
  if (min < 1) return "just now"
  if (min < 60) return `${min} min ago`
  return `${Math.round(min / 60)} h ago`
}

function useNow(every: number) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), every)
    return () => clearInterval(t)
  }, [every])
  return now
}

/** Live source or Derived, from the panel's manifest and the status it reports. */
function Trust({ id, state, health }: { id: string; state: PanelState | undefined; health: Health }) {
  const now = useNow(30_000)
  if (health.kind !== "ok") {
    return (
      <Tip label={health.why}>
        <button type="button" className={`trust ${health.kind === "offline" ? "down" : "degraded"}`} data-testid={`trust-${id}`} data-trust={health.kind}>
          <i />
          <b>{health.kind === "offline" ? "Source down" : "Degraded"}</b>
        </button>
      </Tip>
    )
  }
  if (!state || state.phase !== "connected") {
    const refused = state?.phase === "refused"
    return (
      <span className={`trust${refused ? " down" : ""}`} data-testid={`trust-${id}`} data-trust={refused ? "refused" : "waiting"}>
        <i />
        <b>{refused ? "Refused" : "Connecting"}</b>
      </span>
    )
  }
  if (state.manifest.kind === "derived") {
    const f = state.status?.freshness
    return (
      <Tip label="Built from source data; it never replaces a source panel">
        <button type="button" className="trust derived" data-testid={`trust-${id}`} data-trust="derived">
          <i />
          <b>Derived</b>
          {f?.sourceVersion && <span className="long version">{f.sourceVersion}</span>}
          {f && <span className="long num">· synced {age(now - f.syncedAt)}</span>}
        </button>
      </Tip>
    )
  }
  return (
    <Tip label="This panel is the source application itself">
      <button type="button" className="trust live" data-testid={`trust-${id}`} data-trust="live">
        <i />
        <b>Live</b>
        <span className="long">source</span>
      </button>
    </Tip>
  )
}

/**
 * The panel's own sync state, quiet: a small grey dot, and a word only when something is wrong.
 * The sync row in the top bar is the signal; the dot here says which panel is behind.
 */
function SyncState({ id, chip, word }: { id: string; chip: Chip; word: string | null }) {
  const title =
    chip.state === "idle"
      ? "No shared context yet"
      : chip.state === "origin"
        ? `This panel made the selection: ${chip.id}`
        : chip.state === "acked"
          ? `${chip.id} acknowledged ${chip.ms} ms after the broadcast`
          : chip.state === "not-shown"
            ? `${chip.id} acknowledged in ${chip.ms} ms, not shown as asked: ${chip.reason}`
            : chip.state === "held"
              ? `The panel is not signed in or not answering; the shell holds ${chip.id} for it`
              : `Waiting for the panel's acknowledgement of ${chip.id}`
  return (
    <Tip label={title}>
      <button type="button" className="psync" data-testid={`panel-sync-${id}`} data-state={chip.state} data-word={word ?? undefined}>
        <i />
        {word && <span className="word">{word}</span>}
      </button>
    </Tip>
  )
}

export function PanelHeader({
  panel,
  state,
  chip,
  health,
  actions,
  states,
  persona,
  signInFailed,
  sources,
  onGrab,
}: {
  panel: PanelEntry
  state: PanelState | undefined
  chip: Chip
  health: Health
  actions: PanelActions
  states: ReadonlyMap<string, PanelState | undefined>
  /** The persona the top bar signs every panel in as (Ready sign-in), or null when each app asks for its own. */
  persona: string | null
  /** Why this panel's last quick sign-in failed, if it did. */
  signInFailed?: string
  /** Show sources: the address of the panel's website follows its title. */
  sources?: boolean
  /** A press anywhere on the header but its buttons may become a drag that moves the panel; unset where there is nowhere to move it. */
  onGrab?: (e: PointerEvent<HTMLElement>) => void
}) {
  const auth = health.kind === "offline" ? { key: "refused", label: "Unreachable", initials: "!", title: health.why } : authOf(state)
  // Under Ready sign-in the top bar names the persona; a header names it only where it differs.
  const quiet = persona !== null && (auth.key === "waiting" || (auth.key === "signed-in" && auth.label === persona))
  const word = signInFailed ? "failed" : chip.state === "not-shown" ? "not shown" : persona !== null && auth.key === "signed-out" ? "signed out" : null
  const hideWho = quiet || (persona !== null && auth.key === "signed-out")
  // After the title: with sources shown the address comes between them, and these make room for it (globals.css, .prest).
  const rest = (
    <>
      <Trust id={panel.id} state={state} health={health} />
      <SyncState id={panel.id} chip={chip} word={word} />
      <span className="grow" />
      {hideWho ? (
        // Said once, in the top bar; kept here for screen readers.
        <span className="sr-only" data-testid={`panel-status-${panel.id}`} data-auth={auth.key} data-quiet>
          {auth.key === "signed-in" ? `Signed in as ${auth.label}` : auth.label}
        </span>
      ) : (
        <Tip label={signInFailed ? `Quick sign-in failed: ${signInFailed}` : auth.title}>
          <button type="button" className="who" data-testid={`panel-status-${panel.id}`} data-auth={auth.key}>
            {auth.initials !== "" && <span className="av">{auth.initials}</span>}
            <span className="name">
              {auth.key === "signed-in" && <span className="sr-only">Signed in as </span>}
              {auth.label}
            </span>
          </button>
        </Tip>
      )}
      <PanelMenu panel={panel} actions={actions} states={states} />
    </>
  )
  return (
    <header className="phead" data-src={sources ? "" : undefined} onPointerDown={onGrab} onDragStart={noNativeDrag} tabIndex={onGrab && -1}>
      {onGrab ? (
        <Tip label="Drag to move">
          <span className="pgrab" data-testid={`grab-${panel.id}`}>
            <MoveGrip />
            <span className="ptitle">{panel.title}</span>
          </span>
        </Tip>
      ) : (
        <span className="ptitle">{panel.title}</span>
      )}
      {sources ? (
        <>
          <Address panel={panel} />
          <div className="prest">{rest}</div>
        </>
      ) : (
        rest
      )}
    </header>
  )
}
