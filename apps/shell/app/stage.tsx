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
const HEAD = 36
const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches

/** Where an element is on screen now, given the rect it was laid out at and its running transform. */
function visualRect(el: HTMLElement, laidOut: Rect): Rect {
  const t = getComputedStyle(el).transform
  if (!t || t === "none") return laidOut
  const m = new DOMMatrixReadOnly(t)
  return { x: laidOut.x + m.e, y: laidOut.y + m.f, w: laidOut.w * m.a, h: laidOut.h * m.d }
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

    for (const [id, el] of els.current) {
      const next = layout.rects[id]
      const prev = before[id]
      if (!animate) {
        if (changed || !next) el.getAnimations().forEach((a) => a.cancel())
        continue
      }
      const from = prev ? visualRect(el, prev) : null
      el.getAnimations().forEach((a) => a.cancel())
      const frameBody = el.querySelector<HTMLElement>(".frame")
      frameBody?.getAnimations().forEach((a) => a.cancel())
      if (next && wasShown.has(id) && from && !still) {
        if (from.x === next.x && from.y === next.y && from.w === next.w && from.h === next.h) continue
        el.animate(
          { transform: [`translate(${from.x - next.x}px, ${from.y - next.y}px) scale(${from.w / next.w}, ${from.h / next.h})`, "none"] },
          { duration: LAYOUT_MS, easing: EASE_IN_OUT }
        )
        // Hides text being scaled mid-flight.
        frameBody?.animate({ opacity: [1, 0.35, 1] }, { duration: LAYOUT_MS, easing: "ease" })
      } else if (next && !wasShown.has(id)) {
        el.animate(
          still ? { opacity: [0, 1] } : { opacity: [0, 1], transform: ["scale(0.985)", "none"] },
          { duration: still ? 150 : 220, delay: still ? 0 : 70, easing: EASE_OUT, fill: "backwards" }
        )
      } else if (!next && wasShown.has(id)) {
        el.animate({ opacity: [1, 0], visibility: ["visible", "visible"] }, { duration: 120, easing: EASE_OUT })
      }
    }
    laidOut.current = { ...before, ...layout.rects }
    shown.current = new Set(Object.keys(layout.rects))
  }, [layout])

  // ---- the seam travel: plays when a new context arrives -------------------------------------
  const sync = view.sync
  const lastSync = useRef(sync?.id)
  useEffect(() => {
    if (!sync || sync.id === lastSync.current) return
    lastSync.current = sync.id
    const stage = stageRef.current
    if (!stage || reduced()) return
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
    for (const split of stage.querySelectorAll<HTMLElement>(":scope > .split")) {
      const band = split.firstElementChild as HTMLElement | null
      if (!band) continue
      const vertical = split.classList.contains("v")
      const r = { x: split.offsetLeft, y: split.offsetTop - stage.scrollTop, w: split.offsetWidth, h: split.offsetHeight }
      const near = vertical ? Math.max(0, Math.min(1, (from.y - r.y) / r.h)) : Math.max(0, Math.min(1, (from.x - r.x) / r.w))
      const dist = Math.hypot(r.x + r.w / 2 - from.x, r.y + r.h / 2 - from.y)
      band.style.transformOrigin = vertical ? `50% ${near * 100}%` : `${near * 100}% 50%`
      band.getAnimations().forEach((a) => a.cancel())
      const axis = vertical ? "scaleY" : "scaleX"
      // The band grows on the strong ease-out, holds, then fades over the last 40%.
      band.animate(
        [
          { opacity: 1, transform: `${axis}(0)`, easing: EASE_OUT },
          { opacity: 1, transform: `${axis}(1)`, offset: 0.6, easing: "ease-in" },
          { opacity: 0, transform: `${axis}(1)` },
        ],
        { duration, delay: Math.min(maxDelay, dist / 30), easing: "linear", fill: "backwards" }
      )
    }
  }, [sync, layout, settings.travelMs, barRef])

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
        >
          <i className="seam" data-seam />
        </div>
      ))}
    </main>
  )
}
