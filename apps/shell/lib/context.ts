// The shared context, derived from the broker's log and nothing else: the latest relayed
// context.select is the context, and each panel's context.ack for it is that panel's
// acknowledgement, timed at the shell from relay to ack.
import type { Envelope, LogEntry, MessageId, PanelId, PanelState, Selection, SelectionTarget } from "@capitcalc/contract"

export interface Sync {
  id: MessageId
  at: number
  target: SelectionTarget
  origin: PanelId
  /** The payload as relayed, every field kept, so a panel that rejoins is sent the same context. */
  selection: Selection
  to: readonly PanelId[]
}

export interface Ack {
  /** When the ack reached the shell. */
  at: number
  ms: number
  handled: boolean
  reason?: string
}

export interface ContextView {
  /** The context every panel was last asked to show, or null before the first selection. */
  sync: Sync | null
  /** Each panel's ack of `sync`, by panel id. */
  acks: ReadonlyMap<string, Ack>
  /** Every ack of every selection in the log, in ms, for p50 and p95. */
  latencies: number[]
}

type Relayed<T extends Envelope["topic"]> = Extract<LogEntry, { kind: "relayed" }> & { envelope: Extract<Envelope, { topic: T }> }

const sameTarget = (a: SelectionTarget, b: SelectionTarget) => a.kind === b.kind && a.id === b.id

/**
 * `redelivered` holds the ids of selections the shell sent again to one panel that (re)joined:
 * they are the current context, not a new one, and their ack is that panel's ack of it.
 */
export function contextView(log: ReadonlyArray<LogEntry>, redelivered: ReadonlySet<string> = new Set()): ContextView {
  const selects = new Map<string, { at: number; target: SelectionTarget; acks: Map<string, Ack> }>()
  let latest: Relayed<"context.select"> | null = null
  const ackLatencies: number[] = []
  for (const entry of log) {
    if (entry.kind !== "relayed") continue
    const { envelope } = entry
    if (envelope.topic === "context.select") {
      const again = redelivered.has(envelope.id)
      if (!again) latest = entry as Relayed<"context.select">
      selects.set(envelope.id, { at: entry.at, target: envelope.payload.target, acks: new Map() })
    } else if (envelope.topic === "context.ack") {
      const select = selects.get(envelope.payload.selection)
      const again = redelivered.has(envelope.payload.selection)
      if (!select || (!again && select.acks.has(envelope.payload.panel))) continue
      if (again && (!latest || !sameTarget(latest.envelope.payload.target, select.target))) continue
      const ack = envelope.payload
      const ms = entry.at - select.at
      ackLatencies.push(ms)
      const into = again ? selects.get(latest!.envelope.id)!.acks : select.acks
      into.set(ack.panel, { at: entry.at, ms, handled: ack.handled, ...(ack.handled ? {} : { reason: ack.reason }) })
    }
  }
  const latencies = ackLatencies
  if (!latest) return { sync: null, acks: new Map(), latencies }
  const p = latest.envelope.payload
  return {
    sync: { id: latest.envelope.id, at: latest.at, target: p.target, origin: p.origin, selection: p, to: latest.to },
    acks: selects.get(latest.envelope.id)!.acks,
    latencies,
  }
}

export type Chip =
  | { state: "idle" }
  | { state: "origin"; id: string }
  | { state: "waiting"; id: string }
  | { state: "acked"; id: string; ms: number }
  | { state: "not-shown"; id: string; ms: number; reason: string }
  /** The panel is signed out or has no access: the shell holds the context for it. */
  | { state: "held"; id: string }

/** `since` is when this panel's frame last loaded: an ack from an earlier load no longer counts. */
export function chipFor(panel: string, view: ContextView, state: PanelState | undefined, since = 0, offline = false): Chip {
  const { sync } = view
  if (!sync) return { state: "idle" }
  const id = sync.target.id
  if (sync.origin === panel) return { state: "origin", id }
  const found = view.acks.get(panel)
  const ack = found && found.at >= since ? found : undefined
  const auth = state?.phase === "connected" ? state.status?.auth.state : undefined
  if (offline || (auth && auth !== "signed-in")) return { state: "held", id }
  if (!ack) return { state: "waiting", id }
  return ack.handled ? { state: "acked", id, ms: ack.ms } : { state: "not-shown", id, ms: ack.ms, reason: ack.reason ?? "" }
}

/** Nearest-rank percentile, or null with no samples. */
export function percentile(samples: readonly number[], p: number): number | null {
  if (samples.length === 0) return null
  const sorted = [...samples].sort((a, b) => a - b)
  return sorted[Math.min(sorted.length - 1, Math.ceil(p * sorted.length) - 1)]!
}
