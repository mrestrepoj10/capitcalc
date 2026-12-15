"use client"

import { announce, bindDrag } from "@ui-sdk/core"
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from "react"

import { noNativeDrag } from "@/app/move"
import { Tip } from "@/app/tip"
import { leaves, place, presetShare, resizeTo, seamLimits, type LayoutNode, type Mins, type Rect, type Seam, type UseCaseId } from "@/lib/layout"
import { sameTree } from "@/lib/registry"

/** The one gesture on the stage: a seam being dragged, a header pressed (the frames already let the pointer through), or its panel being moved. */
export type Gesture = { kind: "seam"; vertical: boolean } | { kind: "arm" | "move"; id: string }

const keyOf = (seam: Seam) => `${seam.path.join(".")}-${seam.index}`
const STEP = 16
const BIG_STEP = 64
/** A shorter seam draws no grip. */
const GRIP_FROM = 64
/** How near a seam's end its size chips follow the pointer. */
const CHIP_INSET = 40

/**
 * The stage's seams. Each drags 1:1, answers the arrow keys, and takes its preset split back on a
 * double-click or Enter. A resize writes the tree; the panels keep their elements and frames.
 */
export function Seams({
  tree,
  preset,
  uc,
  seams,
  box,
  mins,
  stacked,
  busy,
  titleOf,
  onGesture,
  onResize,
}: {
  tree: LayoutNode
  preset: LayoutNode | null
  uc: UseCaseId
  seams: Seam[]
  box: Rect
  mins: Mins
  /** The narrow view stacks the panels: nothing to resize. */
  stacked: boolean
  /** Another gesture holds the stage. */
  busy: boolean
  titleOf: (id: string) => string
  onGesture: (gesture: Gesture | null) => void
  onResize: (tree: LayoutNode, animate?: boolean) => void
}) {
  /** The seam whose two sizes show: where along it the pointer is, or null for its middle (a key moved it). */
  const [sized, setSized] = useState<{ key: string; along: number | null } | null>(null)
  const [dragged, setDragged] = useState<string | null>(null)
  /** The seam whose tip is open. The sizes take its place as soon as the seam moves. */
  const [hinted, setHinted] = useState<string | null>(null)
  const quiet = busy || dragged !== null || sized !== null

  const live = useRef({ box, mins })
  const drag = useRef<{ uc: UseCaseId; wrote: WeakSet<object>; abort: () => void } | null>(null)
  useLayoutEffect(() => {
    live.current = { box, mins }
  })
  // The drag holds the tree it started from. Once something else changes the stage under it (a use
  // case by key, a panel gone), it stops there and never writes the old tree back.
  useLayoutEffect(() => {
    const d = drag.current
    if (d && (d.uc !== uc || typeof tree === "string" || !d.wrote.has(tree))) d.abort()
  }, [tree, uc])
  useEffect(() => () => drag.current?.abort(), [])

  const startDrag = (seam: Seam, e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || !e.isPrimary || stacked || busy || drag.current || typeof tree === "string") return
    const el = e.currentTarget
    el.focus({ preventScroll: true })
    const key = keyOf(seam)
    const at = (p: { x: number; y: number }) => (seam.vertical ? p.x : p.y)
    const from = at({ x: e.clientX, y: e.clientY })
    const { left, top } = el.closest(".stage")!.getBoundingClientRect()
    const started = seamLimits(tree, seam, mins).now
    const wrote = new WeakSet<object>([tree])
    let moved = false
    const write = (next: LayoutNode) => {
      wrote.add(next as object)
      onResize(next)
    }
    const finish = () => {
      drag.current = null
      setDragged(null)
      setSized(null)
      onGesture(null)
    }
    const stop = bindDrag(el, e.nativeEvent, {
      cancelOnEscape: true,
      onMove({ x, y }) {
        const by = at({ x, y }) - from
        if (!moved && by === 0) return
        moved = true
        const now = live.current
        const current = place(tree, now.box).seams.find((s) => keyOf(s) === key)!
        write(resizeTo(tree, current, started + by, now.box, now.mins))
        setSized({ key, along: seam.vertical ? y - top - seam.y : x - left - seam.x })
      },
      onEnd(_, canceled) {
        finish()
        if (!canceled) return
        // Escape is a key, so the browser would now draw the seam as focused by the keyboard.
        el.blur()
        if (!moved) return
        write(tree)
        announce("Resize cancelled")
      },
    })
    drag.current = {
      uc,
      wrote,
      abort() {
        stop()
        finish()
      },
    }
    setDragged(key)
    onGesture({ kind: "seam", vertical: seam.vertical })
  }

  const toPreset = (seam: Seam, animate: boolean) => {
    const next = resizeTo(tree, seam, presetShare(tree, preset, seam) * seamLimits(tree, seam, mins).pair, box, mins)
    if (!sameTree(next, tree)) onResize(next, animate)
  }

  const onKeyDown = (seam: Seam, e: KeyboardEvent) => {
    if (drag.current || e.ctrlKey || e.metaKey || e.altKey) return
    const { min, max, now } = seamLimits(tree, seam, mins)
    const step = e.shiftKey ? BIG_STEP : STEP
    const to = new Map([
      [seam.vertical ? "ArrowLeft" : "ArrowUp", now - step],
      [seam.vertical ? "ArrowRight" : "ArrowDown", now + step],
      ["Home", min],
      ["End", max],
    ]).get(e.key)
    if (to !== undefined) onResize(resizeTo(tree, seam, to, box, mins))
    else if (e.key === "Enter") toPreset(seam, false)
    else return
    e.preventDefault()
    setHinted(null)
    setSized({ key: keyOf(seam), along: null })
  }

  const nameOf = (node: LayoutNode) => {
    const [first, ...rest] = leaves(node)
    return rest.length ? `${titleOf(first!)} and ${rest.length} more` : titleOf(first!)
  }
  const sidesOf = (seam: Seam) => {
    const parent = seam.path.reduce<LayoutNode>((n, i) => (n as Exclude<LayoutNode, string>).kids[i]!.node, tree) as Exclude<LayoutNode, string>
    return [parent.kids[seam.index]!.node, parent.kids[seam.index + 1]!.node] as const
  }
  // Where two seams meet, the one that runs through lies on top: it is drawn last.
  const ordered = [...seams].sort((a, b) => b.path.length - a.path.length)
  const shown = stacked ? undefined : seams.find((s) => keyOf(s) === sized?.key)
  return (
    <>
      {ordered.map((seam) => {
        const key = keyOf(seam)
        const style = seam.vertical ? { left: seam.x, top: seam.y, height: seam.length } : { top: seam.y, left: seam.x, width: seam.length }
        const className = `split ${seam.vertical ? "v" : "h"}`
        if (stacked) return <div key={key} className={className} style={style} aria-hidden />
        const { min, max, now, pair } = seamLimits(tree, seam, mins)
        const [first, second] = sidesOf(seam)
        const percent = (px: number) => Math.round((px / pair) * 100)
        return (
          <Tip key={key} label="Drag to resize. Double-click for the preset split." side={seam.vertical ? "right" : "bottom"} shown={{ open: hinted === key && !quiet, onOpenChange: (open) => setHinted(open && !quiet ? key : null) }}>
            <div
              className={className}
              style={style}
              data-testid="seam"
              data-drag={dragged === key ? "" : undefined}
              role="separator"
              tabIndex={0}
              aria-orientation={seam.vertical ? "vertical" : "horizontal"}
              aria-label={`Resize ${nameOf(first)} and ${nameOf(second)}`}
              aria-controls={`panel-${leaves(first)[0]}`}
              aria-valuemin={percent(min)}
              aria-valuemax={percent(max)}
              aria-valuenow={percent(now)}
              aria-valuetext={`${nameOf(first)} ${Math.round(now)} pixels, ${nameOf(second)} ${Math.round(pair - now)} pixels`}
              onPointerDown={(e) => startDrag(seam, e)}
              onDragStart={noNativeDrag}
              onDoubleClick={() => toPreset(seam, true)}
              onKeyDown={(e) => onKeyDown(seam, e)}
              onBlur={() => !drag.current && setSized(null)}
            >
              {seam.length >= GRIP_FROM && <i className="grip" />}
            </div>
          </Tip>
        )
      })}
      {shown && <SizeChips seam={shown} along={sized!.along} limits={seamLimits(tree, shown, mins)} />}
    </>
  )
}

/** The two sides' sizes, one each side of the seam; a side at its least says so. The seam's own value text says it to a screen reader. */
function SizeChips({ seam, along, limits: { min, max, now, pair } }: { seam: Seam; along: number | null; limits: ReturnType<typeof seamLimits> }) {
  const at = Math.max(CHIP_INSET, Math.min(seam.length - CHIP_INSET, along ?? seam.length / 2))
  const sides = [
    { side: "first", px: now, least: now <= min + 0.5 },
    { side: "second", px: pair - now, least: now >= max - 0.5 },
  ]
  return sides.map(({ side, px, least }) => (
    <div
      key={side}
      className={`size-chip ${seam.vertical ? "v" : "h"} ${side}`}
      style={(seam.vertical ? { left: seam.x, top: seam.y + at } : { left: seam.x + at, top: seam.y }) as CSSProperties}
      data-limit={least || undefined}
      data-testid={`size-${side}`}
      aria-hidden
    >
      {Math.round(px)} px{least && " min"}
    </div>
  ))
}
