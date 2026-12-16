"use client"

// What the guide says and shows of how a step runs: the callout's card, the step bar's status, the
// time in the current segment, and the switch between Hands-on and Autoplay.
import { SegmentedControl, SegmentedControlItem } from "@ui-sdk/react/segmented-control"
import { Eye, Keyboard, MousePointerClick, Pause, Play } from "lucide-react"
import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react"

import type { Guide } from "@/app/guide"
import { rfpLabel, type Run, type Step } from "@/lib/guide"
import { acted, fill, planOf, stepLeft, type Mode } from "@/lib/play"

export const MODE_LINE: Record<Mode, string> = {
  "hands-on": "You do each step. The guide shows where to click.",
  autoplay: "The guide plays the looks and selections. At each write it stops for you to make it in the source app, and moves on if nobody does.",
}

const REDUCED = "(prefers-reduced-motion: reduce)"
const onReduced = (listener: () => void) => {
  const query = matchMedia(REDUCED)
  query.addEventListener("change", listener)
  return () => query.removeEventListener("change", listener)
}
const useReducedMotion = () =>
  useSyncExternalStore(
    onReduced,
    () => matchMedia(REDUCED).matches,
    () => false
  )

export function ModeSwitch({ mode, onMode, where }: { mode: Mode; onMode: (mode: Mode) => void; where: "intro" | "bar" }) {
  return (
    <SegmentedControl className={where === "bar" ? "seg mini" : "seg"} aria-label="How the guide runs" value={mode} onValueChange={(next) => next && onMode(next as Mode)} data-testid={`guide-mode-${where}`}>
      <SegmentedControlItem value="hands-on" className="pressable" data-testid={`guide-${where}-hands-on`}>
        Hands-on
      </SegmentedControlItem>
      <SegmentedControlItem value="autoplay" className="pressable" data-testid={`guide-${where}-autoplay`}>
        Autoplay
      </SegmentedControlItem>
    </SegmentedControl>
  )
}

/** Whole seconds until `left()` runs out, read five times a second so it never skips one. Never announced. */
function Seconds({ left }: { left: () => number }) {
  const [seconds, setSeconds] = useState(() => Math.ceil(left() / 1000))
  const read = useEffectEvent(() => setSeconds(Math.ceil(left() / 1000)))
  useEffect(() => {
    const t = setInterval(() => read(), 200)
    return () => clearInterval(t)
  }, [])
  return <span className="num">{seconds}</span>
}

/** The step's time in its segment: it fills as the step plays, and empties as an unattended turn runs out. */
export function SegmentFill({ guide, step }: { guide: Guide; step: Step }) {
  const ref = useRef<HTMLElement>(null)
  const { play, player } = guide
  const still = useReducedMotion()
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const left = player.left()
    const { now, end } = fill(play, planOf(step), left)
    el.style.transform = `scaleX(${still && play.kind !== "turn" ? 1 : now})`
    const clock = play.kind === "playing" || play.kind === "turn" ? play.clock : null
    const runs = clock && typeof clock === "object" && !clock.holds.size && !(play.kind === "playing" && play.part === "settle")
    if (!runs || still) return
    const time = el.animate({ transform: [`scaleX(${now})`, `scaleX(${end})`] }, { duration: left, fill: "forwards" })
    return () => time.cancel()
  }, [play, player, step, still])
  return <b ref={ref} data-testid="step-fill" />
}

export function StatusWord({ guide }: { guide: Guide }) {
  const { play, player, step, waiting } = guide
  const still = useReducedMotion()
  const word = play.kind === "turn" ? "Your turn" : play.kind === "paused" ? "Paused" : waiting ? "Waiting" : "Playing"
  // With no moving fill, the time is in words.
  const counts = still && ((play.kind === "turn" && typeof play.clock === "object") || word === "Playing")
  return (
    <span className="sb-status" data-testid="guide-status" data-turn={play.kind === "turn" || undefined} data-counts={still || undefined}>
      {word}
      {counts && (
        <>
          {" · "}
          <Seconds left={() => (step ? stepLeft(play, planOf(step), player.left()) : 0)} /> s
        </>
      )}
    </span>
  )
}

/** "the 3D viewer", "iPIMS CMS": a product goes by its name, a viewer takes its article. */
const named = (title: string) => (/viewer$/.test(title) ? `the ${title}` : title)
const sentence = (text: string) => text[0]!.toUpperCase() + text.slice(1)

/** The card's headline: what to do, or, while the guide plays, who does it and then who did. */
function headline({ play, signingIn, persona, panelTitle, wrote }: Guide, step: Step): string {
  if (play.kind === "turn") return play.need === "sign-in" ? `Sign in to ${named(panelTitle)} in its own window` : step.ask.text
  if (play.kind === "manual") return wrote ? `See what ${named(panelTitle)} answered` : step.ask.text
  if (play.part === "result") return "Done by you"
  if (signingIn) return `Signing in as ${persona} through each app's own sign-in`
  const { auto } = step
  const after = acted(play.part)
  if (auto.kind === "select") return after ? "Selected from the shell" : `The guide ${auto.says} from the shell`
  if (auto.kind === "perform") return play.part === "watch" ? `${sentence(named(panelTitle))} did it itself` : `The guide asks ${named(panelTitle)} to ${auto.says}`
  return (auto.kind === "look" && auto.ask) || step.ask.text
}

/** What a screen reader hears of the step, once per change; a countdown is never in it. */
export function announcement(guide: Guide): string {
  const { run, step, steps, play, persona, panelTitle } = guide
  if (!run || !step) return ""
  const text = headline(guide, step)
  if (play.kind === "turn") {
    const who = play.need === "sign-in" ? `Your turn, sign in as ${persona}. ${text}.` : `Your turn, as ${persona}. ${text}. In the ${panelTitle} panel.`
    return `${who} Autoplay continues after your click, and waits for you once you start.`
  }
  if (play.kind !== "manual" && play.part === "result") return "Done by you. Continuing."
  if (play.kind === "playing" && acted(play.part)) return `${text}.`
  return `Step ${run.step + 1} of ${steps.length}. ${text}. ${step.say}`
}

const ICONS = { click: MousePointerClick, "right-click": MousePointerClick, type: Keyboard, look: Eye }

/** A tag, a document or an activity reads as the code it is. */
const withCodes = (text: string) => text.split(/(\b[A-Z0-9]+(?:-[A-Z0-9]+)+\b)/).map((part, i) => (i % 2 ? <span key={i} className="mono">{part}</span> : part))

const PAUSED_BY = { panel: "Paused: you clicked in a panel.", shell: "Paused: you used the workspace.", user: "Paused.", escape: "Paused." }

export function CalloutCard({ guide, step, run }: { guide: Guide; step: Step; run: Run }) {
  const { play, player, persona, wrong } = guide
  const manual = play.kind === "manual"
  const turn = play.kind === "turn" ? play : null
  const look = step.ask.verb === "look" || (manual ? guide.wrote : step.auto.kind === "look")
  const Icon = ICONS[look ? "look" : step.ask.verb]
  // Once the step is done there is nothing left to skip.
  const onward = look || guide.used ? "Next" : "Skip"
  const canDo = step.auto.kind === "select" || step.auto.kind === "perform"
  const back = (
    <button type="button" className="gbtn pressable" data-testid="callout-back" disabled={run.visited.length < 2} onClick={() => guide.go({ kind: "back" })}>
      Back
    </button>
  )
  const forward = (text: string, strong = false) => (
    <button type="button" className={`gbtn pressable${strong ? " strong" : ""}`} data-testid="callout-next" onClick={() => guide.go({ kind: "next" })}>
      {text}
    </button>
  )
  return (
    <>
      {turn && (
        <p className="callout-band" data-testid="callout-band">
          <b>Your turn</b> · {turn.need === "sign-in" ? "sign in as" : "as"} {persona}
        </p>
      )}
      <p className="callout-rfp mono">
        {rfpLabel(step)}
        {!manual && !turn && (
          <span className="callout-tag" data-testid="callout-tag">
            {play.kind === "paused" ? <Pause size={9} fill="currentColor" aria-hidden /> : <Play size={9} fill="currentColor" aria-hidden />}
            {play.kind === "paused" ? "Paused" : "Autoplay"}
          </span>
        )}
      </p>
      {manual && guide.needsSignIn && <p className="callout-signin">Sign in to this app as {persona} with its own sign-in first.</p>}
      <p className="callout-ask" data-testid="callout-ask">
        <Icon size={14} aria-hidden />
        <span>{withCodes(headline(guide, step))}</span>
      </p>
      <p className="callout-say">{step.say}</p>
      {manual && wrong && (
        <p className="callout-note" data-testid="callout-wrong">
          That selected <span className="mono">{wrong.got}</span>. This step is about <span className="mono">{wrong.about}</span>.
          {wrong.canPutBack && (
            <button type="button" className="callout-link" data-testid="callout-put-back" onClick={guide.putBack}>
              Put it back
            </button>
          )}
        </p>
      )}
      {manual && guide.declined && <p className="callout-note">The guide could not press this. Click it to continue.</p>}
      {manual && guide.idle && !guide.used && !guide.declined && (
        <p className="callout-note" data-testid="callout-idle">
          {canDo ? "Stuck? Do it for me does this step." : "Stuck? Skip moves on without it."}
        </p>
      )}
      {play.kind === "paused" && (
        <p className="callout-note" data-testid="callout-paused">
          {PAUSED_BY[play.by]}
        </p>
      )}
      {play.kind === "playing" && guide.waiting === "late" && (
        <p className="callout-note" data-testid="callout-late">
          {sentence(named(guide.silentTitle))} has not answered yet. Autoplay continues when it does.
        </p>
      )}
      {turn && (
        <p className="callout-note" data-testid="callout-turn">
          {turn.need === "write" && "The guide never writes to a source app. "}
          {turn.need === "click" && "Autoplay could not press this. "}
          {typeof turn.clock === "object" ? (
            <>
              Autoplay moves on in <Seconds left={player.left} /> s.
            </>
          ) : (
            "Autoplay continues after your click."
          )}
        </p>
      )}
      {manual && step.auto.kind === "turn" && guide.personaDiffers && (
        <button type="button" className="gbtn pressable callout-persona" data-testid="callout-persona" onClick={guide.switchPersona}>
          Switch to {persona}
        </button>
      )}
      <div className="callout-actions">
        {back}
        <span className="grow" />
        {manual && canDo && !guide.used && (
          <button type="button" className="gbtn pressable" data-testid="callout-do" onClick={guide.doIt}>
            Do it for me
          </button>
        )}
        {play.kind === "playing" && (
          <button type="button" className="gbtn pressable" data-testid="callout-pause" onClick={guide.toggle}>
            Pause
          </button>
        )}
        {manual ? forward(onward, onward === "Next") : turn ? forward("Skip") : forward(guide.waiting === "late" ? "Skip" : "Next")}
        {play.kind === "paused" && (
          <button type="button" className="gbtn strong pressable" data-testid="callout-resume" onClick={guide.toggle}>
            Resume
          </button>
        )}
      </div>
    </>
  )
}
