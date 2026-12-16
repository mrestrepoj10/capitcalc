"use client"

import { announce, bindDrag } from "@ui-sdk/core"
import { useEffect, useLayoutEffect, useRef, type DragEvent, type PointerEvent as ReactPointerEvent, type RefObject } from "react"

import type { Gesture } from "@/app/seams"
import { dropAt, place, sameDrop, type Drop, type Edge, type LayoutNode, type Mins, type Rect, type UseCaseId } from "@/lib/layout"
import { moveLeaf } from "@/lib/registry"

/** The six dots that say a header can be dragged. */
export function MoveGrip() {
  return (
    <svg className="grip-dots" width="10" height="14" viewBox="0 0 10 14" fill="currentColor" aria-hidden>
      {[2.5, 7, 11.5].flatMap((y) => [2.5, 7.5].map((x) => <circle key={`${x}-${y}`} cx={x} cy={y} r="1.25" />))}
    </svg>
  )
}

/**
 * For a handle's dragstart. WebKit selects text under a drag, then takes the next press inside that
 * selection as a drag of the text, and the shell hears no more moves. Refused here and not on the
 * mousedown, which would also stop the browser from moving focus out of an app's frame.
 */
export const noNativeDrag = (e: DragEvent) => e.preventDefault()

const BESIDE: Record<Edge, string> = { left: "left of", right: "right of", top: "above", bottom: "below" }
const ALONG: Record<Edge, string> = { left: "Full height, at the left", right: "Full height, at the right", top: "Full width, at the top", bottom: "Full width, at the bottom" }
const capital = (s: string) => s[0]!.toUpperCase() + s.slice(1)

/** What letting go here does, under the dragged panel's title. */
const dropText = (drop: Drop, titleOf: (id: string) => string) =>
  drop.kind === "swap" ? `Swap with ${titleOf(drop.target)}` : drop.target === null ? ALONG[drop.edge] : `${capital(BESIDE[drop.edge])} ${titleOf(drop.target)}`

/** What a move did, in the toast. */
export const movedText = (id: string, drop: Drop, titleOf: (id: string) => string) =>
  drop.kind === "swap"
    ? `Swapped ${titleOf(id)} and ${titleOf(drop.target)}`
    : drop.target === null
      ? `Moved ${titleOf(id)} to the ${drop.edge} edge`
      : `Moved ${titleOf(id)} ${BESIDE[drop.edge]} ${titleOf(drop.target)}`

/** Draws `el` over a rectangle of the stage, with what will be there. */
function cover(el: HTMLElement, r: Rect, title: string, text = "") {
  el.style.transform = `translate(${r.x}px, ${r.y}px)`
  el.style.width = `${r.w}px`
  el.style.height = `${r.h}px`
  el.querySelector("b")!.textContent = title
  el.querySelector("span")!.textContent = text
  el.dataset.on = ""
}

const THRESHOLD = 6
/** The title chip's place from the pointer. */
const HELD_AT = { x: 14, y: 16 }

/**
 * Moving a panel by its header. The panel stays where it is, live; only a chip with its title
 * follows the pointer, and the rectangle it would take is drawn from the tree the drop would make.
 * Nothing is cloned and no element changes its place in the DOM, so no frame loads again.
 */
export function useMove({
  tree,
  uc,
  rects,
  box,
  mins,
  titleOf,
  onGesture,
  onMove,
}: {
  tree: LayoutNode | null
  uc: UseCaseId
  rects: Record<string, Rect>
  box: Rect
  mins: Mins
  titleOf: (id: string) => string
  onGesture: (gesture: Gesture | null) => void
  onMove: (id: string, drop: Drop, next: LayoutNode) => void
}) {
  const drop = useRef<HTMLDivElement>(null)
  const back = useRef<HTMLDivElement>(null)
  const held = useRef<HTMLDivElement>(null)
  const drag = useRef<{ uc: UseCaseId; tree: LayoutNode; abort: () => void } | null>(null)
  const live = useRef({ rects, box, mins, onMove })
  useLayoutEffect(() => {
    live.current = { rects, box, mins, onMove }
  })
  const hide = () => {
    for (const el of [drop, back, held]) delete el.current?.dataset.on
  }
  // Another change to the stage under a drag (a use case by key, a panel gone) cancels it.
  useLayoutEffect(() => {
    const d = drag.current
    if (d && (d.uc !== uc || d.tree !== tree)) d.abort()
  }, [tree, uc])
  useEffect(() => () => drag.current?.abort(), [])

  /** Draws what `to` would make of the stage, or clears it. */
  const show = (id: string, to: Drop | null, next: LayoutNode | null) => {
    if (!to || !next) {
      delete drop.current!.dataset.on
      delete back.current!.dataset.on
      return
    }
    const after = place(next, live.current.box).rects
    cover(drop.current!, after[id]!, titleOf(id), dropText(to, titleOf))
    // A swap shows both panels' new places; an edge only the moved one's.
    if (to.kind === "swap") cover(back.current!, after[to.target]!, titleOf(to.target))
    else delete back.current!.dataset.on
  }

  const start = (id: string, e: ReactPointerEvent<HTMLElement>) => {
    if (e.button !== 0 || !e.isPrimary || !tree || drag.current || (e.target as Element).closest("button, a")) return
    const head = e.currentTarget
    const stage = head.closest<HTMLElement>(".stage")!
    // Escape reaches the shell while focus is in it. Where Firefox leaves it in an app's frame, the
    // app names the key to the shell (workspace.tsx, runShortcut).
    head.focus({ preventScroll: true })
    let to: Drop | null = null
    let next: LayoutNode | null = null
    let chipWidth = 0
    let started = false
    const finish = () => {
      drag.current = null
      hide()
      onGesture(null)
    }
    const stop = bindDrag(head, e.nativeEvent, {
      threshold: THRESHOLD,
      cancelOnEscape: true,
      onStart() {
        started = true
        onGesture({ kind: "move", id })
        held.current!.querySelector("span")!.textContent = titleOf(id)
        held.current!.dataset.on = ""
        chipWidth = held.current!.offsetWidth
        announce(`Moving ${titleOf(id)}. Drop on a panel's edge to place it there, or on its middle to swap. Escape cancels.`)
      },
      onMove({ x, y }) {
        const now = live.current
        held.current!.style.transform = `translate(${Math.min(x + HELD_AT.x, innerWidth - chipWidth - 8)}px, ${Math.min(y + HELD_AT.y, innerHeight - 32)}px)`
        const at = stage.getBoundingClientRect()
        const found = dropAt(now.rects, now.box, { x: x - at.left, y: y - at.top }, id, to)
        if (sameDrop(found, to)) return
        to = found
        next = to && moveLeaf(tree, id, to, now.box, now.mins)
        show(id, to, next)
      },
      onEnd(_, canceled) {
        finish()
        if (canceled && started) announce("Move cancelled")
        else if (to && next) live.current.onMove(id, to, next)
      },
    })
    drag.current = {
      uc,
      tree,
      abort() {
        stop()
        finish()
        if (started) announce("Move cancelled")
      },
    }
    onGesture({ kind: "arm", id })
  }

  return { start, show, drop, back, held }
}

/** What a move would make, drawn over the stage, and the title at the pointer. Written straight to these elements: a move renders nothing. */
export function MoveOverlay({ drop, back, held }: Record<"drop" | "back" | "held", RefObject<HTMLDivElement | null>>) {
  return (
    <div aria-hidden>
      {[
        { ref: back, testid: "drop-back", className: "drop back" },
        { ref: drop, testid: "drop", className: "drop" },
      ].map(({ ref, testid, className }) => (
        <div key={testid} ref={ref} className={className} data-testid={testid}>
          <div className="what">
            <b />
            <span />
          </div>
        </div>
      ))}
      <div ref={held} className="held" data-testid="held">
        <MoveGrip />
        <span />
      </div>
    </div>
  )
}
