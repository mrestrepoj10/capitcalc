// What the shell knows about each panel in the workspace: since when its frame is loaded, and
// whether the presenter has cut or slowed its link. A panel's state counts only from a hello
// that arrived after its frame last loaded; anything older belongs to a frame that is gone.
import type { BrokerSnapshot, LogEntry, PanelState } from "@capitcalc/contract"

/** The presenter's chaos control for one panel's link. */
export type Link = "live" | "degraded" | "offline"

/** Replies from a degraded panel wait this long at the shell before the broker sees them. */
export const DEGRADED_DELAY_MS = 1200
/** A loaded frame that has said nothing for this long is reported as not answering. */
export const SILENT_AFTER_MS = 30_000

export interface Presence {
  /** When the panel's frame last started loading (Date.now). */
  since: number
  link: Link
}

export type Health =
  | { kind: "ok" }
  | { kind: "degraded"; why: string }
  | { kind: "offline"; why: string }

/** The last panel.hello the broker accepted from each panel, by time. */
export function lastHello(log: ReadonlyArray<LogEntry>): Map<string, number> {
  const at = new Map<string, number>()
  for (const e of log) if (e.kind === "relayed" && e.envelope.topic === "panel.hello") at.set(e.envelope.from, e.at)
  return at
}

export function effectiveState(snapshot: BrokerSnapshot, hellos: ReadonlyMap<string, number>, id: string, presence: Presence | undefined): PanelState | undefined {
  const state = snapshot.panels.find((p) => p.id === id)?.state
  if (!presence || presence.link === "offline") return { phase: "waiting" }
  if (state?.phase === "connected" && (hellos.get(id) ?? 0) < presence.since) return { phase: "waiting" }
  return state
}

/** Health as the shell sees it, worst first: its own observation, then what the app reports. */
export function healthOf(state: PanelState | undefined, presence: Presence | undefined, now: number): Health {
  if (presence?.link === "offline") return { kind: "offline", why: "Presenter chaos: the workspace has cut this source's link. Its context is held until it returns." }
  if (presence && state?.phase !== "connected" && now - presence.since > SILENT_AFTER_MS) {
    return { kind: "offline", why: `No hello ${Math.round((now - presence.since) / 1000)} s after the frame loaded` }
  }
  if (presence?.link === "degraded") return { kind: "degraded", why: `Presenter chaos: every reply from this source waits ${DEGRADED_DELAY_MS / 1000} s at the workspace. Its ack times show it.` }
  const reported = state?.phase === "connected" ? state.status?.health : undefined
  if (reported === "offline") return { kind: "offline", why: "The app reports its source is down" }
  if (reported === "degraded") return { kind: "degraded", why: "The app reports its source is degraded" }
  return { kind: "ok" }
}
