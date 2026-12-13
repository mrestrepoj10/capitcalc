"use client"

import { Tooltip, TooltipContent, TooltipTrigger } from "@ui-sdk/react/tooltip"
import { useLayoutEffect, useRef } from "react"

import { place, USE_CASES, type LayoutNode, type Rect, type UseCaseId } from "@/lib/layout"

/** A use case's layout, drawn small: the switcher's glyph. */
function Glyph({ tree }: { tree: LayoutNode | null }) {
  const rects: Record<string, Rect> = tree ? place(tree, { x: 0, y: 0, w: 18, h: 13 }).rects : {}
  return (
    <svg width="18" height="13" viewBox="0 0 18 13" aria-hidden>
      {Object.entries(rects).map(([id, r]) => (
        <rect key={id} x={r.x} y={r.y} width={Math.max(1, r.w - 0.5)} height={Math.max(1, r.h - 0.5)} rx="1" />
      ))}
      {Object.keys(rects).length === 0 && <rect x="0" y="0" width="18" height="13" rx="1" opacity="0.2" />}
    </svg>
  )
}

/**
 * UC0 to UC4. The active one sits on a white plate that slides by clip-path (280 ms, the
 * layout curve) when picked with the pointer; keys 1 to 5 switch with no motion.
 */
export function Switcher({ active, trees, onSwitch }: { active: UseCaseId; trees: Record<UseCaseId, LayoutNode | null>; onSwitch: (id: UseCaseId) => void }) {
  const wrap = useRef<HTMLElement>(null)
  const plate = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const mark = () => {
      const item = wrap.current?.querySelector<HTMLElement>(`:scope > .uc-list [data-uc="${active}"]`)
      const p = plate.current
      if (!item || !p) return
      const a = p.getBoundingClientRect()
      const r = item.getBoundingClientRect()
      p.style.clipPath = `inset(${r.top - a.top}px ${a.right - r.right}px ${a.bottom - r.bottom}px ${r.left - a.left}px round 4px)`
    }
    mark()
    const ro = new ResizeObserver(mark)
    if (wrap.current) ro.observe(wrap.current)
    void document.fonts?.ready.then(mark)
    return () => ro.disconnect()
  }, [active])

  const items = (copy: boolean) =>
    USE_CASES.map((uc) => {
      const inner = (
        <>
          <Glyph tree={trees[uc.id]} />
          <span className="n">UC{uc.n}</span>
          <span className="l">{uc.name}</span>
        </>
      )
      const on = uc.id === active
      if (copy)
        return (
          <span key={uc.id} className="uc-item" data-active={on ? "" : undefined}>
            {inner}
          </span>
        )
      return (
        <Tooltip key={uc.id} delay={400}>
          <TooltipTrigger
            className="uc-item pressable"
            data-uc={uc.id}
            data-active={on ? "" : undefined}
            aria-pressed={on}
            aria-label={`UC${uc.n} ${uc.name}`}
            onClick={() => onSwitch(uc.id)}
          >
            {inner}
          </TooltipTrigger>
          <TooltipContent className="tip" side="bottom">
            UC{uc.n} {uc.long}
            <kbd>{uc.n + 1}</kbd>
          </TooltipContent>
        </Tooltip>
      )
    })

  return (
    <nav className="uc" aria-label="Use case" ref={wrap} data-testid="use-case-switcher">
      <div className="uc-list">{items(false)}</div>
      <div className="uc-active" aria-hidden ref={plate}>
        <div className="uc-list">{items(true)}</div>
      </div>
    </nav>
  )
}
