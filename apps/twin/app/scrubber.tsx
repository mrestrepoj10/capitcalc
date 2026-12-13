"use client"

// The 4D overlay's timeline (RFP 3.3 steps 1, 2 and 5): a version switch over the baseline, the
// current schedule and scenario S1, a date scrubber over the whole schedule or the one-month
// look-ahead, and play. While the thumb is dragged or the schedule plays nothing goes through
// React: input is coalesced to one frame, the frame paints only when an installation activity
// changed state, and the date readout and the legend follow through refs. The date reaches React
// state once, on release.

import { Pause, Play } from "lucide-react"
import { useEffect, useRef, useState } from "react"

import { Swatch } from "@/app/overlays"
import { NO_STATUS, paintOf, type OverlayStatus } from "@/lib/overlays"
import {
  activeConflicts,
  dayNumber,
  differences,
  isoDay,
  statusAt,
  VERSION_KEYS,
  type ActivityState,
  type Timeline,
  type VersionKey,
  type When,
} from "@/lib/schedule"
import { cn } from "@/lib/utils"

const chrome = "bg-[var(--scene-chrome)] text-white/90 backdrop-blur"
/** Play speed: the whole schedule in about 14 s, the look-ahead month in about 6 s. */
const PLAY_SECONDS = { full: 14, month: 6 }
/** Reduced motion: one week per step, a step every 600 ms. */
const STEP_DAYS = 7
const STEP_MS = 600
const LOOK_AHEAD = "1 month"

type Range = "full" | "month"

/** What one frame's repaint cost: setting the colours, counting the legend, and how many elements it set again. */
export interface FramePaint {
  paintMs: number
  tallyMs: number
  touched: number
}

const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches
/** A date as the readout writes it: 13 Dec 2026. */
export const formatDay = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" })

export function Scrubber({
  timeline,
  when,
  onVersion,
  live,
  onCommit,
}: {
  timeline: Timeline
  /** The committed date and version. */
  when: When
  onVersion: (version: VersionKey) => void
  /** Paints the date now, from an animation frame; null when no installation activity changed state. */
  live: (when: When) => FramePaint | null
  onCommit: (day: string) => void
}) {
  const [range, setRange] = useState<Range>("full")
  const [playing, setPlaying] = useState(false)
  const window_ = timeline.lookAhead.find((l) => l.name === LOOK_AHEAD) ?? timeline.lookAhead[0]!
  const [lo, hi] = range === "full" ? [dayNumber(timeline.range.from), dayNumber(timeline.range.to)] : [dayNumber(window_.from), dayNumber(window_.to)]

  const track = useRef<HTMLDivElement>(null)
  const thumb = useRef<HTMLDivElement>(null)
  /** The track's width, kept by a resize observer so a frame never reads layout. */
  const width = useRef(0)
  const knob = useRef<HTMLSpanElement>(null)
  const readout = useRef<HTMLSpanElement>(null)
  const day = useRef(when.day)
  const frame = useRef(0)
  const dragging = useRef(false)
  const keyed = useRef(false)
  /** A drag or a held key owns the day until it commits. */
  const interacting = () => dragging.current || keyed.current
  // The latest props for the frame callback, which outlives a render.
  const latest = useRef({ when, live, onCommit, lo, hi })
  useEffect(() => {
    latest.current = { when, live, onCommit, lo, hi }
  })

  /** Writes the day into the thumb, the readout and the slider's value: no React. */
  function place(iso: string) {
    const { lo, hi } = latest.current
    const n = Math.min(Math.max(dayNumber(iso), lo), hi)
    if (thumb.current) thumb.current.style.transform = `translateX(${(((n - lo) / Math.max(1, hi - lo)) * width.current).toFixed(2)}px)`
    if (readout.current) {
      readout.current.textContent = formatDay(iso)
      readout.current.dataset.day = iso
    }
    track.current?.setAttribute("aria-valuenow", String(dayNumber(iso)))
    track.current?.setAttribute("aria-valuetext", formatDay(iso))
  }

  /** One paint per animation frame, of the latest day asked for. */
  function request(iso: string) {
    day.current = iso
    if (frame.current) return
    frame.current = requestAnimationFrame(() => {
      frame.current = 0
      const start = performance.now()
      place(day.current)
      const painted = latest.current.live({ version: latest.current.when.version, day: day.current })
      if (painted) performance.measure("twin:scrub-frame", { start, end: performance.now(), detail: { day: day.current, ...painted } })
    })
  }

  function commit(iso: string) {
    day.current = iso
    latest.current.onCommit(iso)
  }

  // The committed day (a version switch, a received date, a range change) places the thumb.
  useEffect(() => {
    if (interacting()) return
    day.current = when.day
    place(when.day)
  }, [when.day, lo, hi])

  useEffect(() => () => cancelAnimationFrame(frame.current), [])

  useEffect(() => {
    const el = track.current
    if (!el) return
    const observer = new ResizeObserver(() => {
      width.current = el.clientWidth
      place(day.current)
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  const clampIso = (n: number) => isoDay(Math.min(Math.max(Math.round(n), latest.current.lo), latest.current.hi))
  const dayAt = (clientX: number) => {
    const rect = track.current!.getBoundingClientRect()
    const { lo, hi } = latest.current
    return clampIso(lo + ((clientX - rect.left) / Math.max(1, rect.width)) * (hi - lo))
  }

  // ---- play ---------------------------------------------------------------------------------
  useEffect(() => {
    if (!playing) return
    const { lo, hi } = latest.current
    let at = dayNumber(day.current) >= hi ? lo : dayNumber(day.current)
    const stop = () => {
      setPlaying(false)
      commit(isoDay(Math.round(at)))
    }
    if (reducedMotion()) {
      const timer = setInterval(() => {
        at = Math.min(at + STEP_DAYS, hi)
        request(isoDay(at))
        if (at >= hi) stop()
      }, STEP_MS)
      return () => {
        clearInterval(timer)
        if (!interacting()) commit(isoDay(Math.round(at)))
      }
    }
    const perMs = (hi - lo) / (PLAY_SECONDS[range] * 1000)
    let last = performance.now()
    let raf = 0
    const tick = (now: number) => {
      at = Math.min(at + (now - last) * perMs, hi)
      last = now
      request(isoDay(Math.floor(at)))
      if (at >= hi) return stop()
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => {
      cancelAnimationFrame(raf)
      if (!interacting()) commit(isoDay(Math.floor(at)))
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, range])

  // ---- drag -----------------------------------------------------------------------------------
  function onPointerDown(e: React.PointerEvent<HTMLDivElement>) {
    if (dragging.current || e.button !== 0) return
    setPlaying(false)
    dragging.current = true
    e.currentTarget.setPointerCapture(e.pointerId)
    knob.current?.setAttribute("data-dragging", "")
    request(dayAt(e.clientX))
  }
  function onPointerMove(e: React.PointerEvent<HTMLDivElement>) {
    if (dragging.current) request(dayAt(e.clientX))
  }
  function onPointerEnd(e: React.PointerEvent<HTMLDivElement>) {
    if (!dragging.current) return
    dragging.current = false
    knob.current?.removeAttribute("data-dragging")
    if (e.type === "pointerup") request(dayAt(e.clientX))
    // The release commits the day the last frame painted.
    requestAnimationFrame(() => commit(day.current))
  }

  // ---- keys -----------------------------------------------------------------------------------
  function onKeyDown(e: React.KeyboardEvent) {
    const n = dayNumber(day.current)
    const step = e.shiftKey ? 7 : 1
    const next =
      e.key === "ArrowRight" || e.key === "ArrowUp"
        ? n + step
        : e.key === "ArrowLeft" || e.key === "ArrowDown"
          ? n - step
          : e.key === "PageUp"
            ? n + 30
            : e.key === "PageDown"
              ? n - 30
              : e.key === "Home"
                ? latest.current.lo
                : e.key === "End"
                  ? latest.current.hi
                  : null
    if (next === null) return
    e.preventDefault()
    // The viewer navigates on arrow keys from a window listener; a key meant for the slider stops here.
    e.stopPropagation()
    setPlaying(false)
    keyed.current = true
    request(clampIso(next))
  }
  function onKeyUp() {
    if (!keyed.current) return
    keyed.current = false
    requestAnimationFrame(() => commit(day.current))
  }

  function goTo(value: string) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return
    const n = Math.min(Math.max(dayNumber(value), dayNumber(timeline.range.from)), dayNumber(timeline.range.to))
    setPlaying(false)
    if (range === "month" && (n < dayNumber(window_.from) || n > dayNumber(window_.to))) setRange("full")
    commit(isoDay(n))
  }

  function switchRange(next: Range) {
    if (next === range) return
    setPlaying(false)
    setRange(next)
    // The look-ahead opens on its own window: from the data date.
    if (next === "month" && (when.day < window_.from || when.day > window_.to)) commit(window_.from)
  }

  const pct = (iso: string) => `${(((dayNumber(iso) - lo) / Math.max(1, hi - lo)) * 100).toFixed(3)}%`
  const inRange = (iso: string) => dayNumber(iso) >= lo && dayNumber(iso) <= hi
  const ticks = range === "full" ? yearTicks(lo, hi) : weekTicks(lo, hi)
  const conflicts = when.version === "baseline" ? [] : timeline.conflicts

  return (
    <div className={cn("pop-in absolute right-[296px] bottom-14 left-3 rounded-lg px-3 pt-2 pb-2.5", chrome)} data-testid="scrubber-panel" role="group" aria-label="4D schedule timeline">
      <div className="flex items-center gap-2">
        <div className="flex rounded-md bg-white/8 p-0.5" role="group" aria-label="Schedule version">
          {VERSION_KEYS.map((key) => {
            const v = timeline.versions.find((x) => x.key === key)!
            return (
              <button
                key={key}
                type="button"
                aria-pressed={when.version === key}
                title={`${v.title} (${v.source}). ${v.basis}`}
                onClick={() => onVersion(key)}
                data-testid={`version-${key}`}
                className={cn(
                  "h-6 rounded px-2 text-[11.5px] text-white/70 transition-[background-color,color,transform] duration-150 hover:text-white active:scale-[0.97]",
                  when.version === key && "bg-white/90 text-[#18191c] hover:text-[#18191c]"
                )}
              >
                {v.label}
              </button>
            )
          })}
        </div>
        <button
          type="button"
          onClick={() => setPlaying((p) => !p)}
          aria-label={playing ? "Pause the schedule" : "Play the schedule"}
          aria-pressed={playing}
          data-testid="scrub-play"
          className="grid size-6 place-items-center rounded transition-[background-color,transform] hover:bg-white/10 active:scale-[0.94]"
        >
          {playing ? <Pause className="size-3.5" /> : <Play className="size-3.5" />}
        </button>
        <span ref={readout} className="min-w-[88px] font-mono text-[12px] text-white tabular-nums" data-testid="scrub-date" data-day={when.day} aria-live="off">
          {formatDay(when.day)}
        </span>
        <span className="grow" />
        <div className="flex rounded-md bg-white/8 p-0.5" role="group" aria-label="Timeline range">
          {(["full", "month"] as const).map((r) => (
            <button
              key={r}
              type="button"
              aria-pressed={range === r}
              onClick={() => switchRange(r)}
              data-testid={`range-${r}`}
              className={cn(
                "h-6 rounded px-2 text-[11.5px] whitespace-nowrap text-white/70 transition-[background-color,color,transform] duration-150 hover:text-white active:scale-[0.97]",
                range === r && "bg-white/15 text-white"
              )}
            >
              {r === "full" ? "Full" : "1-month look-ahead"}
            </button>
          ))}
        </div>
        <input
          type="date"
          aria-label="Go to date"
          min={timeline.range.from}
          max={timeline.range.to}
          defaultValue={when.day}
          key={when.day}
          onKeyDown={(e) => {
            if (e.key === "Enter") goTo(e.currentTarget.value)
          }}
          data-testid="scrub-input"
          className="h-6 w-[118px] rounded border border-white/15 bg-transparent px-1.5 font-mono text-[11.5px] text-white/90 [color-scheme:dark]"
        />
      </div>
      <div
        ref={track}
        role="slider"
        tabIndex={0}
        aria-label="Schedule date"
        aria-valuemin={lo}
        aria-valuemax={hi}
        aria-valuenow={dayNumber(when.day)}
        aria-valuetext={formatDay(when.day)}
        data-testid="scrubber"
        data-from={isoDay(lo)}
        data-to={isoDay(hi)}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerEnd}
        onPointerCancel={onPointerEnd}
        onKeyDown={onKeyDown}
        onKeyUp={onKeyUp}
        className="relative mt-2 h-7 cursor-pointer touch-none rounded outline-none select-none focus-visible:ring-1 focus-visible:ring-white/60"
      >
        {/* The rail, the look-ahead window and the data date. */}
        <div className="absolute inset-x-0 top-[9px] h-[3px] rounded-full bg-white/15" aria-hidden />
        {range === "full" && (
          <div
            className="absolute top-[6px] h-[9px] rounded-[2px] bg-white/22"
            style={{ left: pct(window_.from), width: `calc(${pct(window_.to)} - ${pct(window_.from)})` }}
            title={`${window_.name} look-ahead from the data date: ${window_.from} to ${window_.to}`}
            data-testid="scrub-lookahead"
            aria-hidden
          />
        )}
        {conflicts.filter((c) => inRange(c.from) || inRange(c.to)).map((c) => (
          <div
            key={c.id}
            className="absolute top-[16px] h-[3px] min-w-[3px] rounded-full bg-[#ffb02e]"
            style={{ left: pct(inRange(c.from) ? c.from : isoDay(lo)), width: `calc(${pct(inRange(c.to) ? c.to : isoDay(hi))} - ${pct(inRange(c.from) ? c.from : isoDay(lo))})` }}
            title={`${c.id} (derived): ${c.from} to ${c.to}`}
            aria-hidden
          />
        ))}
        {inRange(timeline.dataDate) && (
          <div className="absolute top-[2px] h-[17px] w-px bg-white" style={{ left: pct(timeline.dataDate) }} title={`Data date ${timeline.dataDate}`} data-testid="scrub-data-date" aria-hidden>
            <span className="absolute -top-[1px] left-[3px] text-[9.5px] leading-none whitespace-nowrap text-white/70">Data date</span>
          </div>
        )}
        {ticks.map((t) => (
          <span key={t.iso} className="absolute top-[19px] -translate-x-1/2 text-[9.5px] leading-none text-white/45 tabular-nums" style={{ left: pct(t.iso) }} aria-hidden>
            {t.label}
          </span>
        ))}
        {/* The thumb: a point at the track's start moved by transform, so a frame writes one property and nothing overflows. */}
        <div ref={thumb} className="pointer-events-none absolute top-0 left-0 size-0" aria-hidden>
          <span ref={knob} className="scrub-knob absolute top-[4px] -ml-[6px] block size-[13px] rounded-full bg-white shadow-[0_0_0_2px_rgb(24_25_28/0.9)]" data-testid="scrub-thumb" />
        </div>
      </div>
    </div>
  )
}

function yearTicks(lo: number, hi: number) {
  const out: { iso: string; label: string }[] = []
  for (let y = Number(isoDay(lo).slice(0, 4)) + 1; y <= Number(isoDay(hi).slice(0, 4)); y++) out.push({ iso: `${y}-01-01`, label: String(y) })
  return out
}
function weekTicks(lo: number, hi: number) {
  const out: { iso: string; label: string }[] = []
  for (let n = lo + 7; n < hi; n += 7) out.push({ iso: isoDay(n), label: formatDay(isoDay(n)).slice(0, 6) })
  return out
}

const STATE_WORD: Record<ActivityState, string> = { "not-started": "not started", "in-progress": "in progress", complete: "complete" }

/**
 * Below the 4D legend: the activities whose state at the date differs from a compared version,
 * and the conflicts active at the date, both derived, the temporary works named as the model
 * names them (demonstration assumptions). Clicking an activity selects it everywhere.
 */
export function ScheduleReview({
  timeline,
  statuses,
  when,
  compare,
  onCompare,
  onActivity,
}: {
  timeline: Timeline
  statuses: readonly OverlayStatus[]
  when: When
  compare: VersionKey | null
  onCompare: (v: VersionKey | null) => void
  onActivity: (id: string) => void
}) {
  const diff = compare && compare !== when.version ? differences(timeline, when, compare) : []
  const conflicts = activeConflicts(timeline, when)
  const label = (k: VersionKey) => timeline.versions.find((v) => v.key === k)!.label
  const paint = (id: string) => paintOf(statuses.find((s) => s.key === statusAt(timeline.activities[id]!, when)) ?? NO_STATUS)
  return (
    <div className="mt-1.5 flex min-h-0 flex-col border-t border-white/10 pt-1.5" data-testid="schedule-review">
      <label className="flex shrink-0 items-center justify-between gap-2 px-3 pb-1 text-[11px] text-white/60">
        Compare with
        <select
          value={compare ?? ""}
          onChange={(e) => onCompare((e.target.value || null) as VersionKey | null)}
          data-testid="compare-select"
          className="h-6 rounded border border-white/15 bg-[#202226] px-1 text-[11.5px] text-white/90"
        >
          <option value="">None</option>
          {VERSION_KEYS.map((k) => (
            <option key={k} value={k} disabled={k === when.version}>
              {label(k)}
            </option>
          ))}
        </select>
      </label>
      <div className="min-h-0 overflow-auto">
        {compare && compare !== when.version && (
          <section data-testid="diff-list" data-count={diff.length}>
            <p className="px-3 pb-0.5 text-[10.5px] text-white/50">
              {diff.length} {diff.length === 1 ? "activity differs" : "activities differ"} at this date, {label(when.version)} against {label(compare)}
            </p>
            <ul>
              {diff.map((d) => (
                <li key={d.id}>
                  <button
                    type="button"
                    onClick={() => onActivity(d.id)}
                    data-testid="diff-activity"
                    data-activity={d.id}
                    className="grid w-full grid-cols-[10px_1fr] items-baseline gap-x-2 px-3 py-[3px] text-left hover:bg-white/8"
                    title={timeline.activities[d.id]!.name}
                  >
                    <Swatch paint={paint(d.id)} />
                    <span className="min-w-0">
                      <span className="font-mono text-[11.5px] text-white">{d.id}</span>
                      <span className="ml-1.5 text-[10.5px] text-white/55">
                        {STATE_WORD[d.shown]} · {label(compare)} {STATE_WORD[d.other]}
                      </span>
                      <span className="block truncate text-[11px] text-white/70" data-testid="diff-activity-name">
                        {timeline.activities[d.id]!.name}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}
        <section className="mt-1" data-testid="conflicts" data-count={conflicts.length}>
          <p className="px-3 pb-0.5 text-[10.5px] text-white/50">
            {when.version === "baseline" ? "Conflicts are derived on the current schedule's dates" : `${conflicts.length ? conflicts.length : "No"} derived ${conflicts.length === 1 ? "conflict" : "conflicts"} at this date`}
          </p>
          {conflicts.map((c) => {
            const resolved = when.version !== "current" && c.resolvedBy === when.version
            return (
              <article key={c.id} className="mx-2 mb-1 rounded-md border border-white/10 px-2 py-1.5" data-testid="conflict" data-conflict={c.id} data-resolved={resolved}>
                <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px]">
                  <span className="size-1.5 shrink-0 rounded-full bg-[#ffb02e]" aria-hidden />
                  <span className="font-mono whitespace-nowrap text-white">{c.id}</span>
                  <span className="rounded border border-white/20 px-1 text-[9.5px] tracking-wide whitespace-nowrap text-white/60 uppercase">derived</span>
                  {resolved && <span className="rounded bg-white/85 px-1 text-[9.5px] tracking-wide whitespace-nowrap text-[#18191c] uppercase">resolved in {when.version}</span>}
                </div>
                <div className="mt-0.5 text-[10.5px] text-white/50 tabular-nums">
                  {formatDay(c.from).slice(0, 6)} to {formatDay(c.to)}
                  {c.vessel && ` · ${c.vessel}`}
                </div>
                <p className="mt-0.5 text-[11px] leading-snug text-white/75">{c.description}</p>
                <div className="mt-1 flex flex-wrap gap-1">
                  {c.activities.map((id) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => onActivity(id)}
                      title={timeline.activities[id]?.name}
                      data-testid="conflict-activity"
                      data-activity={id}
                      className="rounded bg-white/8 px-1 font-mono text-[10.5px] text-white/85 transition-transform hover:bg-white/15 active:scale-[0.97]"
                    >
                      {id}
                    </button>
                  ))}
                </div>
                {c.temporaryWorks.length > 0 && (
                  <ul className="mt-1 space-y-0.5 text-[10.5px] text-white/60">
                    {c.temporaryWorks.map((id) => {
                      const w = timeline.temporaryWorks[id]
                      return (
                        <li key={id} data-testid="temporary-work" data-work={id} title={w?.note}>
                          {w?.name ?? id} <span className="text-white/40">· demonstration assumption, not model data</span>
                        </li>
                      )
                    })}
                  </ul>
                )}
              </article>
            )
          })}
        </section>
      </div>
    </div>
  )
}
