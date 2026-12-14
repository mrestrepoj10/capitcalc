"use client"

import { PanelId, type Broker, type GuideAnchorId, type LogEntry, type MessageId, type PanelState, type PersonaKey } from "@capitcalc/contract"
import { Check, ChevronLeft, ChevronRight, Compass, X } from "lucide-react"
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react"

import { Tip } from "@/app/tip"
import { PERSONAS } from "@/app/tray"
import type { PanelEntry } from "@/app/workspace"
import { atHolds, GUIDE, guideFor, move, personaOf, rfpLabel, runnable, sameTarget, start, tickKey, type At, type Move, type Run, type Step } from "@/lib/guide"
import { USE_CASES, type UseCaseId } from "@/lib/layout"

const EASE_IN_OUT = "cubic-bezier(0.77, 0, 0.175, 1)"
/** The beacon's glide between targets, across panels. */
const GLIDE_MS = 250
/** With no answer from the panel by then, the beacon goes to the panel's header. */
const LOCATE_CAP_MS = 1500
/** The beat between the event that completes a step and the next step. */
const ADVANCE_MS = 200
const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches
const byKey = () => document.documentElement.dataset.input === "key"
const label = (p: PersonaKey) => PERSONAS.find((x) => x.key === p)!.label

/** What the guide needs from the workspace. It acts only through these: shell-level actions. */
export interface GuideHost {
  uc: UseCaseId
  /** Shows a use case on `at`, else on the context it opens on from the switcher. */
  showUseCase: (uc: UseCaseId, at?: At) => void
  /** A context.select the shell sent to open a use case: never the presenter's event. */
  opening: (id: string) => boolean
  /** The shared context now, as the log holds it. */
  context: { target: At["target"]; attribute?: string } | null
  /** Broadcasts a context from the shell; returns the envelope's id. */
  select: (at: At) => string
  /** Ready sign-in and the top bar's persona; null under Required. */
  topPersona: PersonaKey | null
  switchPersona: (persona: PersonaKey) => void
  /** The persona a panel reports it is signed in as. */
  sessionOf: (panel: string) => string | null
  addPanel: (panel: string) => void
  broker: Broker
  log: ReadonlyArray<LogEntry>
  states: ReadonlyMap<string, PanelState | undefined>
  frames: RefObject<Map<string, HTMLIFrameElement>>
  allowlist: PanelEntry[]
  /** Counts each time Share context opens. */
  shareOpened: number
}

/** Where the beacon is asked to go: a control's box in a panel, that panel's header, a shell control. */
interface Locate {
  panel: string
  anchor: string
  request: MessageId
  at: number
}

/** The request the guide sent, read back from the log: the shell's last guide.locate of this control. */
function latestLocate(log: ReadonlyArray<LogEntry>, panel: string, anchor: string): Locate | null {
  for (let i = log.length - 1; i >= 0; i--) {
    const e = log[i]!
    if (e.kind === "relayed" && e.envelope.topic === "guide.locate" && e.envelope.payload.anchor === anchor && e.to.some((to) => to === panel))
      return { panel, anchor, request: e.envelope.id, at: e.at }
  }
  return null
}

/** The panel's latest answer to a locate: where the control is, or that it is not shown. */
function latestAnswer(log: ReadonlyArray<LogEntry>, request: MessageId) {
  for (let i = log.length - 1; i >= 0; i--) {
    const e = log[i]!
    if (e.kind === "relayed" && e.envelope.topic === "guide.anchor" && e.envelope.payload.request === request && e.envelope.payload.state !== "activated") return e.envelope.payload
  }
  return null
}

export interface GuideView {
  run: Run | null
  step: Step | null
  /** The panels the current step spotlights; null when the guide is not running. */
  spot: ReadonlySet<string> | null
}

/**
 * The guided demo: state, the arrival at each step (use case, context, persona), the locate
 * request to the panel, and the events that complete a step. Drawn by the components below.
 */
export function useGuide(host: GuideHost) {
  const [run, setRun] = useState<Run | null>(null)
  const [intro, setIntro] = useState<UseCaseId | null>(null)
  const [drawer, setDrawer] = useState(false)
  const [ticks, setTicks] = useState<ReadonlySet<string>>(new Set())
  const [calloutHidden, setCalloutHidden] = useState(false)
  const [skipIntros, setSkipIntros] = useState(false)
  /** The arrival whose control was used: its beacon stops pulsing. */
  const [usedAt, setUsedAt] = useState("")
  const hostRef = useRef(host)
  useLayoutEffect(() => {
    hostRef.current = host
  })

  const g = run ? guideFor(run.uc) : null
  const steps = g ? runnable(g) : []
  const step = run && !run.finished ? (steps[run.step] ?? null) : null
  /** One arrival at one step: Back and forth to the same step is a new arrival. */
  const runKey = run && !run.finished ? `${run.n}:${run.uc}:${run.step}` : ""
  const used = !!runKey && usedAt === runKey

  // A use case picked in the switcher while a guide runs: the guide follows, with no intro.
  const [seenUc, setSeenUc] = useState(host.uc)
  if (seenUc !== host.uc) {
    setSeenUc(host.uc)
    if (run && !run.finished && run.uc !== host.uc) {
      setCalloutHidden(false)
      setRun(start(host.uc))
    }
  }

  // ---- moving: a step change by key does not glide; every change shows the callout again ----
  const go = useCallback((m: Move) => {
    setCalloutHidden(false)
    setRun((r) => (r ? move(r, m) : r))
  }, [])
  const begin = useCallback((uc: UseCaseId, at = 0) => {
    setIntro(null)
    setCalloutHidden(false)
    setRun(start(uc, at))
  }, [])
  const openIntro = useCallback(
    (uc: UseCaseId) => {
      setDrawer(false)
      if (skipIntros) begin(uc)
      else setIntro(uc)
    },
    [skipIntros, begin]
  )
  const stop = useCallback(() => {
    setRun(null)
    setIntro(null)
  }, [])

  // ---- arriving at a step: the use case, then the context it starts from, then who does it ----
  const ignored = useRef(new Set<string>())
  const arrival = useRef<{ key: string; at: number }>({ key: "", at: 0 })
  useEffect(() => {
    if (!run || run.finished || !step) return
    const h = hostRef.current
    if (arrival.current.key === runKey) return
    arrival.current = { key: runKey, at: Date.now() }
    // The presenter's own action stands; any other arrival sets the context the step starts from.
    const at = run.via === "done" ? undefined : step.at
    if (h.uc !== run.uc) h.showUseCase(run.uc, at)
    else if (at && !atHolds(at, h.context)) ignored.current.add(h.select(at))
    // A forward move keeps the persona the presenter has; a start, Back or a jump sets the step's.
    const persona = personaOf(guideFor(run.uc), step)
    if (run.via !== "next" && run.via !== "done" && h.topPersona && h.topPersona !== persona) h.switchPersona(persona)
  }, [run, step, runKey])

  // ---- where the beacon points: in Required sign-in, a step for another persona points at the app's own sign-in ----
  const target = step?.target
  const persona = run && step ? personaOf(guideFor(run.uc), step) : null
  const targetPanel = target && "panel" in target ? target.panel : null
  const needsSignIn = !!(targetPanel && persona && !host.topPersona && host.sessionOf(targetPanel) !== label(persona))
  const anchor = targetPanel && target && "panel" in target ? (needsSignIn ? "sign-in" : target.anchor) : undefined
  const targetState = targetPanel ? host.states.get(targetPanel) : undefined
  const listens = targetState?.phase === "connected" && targetState.manifest.subscribes.includes("guide.locate")
  const located = useRef<string | null>(null)
  // Ask the target's panel where its control is: once per arrival, again when the panel (re)joins.
  useEffect(() => {
    const h = hostRef.current
    // A panel that loads again is waiting, then listens again: asked again.
    const want = targetPanel && anchor && listens && runKey ? `${targetPanel}:${anchor}:${runKey}` : null
    if (want === located.current) return
    // The panel asked before stops looking.
    const prev = located.current?.split(":")[0]
    if (prev && prev !== targetPanel) h.broker.send("guide.locate", { anchor: null }, [PanelId.parse(prev)])
    located.current = want
    if (want) h.broker.send("guide.locate", { anchor: anchor as GuideAnchorId }, [PanelId.parse(targetPanel!)])
  }, [targetPanel, anchor, listens, runKey])
  // Stop the panel looking when the guide stops.
  useEffect(() => {
    if (runKey) return
    const prev = located.current?.split(":")[0]
    if (prev) hostRef.current.broker.send("guide.locate", { anchor: null }, [PanelId.parse(prev)])
    located.current = null
  }, [runKey])

  const locate = runKey && targetPanel && anchor ? latestLocate(host.log, targetPanel, anchor) : null
  const answer = locate ? latestAnswer(host.log, locate.request) : null

  // ---- the event that completes the step; the next follows 200 ms later ----
  const completed = useRef("")
  const share = useRef(host.shareOpened)
  useEffect(() => {
    if (!run || run.finished || !step) return
    const key = arrival.current.key
    if (completed.current === key) return
    const since = arrival.current.at
    let done = false
    let activated = false
    for (let i = host.log.length - 1; i >= 0; i--) {
      const e = host.log[i]!
      if (e.at < since) break
      if (e.kind !== "relayed") continue
      const env = e.envelope
      if (env.topic === "guide.anchor" && locate && env.payload.request === locate.request && env.payload.state === "activated") activated = true
      if (env.topic === "context.select" && step.done.kind === "select" && !ignored.current.has(env.id) && !hostRef.current.opening(env.id) && sameTarget(env.payload.target, step.done.target) && (!step.done.attribute || env.payload.attribute === step.done.attribute)) done = true
    }
    if (activated || (step.done.kind === "select" && done)) setUsedAt(runKey)
    if (step.done.kind === "activated" && activated) done = true
    if (step.done.kind === "share" && host.shareOpened !== share.current) done = true
    share.current = host.shareOpened
    if (!done) return
    completed.current = key
    setTicks((t) => new Set(t).add(tickKey(run.uc, run.step)))
    // Not cleared by the next log entry: only a step change (the check below) cancels it.
    setTimeout(() => {
      if (arrival.current.key === key) go({ kind: "done" })
    }, ADVANCE_MS)
  }, [host.log, host.shareOpened, run, step, locate, go, runKey])

  /** "Do this step": the persona first, then the shell's own action. Never inside an app. */
  const doThis = useCallback(() => {
    if (!run || !step) return
    const h = hostRef.current
    const p = personaOf(guideFor(run.uc), step)
    if (h.topPersona && h.topPersona !== p) h.switchPersona(p)
    else if (h.topPersona && targetPanel && h.sessionOf(targetPanel) !== label(p)) h.switchPersona(p)
    if (step.do?.kind === "select") h.select(step.do.at)
    else if (step.do?.kind === "add-panel") h.addPanel(step.do.panel)
  }, [run, step, targetPanel])
  const personaDiffers = !!(host.topPersona && persona && (host.topPersona !== persona || (targetPanel && host.sessionOf(targetPanel) !== null && host.sessionOf(targetPanel) !== label(persona))))
  const canDo = !!step && (!!step.do || personaDiffers)

  const view: GuideView = { run, step, spot: step ? new Set(step.panels) : null }
  return {
    view,
    run,
    step,
    steps,
    intro,
    drawer,
    ticks,
    calloutHidden,
    used,
    locate,
    answer,
    needsSignIn,
    persona,
    canDo,
    personaDiffers,
    setDrawer,
    openIntro,
    closeIntro: () => setIntro(null),
    begin,
    beginSkippingIntros: (uc: UseCaseId) => {
      setSkipIntros(true)
      begin(uc)
    },
    go,
    stop,
    doThis,
    hideCallout: () => setCalloutHidden(true),
    showCallout: () => setCalloutHidden(false),
  }
}
export type Guide = ReturnType<typeof useGuide>

// ---- the top bar's button --------------------------------------------------------------------------
export function GuideButton({ guide }: { guide: Guide }) {
  const running = !!guide.run && !guide.run.finished
  return (
    <button
      type="button"
      className="guide-btn pressable"
      data-testid="guide-button"
      aria-expanded={guide.drawer}
      data-running={running || undefined}
      onClick={() => guide.setDrawer(!guide.drawer)}
    >
      <Compass size={14} aria-hidden />
      Guide
      {running && <i aria-hidden />}
    </button>
  )
}

// ---- the drawer: UC0 to UC4, each step quoting its RFP step, ticked when done ------------------------
export function GuideDrawer({ guide }: { guide: Guide }) {
  const ref = useRef<HTMLElement>(null)
  useEffect(() => {
    if (guide.drawer) ref.current?.focus()
  }, [guide.drawer])
  return (
    <aside className="gdrawer" ref={ref} tabIndex={-1} data-open={guide.drawer || undefined} inert={!guide.drawer} aria-label="Guide" data-testid="guide-drawer">
      <header className="gdrawer-head">
        <b>Guide</b>
        <span className="gdrawer-sub">Each use case as the RFP demonstrates it</span>
        <span className="grow" />
        <button type="button" className="icon-btn" aria-label="Close the guide list" onClick={() => guide.setDrawer(false)}>
          <X size={14} />
        </button>
      </header>
      <ol className="gdrawer-list">
        {GUIDE.map((g) => {
          const built = runnable(g)
          const done = built.filter((_, i) => guide.ticks.has(tickKey(g.uc, i))).length
          const active = guide.run?.uc === g.uc && !guide.run.finished
          const n = USE_CASES.find((u) => u.id === g.uc)!.n
          return (
            <li key={g.uc} className="guc" data-guide-uc={g.uc} data-active={active || undefined} data-testid={`guide-uc-${g.uc}`}>
              <div className="guc-head">
                <span className="guc-n mono">UC{n}</span>
                <span className="guc-title">{g.title}</span>
                <span className="guc-rfp mono">RFP {g.rfp}</span>
                <span className="grow" />
                <span className="guc-count num">
                  {done} of {built.length}
                </span>
                <button type="button" className="btn-sm pressable" data-testid={`guide-start-${g.uc}`} onClick={() => guide.openIntro(g.uc)}>
                  {active ? "Restart" : "Start"}
                </button>
              </div>
              <ol className="gsteps">
                {g.steps.map((s, i) => {
                  const index = built.indexOf(s)
                  const ticked = index >= 0 && guide.ticks.has(tickKey(g.uc, index))
                  const current = active && index === guide.run!.step
                  return (
                    <li key={i} className="gstep" data-built={s.built === false ? "no" : undefined} data-done={ticked || undefined} data-current={current || undefined}>
                      <span className="gtick" aria-label={ticked ? "done" : undefined}>
                        {ticked && <Check size={11} strokeWidth={3} />}
                      </span>
                      <span className="gnum mono">
                        {s.rfp}
                        {s.n ? ` · ${s.n}` : ""}
                      </span>
                      {s.built === false ? (
                        <span className="gquote">
                          {s.quote} <em className="gnot">not in this build</em>
                        </span>
                      ) : (
                        <button type="button" className="gquote" onClick={() => (active ? guide.go({ kind: "jump", step: index }) : guide.begin(g.uc, index))}>
                          {s.quote}
                        </button>
                      )}
                    </li>
                  )
                })}
              </ol>
            </li>
          )
        })}
      </ol>
    </aside>
  )
}

// ---- the intro card: one per use case started from the drawer ------------------------------------------
export function IntroCard({ guide, panelsOf }: { guide: Guide; panelsOf: (uc: UseCaseId) => number }) {
  const uc = guide.intro
  const startRef = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (uc) startRef.current?.focus()
  }, [uc])
  if (!uc) return null
  const g = guideFor(uc)
  const n = USE_CASES.find((u) => u.id === uc)!.n
  return (
    <div className="gintro-wrap" data-testid="guide-intro" onPointerDown={(e) => e.target === e.currentTarget && guide.closeIntro()}>
      <section className="gintro" role="dialog" aria-modal="true" aria-labelledby="gintro-title" onKeyDown={(e) => e.key === "Escape" && (e.stopPropagation(), guide.closeIntro())}>
        <p className="gintro-eyebrow mono">
          UC{n} · RFP {g.rfp}
        </p>
        <h2 id="gintro-title">{g.title}</h2>
        <p className="gintro-outcome">“{g.outcome}”</p>
        <p className="gintro-meta num" data-testid="guide-intro-meta">
          {runnable(g).length} steps · {panelsOf(uc)} panels
        </p>
        <div className="gintro-actions">
          <button type="button" ref={startRef} className="gbtn strong pressable" data-testid="guide-intro-start" onClick={() => guide.begin(uc)}>
            Start
          </button>
          <button type="button" className="gbtn pressable" data-testid="guide-intro-skip" onClick={() => guide.beginSkippingIntros(uc)}>
            Skip intro
          </button>
        </div>
      </section>
    </div>
  )
}

// ---- the step bar: "UC0 · 3 of 7 · title · ‹ ›" over one segment per step ---------------------------------
export function StepBar({ guide }: { guide: Guide }) {
  const { run, steps } = guide
  if (!run) return null
  const g = guideFor(run.uc)
  const n = USE_CASES.find((u) => u.id === run.uc)!.n
  const next = USE_CASES.find((u) => u.n === n + 1)
  return (
    <nav className="stepbar" aria-label="Guide steps" data-testid="step-bar" data-finished={run.finished || undefined}>
      <span className="sb-uc mono">UC{n}</span>
      {run.finished ? (
        <>
          <span className="sb-text" data-testid="step-bar-text">
            · done · {g.title}
          </span>
          <span className="grow" />
          {next && (
            <button type="button" className="gbtn pressable" data-testid="guide-next-uc" onClick={() => guide.openIntro(next.id)}>
              Next: UC{next.n} {next.name}
              <ChevronRight size={13} aria-hidden />
            </button>
          )}
        </>
      ) : (
        <>
          <button type="button" className="sb-text" data-testid="step-bar-text" onClick={guide.showCallout}>
            <span className="num">
              · {run.step + 1} of {steps.length} ·
            </span>{" "}
            {steps[run.step]!.title}
          </button>
          <button type="button" className="icon-btn" aria-label="Back" data-testid="guide-back" disabled={run.visited.length < 2} onClick={() => guide.go({ kind: "back" })}>
            <ChevronLeft size={15} />
          </button>
          <button type="button" className="icon-btn" aria-label="Next" data-testid="guide-next" onClick={() => guide.go({ kind: "next" })}>
            <ChevronRight size={15} />
          </button>
          <div className="sb-segs" role="group" aria-label="Steps">
            {steps.map((s, i) => (
              <Tip key={i} label={`${i + 1}. ${s.title}`}>
                <button
                  type="button"
                  className="sb-seg"
                  data-testid={`step-seg-${i}`}
                  data-current={i === run.step || undefined}
                  data-done={guide.ticks.has(tickKey(run.uc, i)) || undefined}
                  aria-label={`Step ${i + 1}: ${s.title}`}
                  aria-current={i === run.step ? "step" : undefined}
                  onClick={() => guide.go({ kind: "jump", step: i })}
                >
                  <i />
                </button>
              </Tip>
            ))}
          </div>
        </>
      )}
      <button type="button" className="icon-btn" aria-label="Exit the guide" data-testid="guide-exit" onClick={guide.stop}>
        <X size={14} />
      </button>
      <span className="sr-only" aria-live="polite">
        {run.finished ? `UC${n} done` : `Step ${run.step + 1} of ${steps.length}: ${steps[run.step]!.say}`}
      </span>
    </nav>
  )
}

// ---- the beacon and its callout, over everything, pointing into the panels ----------------------------------

type Point = { x: number; y: number; at: "control" | "header" | "shell" }

/** The centre of an element's box on screen. */
const centre = (r: DOMRect) => ({ x: r.left + r.width / 2, y: r.top + r.height / 2 })

/**
 * Where the beacon goes now: the control the panel reported (mapped through its frame's scale),
 * else the panel's header once the panel says the control is not shown or 1.5 s pass with no
 * answer; "wait" while the first answer may still come; null when there is nowhere to point.
 */
function pointFor(guide: Guide, frames: Map<string, HTMLIFrameElement>, now: number): Point | "wait" | null {
  const step = guide.step
  if (!step) return null
  const target = step.target
  if ("shell" in target) {
    const el = document.querySelector<HTMLElement>(`[data-guide="${target.shell}"]`)
    return el ? { ...centre(el.getBoundingClientRect()), at: "shell" } : null
  }
  const section = document.querySelector<HTMLElement>(`.panel[data-panel="${target.panel}"]:not([data-hidden])`)
  if (!section) return null
  // The header's empty middle, so the beacon covers none of its words; the title if it has none.
  const header = () => {
    const gap = section.querySelector(".phead > .grow")?.getBoundingClientRect()
    const box = gap && gap.width >= 28 ? gap : section.querySelector(".ptitle")?.getBoundingClientRect()
    return box ? { ...centre(box), at: "header" as const } : null
  }
  const { locate, answer } = guide
  if (!locate) return header()
  if (answer?.state === "shown") {
    const frame = frames.get(target.panel)
    const body = section.querySelector(".frame")?.getBoundingClientRect()
    if (frame && body) {
      const box = frame.getBoundingClientRect()
      const scale = frame.offsetWidth ? box.width / frame.offsetWidth : 1
      const r = answer.rect
      const p = { x: box.left + (r.x + r.w / 2) * scale, y: box.top + (r.y + r.h / 2) * scale }
      if (p.x >= body.left && p.x <= body.right && p.y >= body.top && p.y <= body.bottom) return { ...p, at: "control" }
    }
    return header()
  }
  if (answer?.state === "not-shown" || now - locate.at > LOCATE_CAP_MS) return header()
  return "wait"
}

export function GuideLayer({ guide, frames }: { guide: Guide; frames: RefObject<Map<string, HTMLIFrameElement>> }) {
  const beacon = useRef<HTMLDivElement>(null)
  const callout = useRef<HTMLDivElement>(null)
  const latest = useRef(guide)
  useLayoutEffect(() => {
    latest.current = guide
  })
  const [landing, setLanded] = useState<{ key: string; x: number; y: number; side: "left" | "right" | "below" } | null>(null)
  /** Where the step bar ends: the callout never covers it. */
  const floor = () => (document.querySelector(".stepbar")?.getBoundingClientRect().bottom ?? 48) + 8
  /** Where the beacon is, kept across steps so the next step's beacon glides from here. */
  const current = useRef<{ x: number; y: number } | null>(null)
  const stepKey = guide.run ? `${guide.run.n}:${guide.run.finished}` : ""

  useEffect(() => {
    if (!stepKey) return
    let raf = 0
    let movedAt = 0
    let glide = !byKey() && !reduced()
    // How this step moves the beacon, set even when it stays put: a key or reduced motion never glides.
    if (beacon.current && !glide) beacon.current.style.transition = "none"
    let shownAt: string | null = null
    const tick = () => {
      raf = requestAnimationFrame(tick)
      const g = latest.current
      const el = beacon.current
      if (!el) return
      const now = performance.now()
      const moving = !!document.querySelector(".stage[data-moving]")
      const p = pointFor(g, frames.current, Date.now())
      if (p === "wait" || moving) return
      if (!p) {
        el.dataset.hidden = ""
        current.current = null
        if (shownAt !== "none") {
          shownAt = "none"
          setLanded({ key: stepKey, x: innerWidth / 2, y: -1, side: "below" })
        }
        return
      }
      delete el.dataset.hidden
      el.dataset.at = p.at
      const was = current.current
      if (!was || Math.hypot(p.x - was.x, p.y - was.y) > 0.5) {
        // The first placement appears in place; later moves glide, across panels, unless a key moved the step.
        el.style.transition = was && glide ? `transform ${GLIDE_MS}ms ${EASE_IN_OUT}` : "none"
        el.style.transform = `translate(${p.x}px, ${p.y}px)`
        if (!was || Math.hypot(p.x - was.x, p.y - was.y) > 2) movedAt = now
        current.current = { x: p.x, y: p.y }
        glide = !byKey() && !reduced()
      }
      // The callout waits for the beacon to land and the panel to stop moving.
      const at = current.current!
      if (now - movedAt >= (glide ? GLIDE_MS : 0) + 30) {
        const key = `${Math.round(at.x)}:${Math.round(at.y)}`
        if (shownAt !== key) {
          shownAt = key
          // Under a header the callout hangs below it, over the panel's own top; beside a control, at its side.
          const side = p.at === "header" ? "below" : at.x + 24 + 280 + 12 <= innerWidth ? "right" : at.x - 24 - 280 >= 12 ? "left" : "below"
          setLanded({ key: stepKey, x: at.x, y: at.y, side })
        }
      }
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [stepKey, frames])

  /** Where the beacon landed for this step; the callout waits for it. */
  const landed = landing?.key === stepKey ? landing : null
  // Place the callout beside where the beacon landed; it enters from the beacon's side.
  useLayoutEffect(() => {
    const el = callout.current
    if (!el || !landed) return
    const h = el.offsetHeight
    const top = Math.max(floor(), Math.min(innerHeight - h - 44, landed.side === "below" ? landed.y + 20 : landed.y - h / 2))
    const left =
      landed.y < 0
        ? innerWidth / 2 - 140
        : landed.side === "right"
          ? landed.x + 24
          : landed.side === "left"
            ? landed.x - 24 - 280
            : Math.max(12, Math.min(innerWidth - 292, landed.x - 24))
    el.style.transform = `translate(${Math.round(left)}px, ${Math.round(landed.y < 0 ? floor() : top)}px)`
    el.dataset.side = landed.y < 0 ? "below" : landed.side
  }, [landed])

  const { step, run } = guide
  if (!run || run.finished || !step) return null
  const open = !!landed && !guide.calloutHidden
  const persona = guide.persona
  return (
    <div className="guide-layer" data-testid="guide-layer">
      <div className="beacon" ref={beacon} data-used={guide.used || undefined} data-testid="beacon" aria-hidden>
        <i className="ring outer" />
        <i className="ring inner" />
      </div>
      <div className="callout" ref={callout} data-open={open || undefined} inert={!open} data-testid="callout">
        <div className="callout-card" role="dialog" aria-label={rfpLabel(step)}>
          <p className="callout-rfp mono">{rfpLabel(step)}</p>
          {guide.needsSignIn && persona && <p className="callout-signin">Sign in to this app as {label(persona)} with its own sign-in first.</p>}
          <p className="callout-say">{step.say}</p>
          <div className="callout-actions">
            <button type="button" className="gbtn pressable" data-testid="callout-back" disabled={run.visited.length < 2} onClick={() => guide.go({ kind: "back" })}>
              Back
            </button>
            <span className="grow" />
            {guide.canDo && (
              <button type="button" className="gbtn pressable" data-testid="callout-do" onClick={guide.doThis}>
                Do this step
              </button>
            )}
            <button type="button" className="gbtn strong pressable" data-testid="callout-next" onClick={() => guide.go({ kind: "next" })}>
              Next
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
