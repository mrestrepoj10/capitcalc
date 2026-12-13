"use client"

import type { ScheduleOverview } from "@capitcalc/backend/types"
import { ChevronDown, ChevronRight } from "lucide-react"
import { memo, useEffect, useLayoutEffect, useMemo, useRef, type KeyboardEvent, type PointerEvent } from "react"

import { dayNumber, p6Date } from "@/lib/dates"
import type { FlatRow, Project, Shown } from "@/lib/model"
import { timescale, type Zoom } from "@/lib/timescale"

export const ROW_H = 22
const HEADER_H = 36

type Col = { key: string; header: string; width: number; align?: "right" }
const COLUMNS: Col[] = [
  { key: "id", header: "Activity ID", width: 132 },
  { key: "name", header: "Activity Name", width: 236 },
  { key: "duration", header: "Original Duration", width: 64, align: "right" },
  { key: "start", header: "Start", width: 90 },
  { key: "finish", header: "Finish", width: 90 },
  { key: "bl-start", header: "BL Project Start", width: 76 },
  { key: "bl-finish", header: "BL Project Finish", width: 76 },
  { key: "float", header: "Total Float", width: 52, align: "right" },
  { key: "percent", header: "% Complete", width: 60, align: "right" },
  { key: "status", header: "Activity Status", width: 86 },
]
const GUTTER = 18
const TEMPLATE = `${GUTTER}px ${COLUMNS.map((c) => `${c.width}px`).join(" ")}`
const GRID_WIDTH = GUTTER + COLUMNS.reduce((n, c) => n + c.width, 0)

type Baseline = ScheduleOverview["versions"]["baseline"]

export type ScrollRequest = { id: string; n: number } | null

export function Activities({
  rows,
  project,
  baseline,
  selected,
  onSelect,
  onToggle,
  zoom,
  from,
  to,
  dataDate,
  scrollRequest,
  dataDateRequest,
}: {
  rows: FlatRow[]
  project: Project
  baseline: Baseline
  selected: string | null
  onSelect: (id: string) => void
  onToggle: (code: string) => void
  zoom: Zoom
  from: number
  to: number
  dataDate: string
  scrollRequest: ScrollRequest
  dataDateRequest: number
}) {
  const gridRef = useRef<HTMLDivElement>(null)
  const ganttRef = useRef<HTMLDivElement>(null)
  const split = useRef<HTMLDivElement>(null)
  const scale = useMemo(() => timescale(zoom, from, to), [zoom, from, to])
  const px = scale.px
  const width = (to - from) * px
  const dataX = (dayNumber(dataDate) - from) * px

  // One vertical scroll for both panes, by direct DOM: no React state per scroll frame.
  useEffect(() => {
    const grid = gridRef.current!
    const gantt = ganttRef.current!
    const follow = (a: HTMLElement, b: HTMLElement) => () => {
      if (b.scrollTop !== a.scrollTop) b.scrollTop = a.scrollTop
    }
    const onGrid = follow(grid, gantt)
    const onGantt = follow(gantt, grid)
    grid.addEventListener("scroll", onGrid, { passive: true })
    gantt.addEventListener("scroll", onGantt, { passive: true })
    return () => {
      grid.removeEventListener("scroll", onGrid)
      gantt.removeEventListener("scroll", onGantt)
    }
  }, [])

  // A zoom change keeps the date at the centre of the Gantt where it was.
  const lastPx = useRef<number | null>(null)
  useLayoutEffect(() => {
    const gantt = ganttRef.current!
    const half = gantt.clientWidth / 2
    if (lastPx.current === null) gantt.scrollLeft = Math.max(0, dataX - gantt.clientWidth * 0.3)
    else if (lastPx.current !== px) gantt.scrollLeft = ((gantt.scrollLeft + half) / lastPx.current) * px - half
    lastPx.current = px
  }, [px, dataX])

  const dataXRef = useRef(dataX)
  useEffect(() => {
    dataXRef.current = dataX
  })
  useEffect(() => {
    if (!dataDateRequest) return
    const gantt = ganttRef.current!
    gantt.scrollTo({ left: Math.max(0, dataXRef.current - gantt.clientWidth * 0.3) })
  }, [dataDateRequest])

  // Opening an activity from outside (or from the detail) scrolls it into view in both panes.
  useEffect(() => {
    if (!scrollRequest) return
    const index = rows.findIndex((r) => r.key === scrollRequest.id)
    if (index < 0) return
    const grid = gridRef.current!
    const gantt = ganttRef.current!
    const top = index * ROW_H
    const view = grid.clientHeight - HEADER_H
    if (top < grid.scrollTop || top + ROW_H > grid.scrollTop + view) grid.scrollTop = Math.max(0, top - view / 2)
    const row = rows[index]!
    if (row.kind === "activity") {
      const x = (dayNumber(row.shown.start) - from) * px
      const end = (dayNumber(row.shown.finish) + 1 - from) * px
      if (x < gantt.scrollLeft || end > gantt.scrollLeft + gantt.clientWidth) gantt.scrollLeft = Math.max(0, x - gantt.clientWidth * 0.3)
    }
    // Only a new request scrolls; a refreshed row list must not pull the view back.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scrollRequest])

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return
    const activities = rows.filter((r) => r.kind === "activity")
    if (!activities.length) return
    e.preventDefault()
    const at = activities.findIndex((r) => r.key === selected)
    const next = activities[Math.min(activities.length - 1, Math.max(0, at + (e.key === "ArrowDown" ? 1 : -1)))]!
    onSelect(next.key)
    requestAnimationFrame(() => gridRef.current?.querySelector<HTMLElement>(`[data-activity="${CSS.escape(next.key)}"]`)?.focus({ preventScroll: false }))
  }

  function startResize(e: PointerEvent<HTMLDivElement>) {
    const pane = split.current
    if (!pane) return
    e.currentTarget.setPointerCapture(e.pointerId)
    const x0 = e.clientX
    const w0 = pane.getBoundingClientRect().width
    const total = pane.parentElement!.getBoundingClientRect().width
    const move = (ev: globalThis.PointerEvent) => {
      pane.style.width = `${Math.min(total - 120, Math.max(160, w0 + ev.clientX - x0))}px`
    }
    const up = () => {
      removeEventListener("pointermove", move)
      removeEventListener("pointerup", up)
    }
    addEventListener("pointermove", move)
    addEventListener("pointerup", up)
  }

  const bodyHeight = rows.length * ROW_H

  return (
    <div className="flex min-h-0 flex-1 border-t border-[var(--p6-border-strong)]">
      <div ref={split} className="flex w-[56%] min-w-0 shrink-0 flex-col">
        <div
          ref={gridRef}
          role="treegrid"
          aria-label="Activities"
          aria-rowcount={rows.length}
          tabIndex={selected ? -1 : 0}
          onKeyDown={onKeyDown}
          className="relative min-h-0 flex-1 overflow-x-scroll overflow-y-auto"
        >
          <div style={{ width: GRID_WIDTH }}>
            <div role="row" className="sticky top-0 z-10 grid border-b border-[var(--p6-border-strong)] bg-[var(--p6-header)]" style={{ gridTemplateColumns: TEMPLATE, height: HEADER_H }}>
              <span aria-hidden />
              {COLUMNS.map((c) => (
                <span
                  role="columnheader"
                  key={c.key}
                  className={`flex items-end border-l border-[var(--p6-border)] px-1.5 pb-1 text-[11px] leading-[1.15] font-semibold text-[var(--p6-text)] ${c.align === "right" ? "justify-end text-right" : ""}`}
                >
                  {c.header}
                </span>
              ))}
            </div>
            {rows.map((row) =>
              row.kind === "wbs" ? (
                <WbsGridRow key={row.key} row={row} onToggle={onToggle} />
              ) : (
                <ActivityGridRow key={row.key} row={row} project={project} bl={baseline[row.key]} selected={row.key === selected} onSelect={onSelect} />
              )
            )}
            {rows.length === 0 && <div className="px-3 py-4 text-[var(--p6-muted)]">No activities match the filters.</div>}
          </div>
        </div>
      </div>
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize grid and Gantt"
        onPointerDown={startResize}
        className="w-[5px] shrink-0 cursor-col-resize border-x border-[var(--p6-border)] bg-[var(--p6-panel)] hover:bg-[var(--p6-border)]"
      />
      <div ref={ganttRef} className="relative min-h-0 min-w-0 flex-1 overflow-x-scroll overflow-y-auto" data-testid="gantt" aria-label="Gantt chart">
        <div style={{ width }} className="relative">
          <div className="sticky top-0 z-10 border-b border-[var(--p6-border-strong)] bg-[var(--p6-header)]" style={{ height: HEADER_H }} aria-hidden>
            {[scale.top, scale.bottom].map((tier, t) => (
              <div key={t} className="relative h-[18px]">
                {tier.map((tick) => (
                  <span
                    key={tick.x}
                    className={`absolute top-0 h-full overflow-hidden border-l border-[var(--p6-border)] px-1 text-[10.5px] leading-[18px] whitespace-nowrap ${t === 0 ? "font-semibold" : "text-[var(--p6-muted)]"}`}
                    style={{ left: tick.x, width: tick.width }}
                  >
                    {tick.label}
                  </span>
                ))}
              </div>
            ))}
          </div>
          <div className="relative" style={{ height: bodyHeight }}>
            {scale.lines.map((line) => (
              <span key={line.x} aria-hidden className="absolute top-0 bottom-0 w-px bg-[var(--p6-border)] opacity-70" style={{ left: line.x }} />
            ))}
            {rows.map((row, i) =>
              row.kind === "wbs" ? (
                <SummaryBar key={row.key} row={row} top={i * ROW_H} from={from} px={px} />
              ) : (
                <ActivityBar
                  key={row.key}
                  row={row}
                  top={i * ROW_H}
                  from={from}
                  px={px}
                  dataDate={dataDate}
                  bl={project === "baseline" ? undefined : baseline[row.key]}
                  selected={row.key === selected}
                  onSelect={onSelect}
                />
              )
            )}
            <span
              aria-label={`Data date ${p6Date(dataDate)}`}
              data-testid="data-date-line"
              className="absolute top-0 bottom-0 z-[1] w-0 border-l-[1.5px] border-dashed border-[var(--data-date)]"
              style={{ left: dataX }}
            />
          </div>
        </div>
      </div>
    </div>
  )
}

function dateCell(iso: string | null | undefined, actual = false) {
  return iso ? `${p6Date(iso)}${actual ? " A" : ""}` : ""
}

const WbsGridRow = memo(function WbsGridRow({ row, onToggle }: { row: Extract<FlatRow, { kind: "wbs" }>; onToggle: (code: string) => void }) {
  const band = row.depth === 0 ? "bg-[var(--p6-wbs-0)]" : row.depth === 1 ? "bg-[var(--p6-wbs-1)]" : "bg-[var(--p6-wbs-2)]"
  const s = row.summary
  return (
    <div
      role="row"
      aria-expanded={!row.collapsed}
      aria-level={row.depth + 1}
      data-testid="wbs-row"
      data-wbs={row.wbs.code}
      className={`grid items-center border-b border-[var(--p6-border)] font-semibold ${band}`}
      style={{ gridTemplateColumns: TEMPLATE, height: ROW_H }}
    >
      <span aria-hidden />
      <span role="gridcell" className="flex min-w-0 items-center gap-0.5" style={{ paddingLeft: row.depth * 10 }}>
        <button
          type="button"
          onClick={() => onToggle(row.wbs.code)}
          aria-label={`${row.collapsed ? "Expand" : "Collapse"} ${row.wbs.code}`}
          className="press flex size-4 shrink-0 items-center justify-center rounded-[2px] text-[var(--p6-muted)] hover:bg-white/60"
        >
          {row.collapsed ? <ChevronRight className="size-3" aria-hidden /> : <ChevronDown className="size-3" aria-hidden />}
        </button>
        <span className="truncate">{row.depth === 0 ? row.wbs.code : row.wbs.code.replace(/^[^.]+\./, "")}</span>
      </span>
      <span role="gridcell" className="truncate px-1.5" title={row.wbs.name}>
        {row.wbs.name}
      </span>
      <span role="gridcell" />
      <span role="gridcell" className="num truncate px-1.5">
        {dateCell(s.start)}
      </span>
      <span role="gridcell" className="num truncate px-1.5">
        {dateCell(s.finish)}
      </span>
      <span role="gridcell" className="num truncate px-1.5 font-normal">
        {dateCell(s.blStart)}
      </span>
      <span role="gridcell" className="num truncate px-1.5 font-normal">
        {dateCell(s.blFinish)}
      </span>
      <span role="gridcell" />
      <span role="gridcell" />
      <span role="gridcell" className="truncate px-1.5 font-normal text-[var(--p6-muted)]">
        {s.count} {s.count === 1 ? "activity" : "activities"}
      </span>
    </div>
  )
})

const ActivityGridRow = memo(function ActivityGridRow({
  row,
  project,
  bl,
  selected,
  onSelect,
}: {
  row: Extract<FlatRow, { kind: "activity" }>
  project: Project
  bl: Baseline[string] | undefined
  selected: boolean
  onSelect: (id: string) => void
}) {
  const a = row.row
  const s = row.shown
  const milestone = a.type !== "Task Dependent"
  const changed = s.differs ? "bg-[var(--p6-warn-tint)]" : ""
  const vs = s.ghost ? ` (current ${p6Date(s.ghost.start)} to ${p6Date(s.ghost.finish)})` : ""
  return (
    <div
      role="row"
      tabIndex={selected ? 0 : -1}
      aria-selected={selected}
      aria-level={row.depth + 1}
      data-testid="activity-row"
      data-activity={a.activityId}
      data-status={a.status}
      data-critical={String(s.critical)}
      data-changed={project === "current" ? undefined : String(s.differs)}
      onClick={() => onSelect(a.activityId)}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault()
          onSelect(a.activityId)
        }
      }}
      className={`grid cursor-default items-center border-b border-[var(--p6-border)] outline-none focus-visible:ring-1 focus-visible:ring-[var(--p6-link)] focus-visible:ring-inset ${
        selected ? "bg-[var(--p6-select)]" : "hover:bg-[var(--p6-hover)]"
      }`}
      style={{ gridTemplateColumns: TEMPLATE, height: ROW_H }}
    >
      <span className="flex h-full items-center justify-center" title={s.critical ? "Critical: total float 0 or less" : undefined}>
        {s.critical && <span className="h-[11px] w-[4px] rounded-[1px] bg-[var(--bar-critical)]" aria-hidden />}
        {s.critical && <span className="sr-only">Critical</span>}
      </span>
      <span role="gridcell" data-col="id" data-value={a.activityId} className="flex min-w-0 items-center gap-1 truncate" style={{ paddingLeft: row.depth * 10 + 16 }}>
        {milestone ? (
          <span aria-hidden className="size-[7px] shrink-0 rotate-45 bg-[var(--p6-text)]" />
        ) : (
          <span aria-hidden className="h-[5px] w-[9px] shrink-0 rounded-[1px] bg-[var(--p6-muted)]" />
        )}
        <span className="truncate">{a.activityId}</span>
      </span>
      <span role="gridcell" data-col="name" data-value={a.name} className="truncate px-1.5" title={a.name}>
        {a.name}
      </span>
      <span role="gridcell" data-col="duration" data-value={a.originalDuration} className="num truncate px-1.5 text-right">
        {a.originalDuration}d
      </span>
      <span role="gridcell" data-col="start" data-value={s.start} className={`num truncate px-1.5 ${changed}`} title={s.differs ? `Differs from the current schedule${vs}` : undefined}>
        {dateCell(s.start, s.startActual)}
      </span>
      <span role="gridcell" data-col="finish" data-value={s.finish} className={`num truncate px-1.5 ${changed}`} title={s.differs ? `Differs from the current schedule${vs}` : undefined}>
        {dateCell(s.finish, s.finishActual)}
      </span>
      <span role="gridcell" data-col="bl-start" data-value={bl?.start ?? ""} className="num truncate px-1.5 text-[var(--p6-muted)]">
        {dateCell(bl?.start)}
      </span>
      <span role="gridcell" data-col="bl-finish" data-value={bl?.finish ?? ""} className="num truncate px-1.5 text-[var(--p6-muted)]">
        {dateCell(bl?.finish)}
      </span>
      <span role="gridcell" data-col="float" data-value={s.float ?? ""} className={`num truncate px-1.5 text-right ${s.critical ? "font-semibold text-[var(--p6-bad-text)]" : ""}`}>
        {s.float === null ? "" : `${s.float}d`}
      </span>
      <span role="gridcell" data-col="percent" data-value={a.percentComplete} className="num truncate px-1.5 text-right">
        {a.percentComplete}%
      </span>
      <span role="gridcell" data-col="status" data-value={a.status} className="truncate px-1.5">
        {a.status}
      </span>
    </div>
  )
})

const SummaryBar = memo(function SummaryBar({ row, top, from, px }: { row: Extract<FlatRow, { kind: "wbs" }>; top: number; from: number; px: number }) {
  const x = (dayNumber(row.summary.start) - from) * px
  const w = Math.max(2, (dayNumber(row.summary.finish) + 1 - dayNumber(row.summary.start)) * px)
  return (
    <div aria-hidden className="absolute right-0 left-0 bg-[color-mix(in_oklab,var(--p6-wbs-2)_45%,transparent)]" style={{ top, height: ROW_H }}>
      <span className="absolute top-[7px] h-[5px] bg-[var(--bar-summary)]" style={{ left: x, width: w }} />
      <span className="absolute top-[7px] h-[9px] w-[3px] bg-[var(--bar-summary)]" style={{ left: x }} />
      <span className="absolute top-[7px] h-[9px] w-[3px] bg-[var(--bar-summary)]" style={{ left: x + w - 3 }} />
    </div>
  )
})

function segments(s: Shown, a: Extract<FlatRow, { kind: "activity" }>["row"], dataDate: string) {
  const start = dayNumber(s.start)
  const end = dayNumber(s.finish) + 1
  const dd = dayNumber(dataDate)
  const actualEnd = s.finishActual ? end : s.startActual ? Math.min(Math.max(dd, start), end) : null
  const remainingFrom = actualEnd === null ? start : Math.max(actualEnd, a.remainingStart && s.ghost === null ? dayNumber(a.remainingStart) : actualEnd)
  return { start, end, actualEnd, remainingFrom }
}

const ActivityBar = memo(function ActivityBar({
  row,
  top,
  from,
  px,
  dataDate,
  bl,
  selected,
  onSelect,
}: {
  row: Extract<FlatRow, { kind: "activity" }>
  top: number
  from: number
  px: number
  dataDate: string
  bl: Baseline[string] | undefined
  selected: boolean
  onSelect: (id: string) => void
}) {
  const a = row.row
  const s = row.shown
  const x = (day: number) => (day - from) * px
  const { start, end, actualEnd, remainingFrom } = segments(s, a, dataDate)
  const remainingColour = s.critical ? "var(--bar-critical)" : "var(--bar-remaining)"
  const milestone = a.type !== "Task Dependent"
  const ghost = s.ghost && s.differs ? { x: x(dayNumber(s.ghost.start)), w: Math.max(3, (dayNumber(s.ghost.finish) + 1 - dayNumber(s.ghost.start)) * px) } : null
  return (
    <div className={`absolute right-0 left-0 ${selected ? "bg-[var(--p6-select)]" : ""}`} style={{ top, height: ROW_H }} onClick={() => onSelect(a.activityId)}>
      {ghost && (
        <span
          aria-hidden
          data-testid="ghost-bar"
          className="absolute top-[3px] h-[13px] rounded-[2px] border border-dashed border-[var(--bar-ghost)] bg-[color-mix(in_oklab,var(--bar-ghost)_10%,transparent)]"
          style={{ left: ghost.x, width: ghost.w }}
        />
      )}
      <div
        data-testid="bar"
        data-activity={a.activityId}
        data-critical={String(s.critical)}
        title={`${a.activityId} ${a.name}: ${p6Date(s.start)} to ${p6Date(s.finish)}${s.critical ? ", critical" : ""}`}
        className="absolute top-[5px] h-[9px]"
        style={{ left: x(start), width: Math.max(milestone ? 9 : 2, (end - start) * px) }}
      >
        {milestone ? (
          <span
            aria-hidden
            className="absolute top-0 size-[9px] rotate-45 rounded-[1px] ring-1 ring-white"
            style={{
              left: a.type === "Finish Milestone" ? (end - start) * px - 4.5 : -4.5,
              background: s.finishActual || s.startActual ? "var(--bar-actual)" : remainingColour,
            }}
          />
        ) : (
          <>
            {actualEnd !== null && <span aria-hidden className="absolute top-0 h-full rounded-l-[2px] bg-[var(--bar-actual)]" style={{ left: 0, width: Math.max(1, (actualEnd - start) * px) }} />}
            {!s.finishActual && (
              <span
                aria-hidden
                className="absolute top-0 h-full rounded-r-[2px]"
                style={{ left: (remainingFrom - start) * px, width: Math.max(2, (end - remainingFrom) * px), background: remainingColour, borderTopLeftRadius: actualEnd === null ? 2 : 0, borderBottomLeftRadius: actualEnd === null ? 2 : 0 }}
              />
            )}
          </>
        )}
      </div>
      {bl && !milestone && (
        <span
          aria-hidden
          data-testid="baseline-bar"
          className="absolute top-[16px] h-[3px] rounded-[1px] bg-[var(--bar-baseline)]"
          style={{ left: x(dayNumber(bl.start)), width: Math.max(2, (dayNumber(bl.finish) + 1 - dayNumber(bl.start)) * px) }}
        />
      )}
    </div>
  )
})
