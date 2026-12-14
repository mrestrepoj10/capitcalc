"use client"

import type { PanelState } from "@capitcalc/contract"
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react"

import { PanelHeader } from "@/app/panel-header"
import type { PanelEntry } from "@/app/workspace"
import { chipFor, type ContextView } from "@/lib/context"
import { frameScale, leaves, place, resize, STACK_BELOW, stack, type LayoutNode, type Rect, type Seam, type UseCase } from "@/lib/layout"
import type { Health, Presence } from "@/lib/presence"
import type { ShellSettings } from "@/lib/settings"

/** A layout change the workspace asked for; `seq` changes once per request. */
export interface LayoutMotion {
  seq: number
  animate: boolean
}

const EASE_OUT = "cubic-bezier(0.23, 1, 0.32, 1)"
const EASE_IN_OUT = "cubic-bezier(0.77, 0, 0.175, 1)"
const LAYOUT_MS = 280
/** A seam's band holds until the panels on either side have acked, but never longer than this. */
const HOLD_CAP_MS = 1500
/** The band narrows into its 1 px seam as it fades: an exit, so quicker than the 300 ms travel. */
const SETTLE_MS = 180
/** The band is 9 px across; the seam it settles into is 1 px. */
const SETTLED = 1 / 9
const HEAD = 36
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

/** The panels that border a seam on either side: the ones whose acks the seam's band waits for. */
function neighboursOf(seam: Seam, rects: Record<string, Rect>): string[] {
  const along = (a0: number, a1: number) => a0 < (seam.vertical ? seam.y : seam.x) + seam.length && a1 > (seam.vertical ? seam.y : seam.x)
  return Object.entries(rects)
    .filter(([, r]) =>
      seam.vertical
        ? (r.x + r.w === seam.x || r.x === seam.x + 1) && along(r.y, r.y + r.h)
        : (r.y + r.h === seam.y || r.y === seam.y + 1) && along(r.x, r.x + r.w)
    )
    .map(([id]) => id)
}

interface Band {
  el: HTMLElement
  vertical: boolean
  neighbours: string[]
  grow: Animation
  fading: boolean
}

/**
 * The seams layout. Every panel in the workspace stays mounted while it is in the workspace (a
 * frame that left the DOM would reload and lose its app's state); a use case only decides which
 * ones are visible and where. A panel the registry removes leaves the DOM; one it adds loads
 * fresh. Panels sit edge to edge, split by 1 px seams.
 */
export function Stage({
  panels,
  states,
  health,
  presence,
  load,
  view,
  tree,
  useCase,
  motion,
  settings,
  frames,
  barRef,
  onResize,
}: {
  panels: PanelEntry[]
  states: ReadonlyMap<string, PanelState | undefined>
  health: ReadonlyMap<string, Health>
  presence: ReadonlyMap<string, Presence>
  /** Starts a frame loading once the broker listens, so its hello is never lost. */
  load: (id: string, frame: HTMLIFrameElement) => void
  view: ContextView
  tree: LayoutNode | null
  useCase: UseCase
  motion: LayoutMotion
  settings: ShellSettings
  frames: RefObject<Map<string, HTMLIFrameElement>>
  barRef: RefObject<HTMLDivElement | null>
  onResize: (tree: LayoutNode) => void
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

  // ---- layout motion: surviving panels travel from where they are, others fade -------------
  const els = useRef(new Map<string, HTMLElement>())
  const laidOut = useRef<Record<string, Rect>>({})
  const shown = useRef(new Set<string>())
  const pending = useRef<{ seq: number; at: number; animate: boolean } | null>(null)
  const seenSeq = useRef(motion.seq)
  const moveRun = useRef(0)
  // Declared before the layout effect, so a request lands before the change it asked for.
  useLayoutEffect(() => {
    if (motion.seq === seenSeq.current) return
    seenSeq.current = motion.seq
    pending.current = { seq: motion.seq, at: performance.now(), animate: motion.animate }
  }, [motion])
  // A panel that leaves the layout stays where it was last placed (it fades there, and comes back there).
  const [placedFor, setPlacedFor] = useState(layout)
  const [placed, setPlaced] = useState(layout.rects)
  if (placedFor !== layout) {
    setPlacedFor(layout)
    setPlaced({ ...placed, ...layout.rects })
  }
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
    if (changed && fresh) pending.current = null
    const still = reduced()

    const moves: Animation[] = []
    for (const [id, el] of els.current) {
      const next = layout.rects[id]
      const prev = before[id]
      if (!animate) {
        if (changed || !next) el.getAnimations().forEach((a) => a.cancel())
        continue
      }
      // Read where it is before stopping what moves it, so an interrupted move turns from there.
      const from = prev ? visualRect(el, prev) : null
      const { transform, clipPath } = getComputedStyle(el)
      el.getAnimations().forEach((a) => a.cancel())
      if (next && wasShown.has(id) && from && !still) {
        if (from.x === next.x && from.y === next.y && from.w === next.w && from.h === next.h) continue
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
        el.animate({ opacity: [0, 1] }, { duration: still ? 150 : 220, delay: still ? 0 : 70, easing: EASE_OUT, fill: "backwards" })
      } else if (!next && wasShown.has(id)) {
        // It fades where it is, mid-move included.
        el.animate({ opacity: [1, 0], visibility: ["visible", "visible"], transform: [transform, transform], clipPath: [clipPath, clipPath] }, { duration: 120, easing: EASE_OUT })
      }
    }
    // The seams are drawn again once the panels have landed.
    const stage = stageRef.current!
    if (moves.length) {
      const run = ++moveRun.current
      stage.dataset.moving = ""
      void Promise.allSettled(moves.map((a) => a.finished)).then(() => {
        if (moveRun.current === run) delete stage.dataset.moving
      })
    } else if (changed) {
      ++moveRun.current
      delete stage.dataset.moving
    }
    laidOut.current = { ...before, ...layout.rects }
    shown.current = new Set(Object.keys(layout.rects))
  }, [layout])

  // ---- the seam travel: grows from the origin as a context goes out, then each seam's band
  // holds until the panels on either side of it have acked, and fades ----------------------------
  const sync = view.sync
  const lastSync = useRef(sync?.id)
  const bands = useRef<Band[]>([])
  const cap = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(cap.current), [])
  const fade = (band: Band) => {
    if (band.fading) return
    band.fading = true
    band.grow.finished.then(
      () => {
        // Narrows across the seam (its own axis stays full length), unless motion is reduced.
        const across = band.vertical ? "scaleX" : "scaleY"
        const along = band.vertical ? "scaleY(1)" : "scaleX(1)"
        const still = reduced()
        const keyframes = still ? { opacity: [1, 0] } : { opacity: [1, 0], transform: [`${along} ${across}(1)`, `${along} ${across}(${SETTLED})`] }
        // When and how the band let go, for the verifier (a settle lasts 180 ms; a busy machine may not sample it).
        band.el.dataset.settledAt = String(performance.now())
        band.el.dataset.settle = still ? "fade" : "narrow"
        band.el
          .animate(keyframes, { duration: SETTLE_MS, easing: EASE_OUT, fill: "forwards" })
          .finished.then(() => band.el.getAnimations().forEach((a) => a.cancel()))
          .catch(() => {})
      },
      () => {} // a newer context took the band over
    )
  }
  useEffect(() => {
    if (!sync || sync.id === lastSync.current) return
    lastSync.current = sync.id
    const stage = stageRef.current
    if (!stage) return
    // Reduced motion: every band appears in place, full length, holds and fades; nothing travels.
    const still = reduced()
    const box = stage.getBoundingClientRect()
    const originRect = layout.rects[sync.origin]
    let from: { x: number; y: number }
    if (originRect) from = { x: originRect.x + originRect.w / 2, y: originRect.y + originRect.h / 2 - stage.scrollTop }
    else {
      const bar = barRef.current?.getBoundingClientRect()
      from = bar ? { x: bar.left + bar.width / 2 - box.left, y: bar.bottom - box.top } : { x: box.width / 2, y: 0 }
    }
    const duration = Math.round(settings.travelMs * (260 / 300))
    const maxDelay = settings.travelMs - duration
    const next: Band[] = []
    for (const split of stage.querySelectorAll<HTMLElement>(":scope > .split")) {
      const band = split.firstElementChild as HTMLElement | null
      if (!band) continue
      const vertical = split.classList.contains("v")
      const axis = vertical ? "scaleY" : "scaleX"
      const r = { x: split.offsetLeft, y: split.offsetTop - stage.scrollTop, w: split.offsetWidth, h: split.offsetHeight }
      const near = vertical ? Math.max(0, Math.min(1, (from.y - r.y) / r.h)) : Math.max(0, Math.min(1, (from.x - r.x) / r.w))
      const dist = Math.hypot(r.x + r.w / 2 - from.x, r.y + r.h / 2 - from.y)
      // A band still showing the last context grows on from where it is, never from nothing again.
      const now = getComputedStyle(band)
      const opacity = Number(now.opacity)
      const scale = now.transform !== "none" ? new DOMMatrixReadOnly(now.transform)[vertical ? "d" : "a"] : 0
      band.getAnimations().forEach((a) => a.cancel())
      delete band.dataset.settledAt
      delete band.dataset.settle
      if (opacity === 0) band.style.transformOrigin = vertical ? `50% ${near * 100}%` : `${near * 100}% 50%`
      const grow = still
        ? band.animate({ opacity: [opacity, 1] }, { duration: 150, easing: EASE_OUT, fill: "both" })
        : band.animate(
            [
              { opacity: opacity > 0 ? opacity : 1, transform: `${axis}(${opacity > 0 ? scale : 0})` },
              { opacity: 1, transform: `${axis}(1)` },
            ],
            { duration, delay: Math.min(maxDelay, dist / 30), easing: EASE_OUT, fill: "both" }
          )
      next.push({ el: band, vertical, neighbours: (split.dataset.neighbours ?? "").split(" ").filter(Boolean), grow, fading: false })
    }
    bands.current = next
    clearTimeout(cap.current)
    cap.current = setTimeout(() => next.forEach(fade), HOLD_CAP_MS)
  }, [sync, layout, settings.travelMs, barRef])
  // Each band lets go once the last of its neighbours has acked. A panel the context was not sent
  // to (offline, or not listening) is not waited for.
  useEffect(() => {
    if (!sync) return
    const done = (id: string) => id === sync.origin || view.acks.has(id) || !sync.to.includes(id as (typeof sync.to)[number])
    for (const band of bands.current) if (band.neighbours.every(done)) fade(band)
  }, [sync, view.acks])

  // ---- seam drag: panels resize 1:1, no animation ------------------------------------------
  const [dragging, setDragging] = useState(false)
  const startDrag = (seam: Seam, e: React.PointerEvent<HTMLDivElement>) => {
    if (!tree || stacked) return
    const el = e.currentTarget
    el.setPointerCapture(e.pointerId)
    el.dataset.drag = ""
    setDragging(true)
    const start = seam.vertical ? e.clientX : e.clientY
    const base = tree
    let raf = 0
    const move = (ev: PointerEvent) => {
      cancelAnimationFrame(raf)
      raf = requestAnimationFrame(() => onResize(resize(base, seam, base, (seam.vertical ? ev.clientX : ev.clientY) - start)))
    }
    const up = () => {
      cancelAnimationFrame(raf)
      delete el.dataset.drag
      setDragging(false)
      el.removeEventListener("pointermove", move)
    }
    el.addEventListener("pointermove", move)
    el.addEventListener("pointerup", up, { once: true })
    el.addEventListener("pointercancel", up, { once: true })
  }

  return (
    <main
      className="stage"
      ref={stageRef}
      data-stacked={stacked || undefined}
      data-dragging={dragging || undefined}
      data-use-case={useCase.id}
      data-testid="stage"
      aria-label={`UC${useCase.n} ${useCase.name}`}
    >
      {stacked && <div style={{ height: layout.height }} aria-hidden />}
      {!tree && size && (
        <p className="absolute inset-0 grid place-items-center text-[13px] text-[var(--muted-foreground)]">
          No panel for UC{useCase.n} {useCase.long.toLowerCase()} is registered in this workspace yet.
        </p>
      )}
      {panels.map((panel) => {
        const rect = layout.rects[panel.id] ?? placed[panel.id] ?? { x: 0, y: 0, w: size?.w ?? 0, h: size?.h ?? 0 }
        const hidden = !layout.rects[panel.id]
        const bodyH = Math.max(0, rect.h - HEAD)
        const scale = frameScale(rect.w, bodyH, panel.minWidth)
        const state = states.get(panel.id)
        const here = presence.get(panel.id)
        const offline = here?.link === "offline"
        return (
          <section
            key={panel.id}
            className="panel"
            data-panel={panel.id}
            data-hidden={hidden || undefined}
            aria-hidden={hidden || undefined}
            inert={hidden}
            aria-label={panel.title}
            ref={(node) => {
              if (node) els.current.set(panel.id, node)
              else els.current.delete(panel.id)
            }}
            style={{ left: rect.x, top: rect.y, width: rect.w, height: rect.h }}
          >
            <PanelHeader panel={panel} state={state} chip={chipFor(panel.id, view, state, here?.since, offline)} health={health.get(panel.id) ?? { kind: "ok" }} />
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
      {layout.seams.map((seam, i) => (
        <div
          key={`${seam.path.join(".")}-${seam.index}-${i}`}
          className={`split ${seam.vertical ? "v" : "h"}`}
          style={seam.vertical ? { left: seam.x + 0.5, top: seam.y, height: seam.length } : { top: seam.y + 0.5, left: seam.x, width: seam.length }}
          onPointerDown={(e) => startDrag(seam, e)}
          role="separator"
          aria-orientation={seam.vertical ? "vertical" : "horizontal"}
          data-neighbours={neighboursOf(seam, layout.rects).join(" ")}
        >
          <i className="seam" data-seam />
        </div>
      ))}
    </main>
  )
}
