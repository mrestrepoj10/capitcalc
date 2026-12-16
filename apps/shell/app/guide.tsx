"use client"

import { PanelId, type Broker, type GuideAnchorId, type LogEntry, type PanelState, type PersonaKey } from "@capitcalc/contract"
import { Check, ChevronLeft, ChevronRight, Compass, Pause, Play, RotateCcw, X } from "lucide-react"
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react"

import { useAutoplay } from "@/app/autoplay"
import { announcement, CalloutCard, ModeSwitch, MODE_LINE, SegmentFill, StatusWord } from "@/app/guide-play"
import { Tip } from "@/app/tip"
import { PERSONAS } from "@/app/tray"
import type { PanelEntry } from "@/app/workspace"
import { atHolds, GUIDE, guideFor, move, personaOf, rfpLabel, runnable, sameTarget, skipped, start, tick, tickKey, type At, type Move, type Run, type Step } from "@/lib/guide"
import { latestAnswer, latestLocate, seenSince, type Stray } from "@/lib/guide-log"
import { USE_CASES, type UseCaseId } from "@/lib/layout"
import { acted, planOf, type Mode } from "@/lib/play"
import { readGuideMode, storeGuideMode } from "@/lib/settings"

const EASE_IN_OUT = "cubic-bezier(0.77, 0, 0.175, 1)"
/** The beacon's glide between targets, across panels. */
const GLIDE_MS = 250
/** With no answer from the panel by then, the beacon goes to the panel's header. */
const LOCATE_CAP_MS = 1500
/** The beat between the event that completes a step and the next step. A write has none: its app's answer is the proof, and stays until the person moves on. */
const ADVANCE_MS = 200
/** Hands-on: an action step with nothing done for this long gets a hint, and its callout back. */
const IDLE_MS = 20_000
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
  broker: Broker
  log: ReadonlyArray<LogEntry>
  states: ReadonlyMap<string, PanelState | undefined>
  frames: RefObject<Map<string, HTMLIFrameElement>>
  allowlist: PanelEntry[]
  /** Counts each time Share context opens. */
  shareOpened: number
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
  /** The arrival whose control the app did not press when the guide asked. */
  const [declinedAt, setDeclinedAt] = useState("")
  /** The arrival that has had nothing happen for a while (Hands-on). */
  const [idleAt, setIdleAt] = useState("")
  const [stray, setStray] = useState<Stray | null>(null)
  const [mode, setModeState] = useState<Mode>(readGuideMode)
  /** What the last switch or Play says aloud. */
  const [said, setSaid] = useState("")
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
      setRun(start(host.uc, 0, "switch"))
    }
  }
  // What a run has done stays ticked in the drawer for the session.
  if (run?.done.some((i) => !ticks.has(tickKey(run.uc, i)))) setTicks(new Set([...ticks, ...run.done.map((i) => tickKey(run.uc, i))]))

  // ---- moving: a step change by key does not glide; every change shows the callout again ----
  const go = useCallback((m: Move) => {
    setCalloutHidden(false)
    // A look has nothing else to do it with: moving on from it is its event.
    setRun((r) => (r ? move(m.kind === "next" && runnable(guideFor(r.uc))[r.step]?.done.kind === "next" ? tick(r, r.step) : r, m) : r))
  }, [])
  const stop = useCallback(() => {
    setRun(null)
    setIntro(null)
  }, [])

  // ---- who does it, and the panels it is about ----
  const target = step?.target
  const persona = run && step ? personaOf(guideFor(run.uc), step) : null
  const targetPanel = target && "panel" in target ? target.panel : null
  const signedIn = !targetPanel || !persona || host.sessionOf(targetPanel) === label(persona)
  const needsSignIn = !host.topPersona && !signedIn
  // A panel the presenter took off the stage is not waited for.
  const silent = step?.panels.find((id) => host.states.has(id) && host.states.get(id)?.phase !== "connected") ?? null

  // ---- autoplay: one clock, the same steps ----
  const autoplay = mode === "autoplay"
  const { player, play, waiting, toggle } = useAutoplay(autoplay && !!runKey, { connected: !silent, signedIn, quick: !!host.topPersona, covered: drawer || !!intro, calloutHidden }, () => {
    setSaid("Playing.")
    setCalloutHidden(false)
  })
  const begin = useCallback(
    (uc: UseCaseId, at = 0) => {
      player.send({ kind: "stop" })
      setIntro(null)
      setCalloutHidden(false)
      setRun(start(uc, at))
    },
    [player]
  )
  const openIntro = useCallback(
    (uc: UseCaseId) => {
      setDrawer(false)
      if (skipIntros) begin(uc)
      else setIntro(uc)
    },
    [skipIntros, begin]
  )
  // Before the paint, so a new step never shows the last one's state.
  useLayoutEffect(() => {
    if (!autoplay || !run || !step || !runKey) {
      player.send({ kind: "stop" })
      return
    }
    const h = hostRef.current
    player.arrive(planOf(step), !!h.topPersona || !targetPanel || h.sessionOf(targetPanel) === label(personaOf(guideFor(run.uc), step)))
    if (run.via === "switch") player.send({ kind: "pause", by: "shell" })
    // A new arrival only: the run also changes when a step is ticked.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoplay, runKey, player])
  const signInAs = useCallback((as: PersonaKey, panel: string | null) => {
    const h = hostRef.current
    const session = panel ? h.sessionOf(panel) : null
    if (h.topPersona && (h.topPersona !== as || (session && session !== label(as)))) h.switchPersona(as)
  }, [])
  const setMode = (to: Mode) => {
    storeGuideMode(to)
    setModeState(to)
    setSaid(to === "autoplay" ? "Autoplay on. Space pauses." : "Hands-on. You do each step.")
    if (to === "autoplay" && persona && runKey) signInAs(persona, targetPanel)
  }

  // ---- arriving at a step: the use case, then the context it starts from, then who does it ----
  /** The selections that only put a step's context in place: never the presenter's, never the step's event. */
  const setUp = useRef(new Set<string>())
  /** The message the guide did this step with, if it did. */
  const act = useRef<string | null>(null)
  const arrival = useRef<{ key: string; at: number }>({ key: "", at: 0 })
  const putBack = useCallback((at: At | undefined) => {
    const h = hostRef.current
    if (at && !atHolds(at, h.context)) setUp.current.add(h.select(at))
  }, [])
  useEffect(() => {
    if (!run || run.finished || !step) return
    const h = hostRef.current
    if (arrival.current.key === runKey) return
    arrival.current = { key: runKey, at: Date.now() }
    act.current = null
    // The presenter's own action stands; any other arrival sets the context the step starts from.
    const at = run.via === "done" && !autoplay ? undefined : step.at
    if (h.uc !== run.uc) h.showUseCase(run.uc, at)
    else putBack(at)
    // In Hands-on a forward move keeps the persona the presenter has; every other arrival sets the step's.
    if (autoplay || (run.via !== "next" && run.via !== "done")) signInAs(personaOf(guideFor(run.uc), step), "panel" in step.target ? step.target.panel : null)
  }, [run, step, runKey, autoplay, putBack, signInAs])

  // ---- where the beacon points: in Required sign-in, a step for another persona points at the app's own sign-in;
  // once the person has made a write, at what the app answered ----
  const wrote = used && step?.auto.kind === "turn"
  const anchor = targetPanel && target && "panel" in target ? (needsSignIn ? "sign-in" : wrote ? "answer" : target.anchor) : undefined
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

  // ---- what the log says happened: the step's event, the guide's own action answered, a person at work ----
  const completed = useRef("")
  const heard = useRef(new Set<string>())
  const share = useRef(host.shareOpened)
  useEffect(() => {
    if (!run || run.finished || !step) return
    const key = arrival.current.key
    const seen = seenSince(host.log, {
      since: arrival.current.at,
      step,
      locate: locate?.request ?? null,
      act: act.current,
      setUp: (id) => setUp.current.has(id) || hostRef.current.opening(id),
    })
    const shared = host.shareOpened !== share.current
    share.current = host.shareOpened
    setStray((was) => (was?.id === seen.stray?.id ? was : seen.stray))
    // A person at work pauses Autoplay first; if what they did was the step, it goes on below.
    player.lookAtFocus()
    for (const id of [seen.inPanel, seen.stray?.id]) {
      if (!id || heard.current.has(id)) continue
      heard.current.add(id)
      player.person("panel")
      setIdleAt("")
    }
    if (seen.declined) {
      setDeclinedAt(runKey)
      player.send({ kind: "declined" })
    }
    if (seen.acked || seen.performed) player.send({ kind: "settled" })
    if (completed.current === key) return
    const pressed = seen.activated || seen.performed
    if (pressed || seen.selected) setUsedAt(runKey)
    if (!(step.done.kind === "select" ? seen.selected : step.done.kind === "activated" ? pressed : step.done.kind === "share" && shared)) return
    completed.current = key
    setRun((r) => r && tick(r, run.step))
    player.send({ kind: "done" })
    // Autoplay moves on when the result has been seen. Not cleared by the next log entry: only a step change (the check below) cancels it.
    if (!autoplay && step.auto.kind !== "turn")
      setTimeout(() => {
        if (arrival.current.key === key) go({ kind: "done" })
      }, ADVANCE_MS)
  }, [host.log, host.shareOpened, run, step, locate, go, runKey, player, autoplay])

  /** Does the step for the person: the shell's own selection, or the app's own control, asked for. Never a write. */
  const doIt = () => {
    if (!step) return
    const h = hostRef.current
    if (step.auto.kind === "select") act.current = h.select(step.auto.at)
    if (step.auto.kind !== "perform" || !("panel" in step.target)) return
    const { panel, anchor } = step.target
    const state = h.states.get(panel)
    if (state?.phase === "connected" && state.manifest.subscribes.includes("guide.perform")) {
      act.current = h.broker.send("guide.perform", { anchor: anchor as GuideAnchorId }, [PanelId.parse(panel)]).id
    } else {
      setDeclinedAt(runKey)
      player.send({ kind: "declined" })
    }
  }
  useLayoutEffect(() => {
    player.handle({
      act: doIt,
      advance: () => {
        if (!run) return
        setCalloutHidden(false)
        setRun((r) => (r ? move(tick(r, run.step), { kind: "done" }) : r))
      },
      skip: () => go({ kind: "next" }),
      // Back where the pause found it: the step's context, or what its action selected.
      rearrive: () => {
        if (!step || !persona) return
        const now = player.get()
        putBack(step.auto.kind === "select" && now.kind === "playing" && acted(now.part) ? step.auto.at : step.at)
        signInAs(persona, targetPanel)
      },
    })
  })

  // ---- Hands-on: an action step with nothing done for 20 s ----
  const waitsForClick = !!step && step.ask.verb !== "look" && !used
  useEffect(() => {
    if (autoplay || !waitsForClick || idleAt === runKey) return
    const t = setTimeout(() => {
      setIdleAt(runKey)
      setCalloutHidden(false)
    }, IDLE_MS)
    return () => clearTimeout(t)
  }, [autoplay, waitsForClick, idleAt, runKey, stray])

  const personaDiffers = !!(host.topPersona && persona && (host.topPersona !== persona || (targetPanel && host.sessionOf(targetPanel) !== null && !signedIn)))
  /** What the step is about, when the person selected something else: named, never refused. */
  const about = step?.done.kind === "select" ? step.done.target : step?.at?.target
  const wrong = stray && about && !sameTarget(stray.target, about) ? { got: stray.target.id, about: about.id, canPutBack: !!step?.at } : null
  const titleOf = (id: string | null) => host.allowlist.find((p) => p.id === id)?.title ?? ""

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
    wrote,
    locate,
    answer,
    needsSignIn,
    persona: persona && label(persona),
    personaDiffers,
    mode,
    setMode,
    said,
    /** Autoplay's clock and where it is; `manual` in Hands-on. */
    player,
    play,
    waiting,
    toggle,
    /** A quick sign-in under way that the step waits for. */
    signingIn: !!host.topPersona && !signedIn,
    declined: !!runKey && declinedAt === runKey,
    idle: !!runKey && idleAt === runKey,
    wrong,
    /** The titles the texts name: the step's panel, and a spotlit one that has not answered. */
    panelTitle: titleOf(targetPanel),
    silentTitle: titleOf(silent),
    putBack: () => putBack(step?.at),
    switchPersona: () => persona && signInAs(persona, targetPanel),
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
    doIt,
    /** Escape: it pauses too, so nothing plays on behind a hidden callout. */
    hideCallout: () => {
      setCalloutHidden(true)
      player.person("escape")
    },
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

// ---- the drawer: the use case, each step quoting its RFP step, ticked when done ------------------------
export function GuideDrawer({ guide }: { guide: Guide }) {
  const ref = useRef<HTMLElement>(null)
  useEffect(() => {
    if (guide.drawer) ref.current?.focus()
  }, [guide.drawer])
  return (
    <aside className="gdrawer" ref={ref} tabIndex={-1} data-open={guide.drawer || undefined} inert={!guide.drawer} aria-label="Guide" data-testid="guide-drawer">
      <header className="gdrawer-head">
        <b>Guide</b>
        <span className="gdrawer-sub">Connected project data, as the RFP demonstrates it</span>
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
        <div className="gintro-mode">
          <span id="gintro-mode">How to run it</span>
          <ModeSwitch mode={guide.mode} onMode={guide.setMode} where="intro" />
          <p data-testid="guide-mode-line">{MODE_LINE[guide.mode]}</p>
        </div>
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

// ---- the step bar: "UC0 · 3 of 7 · title · ‹ ›" over one segment per step, and how the guide runs -----------
export function StepBar({ guide }: { guide: Guide }) {
  const { run, steps, play } = guide
  if (!run) return null
  const g = guideFor(run.uc)
  const n = USE_CASES.find((u) => u.id === run.uc)!.n
  const next = USE_CASES.find((u) => u.n === n + 1)
  const missed = skipped(run)
  const tally = `${run.done.length} of ${steps.length} steps done${missed ? `, ${missed} skipped` : ""}`
  return (
    <nav className="stepbar" aria-label="Guide steps" data-testid="step-bar" data-finished={run.finished || undefined}>
      <span className="sb-uc mono">UC{n}</span>
      {run.finished ? (
        <>
          <span className="sb-text num" data-testid="step-bar-text">
            · done · {g.title} · {tally}
          </span>
          <span className="grow" />
          <button type="button" className="gbtn pressable" data-testid="guide-replay" onClick={() => guide.begin(run.uc)}>
            <RotateCcw size={12} aria-hidden />
            Replay
          </button>
          {next && (
            <button type="button" className="gbtn strong pressable" data-testid="guide-next-uc" onClick={() => guide.openIntro(next.id)}>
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
                  data-done={run.done.includes(i) || undefined}
                  data-turn={(i === run.step && play.kind === "turn") || undefined}
                  aria-label={`Step ${i + 1}: ${s.title}`}
                  aria-current={i === run.step ? "step" : undefined}
                  onClick={() => guide.go({ kind: "jump", step: i })}
                >
                  <i>{i === run.step && play.kind !== "manual" && <SegmentFill guide={guide} step={s} />}</i>
                </button>
              </Tip>
            ))}
          </div>
          {guide.mode === "autoplay" && (
            <>
              <StatusWord guide={guide} />
              <button
                type="button"
                className="icon-btn sb-play"
                data-testid="guide-play"
                data-hidden={play.kind === "turn" || undefined}
                aria-label={play.kind === "paused" ? "Resume autoplay" : "Pause autoplay"}
                onClick={guide.toggle}
              >
                {play.kind === "paused" ? <Play size={11} fill="currentColor" aria-hidden /> : <Pause size={11} fill="currentColor" aria-hidden />}
              </button>
            </>
          )}
        </>
      )}
      <ModeSwitch mode={guide.mode} onMode={guide.setMode} where="bar" />
      <button type="button" className="icon-btn" aria-label="Exit the guide" data-testid="guide-exit" onClick={guide.stop}>
        <X size={14} />
      </button>
      <span className="sr-only" aria-live="polite" data-testid="guide-live">
        {run.finished ? `UC${n} done. ${tally}.` : announcement(guide)}
      </span>
      <span className="sr-only" aria-live="polite">
        {play.kind === "paused" ? "Paused." : guide.said}
      </span>
    </nav>
  )
}

// ---- the beacon and its callout, over everything, pointing into the panels ----------------------------------

type Box = Pick<DOMRect, "left" | "top" | "right" | "bottom">
/** `box` is the control on screen, which the callout keeps clear of. */
type Point = { x: number; y: number; at: "control" | "header" | "shell"; box: Box }

/** Nothing to click: something to look at, or what the app answered to the person's write. */
const isLook = ({ step, play, wrote }: Guide) => !!step && (wrote || (play.kind === "manual" ? step.ask.verb === "look" : play.kind !== "turn" && (step.ask.verb === "look" || step.auto.kind === "look")))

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
    const box = el?.getBoundingClientRect()
    return box ? { ...centre(box), at: "shell", box } : null
  }
  const section = document.querySelector<HTMLElement>(`.panel[data-panel="${target.panel}"]:not([data-hidden])`)
  if (!section) return null
  // The header's empty middle, so the beacon covers none of its words; the title if it has none.
  const header = () => {
    const gap = section.querySelector(".phead .grow")?.getBoundingClientRect()
    const box = gap && gap.width >= 28 ? gap : section.querySelector(".ptitle")?.getBoundingClientRect()
    const c = box && centre(box)
    // The header itself is no control: only the beacon is kept clear.
    return c ? { ...c, at: "header" as const, box: { left: c.x, right: c.x, top: c.y, bottom: c.y } } : null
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
      // What of it shows: a list taller than its pane ends where the panel does.
      const shown = {
        left: Math.max(body.left, p.x - (r.w / 2) * scale),
        right: Math.min(body.right, p.x + (r.w / 2) * scale),
        top: Math.max(body.top, p.y - (r.h / 2) * scale),
        bottom: Math.min(body.bottom, p.y + (r.h / 2) * scale),
      }
      if (p.x >= body.left && p.x <= body.right && p.y >= body.top && p.y <= body.bottom) {
        // What is there to be read is never under the ring: it stands beside it, where the panel has room.
        const [after, before] = [shown.right + LOOK_GAP, shown.left - LOOK_GAP]
        const x = !isLook(guide) ? p.x : after + LOOK_GAP <= body.right ? after : before - LOOK_GAP >= body.left ? before : p.x
        return { ...p, x, at: "control", box: shown }
      }
    }
    return header()
  }
  // An app's answer comes from its server: until then the beacon stays where the person clicked.
  if ((answer?.state === "not-shown" && !guide.wrote) || now - locate.at > LOCATE_CAP_MS) return header()
  return "wait"
}

type Side = "left" | "right" | "below" | "above"
const CALLOUT_W = 280
/** Clear of the control, and of the beacon's rings on a small one. */
const GAP = 14
const RINGS = 24
/** From what there is to look at to the middle of the ring beside it. */
const LOOK_GAP = 16
/** Over this width a control is a field or a list: the callout goes below or above it, near the beacon still. */
const WIDE = 300

/** Where a callout of height `h` goes: the first side of the control it fits on; beside the beacon when it fits on none. */
function place({ x, y, at, box }: Point, h: number, floor: number, first?: Side): { side: Side; left: number; top: number } {
  const ceiling = innerHeight - 44
  const clampTop = (t: number) => Math.max(floor, Math.min(ceiling - h, t))
  const alongX = Math.max(12, Math.min(innerWidth - CALLOUT_W - 12, x - 24))
  const right = Math.max(box.right + GAP, x + RINGS)
  const left = Math.min(box.left - GAP, x - RINGS) - CALLOUT_W
  const below = Math.max(box.bottom + GAP, y + 20)
  const above = Math.min(box.top - GAP, y - 20) - h
  const fits: Record<Side, { side: Side; left: number; top: number } | null> = {
    right: right + CALLOUT_W + 12 <= innerWidth ? { side: "right", left: right, top: clampTop(y - h / 2) } : null,
    left: left >= 12 ? { side: "left", left, top: clampTop(y - h / 2) } : null,
    below: below + h <= ceiling ? { side: "below", left: alongX, top: below } : null,
    above: above >= floor ? { side: "above", left: alongX, top: above } : null,
  }
  const order: Side[] = at === "header" || box.right - box.left > WIDE ? ["below", "above", "right", "left"] : ["right", "left", "below", "above"]
  for (const side of first ? [first, ...order] : order) if (fits[side]) return fits[side]
  return x + RINGS + CALLOUT_W + 12 <= innerWidth ? { side: "right", left: x + RINGS, top: clampTop(y - h / 2) } : { side: "left", left: x - RINGS - CALLOUT_W, top: clampTop(y - h / 2) }
}

export function GuideLayer({ guide, frames }: { guide: Guide; frames: RefObject<Map<string, HTMLIFrameElement>> }) {
  const beacon = useRef<HTMLDivElement>(null)
  const callout = useRef<HTMLDivElement>(null)
  const latest = useRef(guide)
  useLayoutEffect(() => {
    latest.current = guide
  })
  const [landing, setLanded] = useState<{ key: string; point: Point | null } | null>(null)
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
          setLanded({ key: stepKey, point: null })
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
        const key = [at.x, at.y, p.box.left, p.box.top, p.box.right, p.box.bottom].map(Math.round).join(":")
        if (shownAt !== key) {
          shownAt = key
          setLanded({ key: stepKey, point: p })
        }
      }
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [stepKey, frames])

  /** Where the beacon landed for this step; the callout waits for it. */
  const landed = landing?.key === stepKey ? landing : null
  // Place the callout clear of the control the beacon landed on; it enters from the beacon's side. A card that
  // grows or shrinks where it stands keeps its place, moved only as far as the window's edge asks.
  const side = guide.step && "panel" in guide.step.target ? guide.step.target.side : undefined
  const placed = useRef<{ landed: typeof landed; at: ReturnType<typeof place>; h: number } | null>(null)
  useLayoutEffect(() => {
    const el = callout.current
    if (!el || !landed) return
    const h = el.offsetHeight
    if (placed.current?.landed === landed && placed.current.h === h) return
    const was = placed.current?.landed === landed ? placed.current : null
    let at = landed.point ? place(landed.point, h, floor(), side) : { side: "below" as const, left: innerWidth / 2 - CALLOUT_W / 2, top: floor() }
    if (was && at.side === was.at.side) at = { ...at, top: at.side === "above" ? at.top : Math.max(floor(), Math.min(innerHeight - 44 - h, was.at.top)) }
    placed.current = { landed, at, h }
    el.style.transform = `translate(${Math.round(at.left)}px, ${Math.round(at.top)}px)`
    el.dataset.side = at.side
  })

  const { step, run } = guide
  if (!run || run.finished || !step) return null
  const open = !!landed && !guide.calloutHidden
  const { play } = guide
  // Pulsing means one thing: a click is wanted here. While the guide plays, the beacon stands still and presses.
  const ring = isLook(guide) ? "look" : play.kind === "playing" || play.kind === "paused" ? "play" : "ask"
  return (
    <div className="guide-layer" data-testid="guide-layer">
      <div className="beacon" ref={beacon} data-used={guide.used || undefined} data-ring={ring} data-press={(play.kind === "playing" && play.part === "press") || undefined} data-testid="beacon" aria-hidden>
        <i className="ring outer" />
        <i className="ring inner" />
      </div>
      <div className="callout" ref={callout} data-open={open || undefined} inert={!open} data-testid="callout">
        <div className="callout-card" role="dialog" aria-label={rfpLabel(step)} data-turn={play.kind === "turn" || undefined}>
          <CalloutCard guide={guide} step={step} run={run} />
        </div>
      </div>
    </div>
  )
}
