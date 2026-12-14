"use client"

import type { PanelState, PersonaKey } from "@capitcalc/contract"
import { SegmentedControl, SegmentedControlItem } from "@ui-sdk/react/segmented-control"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@ui-sdk/react/select"
import { Switch, SwitchThumb } from "@ui-sdk/react/switch"
import { ChevronDown, X } from "lucide-react"
import { useEffect, useRef } from "react"

import { authOf } from "@/app/panel-header"
import type { CommandOutcome, PanelEntry } from "@/app/workspace"
import type { Link, Presence } from "@/lib/presence"
import { quickPersona, type QuickSignIn, type ShellSettings } from "@/lib/settings"

/**
 * The demo personas, by the key each app's own sign-in window takes as a login hint. Which
 * rights a persona has is each app's decision, never the workspace's.
 */
export const PERSONAS: ReadonlyArray<{ key: PersonaKey; label: string }> = [
  { key: "package-engineer", label: "Package engineer" },
  { key: "project-reviewer", label: "Project reviewer" },
  { key: "approver", label: "Approver" },
  { key: "planner", label: "Planner" },
]
const initials = (label: string) =>
  label
    .split(" ")
    .map((w) => w[0]!.toUpperCase())
    .join("")
const PERSONA_ITEMS = PERSONAS.map((p) => ({ value: p.key, label: p.label }))

/** An open list or its trigger: Escape there closes the list, not the tray. */
export const OPEN_LIST = '[aria-expanded="true"], [role="listbox"], [role="menu"]'

/** What the tray asks of quick sign-in; every sign-in and sign-out goes through each app's own server. */
export interface QuickControls {
  toggle: (on: boolean) => void
  persona: (persona: PersonaKey) => void
  signInAll: () => void
  override: (panel: string, persona: PersonaKey) => void
}

/** A persona picker that grows from its trigger, like every shell menu. */
function PersonaSelect({ value, onChange, label, testId, className, short }: { value: PersonaKey; onChange: (p: PersonaKey) => void; label: string; testId: string; className: string; short?: boolean }) {
  const current = PERSONAS.find((p) => p.key === value)!.label
  return (
    <Select items={PERSONA_ITEMS} value={value} onValueChange={(next) => next && onChange(next as PersonaKey)}>
      <SelectTrigger className={`${className} pressable menu-btn`} aria-label={short ? `${label} ${current}` : label} title={short ? current : undefined} data-testid={testId}>
        {short ? (
          <span>
            <span className="pre">as </span>
            {initials(current)}
          </span>
        ) : (
          <SelectValue />
        )}
        <ChevronDown size={12} aria-hidden />
      </SelectTrigger>
      <SelectContent className="menu" side="bottom" align="start" sideOffset={4}>
        {PERSONAS.map((p) => (
          <SelectItem key={p.key} value={p.key} className="menu-item" data-testid={`${testId}-${p.key}`}>
            {p.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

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
  quick,
  quickResults,
  onQuick,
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
  quick: QuickSignIn
  /** Each panel's answer to its last quick sign-in; null while it is still signing in. */
  quickResults: ReadonlyMap<string, CommandOutcome | null>
  onQuick: QuickControls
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
  const sharedKey = PERSONAS.find((p) => p.label === shared)?.key ?? null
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
        // Escape in a persona list, portalled out of the tray, or on its open trigger closes the list, not the tray.
        if (e.key === "Escape" && ref.current?.contains(e.target as Node) && !(e.target as Element).closest(OPEN_LIST)) onClose()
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
        <div className="tray-sec-head">
          <h6 id="tray-persona">Persona</h6>
          <label className="tray-switch">
            Quick sign-in
            <Switch className="switch" checked={quick.on} onCheckedChange={(on) => onQuick.toggle(on)} data-testid="quick-switch">
              <SwitchThumb className="switch-thumb" />
            </Switch>
          </label>
        </div>
        {quick.on ? (
          <>
            <div className="tray-split" data-testid="quick-controls">
              <button type="button" className="btn-sm strong pressable" data-testid="quick-sign-in-all" onClick={onQuick.signInAll}>
                Sign in all as
              </button>
              <PersonaSelect value={quick.persona} onChange={onQuick.persona} label="Persona for every panel" testId="quick-persona" className="btn-sm" />
            </div>
            <p className="tray-hint">Each app signs itself in, inside its own frame, through its own server. Set one app apart below.</p>
            <div className="tray-row">
              <button type="button" className="btn-sm pressable" data-testid="quick-sign-out-all" onClick={onSignOut}>
                Sign out all
              </button>
            </div>
          </>
        ) : (
          <>
            <SegmentedControl
              className="seg two"
              aria-label="Sign every panel in as"
              value={sharedKey}
              onValueChange={(next, details) => {
                // Arrow keys only move: a persona switch opens a sign-in window per app, so it waits for Space or a click.
                if (details.reason === "list-navigation") return details.cancel()
                if (next) onPersona(next)
              }}
            >
              {PERSONAS.map((p) => (
                <SegmentedControlItem key={p.key} value={p.key} className="pressable" data-testid={`persona-${p.key}`}>
                  {p.label}
                </SegmentedControlItem>
              ))}
            </SegmentedControl>
            {nextBlocked && (
              <div className="tray-note warn" data-testid="persona-continue">
                The browser opened one sign-in window per click.
                <button type="button" className="btn-sm pressable" onClick={onContinue}>
                  Sign in to {nextBlocked.title}
                  <span className="num"> ({personaRun!.blocked.length} left)</span>
                </button>
              </div>
            )}
            <div className="tray-row">
              <button type="button" className="btn-sm pressable" data-testid="sign-everyone-out" onClick={onSignOut}>
                Sign every panel out
              </button>
            </div>
          </>
        )}
      </section>

      <section className="tray-sec" aria-labelledby="tray-panels">
        <h6 id="tray-panels">Sessions, each app on its own origin, and source links</h6>
        <ul className="tray-list panels" data-testid="persona-sessions">
          {sessions.map(({ panel, auth }) => {
            const asked = personaRun?.targets.includes(panel.id)
            const done = asked && auth.key === "signed-in" && auth.label === target
            const link = presence.get(panel.id)?.link ?? "live"
            const answer = quickResults.get(panel.id)
            const quickState = !quick.on || answer === undefined ? undefined : answer === null ? "waiting" : answer.ok ? "signed-in" : "failed"
            const mark = quickState ? { waiting: "…", "signed-in": "✓", failed: "!" }[quickState] : done ? "✓" : asked ? "…" : ""
            return (
              <li key={panel.id} data-panel={panel.id} data-auth={auth.key} data-quick={quickState}>
                <span className="tray-who">
                  <span>{panel.title}</span>
                  <span className="origin mono" data-testid={`tray-origin-${panel.id}`}>
                    {panel.origin.replace(/^https?:\/\//, "")}
                  </span>
                  <span className="tray-st-line">
                    <span className="st" data-auth={auth.key}>
                      <i />
                      {auth.label}
                    </span>
                    {quick.on && (
                      <PersonaSelect
                        value={quickPersona(quick, panel.id)}
                        onChange={(p) => onQuick.override(panel.id, p)}
                        label={`Sign ${panel.title} in as`}
                        testId={`quick-persona-${panel.id}`}
                        className={`sel-mini${quick.overrides[panel.id] ? " set" : ""}`}
                        short
                      />
                    )}
                  </span>
                </span>
                <span className="mark" data-mark={quickState} title={answer && !answer.ok ? answer.reason : undefined} aria-label={done || quickState === "signed-in" ? "signed in" : undefined}>
                  {mark}
                </span>
                <SegmentedControl className="seg mini" aria-label={`${panel.title} link`} value={link} onValueChange={(next) => next && onLink(panel.id, next as Link)}>
                  {LINKS.map((l) => (
                    <SegmentedControlItem key={l.link} value={l.link} data-link={l.link} data-testid={`link-${panel.id}-${l.link}`}>
                      {l.label}
                    </SegmentedControlItem>
                  ))}
                </SegmentedControl>
              </li>
            )
          })}
        </ul>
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
      </section>

      <section className="tray-sec" aria-labelledby="tray-travel">
        <h6 id="tray-travel">Sync travel</h6>
        <SegmentedControl className="seg" aria-label="Sync travel" value={String(settings.travelMs)} onValueChange={(next) => next && onSettings({ ...settings, travelMs: Number(next) as ShellSettings["travelMs"] })}>
          {([300, 450] as const).map((ms) => (
            <SegmentedControlItem key={ms} value={String(ms)} data-testid={`travel-${ms}`}>
              <span className="num">{ms}</span> ms
            </SegmentedControlItem>
          ))}
        </SegmentedControl>
      </section>
    </aside>
  )
}
