"use client"

import type { LogEntry, PanelState } from "@capitcalc/contract"
import { Menu, MenuContent, MenuItem, MenuTrigger } from "@ui-sdk/react/menu"
import { ChevronDown } from "lucide-react"

import type { Onboarding, PanelEntry, RegistryChange } from "@/app/workspace"
import type { UseCase } from "@/lib/layout"

export interface RegistryControls {
  add: (id: string) => void
  remove: (id: string) => void
  replace: (outgoing: string, incoming: string) => void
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
function reloadedBetween(log: ReadonlyArray<LogEntry>, ids: string[], from: number, until: number): number {
  const again = new Set<string>()
  for (const e of log) if (e.kind === "relayed" && e.envelope.topic === "panel.hello" && e.at > from && e.at < until && ids.includes(e.envelope.from)) again.add(e.envelope.from)
  return again.size
}

const seconds = (ms: number) => (ms / 1000).toFixed(2)
const clock = (at: number) => new Date(at).toISOString().slice(11, 19)

/**
 * The panel registry: every manifest on the allowlist, and add, remove or replace for the use
 * case on screen. The stopwatch times a panel from the moment it is added to its first synced
 * event; beside each change, how many other panels loaded again before the next change (it stays 0).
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
            <col style={{ width: "18%" }} />
            <col style={{ width: "17%" }} />
            <col style={{ width: "22%" }} />
            <col style={{ width: "7%" }} />
            <col style={{ width: "13%" }} />
            <col style={{ width: "23%" }} />
          </colgroup>
          <thead>
            <tr>
              <th>Panel</th>
              <th>Origin</th>
              <th>Topics</th>
              <th>Contract</th>
              <th>In UC{useCase.n}</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {allowlist.map((panel) => {
              const state = present.has(panel.id) ? states.get(panel.id) : undefined
              const manifest = state?.phase === "connected" ? state.manifest : null
              const where = visible.has(panel.id) ? "on" : present.has(panel.id) ? "hidden" : "out"
              const candidates = allowlist.filter((p) => p.id !== panel.id && !visible.has(p.id))
              return (
                <tr key={panel.id} data-testid={`registry-${panel.id}`} data-where={where}>
                  <td>
                    <span className="kind" data-kind={manifest?.kind ?? "unknown"} />
                    {panel.title}
                  </td>
                  <td className="mono">{panel.origin.replace(/^https?:\/\//, "")}</td>
                  <td className="mono topics">{manifest ? manifest.subscribes.join(", ") : where === "out" ? "not added" : "waiting for its manifest"}</td>
                  <td className="mono">{manifest ? manifest.contractVersions.map((v) => `v${v}`).join(" ") : "–"}</td>
                  <td>
                    <span className="where" data-where={where}>
                      {where === "on" ? "On stage" : where === "hidden" ? "One click away" : "Not added"}
                    </span>
                  </td>
                  <td className="acts">
                    {where === "on" ? (
                      <>
                        <button type="button" className="btn-sm pressable" data-testid={`remove-${panel.id}`} onClick={() => registry.remove(panel.id)}>
                          Remove
                        </button>
                        <Menu onAction={(incoming) => registry.replace(panel.id, incoming)}>
                          <MenuTrigger className="btn-sm pressable menu-btn" aria-label={`Replace ${panel.title} with`} data-testid={`replace-${panel.id}`} disabled={candidates.length === 0}>
                            Replace
                            <ChevronDown size={12} aria-hidden />
                          </MenuTrigger>
                          <MenuContent className="menu" side="bottom" align="end" sideOffset={4}>
                            {candidates.map((c) => (
                              <MenuItem key={c.id} value={c.id} className="menu-item" data-testid={`replace-${panel.id}-with-${c.id}`}>
                                {c.title}
                              </MenuItem>
                            ))}
                          </MenuContent>
                        </Menu>
                      </>
                    ) : (
                      <button type="button" className="btn-sm pressable" data-testid={`add-${panel.id}`} onClick={() => registry.add(panel.id)}>
                        Add to UC{useCase.n}
                      </button>
                    )}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
        <p className="how">Manifests as each panel sent them in panel.hello. Only origins on the allowlist can join; a change here touches no other panel.</p>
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
          <p>Add or replace a panel to time it from its manifest to its first synced event.</p>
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
                  <li key={c.at + c.id} data-reloaded={reloaded}>
                    <span className="mono">{clock(c.at)}</span>
                    <span>
                      {c.kind === "replace" ? `${titleOf(c.replaced!)} → ${titleOf(c.id)}` : `${c.kind === "add" ? "Added" : "Removed"} ${titleOf(c.id)}`}
                    </span>
                    <span className="num">
                      {reloaded} of {c.others.length} others reloaded
                    </span>
                  </li>
                )
              })}
          </ol>
        )}
        <p className="how">Measured at the shell from the broker log: added, panel.hello accepted, first handled context.ack</p>
      </div>
    </div>
  )
}
