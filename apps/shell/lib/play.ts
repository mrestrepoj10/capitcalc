// How the guide runs a step by itself: Autoplay as a state machine. Pure rules; app/autoplay.ts
// keeps its clock and feeds it what the shell sees, app/guide.tsx draws it.
//
// The guide plays looks, the shell's own selections and an app's harmless controls. It never makes a
// write: at one it is the person's turn, and with nobody there it moves on and the step is skipped.
import type { Auto, Step } from "@/lib/guide"

export type Mode = "hands-on" | "autoplay"

/** Reading speed: 60 ms a character, within bounds, so the text is read before anything happens. */
const READ_MS_PER_CHAR = 60
const READ_MIN_MS = 3500
const READ_MAX_MS = 10_000
/** A step with nothing to do: time to find what it points at. */
const LOOK_MS = 1500
/** The beacon goes down; the action is sent at the bottom of the press. */
const PRESS_MS = 150
/** The longest wait for every panel's ack of a selection, or for an app to say it pressed its control. */
const SETTLE_MS = { select: 3000, perform: 6000 }
/** Time to see what the action did. */
const WATCH_MS = { select: 2500, perform: 3000 }
/** Time to see what the person's own action did. */
const RESULT_MS = 2500
/** What an unattended turn waits past its reading time. */
const TURN_MS = 8000
/** What a clock that stopped has at least when it runs again, so a step never changes the moment the pointer leaves. */
const RESUME_MIN_MS = 1500

/** One step's timing, from its text and its kind. */
export interface Plan {
  auto: Auto["kind"]
  read: number
  watch: number
}

export function planOf(step: Step): Plan {
  const { auto } = step
  const read = Math.round(Math.min(READ_MAX_MS, Math.max(READ_MIN_MS, READ_MS_PER_CHAR * step.say.length)) / 100) * 100
  return { auto: auto.kind, read, watch: auto.kind === "perform" ? (auto.watch ?? WATCH_MS.perform) : WATCH_MS.select }
}

/**
 * Where a played step is. The action is sent as `press` ends, so from `settle` on it has been sent
 * and is never sent again. `result` follows the person's own action, theirs to do or not.
 */
export type Part = "read" | "press" | "settle" | "watch" | "result"
/** Why the clock stands still for now; it runs on by itself once none is left. */
export type Hold = "hover" | "focus" | "hidden" | "moving" | "loading" | "overlay" | "persona"
export type PauseBy = "user" | "shell" | "panel" | "escape"

/** Time counted down while `holds` is empty: `left` is what was left when it last stopped. */
export interface Clock {
  left: number
  holds: ReadonlySet<Hold>
}

export type Play =
  /** Hands-on, or no step on screen: nothing is timed. */
  | { kind: "manual" }
  | { kind: "playing"; part: Part; clock: Clock }
  | { kind: "paused"; by: PauseBy; part: Part; left: number }
  /**
   * The person's: a write, a control the app did not press, or a sign-in. With nobody there the clock
   * moves on. Once they act ("engaged") it waits for them; "paused" is a turn reached while paused.
   */
  | { kind: "turn"; need: "write" | "click" | "sign-in"; clock: Clock | "engaged" | "paused" }

export type PlayEvent =
  | { kind: "arrive"; signedIn: boolean }
  | { kind: "stop" }
  /** The clock ran out. */
  | { kind: "elapsed" }
  /** What the guide did has landed: every spotlit panel answered its selection, or the app pressed its control. */
  | { kind: "settled" }
  /** The app did not press the control. */
  | { kind: "declined" }
  /** The step's own event, by anyone. */
  | { kind: "done" }
  | { kind: "holds"; holds: ReadonlySet<Hold> }
  | { kind: "pause"; by: PauseBy }
  | { kind: "play" }
  /** The person acted at their turn. */
  | { kind: "engage" }
  | { kind: "signed-in" }
  | { kind: "signed-out" }

/** What a transition asks of the workspace: do the step, go on with it done, go on without it, set its context again. */
export type Effect = "act" | "advance" | "skip" | "rearrive"

const NO_HOLDS: ReadonlySet<Hold> = new Set()
const run = (left: number): Clock => ({ left, holds: NO_HOLDS })
const turnOf = (plan: Plan, need: "write" | "click" | "sign-in"): Play => ({ kind: "turn", need, clock: run(plan.read + TURN_MS) })
const partMs = (plan: Plan, part: Part): number =>
  ({ read: plan.auto === "look" ? plan.read + LOOK_MS : plan.read, press: PRESS_MS, settle: SETTLE_MS[plan.auto === "perform" ? "perform" : "select"], watch: plan.watch, result: RESULT_MS })[part]
const playing = (plan: Plan, part: Part): Play => ({ kind: "playing", part, clock: run(partMs(plan, part)) })
const begin = (plan: Plan, signedIn: boolean): Play => (!signedIn ? turnOf(plan, "sign-in") : plan.auto === "turn" ? turnOf(plan, "write") : playing(plan, "read"))
/** Once the action has been sent it is never sent again. */
export const acted = (part: Part) => part === "settle" || part === "watch" || part === "result"

/** The clock of a play, if it has one. */
export const clockOf = (play: Play): Clock | null => (play.kind === "playing" || (play.kind === "turn" && typeof play.clock === "object") ? (play.clock as Clock) : null)

/** What follows an event. `left` is the time the running clock has left now. */
export function next(play: Play, event: PlayEvent, plan: Plan, left: number): { play: Play; effect?: Effect } {
  const same = { play }
  switch (event.kind) {
    case "stop":
      return { play: { kind: "manual" } }
    case "arrive": {
      const fresh = begin(plan, event.signedIn)
      // Moving between steps while paused stays paused.
      if (play.kind !== "paused" && !(play.kind === "turn" && play.clock === "paused")) return { play: fresh }
      if (fresh.kind === "turn") return { play: { ...fresh, clock: "paused" } }
      return { play: { kind: "paused", by: "user", part: "read", left: partMs(plan, "read") } }
    }
    case "elapsed":
      if (play.kind === "turn") return typeof play.clock === "object" ? { play, effect: "skip" } : same
      if (play.kind !== "playing") return same
      if (play.part === "read") return plan.auto === "look" ? { play, effect: "advance" } : { play: playing(plan, "press") }
      if (play.part === "press") return { play: playing(plan, "settle"), effect: "act" }
      if (play.part === "settle") return { play: plan.auto === "perform" ? turnOf(plan, "click") : playing(plan, "watch") }
      return { play, effect: "advance" }
    case "settled":
      if (play.kind === "paused" && play.part === "settle") return { play: { ...play, part: "watch", left: plan.watch } }
      // An app that answers after the guide stopped waiting did press it: the turn it became is not needed.
      return (play.kind === "playing" && play.part === "settle") || (play.kind === "turn" && play.need === "click") ? { play: playing(plan, "watch") } : same
    case "declined":
      return play.kind === "playing" && play.part === "settle" ? { play: turnOf(plan, "click") } : same
    case "done":
      if (play.kind === "turn") return { play: playing(plan, "result") }
      if (plan.auto === "look" || play.kind === "manual") return same
      // The guide did it: what it sent is the step's event at once, and settles in its own time.
      if (acted(play.part)) return same
      // The person did it first. If the click that did it had paused Autoplay, it goes on.
      return { play: play.kind === "playing" || play.by === "panel" ? playing(plan, "result") : { ...play, part: "result", left: RESULT_MS } }
    case "holds": {
      const clock = clockOf(play)
      if (!clock || (clock.holds.size === event.holds.size && [...event.holds].every((h) => clock.holds.has(h)))) return same
      const lifted = clock.holds.size > 0 && event.holds.size === 0
      return { play: { ...play, clock: { left: lifted ? Math.max(left, RESUME_MIN_MS) : left, holds: event.holds } } as Play }
    }
    case "pause":
      return play.kind === "playing" ? { play: { kind: "paused", by: event.by, part: play.part, left } } : same
    case "play":
      return play.kind === "paused" ? { play: { kind: "playing", part: play.part, clock: run(Math.max(play.left, RESUME_MIN_MS)) }, effect: "rearrive" } : same
    case "engage":
      return play.kind === "turn" && typeof play.clock === "object" ? { play: { ...play, clock: "engaged" } } : same
    case "signed-in": {
      if (play.kind !== "turn" || play.need !== "sign-in") return same
      const signed = begin(plan, true)
      if (signed.kind === "turn") return { play: typeof play.clock === "object" ? signed : { ...signed, clock: play.clock } }
      return { play: play.clock === "paused" ? { kind: "paused", by: "user", part: "read", left: partMs(plan, "read") } : signed }
    }
    case "signed-out":
      if (play.kind === "playing" && !acted(play.part)) return { play: turnOf(plan, "sign-in") }
      if (play.kind === "turn" && play.need !== "sign-in") return { play: typeof play.clock === "object" ? turnOf(plan, "sign-in") : { ...play, need: "sign-in" } }
      return same
  }
}

/**
 * How full the step's segment is, 0 to 1: as of `left`, and where it is when the part ends. A played
 * step fills; an unattended turn empties, as its time runs out. `settle` is a wait, so it stands still.
 */
export function fill(play: Play, plan: Plan, left: number): { now: number; end: number } {
  if (play.kind === "manual") return { now: 1, end: 1 }
  if (play.kind === "turn") return typeof play.clock === "object" ? { now: Math.min(1, left / (plan.read + TURN_MS)), end: 0 } : { now: 0, end: 0 }
  if (play.part === "result") return { now: Math.max(0, 1 - left / RESULT_MS), end: 1 }
  const parts: Part[] = plan.auto === "look" ? ["read"] : ["read", "press", "watch"]
  const total = parts.reduce((sum, p) => sum + partMs(plan, p), 0)
  const after = play.part === "settle" ? plan.watch : parts.slice(parts.indexOf(play.part) + 1).reduce((sum, p) => sum + partMs(plan, p), 0)
  const end = 1 - after / total
  return { now: play.part === "settle" ? end : Math.max(0, end - left / total), end }
}

/** The time the step still has, its waits for the panels left out. */
export function stepLeft(play: Play, plan: Plan, left: number): number {
  if (play.kind === "manual" || play.kind === "turn") return left
  if (play.part === "read" && plan.auto !== "look") return left + PRESS_MS + plan.watch
  if (play.part === "press") return left + plan.watch
  return play.part === "settle" ? plan.watch : left
}
