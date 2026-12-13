"use client"

import type { PanelState } from "@capitcalc/contract"
import { X } from "lucide-react"
import { useEffect, useRef } from "react"

import { authOf } from "@/app/panel-header"
import type { CommandOutcome, PanelEntry } from "@/app/workspace"
import { DEGRADED_DELAY_MS, type Link, type Presence } from "@/lib/presence"
import type { ShellSettings } from "@/lib/settings"

/**
 * The demo personas, by the key each app's own sign-in window takes as a login hint. Which
 * rights a persona has is each app's decision, never the workspace's.
 */
export const PERSONAS = [
  { key: "package-engineer", label: "Package engineer" },
  { key: "project-reviewer", label: "Project reviewer" },
  { key: "approver", label: "Approver" },
  { key: "planner", label: "Planner" },
] as const

export interface PersonaRun {
  persona: string
  startedAt: number
  /** The panels asked to switch. */
  targets: string[]
  /** Panels whose sign-in window the browser blocked; each click on Continue opens the next. */
  blocked: string[]
  signOut: string | null
}

export interface ResetRun {
  panels: Array<{ id: string; title: string; skipped: boolean; result: CommandOutcome | null }>
}

const LINKS: Array<{ link: Link; label: string }> = [
  { link: "live", label: "Live" },
  { link: "degraded", label: "Degraded" },
  { link: "offline", label: "Offline" },
]

/**
 * The presenter's controls. Hidden until Ctrl+Shift+. (Cmd on a Mac) is pressed in the shell or
 * in any panel, or the mark is clicked three times. It never animates: it is opened from the
 * keyboard, and it should not draw the room's eye.
 */
export function Tray({
  onClose,
  panels,
  states,
  presence,
  settings,
  onSettings,
  personaRun,
  onPersona,
  onContinue,
  onSignOut,
  reset,
  onReset,
  onLink,
}: {
  onClose: () => void
  panels: PanelEntry[]
  states: ReadonlyMap<string, PanelState | undefined>
  presence: ReadonlyMap<string, Presence>
  settings: ShellSettings
  onSettings: (next: ShellSettings) => void
  personaRun: PersonaRun | null
  onPersona: (persona: string) => void
  onContinue: () => void
  onSignOut: () => void
  reset: ResetRun | null
  onReset: () => void
  onLink: (id: string, link: Link) => void
}) {
  const ref = useRef<HTMLElement>(null)
  useEffect(() => {
    ref.current?.focus()
  }, [])

  const sessions = panels.map((p) => ({ panel: p, auth: authOf(states.get(p.id)) }))
  const signedIn = sessions.filter((s) => s.auth.key === "signed-in")
  const shared = signedIn.length > 0 && signedIn.every((s) => s.auth.label === signedIn[0]!.auth.label) ? signedIn[0]!.auth.label : null
  const target = personaRun ? PERSONAS.find((p) => p.key === personaRun.persona)?.label : null
  const nextBlocked = personaRun?.blocked[0] ? panels.find((p) => p.id === personaRun.blocked[0]) : null
  const resetDone = reset ? reset.panels.filter((p) => p.result || p.skipped).length : 0

  return (
    <aside
      className="tray"
      ref={ref}
      tabIndex={-1}
      role="dialog"
      aria-label="Presenter tray"
      data-testid="tray"
      onKeyDown={(e) => {
        if (e.key === "Escape") onClose()
      }}
    >
      <header className="tray-head">
        <b>Presenter</b>
        <kbd>Ctrl ⇧ .</kbd>
        <span className="grow" />
        <button type="button" className="icon-btn" aria-label="Close the presenter tray" onClick={onClose}>
          <X size={14} />
        </button>
      </header>

      <section className="tray-sec" aria-labelledby="tray-persona">
        <h6 id="tray-persona">Persona</h6>
        <div className="seg two" role="group" aria-label="Sign every panel in as">
          {PERSONAS.map((p) => (
            <button key={p.key} type="button" className="pressable" aria-pressed={shared === p.label} data-testid={`persona-${p.key}`} onClick={() => onPersona(p.key)}>
              {p.label}
            </button>
          ))}
        </div>
        {nextBlocked && (
          <div className="tray-note warn" data-testid="persona-continue">
            The browser opened one sign-in window per click.
            <button type="button" className="btn-sm pressable" onClick={onContinue}>
              Sign in to {nextBlocked.title}
              <span className="num"> ({personaRun!.blocked.length} left)</span>
            </button>
          </div>
        )}
        <ul className="tray-list" data-testid="persona-sessions">
          {sessions.map(({ panel, auth }) => {
            const asked = personaRun?.targets.includes(panel.id)
            const done = asked && auth.key === "signed-in" && auth.label === target
            return (
              <li key={panel.id} data-panel={panel.id} data-auth={auth.key}>
                <span>{panel.title}</span>
                <span className="st" data-auth={auth.key}>
                  <i />
                  {auth.label}
                </span>
                <span className="mark" aria-label={done ? "switched" : undefined}>{done ? "✓" : asked ? "…" : ""}</span>
              </li>
            )
          })}
        </ul>
        <div className="tray-row">
          <button type="button" className="btn-sm pressable" data-testid="sign-everyone-out" onClick={onSignOut}>
            Sign every panel out
          </button>
        </div>
        <p className="tray-how">
          Each app ends its session through its own server, then signs in through its own window. The persona goes as a login hint; no code or session passes through the workspace.
        </p>
      </section>

      <section className="tray-sec" aria-labelledby="tray-chaos">
        <h6 id="tray-chaos">Source links</h6>
        <ul className="tray-list links">
          {panels.map((panel) => {
            const link = presence.get(panel.id)?.link ?? "live"
            return (
              <li key={panel.id}>
                <span>{panel.title}</span>
                <span className="seg mini" role="group" aria-label={`${panel.title} link`}>
                  {LINKS.map((l) => (
                    <button key={l.link} type="button" aria-pressed={link === l.link} data-link={l.link} data-testid={`link-${panel.id}-${l.link}`} onClick={() => onLink(panel.id, l.link)}>
                      {l.label}
                    </button>
                  ))}
                </span>
              </li>
            )
          })}
        </ul>
        <p className="tray-how">Offline cuts the frame; Degraded holds each reply {DEGRADED_DELAY_MS / 1000} s at the workspace. The badges and the scorecard show only what the workspace then measures.</p>
      </section>

      <section className="tray-sec" aria-labelledby="tray-reset">
        <h6 id="tray-reset">Reset</h6>
        <div className="tray-row">
          <button type="button" className="btn-sm strong pressable" data-testid="reset" onClick={onReset}>
            Reset to seed
          </button>
          {reset && (
            <span className="tray-meta num" data-testid="reset-progress">
              {resetDone} of {reset.panels.length} apps answered
            </span>
          )}
        </div>
        {reset && (
          <ul className="tray-list results" data-testid="reset-results">
            {reset.panels.map((p) => (
              <li key={p.id} data-panel={p.id} data-result={p.skipped ? "skipped" : !p.result ? "waiting" : p.result.ok ? (p.result.changed ? "changed" : "unchanged") : "failed"}>
                <span>{p.title}</span>
                <span className="detail">{p.skipped ? "takes no shell commands" : !p.result ? "…" : p.result.ok ? p.result.detail : p.result.reason}</span>
              </li>
            ))}
          </ul>
        )}
        <p className="tray-how">Every app returns to its seed through its own server, and the workspace to its opening layout with no context. A second reset changes nothing.</p>
      </section>

      <section className="tray-sec" aria-labelledby="tray-travel">
        <h6 id="tray-travel">Sync travel</h6>
        <div className="seg" role="group" aria-label="Sync travel">
          {([300, 450] as const).map((ms) => (
            <button key={ms} type="button" aria-pressed={settings.travelMs === ms} data-testid={`travel-${ms}`} onClick={() => onSettings({ ...settings, travelMs: ms })}>
              <span className="num">{ms}</span> ms
            </button>
          ))}
        </div>
      </section>
    </aside>
  )
}
