"use client"

import type { LogEntry, PanelState } from "@capitcalc/contract"
import { useEffect, useState } from "react"

import type { Onboarding, PanelEntry, RegistryChange } from "@/app/workspace"
import { USE_CASES, type UseCase } from "@/lib/layout"

/** What the registry shows; the changes themselves are made on the stage. */
export interface RegistryControls {
  /** Panels on stage in the use case on screen. */
  visible: ReadonlySet<string>
  useCase: UseCase
  onboardings: Onboarding[]
  changes: RegistryChange[]
}

export interface OnboardingTime {
  id: string
  title: string
  replaced?: string
  startedAt: number
  /** Added to manifest accepted (its panel.hello), in ms. */
  manifestMs: number | null
  /** Added to its first synced event (a context.ack it handled), in ms. */
  syncMs: number | null
}

/** Each onboarding's two times, measured from the broker's log at the shell. */
export function onboardingTimes(onboardings: Onboarding[], log: ReadonlyArray<LogEntry>, allowlist: PanelEntry[]): OnboardingTime[] {
  return onboardings.map((o) => {
    let manifestAt: number | null = null
    let syncAt: number | null = null
    for (const e of log) {
      if (e.kind !== "relayed" || e.envelope.from !== o.id || e.at < o.startedAt) continue
      if (manifestAt === null && e.envelope.topic === "panel.hello") manifestAt = e.at
      if (syncAt === null && e.envelope.topic === "context.ack" && e.envelope.payload.handled) syncAt = e.at
    }
    return {
      id: o.id,
      title: allowlist.find((p) => p.id === o.id)?.title ?? o.id,
      replaced: o.replaced,
      startedAt: o.startedAt,
      manifestMs: manifestAt === null ? null : manifestAt - o.startedAt,
      syncMs: syncAt === null ? null : syncAt - o.startedAt,
    }
  })
}

/** How many of `ids` said hello again (their frame loaded anew) between two moments. */
export function reloadedBetween(log: ReadonlyArray<LogEntry>, ids: string[], from: number, until: number): number {
  const again = new Set<string>()
  for (const e of log) if (e.kind === "relayed" && e.envelope.topic === "panel.hello" && e.at > from && e.at < until && ids.includes(e.envelope.from)) again.add(e.envelope.from)
  return again.size
}

const seconds = (ms: number) => (ms / 1000).toFixed(2)
/** The time of day to the ms, as the message log prints it, so a change lines up with its messages. */
const clock = (at: number) => new Date(at).toISOString().slice(11, 23)

/** A stage change in words. */
export function describe(change: RegistryChange, titleOf: (id: string) => string): string {
  const uc = `UC${USE_CASES.find((u) => u.id === change.uc)!.n}`
  if (change.kind === "add") return `Added ${titleOf(change.id!)}`
  if (change.kind === "remove") return `Removed ${titleOf(change.id!)} from ${uc}`
  if (change.kind === "replace") return `Replaced ${titleOf(change.replaced!)} with ${titleOf(change.id!)}`
  if (change.kind === "move") return `Moved ${titleOf(change.id!)}`
  if (change.kind === "undo-move") return `Put ${titleOf(change.id!)} back`
  if (change.kind === "restore") return `Restored ${titleOf(change.id!)} to ${uc}`
  return `Reset ${uc} to preset`
}

/** Whether a change put one panel in or took it out, so the count is of the others. A move keeps every panel, the moved one included. */
const touchesOne = ({ kind }: RegistryChange) => kind !== "move" && kind !== "undo-move"

/** Re-renders every 100 ms while `on`, for a figure that ticks while it waits. */
function useTicking(on: boolean) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!on) return
    const t = setInterval(() => setNow(Date.now()), 100)
    return () => clearInterval(t)
  }, [on])
  return now
}

/**
 * The drawer bar's line after a stage change, from the broker log: what changed, when the panel
 * that joined sent its manifest and acked its first context (tenths while it waits, hundredths
 * once it lands), and how many of the other panels on that stage loaded again (none should).
 */
export function ChangeProof({ change, log, allowlist, hasContext, onOpen }: { change: RegistryChange; log: ReadonlyArray<LogEntry>; allowlist: PanelEntry[]; hasContext: boolean; onOpen: () => void }) {
  const titleOf = (id: string) => allowlist.find((p) => p.id === id)?.title ?? id
  const joining = change.joined.find((id) => id === change.id) ?? change.joined[0]
  const times = joining ? onboardingTimes([{ id: joining, startedAt: change.at }], log, allowlist)[0]! : null
  const waiting = !!times && (times.manifestMs === null || (hasContext && times.syncMs === null))
  const now = useTicking(waiting)
  const figure = (ms: number | null) => (ms !== null ? `${seconds(ms)} s` : `${(Math.max(0, now - change.at) / 1000).toFixed(1)} s`)
  const reloaded = reloadedBetween(log, change.others, change.at, Infinity)
  const brought = change.kind === "add" || change.kind === "replace" || change.kind === "restore"
  return (
    <button type="button" className="proof" data-testid="change-proof" onClick={onOpen} aria-label={`${describe(change, titleOf)}: open the panel registry`}>
      <span className="what">{describe(change, titleOf)}</span>
      {times ? (
        <>
          {" · manifest "}
          <span className="num" data-testid="proof-manifest" data-landed={times.manifestMs !== null || undefined}>
            {figure(times.manifestMs)}
          </span>
          {" · first sync "}
          <span className="num" data-testid="proof-sync" data-landed={times.syncMs !== null || undefined}>
            {hasContext || times.syncMs !== null ? figure(times.syncMs) : "waits for a context"}
          </span>
        </>
      ) : (
        brought && " · already loaded"
      )}
      {" · "}
      <span className="num" data-testid="proof-reloaded">
        {reloaded} of {change.others.length} {touchesOne(change) && "other "}
        {change.others.length === 1 ? "panel" : "panels"} reloaded
      </span>
    </button>
  )
}

/**
 * The panel registry, the evidence for the stage's changes: every manifest on the allowlist and
 * whether it is on the stage on screen. The stopwatch times a panel from the moment a change put
 * it on stage to its first synced event; beside each change, how many of the other panels on that
 * stage loaded again before the next change (it stays 0).
 */
export function Registry({
  allowlist,
  states,
  log,
  registry,
  present,
}: {
  allowlist: PanelEntry[]
  states: ReadonlyMap<string, PanelState | undefined>
  log: ReadonlyArray<LogEntry>
  registry: RegistryControls
  present: ReadonlySet<string>
}) {
  const { visible, useCase } = registry
  const times = onboardingTimes(registry.onboardings, log, allowlist)
  const last = times.at(-1)
  const titleOf = (id: string) => allowlist.find((p) => p.id === id)?.title ?? id
  return (
    <div className="dreg" data-testid="registry">
      <div className="dreg-list">
        <table>
          <colgroup>
            <col style={{ width: "22%" }} />
            <col style={{ width: "24%" }} />
            <col style={{ width: "30%" }} />
            <col style={{ width: "9%" }} />
            <col style={{ width: "15%" }} />
          </colgroup>
          <thead>
            <tr>
              <th>Panel</th>
              <th>Origin</th>
              <th>Topics</th>
              <th>Contract</th>
              <th>In UC{useCase.n}</th>
            </tr>
          </thead>
          <tbody>
            {allowlist.map((panel) => {
              const state = present.has(panel.id) ? states.get(panel.id) : undefined
              const manifest = state?.phase === "connected" ? state.manifest : null
              const where = visible.has(panel.id) ? "on" : present.has(panel.id) ? "hidden" : "out"
              return (
                <tr key={panel.id} data-testid={`registry-${panel.id}`} data-where={where}>
                  <td>
                    <span className="kind" data-kind={manifest?.kind ?? "unknown"} />
                    {panel.title}
                  </td>
                  <td className="mono">{panel.origin.replace(/^https?:\/\//, "")}</td>
                  <td className="mono topics">{manifest ? manifest.subscribes.join(", ") : where === "out" ? "not loaded" : "waiting for its manifest"}</td>
                  <td className="mono">{manifest ? manifest.contractVersions.map((v) => `v${v}`).join(" ") : "–"}</td>
                  <td>
                    <span className="where" data-where={where}>
                      {where === "on" ? "On stage" : where === "hidden" ? "Loaded, off stage" : "Not loaded"}
                    </span>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
        <p className="how">Manifests as each panel sent them in panel.hello. Only origins on the allowlist can join. Panels are added, removed, replaced and moved on the stage (+ Panel, each header and its ⋯); a change touches no other panel.</p>
      </div>
      <div className="dreg-watch" data-testid="stopwatch">
        <h6>Panel onboarding stopwatch</h6>
        {last ? (
          <>
            <div className="big num" data-testid="stopwatch-total">
              {last.syncMs !== null ? seconds(last.syncMs) : "…"}
              <small>s to first synced event</small>
            </div>
            <p>
              {last.title}
              {last.replaced ? ` replacing ${titleOf(last.replaced)}` : ""}, added {clock(last.startedAt)}
            </p>
            <ol className="laps">
              <li>
                <span>Manifest accepted</span>
                <span className="num" data-testid="stopwatch-manifest">
                  {last.manifestMs !== null ? `${seconds(last.manifestMs)} s` : "…"}
                </span>
              </li>
              <li>
                <span>First synced event</span>
                <span className="num" data-testid="stopwatch-sync">
                  {last.syncMs !== null ? `${seconds(last.syncMs)} s` : "waiting for a context"}
                </span>
              </li>
            </ol>
          </>
        ) : (
          <p>Add or replace a panel on the stage to time it from its manifest to its first synced event.</p>
        )}
        {registry.changes.length > 0 && (
          <ol className="changes" data-testid="registry-changes">
            {registry.changes
              .map((c, i) => ({ c, until: registry.changes[i + 1]?.at ?? Infinity }))
              .slice(-4)
              .reverse()
              .map(({ c, until }) => {
                const reloaded = reloadedBetween(log, c.others, c.at, until)
                return (
                  <li key={`${c.at}-${c.kind}-${c.id}`} data-reloaded={reloaded} data-kind={c.kind}>
                    <span className="mono">{clock(c.at)}</span>
                    <span>{describe(c, titleOf)}</span>
                    <span className="num">
                      {reloaded} of {c.others.length} {touchesOne(c) ? "others" : "panels"} reloaded
                    </span>
                  </li>
                )
              })}
          </ol>
        )}
        <p className="how">Measured at the shell from the broker log: put on stage, panel.hello accepted, first handled context.ack</p>
      </div>
    </div>
  )
}
