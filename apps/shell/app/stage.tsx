"use client"

import type { PanelState } from "@capitcalc/contract"
import { announce } from "@ui-sdk/core"
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react"

import { MoveOverlay, useMove } from "@/app/move"
import { PanelHeader } from "@/app/panel-header"
import { Seams, type Gesture } from "@/app/seams"
import type { PanelEntry } from "@/app/workspace"
import type { Chip, ContextView } from "@/lib/context"
import { frameScale, HEAD, leaves, panelMin, place, STACK_BELOW, stack, stepSize, type Drop, type LayoutNode, type Mins, type Rect, type Seam, type UseCase } from "@/lib/layout"
import type { Health, Presence } from "@/lib/presence"
import { moveLeaf, swapLeaves } from "@/lib/registry"

/** A layout change the workspace asked for; `seq` changes once per request. */
export interface LayoutMotion {
  seq: number
  animate: boolean
  /** A use-case switch, or a change to the stage on screen: add, remove, replace, move, undo, reset. */
  kind: "switch" | "registry"
  /** On a replace, the panel taking the other's place: its body shows once it says hello. */
  incoming?: string
  /** On a move, the panel that travels over the others. */
  moved?: string
  /** When it was asked for (Date.now). */
  at: number
}

const EASE_OUT = "cubic-bezier(0.23, 1, 0.32, 1)"
const EASE_IN_OUT = "cubic-bezier(0.77, 0, 0.175, 1)"
const LAYOUT_MS = 280
/** A panel the stage gains opens from the seam it shares with the panel that made room. */
const ENTER_MS = 200
/** A panel the stage loses fades where it is, quicker than one arrives, while the rest close over it. */
const LEAVE_MS = 150
/** A replacing panel's body fades in on its hello, or after this if no hello comes. */
const HELLO_CAP_MS = 3000
/** What one Wider, Narrower, Taller or Shorter changes, in px. */
const SIZE_STEP = 64
const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches

/** The four sides of a computed `inset()` clip, in px: top, right, bottom, left. */
function insets(clip: string): [number, number, number, number] {
  const v = /^inset\(([^)]*?)(?:\s+round[^)]*)?\)$/.exec(clip)?.[1]?.trim().split(/\s+/).map(parseFloat)
  if (!v?.length) return [0, 0, 0, 0]
  const [t, r = t, b = t, l = r] = v as [number, number?, number?, number?]
  return [t, r, b, l]
}

/** Where a panel is on screen now: its laid-out rect, moved by its running translate and cut by its running clip. */
function visualRect(el: HTMLElement, laidOut: Rect): Rect {
  const style = getComputedStyle(el)
  const m = style.transform && style.transform !== "none" ? new DOMMatrixReadOnly(style.transform) : null
  const [t, r, b, l] = insets(style.clipPath)
  return { x: laidOut.x + (m?.e ?? 0) + l, y: laidOut.y + (m?.f ?? 0) + t, w: laidOut.w - l - r, h: laidOut.h - t - b }
}

const overlaps = (a: Rect, b: Rect) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h

/**
 * The clip an arriving panel opens from: everything hidden but the edge on the seam it shares
 * with a panel that gave up room for it. Null when no neighbour made room (it only fades).
 */
function seamClip(r: Rect, givers: Rect[]): string | null {
  const near = (a: number, b: number) => Math.abs(a - b) <= 2
  for (const n of givers) {
    const side = n.y < r.y + r.h && r.y < n.y + n.h
    const stacked = n.x < r.x + r.w && r.x < n.x + n.w
    if (side && near(n.x + n.w, r.x)) return `inset(0px ${r.w}px 0px 0px)`
    if (side && near(r.x + r.w, n.x)) return `inset(0px 0px 0px ${r.w}px)`
    if (stacked && near(n.y + n.h, r.y)) return `inset(0px 0px ${r.h}px 0px)`
    if (stacked && near(r.y + r.h, n.y)) return `inset(${r.h}px 0px 0px 0px)`
  }
  return null
}

/**
 * The seams layout. Every panel whose frame is loaded stays mounted (a frame that left the DOM
 * would reload and lose its app's state); a use case only decides which ones are visible and
 * where. A panel the presenter takes off the stage fades where it was and leaves the DOM, frame
 * and all; one put on it loads fresh. Panels sit edge to edge, split by 1 px seams.
 */
export function Stage({
  allowlist,
  mounted,
  states,
  health,
  presence,
  load,
  view,
  chips,
  spot,
  persona,
  signInFailures,
  sources,
  tree,
  useCase,
  motion,
  frames,
  offStage,
  preset,
  onRemove,
  onReplace,
  onResize,
  onMove,
  onReset,
}: {
  /** In allowlist order, so a frame's place among its siblings never changes (moving an iframe reloads it). */
  allowlist: PanelEntry[]
  mounted: ReadonlySet<string>
  states: ReadonlyMap<string, PanelState | undefined>
  health: ReadonlyMap<string, Health>
  presence: ReadonlyMap<string, Presence>
  /** Starts a frame loading once the broker listens, so its hello is never lost. */
  load: (id: string, frame: HTMLIFrameElement) => void
  view: ContextView
  /** Each panel's acknowledgement of the context. */
  chips: ReadonlyMap<string, Chip>
  /** The guide's spotlight: these panels lit, the rest dimmed (never hidden); null when no guide runs. */
  spot: ReadonlySet<string> | null
  /** The persona the top bar names; a header names its own only where it differs. */
  persona: string | null
  signInFailures: ReadonlyMap<string, string>
  /** Show sources: every header shows its website's address. */
  sources: boolean
  tree: LayoutNode | null
  useCase: UseCase
  motion: LayoutMotion
  frames: RefObject<Map<string, HTMLIFrameElement>>
  /** Allowlisted panels not on this stage: what a panel can be replaced with. */
  offStage: PanelEntry[]
  onRemove: (id: string) => void
  /** The use case's own layout: what a seam's double-click goes back to. */
  preset: LayoutNode | null
  onReplace: (outgoing: string, incoming: string) => void
  onResize: (tree: LayoutNode, animate?: boolean) => void
  /** `drop` made `next` of the stage. */
  onMove: (id: string, drop: Drop, next: LayoutNode) => void
  /** Null while the stage is its preset. */
  onReset: (() => void) | null
}) {
  const stageRef = useRef<HTMLElement>(null)
  const [size, setSize] = useState<{ w: number; h: number } | null>(null)
  useLayoutEffect(() => {
    const el = stageRef.current!
    const measure = () => setSize((s) => (s && s.w === el.clientWidth && s.h === el.clientHeight ? s : { w: el.clientWidth, h: el.clientHeight }))
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const stacked = !!size && size.w < STACK_BELOW
  const layout = useMemo(() => {
    if (!size || !tree) return { rects: {} as Record<string, Rect>, seams: [] as Seam[], height: size?.h ?? 0 }
    if (stacked) return stack(leaves(tree), size.w)
    return { ...place(tree, { x: 0, y: 0, w: size.w, h: size.h }), height: size.h }
  }, [size, tree, stacked])

  // ---- a panel the presenter takes off the stage: it stays LEAVE_MS more, fading where it was ----
  // A replaced panel's body fades over its successor's, whose header is already in place.
  const [leaving, setLeaving] = useState<ReadonlyMap<string, "remove" | "replace">>(new Map())
  /** Replacing panels whose body waits for their hello, with when they were put on stage. */
  const [awaiting, setAwaiting] = useState<ReadonlyMap<string, number>>(new Map())
  const [capped, setCapped] = useState<ReadonlySet<string>>(new Set())
  const bodyReady = (id: string) => states.get(id)?.phase === "connected" || !mounted.has(id) || capped.has(`${id}@${awaiting.get(id)}`)
  const [seen, setSeen] = useState({ mounted, seq: motion.seq, layout })
  if (seen.mounted !== mounted || seen.seq !== motion.seq) {
    const gone = [...seen.mounted].filter((id) => !mounted.has(id) && seen.layout.rects[id])
    const kept = [...leaving].filter(([id]) => !mounted.has(id))
    const fresh = seen.seq !== motion.seq && motion.animate && motion.kind === "registry"
    if (fresh) for (const id of gone) kept.push([id, motion.incoming ? "replace" : "remove"])
    setLeaving(new Map(kept))
    const still = [...awaiting].filter(([id]) => !bodyReady(id))
    setAwaiting(new Map(fresh && motion.incoming ? [...still, [motion.incoming, motion.at]] : still))
    setSeen({ mounted, seq: motion.seq, layout })
  } else if (seen.layout !== layout) setSeen({ ...seen, layout })
  const rendered = allowlist.filter((p) => mounted.has(p.id) || leaving.has(p.id))

  // ---- layout motion: surviving panels travel from where they are, others fade -------------
  const els = useRef(new Map<string, HTMLElement>())
  const laidOut = useRef<Record<string, Rect>>({})
  const shown = useRef(new Set<string>())
  const pending = useRef<(LayoutMotion & { at: number }) | null>(null)
  const seenSeq = useRef(motion.seq)
  const moveRun = useRef(0)
  // Declared before the layout effect, so a request lands before the change it asked for.
  useLayoutEffect(() => {
    if (motion.seq === seenSeq.current) return
    seenSeq.current = motion.seq
    pending.current = { ...motion, at: performance.now() }
  }, [motion])
  // A panel that leaves the layout stays where it was last placed (it fades there, and comes back there).
  const [placedFor, setPlacedFor] = useState(layout)
  const [placed, setPlaced] = useState(layout.rects)
  if (placedFor !== layout) {
    setPlacedFor(layout)
    setPlaced({ ...placed, ...layout.rects })
  }
  const leavingNow = useRef(leaving)
  useLayoutEffect(() => {
    leavingNow.current = leaving
  })
  useLayoutEffect(() => {
    const before = laidOut.current
    const wasShown = shown.current
    const changed = Object.keys(layout.rects).some((id) => {
      const a = before[id]
      const b = layout.rects[id]!
      return !a || !wasShown.has(id) || a.x !== b.x || a.y !== b.y || a.w !== b.w || a.h !== b.h
    }) || [...wasShown].some((id) => !layout.rects[id])
    const request = pending.current
    const fresh = request && performance.now() - request.at < 600
    const animate = changed && !!fresh && request!.animate
    const registry = request?.kind === "registry"
    if (changed && fresh) pending.current = null
    const still = reduced()
    const givers = Object.keys(layout.rects).filter((id) => wasShown.has(id) && before[id] && layout.rects[id])

    const moves: Animation[] = []
    if (changed) for (const el of els.current.values()) delete el.dataset.travel
    for (const [id, el] of els.current) {
      const next = layout.rects[id]
      const prev = before[id]
      const ghost = leavingNow.current.get(id)
      // A leaving panel already fading keeps fading, whatever else changes.
      if (ghost && el.dataset.fading !== undefined) continue
      if (!animate) {
        if (changed || !next) el.getAnimations().forEach((a) => a.cancel())
        continue
      }
      // Read where it is before stopping what moves it, so an interrupted move turns from there.
      const from = prev ? visualRect(el, prev) : null
      const { transform, clipPath, opacity } = getComputedStyle(el)
      el.getAnimations().forEach((a) => a.cancel())
      delete el.dataset.fading
      if (next && wasShown.has(id) && from && !still) {
        if (from.x === next.x && from.y === next.y && from.w === next.w && from.h === next.h) continue
        if (request!.moved === id) el.dataset.travel = ""
        // Laid out at its final size, so nothing in it stretches: it travels from where it was and
        // is revealed from the old rectangle's size to its own.
        moves.push(
          el.animate(
            {
              transform: [`translate(${from.x - next.x}px, ${from.y - next.y}px)`, "none"],
              clipPath: [`inset(0px ${Math.max(0, next.w - from.w)}px ${Math.max(0, next.h - from.h)}px 0px)`, "inset(0px 0px 0px 0px)"],
            },
            { duration: LAYOUT_MS, easing: EASE_IN_OUT }
          )
        )
      } else if (next && !wasShown.has(id)) {
        if (!registry) {
          el.animate({ opacity: [0, 1] }, { duration: still ? 150 : 220, delay: still ? 0 : 70, easing: EASE_OUT, fill: "backwards" })
          continue
        }
        // The replacing panel takes the rect as it is; its body waits for its hello.
        if (request?.incoming === id) continue
        // Opens from the seam it shares with the panel that made room, as that panel moves.
        const clip = still ? null : seamClip(next, givers.filter((g) => overlaps(before[g]!, next)).map((g) => layout.rects[g]!))
        const keyframes: Keyframe[] = [{ opacity: Number(opacity) < 1 ? Number(opacity) : 0, ...(clip ? { clipPath: clip } : {}) }, { opacity: 1, ...(clip ? { clipPath: "inset(0px 0px 0px 0px)" } : {}) }]
        el.animate(keyframes, { duration: still ? LEAVE_MS : ENTER_MS, easing: EASE_OUT, fill: "backwards" })
      } else if (!next && (wasShown.has(id) || ghost)) {
        // It fades where it is, mid-move included.
        const frames = { opacity: [Number(opacity), 0], visibility: ["visible", "visible"], transform: [transform, transform], clipPath: [clipPath, clipPath] }
        if (!ghost) {
          el.animate(frames, { duration: 120, easing: EASE_OUT })
          continue
        }
        el.dataset.fading = ""
        el.animate(frames, { duration: LEAVE_MS, easing: EASE_OUT, fill: "forwards" }).finished.then(
          () =>
            setLeaving((m) => {
              const out = new Map(m)
              out.delete(id)
              return out
            }),
          () => {} // it came back before it had gone
        )
      }
    }
    // The seams are drawn again once the panels have landed.
    const stage = stageRef.current!
    if (moves.length) {
      const run = ++moveRun.current
      stage.dataset.moving = ""
      void Promise.allSettled(moves.map((a) => a.finished)).then(() => {
        if (moveRun.current !== run) return
        delete stage.dataset.moving
        for (const el of els.current.values()) delete el.dataset.travel
      })
    } else if (changed) {
      ++moveRun.current
      delete stage.dataset.moving
    }
    laidOut.current = { ...before, ...layout.rects }
    shown.current = new Set(Object.keys(layout.rects))
  }, [layout])

  // ---- a replacing panel's body fades in on its own hello (or after HELLO_CAP_MS) ----------------
  const hiddenBodies = [...awaiting.keys()].filter((id) => !bodyReady(id))
  const hiddenKey = hiddenBodies.join(" ")
  useEffect(() => {
    const timers = [...awaiting].map(([id, at]) => setTimeout(() => setCapped((s) => new Set(s).add(`${id}@${at}`)), Math.max(0, at + HELLO_CAP_MS - Date.now())))
    return () => timers.forEach(clearTimeout)
  }, [awaiting])
  const bodiesHidden = useRef(new Set<string>())
  useLayoutEffect(() => {
    const now = new Set(hiddenKey ? hiddenKey.split(" ") : [])
    for (const id of bodiesHidden.current) {
      if (!now.has(id)) els.current.get(id)?.querySelector(".frame")?.animate({ opacity: [0, 1] }, { duration: LEAVE_MS, easing: EASE_OUT })
    }
    bodiesHidden.current = now
  }, [hiddenKey])

  // ---- resizing and moving: a drag, a key or a menu item edits the tree; the panels stay where they are in the DOM ----
  const [gesture, setGesture] = useState<Gesture | null>(null)
  const box = useMemo<Rect>(() => ({ x: 0, y: 0, w: size?.w ?? 0, h: size?.h ?? 0 }), [size])
  const mins = useMemo<Mins>(() => {
    const widths = new Map(allowlist.map((p) => [p.id, p.minWidth]))
    return (id) => panelMin(widths.get(id) ?? 0)
  }, [allowlist])
  const titleOf = (id: string) => allowlist.find((p) => p.id === id)?.title ?? id
  const order = tree ? leaves(tree) : []
  const moving = useMove({ tree, uc: useCase.id, rects: layout.rects, box, mins, titleOf, onGesture: setGesture, onMove })
  // In the stacked view a move trades two neighbours of the column; their sizes are for a wider window.
  const outcome = (id: string, drop: Drop) => (!tree ? null : stacked && drop.kind === "swap" ? swapLeaves(tree, id, drop.target) : moveLeaf(tree, id, drop, box, mins))
  const stepBy = (id: string, axis: "w" | "h", direction: 1 | -1) => {
    const next = tree && stepSize(tree, id, axis, direction * SIZE_STEP, box, mins)
    if (next === null) return null
    return () => {
      onResize(next)
      announce(`${titleOf(id)} ${place(next, box).rects[id]![axis]} pixels ${axis === "w" ? "wide" : "tall"}`)
    }
  }
  const layoutActions = (id: string) => {
    const at = order.indexOf(id)
    const trade = (target: string | undefined): Drop | null => (target === undefined ? null : { kind: "swap", target })
    return {
      others: order.flatMap((o) => (o === id ? [] : allowlist.filter((p) => p.id === o))),
      stacked: stacked ? { up: trade(order[at - 1]), down: trade(order[at + 1]) } : null,
      move: (drop: Drop) => {
        const next = outcome(id, drop)
        return next === null ? null : () => onMove(id, drop, next)
      },
      preview: (drop: Drop | null) => moving.show(id, drop, drop && !stacked ? outcome(id, drop) : null),
      size: (axis: "w" | "h", direction: 1 | -1) => stepBy(id, axis, direction),
      onReset,
    }
  }

  const onStage = Object.keys(layout.rects).length
  return (
    <main
      className="stage"
      ref={stageRef}
      data-stacked={stacked || undefined}
      data-dragging={gesture?.kind === "seam" ? (gesture.vertical ? "v" : "h") : gesture?.kind}
      data-use-case={useCase.id}
      data-guided={spot ? "" : undefined}
      data-testid="stage"
      aria-label={`UC${useCase.n} ${useCase.name}`}
    >
      {stacked && <div style={{ height: layout.height }} aria-hidden />}
      {!tree && size && (
        <p className="absolute inset-0 grid place-items-center text-[13px] text-[var(--muted-foreground)]">
          No panel for UC{useCase.n} {useCase.long.toLowerCase()} is registered in this workspace yet.
        </p>
      )}
      {rendered.map((panel) => {
        const rect = layout.rects[panel.id] ?? placed[panel.id] ?? { x: 0, y: 0, w: size?.w ?? 0, h: size?.h ?? 0 }
        const gone = leaving.get(panel.id)
        const hidden = !layout.rects[panel.id] && !gone
        const bodyH = Math.max(0, rect.h - HEAD)
        const scale = frameScale(rect.w, bodyH, panel.minWidth)
        const state = states.get(panel.id)
        const here = presence.get(panel.id)
        const offline = here?.link === "offline"
        return (
          <section
            key={panel.id}
            id={`panel-${panel.id}`}
            className="panel"
            data-panel={panel.id}
            data-hidden={hidden || undefined}
            data-leaving={gone}
            data-lifted={(gesture?.kind === "move" && gesture.id === panel.id) || undefined}
            data-awaiting={hiddenBodies.includes(panel.id) || undefined}
            data-spot={spot?.has(panel.id) || undefined}
            data-dim={(spot && !spot.has(panel.id)) || undefined}
            aria-hidden={hidden || !!gone || undefined}
            inert={hidden || !!gone}
            aria-label={panel.title}
            ref={(node) => {
              if (node) els.current.set(panel.id, node)
              else els.current.delete(panel.id)
            }}
            style={{ left: rect.x, top: rect.y, width: rect.w, height: rect.h }}
          >
            <PanelHeader
              panel={panel}
              state={state}
              chip={chips.get(panel.id) ?? { state: "idle" }}
              persona={persona}
              signInFailed={signInFailures.get(panel.id)}
              sources={sources}
              health={health.get(panel.id) ?? { kind: "ok" }}
              actions={{ useCase, offStage, lastOnStage: onStage < 2, onRemove: () => onRemove(panel.id), onReplace: (incoming) => onReplace(panel.id, incoming), ...layoutActions(panel.id) }}
              onGrab={onStage > 1 && !stacked ? (e) => moving.start(panel.id, e) : undefined}
              states={states}
            />
            <div className="frame">
              {offline ? (
                <div className="frame-down" data-testid={`offline-${panel.id}`}>
                  <b>{panel.title} is not answering</b>
                  <p>
                    {view.sync ? (
                      <>
                        The workspace holds <span className="ctx-token mono">{view.sync.target.id}</span> for it and delivers it when the source is back.
                      </>
                    ) : (
                      "The workspace delivers the shared context when the source is back."
                    )}{" "}
                    Nothing stands in for the live application.
                  </p>
                  <p className="mono">{panel.origin.replace(/^https?:\/\//, "")}</p>
                </div>
              ) : (
                <iframe
                  key={here?.since}
                  ref={(node) => {
                    if (node) {
                      frames.current.set(panel.id, node)
                      load(panel.id, node)
                    } else frames.current.delete(panel.id)
                  }}
                  title={panel.title}
                  data-scale={scale < 1 ? scale.toFixed(3) : undefined}
                  style={{ width: rect.w / scale, height: bodyH / scale, transform: scale < 1 ? `scale(${scale})` : undefined }}
                />
              )}
            </div>
          </section>
        )
      })}
      {tree && <Seams tree={tree} preset={preset} uc={useCase.id} seams={layout.seams} box={box} mins={mins} stacked={stacked} busy={gesture !== null} titleOf={titleOf} onGesture={setGesture} onResize={onResize} />}
      <MoveOverlay drop={moving.drop} back={moving.back} held={moving.held} />
    </main>
  )
}
