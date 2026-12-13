// The shared context, derived from the broker's log and nothing else: the latest relayed
// context.select is the context, and each panel's context.ack for it is that panel's
// acknowledgement, timed at the shell from relay to ack.
import type { Envelope, LogEntry, MessageId, PanelId, PanelState, SelectionTarget } from "@capitcalc/contract"

export interface Sync {
  id: MessageId
  at: number
  target: SelectionTarget
  resolvedFrom?: string
  origin: PanelId
  to: readonly PanelId[]
}

export interface Ack {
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

export function contextView(log: ReadonlyArray<LogEntry>): ContextView {
  const selects = new Map<string, { at: number; acks: Map<string, Ack> }>()
  let latest: Relayed<"context.select"> | null = null
  for (const entry of log) {
    if (entry.kind !== "relayed") continue
    const { envelope } = entry
    if (envelope.topic === "context.select") {
      latest = entry as Relayed<"context.select">
      selects.set(envelope.id, { at: entry.at, acks: new Map() })
    } else if (envelope.topic === "context.ack") {
      const select = selects.get(envelope.payload.selection)
      if (!select || select.acks.has(envelope.payload.panel)) continue
      const ack = envelope.payload
      select.acks.set(ack.panel, { ms: entry.at - select.at, handled: ack.handled, ...(ack.handled ? {} : { reason: ack.reason }) })
    }
  }
  const latencies = [...selects.values()].flatMap((s) => [...s.acks.values()].map((a) => a.ms))
  if (!latest) return { sync: null, acks: new Map(), latencies }
  const p = latest.envelope.payload
  return {
    sync: { id: latest.envelope.id, at: latest.at, target: p.target, resolvedFrom: p.resolvedFrom, origin: p.origin, to: latest.to },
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

export function chipFor(panel: string, view: ContextView, state: PanelState | undefined): Chip {
  const { sync } = view
  if (!sync) return { state: "idle" }
  const id = sync.target.id
  if (sync.origin === panel) return { state: "origin", id }
  const ack = view.acks.get(panel)
  const auth = state?.phase === "connected" ? state.status?.auth.state : undefined
  if (auth && auth !== "signed-in") return { state: "held", id }
  if (!ack) return { state: "waiting", id }
  return ack.handled ? { state: "acked", id, ms: ack.ms } : { state: "not-shown", id, ms: ack.ms, reason: ack.reason ?? "" }
}

/** Nearest-rank percentile, or null with no samples. */
export function percentile(samples: readonly number[], p: number): number | null {
  if (samples.length === 0) return null
  const sorted = [...samples].sort((a, b) => a - b)
  return sorted[Math.min(sorted.length - 1, Math.ceil(p * sorted.length) - 1)]!
}
