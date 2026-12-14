"use client"

import type { PidDrawingDetail } from "@capitcalc/backend/types"
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react"

type Drawing = PidDrawingDetail["drawing"]
type Hotspot = Drawing["hotspots"][number]
type Sheet = NonNullable<Drawing["sheet"]>

/** Sheet units to container pixels: screen = sheet * k + (x, y). */
interface View {
  x: number
  y: number
  k: number
  /** Programmatic moves glide; drags and wheel zoom follow the pointer 1:1. */
  glide: boolean
}

const MAX_K = 3

function fitView(sheet: Sheet, width: number, height: number): View {
  const k = Math.min(width / sheet.width, height / sheet.height) * 0.98
  return { k, x: (width - sheet.width * k) / 2, y: (height - sheet.height * k) / 2, glide: false }
}

/** Beside the hotspot's top-right corner, above it when there is room, else below it. */
function bubblePlace(h: Hotspot, v: View, width: number) {
  const left = Math.min(Math.max((h.box.x + h.box.width) * v.k + v.x + 6, 4), width - 204)
  const top = h.box.y * v.k + v.y
  return top > 150 ? { left, top: top - 6, transform: "translateY(-100%)" } : { left, top: (h.box.y + h.box.height) * v.k + v.y + 6 }
}

export interface CanvasHandle {
  zoom: (factor: number) => void
  fit: () => void
}

/**
 * The drawing canvas: the generated sheet as an image, hotspots drawn over it from the
 * hotspot boxes, pan by drag, zoom by wheel or toolbar. `focusRequest` pans to `focus`.
 */
export function SheetCanvas({
  drawing,
  focus,
  focusRequest,
  showHotspots,
  bubbleTag,
  renderBubble,
  onHotspot,
  onReady,
  sheetVersion,
}: {
  drawing: Drawing & { sheet: Sheet }
  /** Changes when a data drop changes a value the sheet labels, so the image is fetched again. */
  sheetVersion: string
  focus: string | null
  focusRequest: number
  showHotspots: boolean
  bubbleTag: string | null
  renderBubble: (hotspot: Hotspot) => ReactNode
  onHotspot: (hotspot: Hotspot) => void
  onReady: (handle: CanvasHandle) => void
}) {
  const box = useRef<HTMLDivElement>(null)
  const drag = useRef<{ px: number; py: number; x: number; y: number; moved: boolean } | null>(null)
  const [size, setSize] = useState({ width: 0, height: 0 })
  /** The sheet image for this drawing has loaded; hotspots appear with it, not before. */
  const [loaded, setLoaded] = useState<string | null>(null)
  /** The view, with the drawing and focus request it answers and the canvas size it was laid out at. */
  const [shown, setShown] = useState<{ number: string; request: number; view: View; at: { width: number; height: number } } | null>(null)
  const sheet = drawing.sheet
  const focusHotspot = drawing.hotspots.find((h) => h.tag === focus) ?? null

  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    const observer = new ResizeObserver(() => setSize({ width: el.clientWidth, height: el.clientHeight }))
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  /** A hotspot centred at a readable zoom. */
  const centred = (h: Hotspot, glide: boolean): View => {
    const k = Math.min(MAX_K, Math.max(fitView(sheet, size.width, size.height).k * 1.6, 0.75))
    return { k, x: size.width / 2 - (h.box.x + h.box.width / 2) * k, y: size.height / 2 - (h.box.y + h.box.height / 2) * k, glide }
  }

  // A new drawing opens fitted or at its focused item; a new focus request glides to it.
  if (size.width && size.height && (shown?.number !== drawing.number || shown.request !== focusRequest)) {
    const fresh = shown?.number !== drawing.number
    const next = focusHotspot ? centred(focusHotspot, !fresh) : fresh ? fitView(sheet, size.width, size.height) : shown!.view
    setShown({ number: drawing.number, request: focusRequest, view: next, at: size })
  } else if (shown && size.width && size.height && (shown.at.width !== size.width || shown.at.height !== size.height)) {
    // The panel's slot changed size (a window resize, a seam drag, another use case): what was at
    // the centre of the canvas stays there, so a tag centred by a sync stays in view.
    const v = shown.view
    setShown({ ...shown, view: { ...v, x: v.x + (size.width - shown.at.width) / 2, y: v.y + (size.height - shown.at.height) / 2, glide: false }, at: size })
  }
  const view = shown?.number === drawing.number ? shown.view : null
  const setView = useCallback((update: (v: View) => View) => setShown((s) => (s ? { ...s, view: update(s.view) } : s)), [])

  const fit = useCallback(() => {
    if (size.width && size.height) setView(() => ({ ...fitView(sheet, size.width, size.height), glide: true }))
  }, [sheet, size, setView])

  const zoom = useCallback(
    (factor: number, at?: { x: number; y: number }, glide = true) =>
      setView((v) => {
        const p = at ?? { x: size.width / 2, y: size.height / 2 }
        const k = Math.min(MAX_K, Math.max(0.1, v.k * factor))
        return { k, x: p.x - ((p.x - v.x) / v.k) * k, y: p.y - ((p.y - v.y) / v.k) * k, glide }
      }),
    [size, setView]
  )

  useEffect(() => {
    onReady({ zoom: (f) => zoom(f), fit })
  }, [onReady, zoom, fit])

  // Wheel zoom needs a non-passive listener to keep the page from scrolling.
  useEffect(() => {
    const el = box.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      const r = el.getBoundingClientRect()
      zoom(Math.exp(-e.deltaY * 0.0015), { x: e.clientX - r.left, y: e.clientY - r.top }, false)
    }
    el.addEventListener("wheel", onWheel, { passive: false })
    return () => el.removeEventListener("wheel", onWheel)
  }, [zoom])

  const bubbleHotspot = drawing.hotspots.find((h) => h.tag === bubbleTag) ?? null

  return (
    <div
      ref={box}
      className="relative h-full w-full cursor-grab touch-none overflow-hidden active:cursor-grabbing"
      data-testid="sheet-canvas"
      onPointerDown={(e) => {
        if (!view || e.button !== 0) return
        drag.current = { px: e.clientX, py: e.clientY, x: view.x, y: view.y, moved: false }
      }}
      onPointerMove={(e) => {
        const d = drag.current
        if (!d) return
        const dx = e.clientX - d.px
        const dy = e.clientY - d.py
        if (!d.moved && Math.hypot(dx, dy) < 4) return
        if (!d.moved) e.currentTarget.setPointerCapture(e.pointerId)
        d.moved = true
        setView((v) => ({ ...v, x: d.x + dx, y: d.y + dy, glide: false }))
      }}
      onPointerUp={() => {
        // A drag that moved is not a click on whatever hotspot it ended over.
        setTimeout(() => (drag.current = null), 0)
      }}
    >
      {view && (
        <div
          className="sheet-layer absolute top-0 left-0"
          data-glide={view.glide}
          style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.k})`, width: sheet.width, height: sheet.height }}
        >
          <svg
            viewBox={`0 0 ${sheet.width} ${sheet.height}`}
            width={sheet.width}
            height={sheet.height}
            data-loaded={loaded === drawing.number}
            className="block bg-white opacity-0 shadow-[0_1px_4px_rgb(0_0_0/0.18)] transition-opacity duration-150 data-[loaded=true]:opacity-100"
          >
            <image href={`/api/drawings/${encodeURIComponent(drawing.number)}/sheet?v=${encodeURIComponent(sheetVersion)}`} width={sheet.width} height={sheet.height} data-testid="sheet-image" onLoad={() => setLoaded(drawing.number)} />
            {drawing.hotspots.map((h) => (
              <g
                key={h.tag}
                className="hot cursor-pointer"
                data-testid={`hotspot-${h.tag}`}
                data-pid-tag={h.pidTag}
                data-context={h.tag === focus}
                role="button"
                aria-label={h.pidTag}
                onClick={() => {
                  if (drag.current?.moved) return
                  onHotspot(h)
                }}
              >
                <rect x={h.box.x} y={h.box.y} width={h.box.width} height={h.box.height} rx={3} className="hot-hit" opacity={showHotspots ? 1 : 0} />
                <rect x={h.box.x - 2} y={h.box.y - 2} width={h.box.width + 4} height={h.box.height + 4} rx={4} className="hot-ctx" />
              </g>
            ))}
          </svg>
        </div>
      )}
      {view && bubbleHotspot && (
        <div
          className="absolute z-10"
          style={bubblePlace(bubbleHotspot, view, size.width)}
          onPointerDown={(e) => e.stopPropagation()}
        >
          {renderBubble(bubbleHotspot)}
        </div>
      )}
    </div>
  )
}
