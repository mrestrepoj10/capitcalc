"use client"

import { CONTRACT_VERSION, type BrokerSnapshot, type LogEntry } from "@capitcalc/contract"
import { ChevronUp, ScrollText } from "lucide-react"
import { useLayoutEffect, useMemo, useRef, useState } from "react"

import { authOf } from "@/app/panel-header"
import type { PanelEntry } from "@/app/workspace"
import { percentile, type ContextView } from "@/lib/context"

export type DrawerTab = "log" | "score"

const FILTERS = ["all", "context.select", "context.ack", "panel.status", "panel.hello", "refused"] as const
type Filter = (typeof FILTERS)[number]

const time = (at: number) => new Date(at).toISOString().slice(11, 23)
const topicOf = (e: LogEntry) => (e.kind === "relayed" ? e.envelope.topic : "refused")
const keyOf = (e: LogEntry, i: number) => (e.kind === "relayed" ? e.envelope.id : `refused-${e.at}-${i}`)

/** Selection id to the ms its slowest ack took, and each ack's own ms, from the log. */
function timings(log: ReadonlyArray<LogEntry>) {
  const selectAt = new Map<string, number>()
  const slowest = new Map<string, number>()
  const ackMs = new Map<string, number>()
  for (const e of log) {
    if (e.kind !== "relayed") continue
    if (e.envelope.topic === "context.select") selectAt.set(e.envelope.id, e.at)
    else if (e.envelope.topic === "context.ack") {
      const at = selectAt.get(e.envelope.payload.selection)
      if (at === undefined) continue
      const ms = e.at - at
      ackMs.set(e.envelope.id, ms)
      slowest.set(e.envelope.payload.selection, Math.max(ms, slowest.get(e.envelope.payload.selection) ?? 0))
    }
  }
  return { slowest, ackMs }
}

/**
 * The bottom drawer: a 36 px bar with the live counts, and, open, the message log or the
 * scorecard. Opening it shrinks the stage, so the panels move up rather than being covered.
 */
export function Drawer({
  open,
  tab,
  onToggle,
  panels,
  snapshot,
  view,
}: {
  open: boolean
  tab: DrawerTab
  onToggle: (tab?: DrawerTab) => void
  panels: PanelEntry[]
  snapshot: BrokerSnapshot
  view: ContextView
}) {
  const log = snapshot.log
  const connected = snapshot.panels.filter((p) => p.state.phase === "connected").length
  const p50 = percentile(view.latencies, 0.5)
  const p95 = percentile(view.latencies, 0.95)
  const sync = view.sync
  const slowestNow = sync ? Math.max(0, ...[...view.acks.values()].map((a) => a.ms)) : 0

  // The drawer slides up from below as the panels make room (320 ms, the drawer curve).
  const ref = useRef<HTMLElement>(null)
  const wasOpen = useRef(open)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el || wasOpen.current === open) return
    wasOpen.current = open
    el.getAnimations().forEach((a) => a.cancel())
    if (!open || document.documentElement.dataset.input === "key" || matchMedia("(prefers-reduced-motion: reduce)").matches) return
    const h = el.querySelector<HTMLElement>(".dbody")?.offsetHeight ?? 320
    el.animate({ transform: [`translateY(${h}px)`, "none"] }, { duration: 320, easing: "cubic-bezier(0.32, 0.72, 0, 1)" })
  }, [open])

  return (
    <footer className="drawer" ref={ref} data-open={open || undefined} data-testid="drawer">
      <div
        className="dbar"
        onClick={(e) => {
          if (!(e.target as HTMLElement).closest("button")) onToggle()
        }}
      >
        <span className="dtitle">
          <ScrollText size={14} aria-hidden />
          Messages
        </span>
        <span className="livedot">
          <i />
          Live
        </span>
        <span className="sep" />
        <span className="stat">
          <b>{connected}</b> {connected === 1 ? "panel" : "panels"}
        </span>
        <span className="stat">
          contract <b>v{CONTRACT_VERSION}</b>
        </span>
        <span className="stat" data-testid="message-count">
          <b>{log.length}</b> messages
        </span>
        <span className="stat">
          p50 <b>{p50 ?? "–"}</b> ms
        </span>
        <span className="stat">
          p95 <b>{p95 ?? "–"}</b> ms
        </span>
        <span className="sep" />
        <span className="last">
          {sync ? (
            <>
              <span className="topic">context.select</span> {sync.origin} → {sync.to.length} {sync.to.length === 1 ? "panel" : "panels"} <span className="ctx-token">{sync.target.id}</span>{" "}
              {view.acks.size >= sync.to.length ? `acked in ${slowestNow} ms` : `${view.acks.size} of ${sync.to.length} acked`}
            </>
          ) : (
            "Waiting for the first context message"
          )}
        </span>
        <span className="dtabs" role="tablist" aria-label="Drawer">
          <button type="button" role="tab" aria-selected={open && tab === "log"} onClick={() => onToggle("log")} data-testid="drawer-log">
            Message log
          </button>
          <button type="button" role="tab" aria-selected={open && tab === "score"} onClick={() => onToggle("score")} data-testid="drawer-score">
            Scorecard
          </button>
        </span>
        <button type="button" className="icon-btn" aria-label={open ? "Close the drawer" : "Open the drawer"} aria-expanded={open} onClick={() => onToggle()}>
          <ChevronUp size={14} />
        </button>
      </div>
      <div className="dbody" hidden={!open}>
        <MessageLog log={log} panels={panels} hidden={tab !== "log"} />
        {tab === "score" && <Scorecard panels={panels} snapshot={snapshot} view={view} />}
      </div>
    </footer>
  )
}

function MessageLog({ log, panels, hidden }: { log: ReadonlyArray<LogEntry>; panels: PanelEntry[]; hidden: boolean }) {
  const [filter, setFilter] = useState<Filter>("all")
  const [picked, setPicked] = useState<string | null>(null)
  const { slowest, ackMs } = useMemo(() => timings(log), [log])
  const originOf = (id: string) => panels.find((p) => p.id === id)?.origin ?? (id === "shell" ? "this workspace" : id)
  const selectedIndex = picked ? log.findIndex((e, i) => keyOf(e, i) === picked) : -1
  const shownIndex = selectedIndex >= 0 ? selectedIndex : log.length - 1
  const shown = log[shownIndex]

  return (
    // The list stays in the page while the drawer is closed: it is the shell's record.
    <div className="dlog" style={hidden ? { display: "none" } : undefined}>
      <div className="dlist">
        <div className="dfilter" role="toolbar" aria-label="Filter by topic">
          {FILTERS.map((f) => (
            <button key={f} type="button" className="chip" aria-pressed={filter === f} onClick={() => setFilter(f)}>
              {f === "all" ? "All topics" : f}
            </button>
          ))}
        </div>
        <ol className="drows" data-testid="message-log" aria-label="Messages, newest first">
          {log.map((entry, i) => {
            const key = keyOf(entry, i)
            const topic = topicOf(entry)
            const off = filter !== "all" && filter !== topic
            if (entry.kind === "refused") {
              return (
                <li key={key} className="drow" data-kind="refused" data-hidden={off || undefined} aria-current={i === shownIndex || undefined} onClick={() => setPicked(key)}>
                  <span>{time(entry.at)}</span> <span className="bad">×</span> <span className="tp">refused</span> <span>from {entry.origin}:</span> <span>{entry.reason}</span>
                </li>
              )
            }
            const e = entry.envelope
            const ms = e.topic === "context.select" ? slowest.get(e.id) : e.topic === "context.ack" ? ackMs.get(e.id) : undefined
            const glyph = e.topic === "context.ack" && !e.payload.handled ? <span className="warn">◐</span> : <span className="ok">✓</span>
            return (
              <li key={key} className="drow" data-kind="relayed" data-topic={e.topic} data-hidden={off || undefined} aria-current={i === shownIndex || undefined} onClick={() => setPicked(key)}>
                <span>{time(entry.at)}</span> {glyph} <span className="tp">{e.topic}</span>{" "}
                <span>
                  from {e.from}
                  {entry.to.length > 0 && <> to {entry.to.join(", ")}</>}
                </span>{" "}
                <span data-field="envelope">{JSON.stringify(e.payload)}</span> <span className="ms num">{ms !== undefined ? `${ms} ms` : ""}</span>
              </li>
            )
          })}
        </ol>
      </div>
      <div className="ddetail" data-testid="message-detail">
        {!shown ? (
          <p className="dnote">No message yet.</p>
        ) : shown.kind === "refused" ? (
          <>
            <h5>
              refused<small>
                {time(shown.at)} · from {shown.origin}
              </small>
            </h5>
            <pre>{shown.reason}</pre>
          </>
        ) : (
          <>
            <h5>
              {shown.envelope.topic}
              <small>
                {time(shown.at)} · from {originOf(shown.envelope.from)}
              </small>
            </h5>
            <pre data-testid="envelope-json">{JSON.stringify(shown.envelope, null, 2)}</pre>
            {shown.envelope.topic === "context.select" &&
              shown.to.map((id) => {
                const ack = log.find(
                  (x): x is Extract<LogEntry, { kind: "relayed" }> =>
                    x.kind === "relayed" && x.envelope.topic === "context.ack" && x.envelope.payload.selection === shown.envelope.id && x.envelope.payload.panel === id
                )
                const payload = ack?.envelope.topic === "context.ack" ? ack.envelope.payload : null
                return (
                  <div key={id} className="deliv">
                    <span>
                      → {originOf(id)} <span className="text-[var(--faint-foreground)]">{panels.find((p) => p.id === id)?.title}</span>
                    </span>
                    <span className={payload ? (payload.handled ? "text-[var(--ok)]" : "text-[var(--warn)]") : "text-[var(--faint-foreground)]"} title={payload && !payload.handled ? payload.reason : undefined}>
                      {payload ? (payload.handled ? "ack" : "ack, not shown") : "no ack yet"}
                    </span>
                    <span className="num">{ack ? `${ack.at - log[shownIndex]!.at} ms` : ""}</span>
                  </div>
                )
              })}
            <div className="dnote">The envelope as it crossed the frame boundary, in full. Times are measured here, at the shell.</div>
          </>
        )}
      </div>
    </div>
  )
}

function Scorecard({ panels, snapshot, view }: { panels: PanelEntry[]; snapshot: BrokerSnapshot; view: ContextView }) {
  const states = snapshot.panels
  const connected = states.filter((p) => p.state.phase === "connected")
  const live = connected.filter((p) => p.state.phase === "connected" && p.state.manifest.kind === "live").length
  const onVersion = connected.filter((p) => p.state.phase === "connected" && p.state.manifest.contractVersions.includes(CONTRACT_VERSION)).length
  const all = view.latencies
  const p50 = percentile(all, 0.5)
  const p95 = percentile(all, 0.95)
  const recent = all.slice(-24)
  const max = Math.max(1, ...recent)
  return (
    <div className="dscore" data-testid="scorecard">
      <div className="tile">
        <h6>Panels active</h6>
        <div className="big num" data-testid="score-panels">
          {connected.length}
          <small>of {panels.length} registered</small>
        </div>
        <p>
          {live} live source, {connected.length - live} derived
        </p>
        <p className="how">Counted from accepted panel.hello messages</p>
      </div>
      <div className="tile">
        <h6>Context contract</h6>
        <div className="big">v{CONTRACT_VERSION}</div>
        <p>
          {onVersion} of {connected.length} panels on the current version
        </p>
        <p className="how">Declared in each panel manifest</p>
      </div>
      <div className="tile">
        <h6>Sync latency</h6>
        <div className="big num" data-testid="score-p50">
          {p50 ?? "–"}
          <small>ms p50</small>
        </div>
        <div className="hist" aria-hidden>
          {recent.map((v, i) => (
            <i key={i} className={p95 !== null && v >= p95 && all.length > 4 ? "p95" : ""} style={{ height: `${Math.max(4, Math.round((v / max) * 100))}%` }} />
          ))}
        </div>
        <p>
          <span className="num">{p95 ?? "–"}</span> ms p95 over <span className="num">{all.length}</span> acknowledgements
        </p>
        <p className="how">Relay to acknowledgement, measured at the shell</p>
      </div>
      <div className="tile">
        <h6>Panel onboarding</h6>
        <div className="big">–</div>
        <p>Not measured yet. The panel registry times a new panel from its manifest to its first synced event.</p>
        <p className="how">Panel registry stopwatch</p>
      </div>
      <div className="tile">
        <h6>Sign-in, per application</h6>
        <table>
          <colgroup>
            <col style={{ width: "30%" }} />
            <col style={{ width: "34%" }} />
            <col style={{ width: "36%" }} />
          </colgroup>
          <thead>
            <tr>
              <th>Panel</th>
              <th>Origin</th>
              <th>Session</th>
            </tr>
          </thead>
          <tbody>
            {panels.map((panel) => {
              const auth = authOf(states.find((s) => s.id === panel.id)?.state)
              return (
                <tr key={panel.id}>
                  <td>{panel.title}</td>
                  <td className="mono">{panel.origin.replace(/^https?:\/\//, "")}</td>
                  <td>
                    <span className="st" data-auth={auth.key}>
                      <i />
                      {auth.label}
                    </span>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
        <p className="how">The shell holds no credential; it shows what each app reports in panel.status</p>
      </div>
    </div>
  )
}
