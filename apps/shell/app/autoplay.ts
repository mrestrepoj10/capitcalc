"use client"

// Autoplay's clock, and everything it listens to. The rules are in lib/play.ts; this keeps their
// time and tells them what the shell sees: holds (levels, read ten times a second, so none can
// stick), and a person at work in the shell or in a panel.
import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react"

import { clockOf, next, type Effect, type Hold, type PauseBy, type Plan, type Play, type PlayEvent } from "@/lib/play"

const LOOK_EVERY_MS = 100
/** A slow panel or sign-in is named in the step bar after this, so a fast one never flashes there. */
const WAITING_AFTER_MS = 1500
/** And in the callout after this. */
const LATE_AFTER_MS = 10_000
/** A quick sign-in that has not landed by then is the person's to make. */
const PERSONA_CAP_MS = 8000
const MANUAL: Play = { kind: "manual" }

/** Runs lib/play.ts in real time. `handlers` do what its transitions ask for. */
function createPlayer() {
  let play: Play = MANUAL
  let plan: Plan | null = null
  let since = 0
  let timer: ReturnType<typeof setTimeout> | undefined
  let handlers: Record<Effect, () => void> | null = null
  const listeners = new Set<() => void>()

  const runs = () => {
    const clock = clockOf(play)
    return clock && !clock.holds.size ? clock : null
  }
  /** What the clock has left now. */
  const left = () => {
    if (play.kind === "paused") return play.left
    const clock = clockOf(play)
    return clock ? (runs() ? Math.max(0, clock.left - (performance.now() - since)) : clock.left) : 0
  }
  function send(event: PlayEvent) {
    if (!plan) return
    const out = next(play, event, plan, left())
    if (out.play !== play) {
      clearTimeout(timer)
      play = out.play
      since = performance.now()
      const clock = runs()
      if (clock) timer = setTimeout(() => send({ kind: "elapsed" }), clock.left)
      for (const listener of listeners) listener()
    }
    if (out.effect) handlers?.[out.effect]()
  }
  return {
    send,
    left,
    get: () => play,
    subscribe: (listener: () => void) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    arrive(at: Plan, signedIn: boolean) {
      plan = at
      send({ kind: "arrive", signedIn })
    },
    handle(on: Record<Effect, () => void>) {
      handlers = on
    },
  }
}

/** The guide's own surfaces: a press here is the guide's business, never a reason to pause it. */
const GUIDE_UI = ".stepbar, .callout, .gdrawer, .gintro-wrap, .guide-btn, .tray"
/** Where a resting pointer or the focus means someone is reading, or about to press. */
const READING = ".stepbar, .callout[data-open]"
/** Controls that use Space themselves. */
const USES_SPACE = 'button, a, input, textarea, select, [contenteditable], [role="radio"], [role="tab"], [role="slider"], .tray, .gdrawer'
/** Keys the guide or the browser answers without leaving the tour, and keys that type nothing alone. */
const QUIET_KEYS = new Set(["ArrowLeft", "ArrowRight", "Escape", "Tab", "Shift", "Control", "Alt", "Meta"])
const isTrayKey = (e: KeyboardEvent) => (e.ctrlKey || e.metaKey) && e.shiftKey && e.code === "Period"

/** The panel whose frame has the focus. A click in a cross-site frame sends the shell no event, but moves this. */
const focusedPanel = () => {
  const el = typeof document === "undefined" ? null : document.activeElement
  return el?.tagName === "IFRAME" ? (el.closest<HTMLElement>("[data-panel]")?.dataset.panel ?? null) : null
}

/** What the driver reads of the step each time it looks. */
export interface Watched {
  /** Every panel the step is about has said hello. */
  connected: boolean
  /** The step's panel reports the step's persona. */
  signedIn: boolean
  /** Ready sign-in: the panel signs itself in, so a sign-in under way is waited for, not asked for. */
  quick: boolean
  /** The guide's drawer or intro card is open. */
  covered: boolean
  /** Hidden with Escape: nothing to wait for before the reading starts. */
  calloutHidden: boolean
}

export type Waiting = null | "waiting" | "late"

/** The player, with its ear for a person at work. */
function createAutoplay() {
  const player = createPlayer()
  let focused = focusedPanel()
  /** Someone is at work: playing pauses, and an unattended turn waits for them from here on. */
  const person = (by: Exclude<PauseBy, "user">) => {
    player.send({ kind: "pause", by })
    player.send({ kind: "engage" })
  }
  return {
    ...player,
    person,
    /** Reads which panel has the focus now. Only a click moves it into another one. */
    lookAtFocus() {
      const panel = focusedPanel()
      if (panel && panel !== focused) person("panel")
      focused = panel
    },
  }
}
export type Player = ReturnType<typeof createAutoplay>

/**
 * Autoplay while `on`: feeds the player its holds and the person's signals. Returns it, the play, and
 * whether it has waited long enough for a panel to say so.
 */
export function useAutoplay(on: boolean, watched: Watched, onPlay: () => void) {
  const [player] = useState(createAutoplay)
  const play = useSyncExternalStore(player.subscribe, player.get, () => MANUAL)
  const [waiting, setWaiting] = useState<Waiting>(null)
  const latest = useRef(watched)
  useLayoutEffect(() => {
    latest.current = watched
  })
  /** Play or pause: the step bar's button, the callout's, and Space. */
  const toggle = () => {
    if (player.get().kind === "paused") onPlay()
    player.send(player.get().kind === "paused" ? { kind: "play" } : { kind: "pause", by: "user" })
  }
  const onSpace = useEffectEvent(() => toggle())

  useEffect(() => {
    if (!on) return
    // A press on the guide's own controls means "go on": the pointer or focus it leaves behind holds nothing until it has left once.
    let pointer: { x: number; y: number } | null = null
    let over = false
    let overCounts = true
    let focusCounts = true
    let waitingSince: number | null = null
    let personaSince: number | null = null

    const look = () => {
      const w = latest.current
      const now = performance.now()
      const under = document.querySelector(`:is(${READING}):hover`)
      if (!under) {
        over = false
        overCounts = true
      }
      const inGuide = document.activeElement?.closest(READING) && document.activeElement.matches(":focus-visible")
      if (!inGuide) focusCounts = true
      const reading = { hover: over, focus: !!inGuide && focusCounts }
      if (player.get().kind === "turn" && (reading.hover || reading.focus)) player.send({ kind: "engage" })
      player.lookAtFocus()

      const calloutUp = w.calloutHidden || !!document.querySelector(".callout[data-open]")
      const signingIn = w.quick && !w.signedIn
      personaSince = signingIn && w.connected ? (personaSince ?? now) : null
      if (w.signedIn) player.send({ kind: "signed-in" })
      else if (!w.quick || (personaSince !== null && now - personaSince > PERSONA_CAP_MS)) player.send({ kind: "signed-out" })

      const play = player.get()
      const asksSignIn = play.kind === "turn" && play.need === "sign-in"
      const holds = new Set<Hold>()
      if (play.kind === "playing" && reading.hover) holds.add("hover")
      if (play.kind === "playing" && reading.focus) holds.add("focus")
      if (document.visibilityState === "hidden") holds.add("hidden")
      if (document.querySelector(".stage[data-moving]")) holds.add("moving")
      if (!w.connected || !calloutUp) holds.add("loading")
      if (w.covered || document.querySelector(".tray")) holds.add("overlay")
      if (signingIn && !asksSignIn) holds.add("persona")
      player.send({ kind: "holds", holds })

      waitingSince = clockOf(play) && (holds.has("loading") || holds.has("persona")) ? (waitingSince ?? now) : null
      const waited = waitingSince === null ? 0 : now - waitingSince
      setWaiting(waited > LATE_AFTER_MS && !w.connected ? "late" : waited > WAITING_AFTER_MS ? "waiting" : null)
    }

    const onMove = (e: PointerEvent) => {
      // Only a pointer that moves there: a callout that lands under a resting one is no one reading.
      const moved = pointer && (pointer.x !== e.clientX || pointer.y !== e.clientY)
      pointer = { x: e.clientX, y: e.clientY }
      if (moved && overCounts && e.pointerType !== "touch" && e.target instanceof Element && e.target.closest(READING)) over = true
    }
    const onDown = (e: PointerEvent) => {
      const t = e.target instanceof Element ? e.target : null
      if (!t?.closest(GUIDE_UI)) player.person("shell")
      else if (t.closest(READING)) player.send({ kind: "engage" })
    }
    const onClick = (e: MouseEvent) => {
      if (!(e.target instanceof Element) || !e.target.closest(READING)) return
      over = overCounts = focusCounts = false
    }
    const onKey = (e: KeyboardEvent) => {
      const t = e.target instanceof Element ? e.target : null
      if (e.key === " " && !e.ctrlKey && !e.metaKey && !e.altKey && !t?.closest(USES_SPACE)) {
        e.preventDefault()
        player.send({ kind: "engage" })
        if (!e.repeat) onSpace()
        return
      }
      player.send({ kind: "engage" })
      if (!QUIET_KEYS.has(e.key) && !isTrayKey(e) && !t?.closest(GUIDE_UI)) player.send({ kind: "pause", by: "shell" })
    }
    const timer = setInterval(look, LOOK_EVERY_MS)
    addEventListener("pointermove", onMove, true)
    addEventListener("pointerdown", onDown, true)
    addEventListener("click", onClick, true)
    addEventListener("keydown", onKey, true)
    return () => {
      clearInterval(timer)
      removeEventListener("pointermove", onMove, true)
      removeEventListener("pointerdown", onDown, true)
      removeEventListener("click", onClick, true)
      removeEventListener("keydown", onKey, true)
      setWaiting(null)
    }
  }, [on, player])

  return { player, play, waiting, toggle }
}
