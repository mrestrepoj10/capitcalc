"use client"

import type { PanelState } from "@capitcalc/contract"
import { useEffect, useState } from "react"

import { PanelMenu, type PanelActions } from "@/app/panel-menus"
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

function SyncChip({ id, chip }: { id: string; chip: Chip }) {
  const tag = chip.state === "idle" ? "no context" : chip.id
  const lat =
    chip.state === "origin"
      ? "from here"
      : chip.state === "acked" || chip.state === "not-shown"
        ? `${chip.ms} ms`
        : chip.state === "held"
          ? "held"
          : chip.state === "waiting"
            ? "…"
            : ""
  const title =
    chip.state === "idle"
      ? "No shared context yet"
      : chip.state === "origin"
        ? "This panel made the selection"
        : chip.state === "acked"
          ? `Acknowledged ${chip.ms} ms after the broadcast`
          : chip.state === "not-shown"
            ? `Acknowledged in ${chip.ms} ms, not shown as asked: ${chip.reason}`
            : chip.state === "held"
              ? "The panel is not signed in; the shell holds the context for it"
              : "Waiting for the panel's acknowledgement"
  return (
    <Tip label={title}>
      <button type="button" className="pctx" data-testid={`sync-chip-${id}`} data-state={chip.state}>
        <i />
        <span className="tagtxt">{tag}</span>
        <span className="lat num">{lat}</span>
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
}: {
  panel: PanelEntry
  state: PanelState | undefined
  chip: Chip
  health: Health
  actions: PanelActions
  states: ReadonlyMap<string, PanelState | undefined>
}) {
  const auth = health.kind === "offline" ? { key: "refused", label: "Unreachable", initials: "!", title: health.why } : authOf(state)
  return (
    <header className="phead">
      <span className="ptitle">{panel.title}</span>
      <Trust id={panel.id} state={state} health={health} />
      <SyncChip id={panel.id} chip={chip} />
      <span className="grow" />
      <Tip label={auth.title}>
        <button type="button" className="who" data-testid={`panel-status-${panel.id}`} data-auth={auth.key}>
          {auth.initials !== "" && <span className="av">{auth.initials}</span>}
          <span className="name">
            {auth.key === "signed-in" && <span className="sr-only">Signed in as </span>}
            {auth.label}
          </span>
        </button>
      </Tip>
      <PanelMenu panel={panel} actions={actions} states={states} />
    </header>
  )
}
