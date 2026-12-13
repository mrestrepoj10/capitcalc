"use client"

import { useMemo } from "react"

import type { MapView, Placement, SiteMap, XY } from "@/lib/types"

const W = 1000
const H = 560
const PAD = 40
// An isometric look at the seabed plan: north to the upper left, pins standing upright.
const COS = Math.cos(Math.PI / 6)
const SIN = Math.sin(Math.PI / 6)
const iso = ([x, y]: XY): XY => [(x - y) * COS, -(x + y) * SIN]

/** Area labels per view; the station's areas would sit on one another in the field view. */
const LABELS: Record<MapView["id"], string[]> = {
  field: ["SCS", "FCS", "MOR", "PWR"],
  station: ["SCS", "SCMS", "TIE"],
  fcs: ["FCS"],
}

export interface Pinned {
  tag: string
  area: string
  placement: Placement
}

/** Model metres to this view's box, keeping the aspect. */
function fit(view: MapView) {
  const [x0, y0, x1, y1] = view.bounds
  const corners = ([[x0, y0], [x1, y0], [x1, y1], [x0, y1]] as XY[]).map(iso)
  const us = corners.map((c) => c[0])
  const vs = corners.map((c) => c[1])
  const [umin, umax, vmin, vmax] = [Math.min(...us), Math.max(...us), Math.min(...vs), Math.max(...vs)]
  const scale = Math.min((W - 2 * PAD) / (umax - umin), (H - 2 * PAD) / (vmax - vmin))
  const du = (W - (umax - umin) * scale) / 2
  const dv = (H - (vmax - vmin) * scale) / 2
  const project = (p: XY): XY => {
    const [u, v] = iso(p)
    return [du + (u - umin) * scale, dv + (v - vmin) * scale]
  }
  const inside = ([x, y]: XY) => x >= x0 && x <= x1 && y >= y0 && y <= y1
  return { project, inside, corners: ([[x0, y0], [x1, y0], [x1, y1], [x0, y1]] as XY[]).map(project) }
}

/** A nice grid step for a span: 1, 2 or 5 times a power of ten, about ten lines across. */
function step(span: number) {
  const raw = span / 10
  const p = 10 ** Math.floor(Math.log10(raw))
  return [1, 2, 5, 10].map((m) => m * p).find((s) => s >= raw)!
}

const path = (points: XY[]) => (points.length ? `M${points.map((p) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join("L")}Z` : "")

export function SiteMapView({
  map,
  view,
  pinned,
  onPick,
}: {
  map: SiteMap
  view: MapView
  pinned: Pinned | null
  onPick: (tag: string) => void
}) {
  const geometry = useMemo(() => {
    const { project, inside, corners } = fit(view)
    const [x0, y0, x1, y1] = view.bounds
    const s = step(Math.max(x1 - x0, y1 - y0))
    const grid: [XY, XY][] = []
    for (let x = Math.ceil(x0 / s) * s; x <= x1; x += s) grid.push([project([x, y0]), project([x, y1])])
    for (let y = Math.ceil(y0 / s) * s; y <= y1; y += s) grid.push([project([x0, y]), project([x1, y])])
    const dots = map.dots.filter(([, x, y]) => inside([x, y])).map(([tag, x, y, blocked]) => ({ tag, at: project([x, y]), blocked }))
    const areas = map.areas.map((a) => {
      const hull = a.hull.map(project)
      const label = hull.length ? ([hull.reduce((n, p) => n + p[0], 0) / hull.length, Math.min(...hull.map((p) => p[1]))] as XY) : null
      return { id: a.id, d: path(hull), label }
    })
    return { project, corners, grid, dots, areas, gridStep: s }
  }, [map, view])

  const pin = pinned ? geometry.project(pinned.placement.xy) : null
  const labels = LABELS[view.id]

  // A click picks the nearest tag within reach, as a pin click would.
  function click(e: React.MouseEvent<SVGSVGElement>) {
    const svg = e.currentTarget
    const point = svg.createSVGPoint()
    point.x = e.clientX
    point.y = e.clientY
    const local = point.matrixTransform(svg.getScreenCTM()!.inverse())
    let best: { tag: string; d: number } | null = null
    for (const dot of geometry.dots) {
      const d = Math.hypot(dot.at[0] - local.x, dot.at[1] - local.y)
      if (d < 10 && (!best || d < best.d)) best = { tag: dot.tag, d }
    }
    if (best) onPick(best.tag)
  }

  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      className="h-full w-full select-none"
      role="img"
      aria-label={`${view.title} site map${pinned ? `, ${pinned.tag} pinned` : ""}`}
      data-testid="site-map"
      data-view={view.id}
      onClick={click}
    >
      <path d={path(geometry.corners)} fill="#121316" stroke="var(--line-strong)" strokeWidth={1} />
      <g stroke="var(--line)" strokeWidth={0.75}>
        {geometry.grid.map(([a, b], i) => (
          <line key={i} x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} />
        ))}
      </g>
      <g>
        {geometry.areas.map((a) => {
          const selected = pinned?.area === a.id
          return (
            <path
              key={a.id}
              d={a.d}
              fill={selected ? "var(--ctx-tint)" : "rgb(255 255 255 / 0.025)"}
              stroke={selected ? "var(--ctx)" : "var(--line-strong)"}
              strokeWidth={selected ? 1.5 : 1}
              strokeDasharray={selected ? undefined : "3 3"}
              data-area={a.id}
              data-selected={selected || undefined}
              style={{ transition: "fill 200ms var(--ease-out), stroke 200ms var(--ease-out)" }}
            />
          )
        })}
      </g>
      <g fill="#7c8089" opacity={0.7}>
        {geometry.dots.map((d) => (
          <circle key={d.tag} cx={d.at[0]} cy={d.at[1]} r={2} />
        ))}
      </g>
      <g data-testid="blocked-pins">
        {geometry.dots
          .filter((d) => d.blocked)
          .map((d) => (
            <g key={d.tag} transform={`translate(${d.at[0]} ${d.at[1]})`}>
              <title>{`${d.tag}: blocked check sheet`}</title>
              <line y2={-16} stroke="var(--red)" strokeWidth={1.5} opacity={0.8} />
              <circle cy={-19} r={4} fill="var(--red)" />
            </g>
          ))}
      </g>
      <g fontSize={16} fontFamily="var(--font-mono)" fill="var(--muted-fg)">
        {geometry.areas
          .filter((a) => a.label && labels.includes(a.id))
          .map((a) => (
            <text key={a.id} x={a.label![0]} y={a.label![1] - 8} textAnchor="middle" fill={pinned?.area === a.id ? "var(--ctx)" : undefined} letterSpacing={1}>
              {a.id}
            </text>
          ))}
      </g>
      {pin && pinned && (
        <g key={`${pinned.tag}-${view.id}`} data-testid="pin" data-tag={pinned.tag} data-via={pinned.placement.via} transform={`translate(${pin[0]} ${pin[1]})`}>
          <ellipse rx={14} ry={6} fill="rgb(255 79 184 / 0.3)" />
          <g className="pin-drop">
            <line y1={0} y2={-56} stroke="var(--ctx)" strokeWidth={3} strokeDasharray={pinned.placement.via === "own" ? undefined : "5 3"} />
            <circle cy={-64} r={11} fill="var(--ctx-deep)" stroke="var(--ctx)" strokeWidth={3} />
            <circle cy={-64} r={3.5} fill="#fff" />
            <g transform="translate(18 -79)">
              <rect width={pinned.tag.length * 10.4 + 18} height={28} rx={5} fill="#1b1c20" stroke="var(--ctx)" strokeWidth={1.5} />
              <text x={9} y={19.5} fontFamily="var(--font-mono)" fontSize={17} fill="var(--fg)">
                {pinned.tag}
              </text>
            </g>
          </g>
        </g>
      )}
      <g fontSize={14} fill="var(--faint-fg)">
        <text x={W - 12} y={H - 12} textAnchor="end">
          grid {geometry.gridStep >= 1000 ? `${geometry.gridStep / 1000} km` : `${geometry.gridStep} m`} · plan, north to upper left
        </text>
      </g>
    </svg>
  )
}

/** The view a placement is best seen in: the site it is on, else the whole field. */
export function viewFor(map: SiteMap, placement: Placement | null): MapView {
  const field = map.views.find((v) => v.id === "field")!
  if (!placement) return field
  const [x, y] = placement.xy
  return map.views.find((v) => v.id !== "field" && x >= v.bounds[0] && x <= v.bounds[2] && y >= v.bounds[1] && y <= v.bounds[3]) ?? field
}
