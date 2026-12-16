import { describe, expect, it } from "vitest"

import { GUIDE, runnable } from "./guide"
import { fill, next, planOf, type Effect, type Hold, type Plan, type Play, type PlayEvent } from "./play"

const LOOK: Plan = { auto: "look", read: 5000, watch: 2500 }
const SELECT: Plan = { auto: "select", read: 5000, watch: 2500 }
const PERFORM: Plan = { auto: "perform", read: 5000, watch: 3000 }
const TURN: Plan = { auto: "turn", read: 5000, watch: 2500 }
const manual: Play = { kind: "manual" }
const holds = (...h: Hold[]): PlayEvent => ({ kind: "holds", holds: new Set(h) })

/** Runs events from `from`; a number is the time left when the next event comes. Returns where it ends and every effect. */
function play(plan: Plan, events: Array<PlayEvent | number>, from: Play = manual) {
  let state = from
  let left = 0
  const effects: Effect[] = []
  for (const e of events) {
    if (typeof e === "number") {
      left = e
      continue
    }
    const out = next(state, e, plan, left)
    state = out.play
    if (out.effect) effects.push(out.effect)
  }
  return { state, effects }
}
const arrive: PlayEvent = { kind: "arrive", signedIn: true }
const elapsed: PlayEvent = { kind: "elapsed" }
const running = (part: string, left: number) => ({ kind: "playing", part, clock: { left, holds: new Set() } })

describe("autoplay, a step the guide plays", () => {
  it("gives a look its reading time and 1.5 s, then moves on", () => {
    expect(play(LOOK, [arrive]).state).toEqual(running("read", 6500))
    expect(play(LOOK, [arrive, elapsed]).effects).toEqual(["advance"])
  })

  it("reads, presses, acts once at the bottom of the press, waits for every panel, watches, moves on", () => {
    expect(play(SELECT, [arrive, elapsed]).state).toEqual(running("press", 150))
    const sent = play(SELECT, [arrive, elapsed, elapsed])
    expect(sent).toEqual({ state: running("settle", 3000), effects: ["act"] })
    // Its own selection is the step's event at once: the panels are still to answer.
    expect(play(SELECT, [arrive, elapsed, elapsed, { kind: "done" }]).state).toEqual(running("settle", 3000))
    expect(play(SELECT, [arrive, elapsed, elapsed, { kind: "done" }, { kind: "settled" }]).state).toEqual(running("watch", 2500))
    // A panel that never answers does not stop it.
    expect(play(SELECT, [arrive, elapsed, elapsed, elapsed, elapsed]).effects).toEqual(["act", "advance"])
  })

  it("hands a control the app declines, or never answers for, to the person", () => {
    const turn = { kind: "turn", need: "click", clock: { left: 13_000, holds: new Set() } }
    expect(play(PERFORM, [arrive, elapsed, elapsed, { kind: "declined" }]).state).toEqual(turn)
    expect(play(PERFORM, [arrive, elapsed, elapsed, elapsed]).state).toEqual(turn)
    expect(play(PERFORM, [arrive, elapsed, elapsed, { kind: "settled" }, { kind: "done" }]).state).toEqual(running("watch", 3000))
    // Late is not never: the app did press it, and no one else is thanked for it.
    expect(play(PERFORM, [arrive, elapsed, elapsed, elapsed, { kind: "settled" }, { kind: "done" }]).state).toEqual(running("watch", 3000))
  })

  it("does not repeat what the person did first", () => {
    expect(play(SELECT, [arrive, { kind: "done" }, elapsed])).toEqual({ state: running("result", 2500), effects: ["advance"] })
    // Their click in the panel paused it; that the click did the step sets it going again.
    expect(play(SELECT, [arrive, 3000, { kind: "pause", by: "panel" }, { kind: "done" }, elapsed]).effects).toEqual(["advance"])
    // Paused on purpose, it stays paused, and Play goes on from after the action.
    expect(play(SELECT, [arrive, 3000, { kind: "pause", by: "user" }, { kind: "done" }]).state).toEqual({ kind: "paused", by: "user", part: "result", left: 2500 })
  })

  it("holds and runs on with what was left, 1.5 s at least", () => {
    expect(play(SELECT, [arrive, 3200, holds("hover")]).state).toEqual({ kind: "playing", part: "read", clock: { left: 3200, holds: new Set(["hover"]) } })
    expect(play(SELECT, [arrive, 3200, holds("hover"), holds("hover", "hidden"), holds()]).state).toEqual(running("read", 3200))
    expect(play(SELECT, [arrive, 400, holds("hover"), holds()]).state).toEqual(running("read", 1500))
  })

  it("pauses until Play, sets the context again, and never sends the action twice", () => {
    const paused = play(SELECT, [arrive, elapsed, elapsed, { kind: "settled" }, 900, { kind: "pause", by: "shell" }, holds(), elapsed])
    expect(paused.state).toEqual({ kind: "paused", by: "shell", part: "watch", left: 900 })
    const resumed = play(SELECT, [{ kind: "play" }, elapsed], paused.state)
    expect(resumed.effects).toEqual(["rearrive", "advance"])
  })

  it("takes an answer that comes while paused, so Play does not wait for it again", () => {
    const paused = play(PERFORM, [arrive, elapsed, elapsed, 5000, { kind: "pause", by: "panel" }, { kind: "settled" }]).state
    expect(paused).toEqual({ kind: "paused", by: "panel", part: "watch", left: 3000 })
  })

  it("stays paused from step to step", () => {
    const paused: Play = { kind: "paused", by: "panel", part: "watch", left: 900 }
    expect(play(SELECT, [arrive], paused).state).toEqual({ kind: "paused", by: "user", part: "read", left: 5000 })
    const turn = play(TURN, [arrive, elapsed], paused)
    expect(turn).toEqual({ state: { kind: "turn", need: "write", clock: "paused" }, effects: [] })
    expect(play(LOOK, [arrive], turn.state).state).toMatchObject({ kind: "paused" })
  })
})

describe("autoplay, the person's turn", () => {
  it("never acts, and with nobody there moves on without the step after its reading time and 8 s", () => {
    expect(play(TURN, [arrive]).state).toEqual({ kind: "turn", need: "write", clock: { left: 13_000, holds: new Set() } })
    expect(play(TURN, [arrive, elapsed]).effects).toEqual(["skip"])
  })

  it("stops counting for good once the person acts, and goes on 2.5 s after their click", () => {
    const engaged = play(TURN, [arrive, 4000, { kind: "engage" }, holds("hover"), holds(), elapsed])
    expect(engaged).toEqual({ state: { kind: "turn", need: "write", clock: "engaged" }, effects: [] })
    expect(play(TURN, [{ kind: "done" }], engaged.state).state).toEqual(running("result", 2500))
  })

  it("asks for a sign-in first, then goes on as the step's own kind", () => {
    const out: PlayEvent = { kind: "arrive", signedIn: false }
    expect(play(SELECT, [out]).state).toMatchObject({ kind: "turn", need: "sign-in" })
    expect(play(SELECT, [out, { kind: "engage" }, { kind: "signed-in" }]).state).toEqual(running("read", 5000))
    expect(play(TURN, [out, { kind: "engage" }, { kind: "signed-in" }]).state).toEqual({ kind: "turn", need: "write", clock: "engaged" })
    expect(play(SELECT, [arrive, { kind: "signed-out" }]).state).toMatchObject({ kind: "turn", need: "sign-in" })
  })
})

describe("the timing", () => {
  it("reads at 60 ms a character, 3.5 to 10 s, for every step", () => {
    for (const g of GUIDE)
      for (const s of runnable(g)) {
        const { read } = planOf(s)
        expect(read).toBeGreaterThanOrEqual(3500)
        expect(read).toBeLessThanOrEqual(10_000)
        if (s.say.length >= 59 && s.say.length <= 166) expect(Math.abs(read - 60 * s.say.length)).toBeLessThanOrEqual(50)
      }
    expect(planOf({ ...runnable(GUIDE[0]!)[0]!, auto: { kind: "perform", says: "play", watch: 6000 } }).watch).toBe(6000)
  })

  it("fills the segment as a step plays, empties it as a turn runs out, and is full in Hands-on", () => {
    const at = (plan: Plan, events: Array<PlayEvent | number>, left: number) => fill(play(plan, events).state, plan, left)
    expect(at(LOOK, [arrive], 6500)).toEqual({ now: 0, end: 1 })
    expect(at(SELECT, [arrive], 5000).now).toBe(0)
    expect(at(SELECT, [arrive, elapsed, elapsed], 3000).now).toBeCloseTo(5150 / 7650)
    expect(at(SELECT, [arrive, elapsed, elapsed, { kind: "settled" }], 2500).now).toBeCloseTo(5150 / 7650)
    expect(at(TURN, [arrive], 13_000)).toEqual({ now: 1, end: 0 })
    expect(at(TURN, [arrive, { kind: "engage" }], 0)).toEqual({ now: 0, end: 0 })
    expect(fill(manual, LOOK, 0)).toEqual({ now: 1, end: 1 })
  })
})
