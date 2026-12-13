"use client"

import { CONTRACT_VERSION, type BrokerSnapshot, type LogEntry, type PanelState } from "@capitcalc/contract"
import { ChevronUp, ScrollText } from "lucide-react"
import { useLayoutEffect, useMemo, useRef, useState } from "react"

import { authOf } from "@/app/panel-header"
import { onboardingTimes, Registry, type RegistryControls } from "@/app/registry"
import type { PanelEntry } from "@/app/workspace"
import { percentile, type ContextView } from "@/lib/context"
import type { Health } from "@/lib/presence"

export type DrawerTab = "log" | "score" | "registry"

const FILTERS = ["all", "context.select", "context.ack", "panel.status", "panel.hello", "shell.command", "command.result", "refused"] as const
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
  allowlist,
  panels,
  states,
  health,
  snapshot,
  view,
  registry,
}: {
  open: boolean
  tab: DrawerTab
  onToggle: (tab?: DrawerTab) => void
  allowlist: PanelEntry[]
  /** The panels in the workspace. */
  panels: PanelEntry[]
  states: ReadonlyMap<string, PanelState | undefined>
  health: ReadonlyMap<string, Health>
  snapshot: BrokerSnapshot
  view: ContextView
  registry: RegistryControls
}) {
  const log = snapshot.log
  const connected = activePanels(panels, states, health).length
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
          <button type="button" role="tab" aria-selected={open && tab === "registry"} onClick={() => onToggle("registry")} data-testid="drawer-registry">
            Panel registry
          </button>
        </span>
        <button type="button" className="icon-btn" aria-label={open ? "Close the drawer" : "Open the drawer"} aria-expanded={open} onClick={() => onToggle()}>
          <ChevronUp size={14} />
        </button>
      </div>
      <div className="dbody" hidden={!open}>
        <MessageLog log={log} panels={panels} hidden={tab !== "log"} />
        {tab === "score" && <Scorecard allowlist={allowlist} panels={panels} states={states} health={health} log={log} view={view} registry={registry} />}
        {tab === "registry" && <Registry allowlist={allowlist} states={states} log={log} registry={registry} present={new Set(panels.map((p) => p.id))} />}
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

/** Panels in the workspace that said hello since their frame loaded and whose link is up. */
function activePanels(panels: PanelEntry[], states: ReadonlyMap<string, PanelState | undefined>, health: ReadonlyMap<string, Health>) {
  return panels.filter((p) => states.get(p.id)?.phase === "connected" && health.get(p.id)?.kind !== "offline")
}

function Scorecard({
  allowlist,
  panels,
  states,
  health,
  log,
  view,
  registry,
}: {
  allowlist: PanelEntry[]
  panels: PanelEntry[]
  states: ReadonlyMap<string, PanelState | undefined>
  health: ReadonlyMap<string, Health>
  log: ReadonlyArray<LogEntry>
  view: ContextView
  registry: RegistryControls
}) {
  const connected = activePanels(panels, states, health).map((p) => states.get(p.id)!)
  const live = connected.filter((s) => s.phase === "connected" && s.manifest.kind === "live").length
  const onVersion = connected.filter((s) => s.phase === "connected" && s.manifest.contractVersions.includes(CONTRACT_VERSION)).length
  const down = panels.filter((p) => health.get(p.id)?.kind === "offline").length
  const slow = panels.filter((p) => health.get(p.id)?.kind === "degraded").length
  const all = view.latencies
  const p50 = percentile(all, 0.5)
  const p95 = percentile(all, 0.95)
  const recent = all.slice(-24)
  const max = Math.max(1, ...recent)
  const onboarded = onboardingTimes(registry.onboardings, log, allowlist).filter((o) => o.syncMs !== null)
  const lastOnboarded = onboarded.at(-1)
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
        {(down > 0 || slow > 0) && (
          <p className="chaos" data-testid="score-chaos">
            {down > 0 && <span className="bad">{down} source down</span>}
            {down > 0 && slow > 0 && " · "}
            {slow > 0 && <span className="warn">{slow} degraded</span>}
          </p>
        )}
        <p className="how">Counted from accepted panel.hello messages since each frame loaded</p>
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
        {lastOnboarded ? (
          <>
            <div className="big num" data-testid="score-onboarding">
              {(lastOnboarded.syncMs! / 1000).toFixed(2)}
              <small>s to first synced event</small>
            </div>
            <p>
              {lastOnboarded.title}, manifest accepted in <span className="num">{(lastOnboarded.manifestMs! / 1000).toFixed(2)}</span> s
            </p>
            {onboarded.length > 1 && (
              <p>
                <span className="num">{onboarded.length}</span> panels onboarded this session
              </p>
            )}
          </>
        ) : (
          <>
            <div className="big">–</div>
            <p>Not measured yet. Add or replace a panel in the panel registry to time it.</p>
          </>
        )}
        <p className="how">Panel registry stopwatch: added to first handled context.ack</p>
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
              const auth = authOf(states.get(panel.id))
              const h = health.get(panel.id)
              return (
                <tr key={panel.id} data-testid={`score-row-${panel.id}`} data-health={h?.kind ?? "ok"}>
                  <td>{panel.title}</td>
                  <td className="mono">{panel.origin.replace(/^https?:\/\//, "")}</td>
                  <td>
                    {h?.kind === "offline" ? (
                      <span className="st" data-auth="refused" title={h.why}>
                        <i />
                        Source down
                      </span>
                    ) : (
                      <span className="st" data-auth={auth.key}>
                        <i />
                        {auth.label}
                        {h?.kind === "degraded" && <span className="warn"> · degraded</span>}
                      </span>
                    )}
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
