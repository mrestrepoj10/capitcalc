import { dayNumber, monthName } from "@/lib/dates"

export type Zoom = "year" | "quarter" | "month" | "week"

export const ZOOMS: Array<{ value: Zoom; label: string; pxPerDay: number }> = [
  { value: "year", label: "Year", pxPerDay: 0.45 },
  { value: "quarter", label: "Quarter", pxPerDay: 1.5 },
  { value: "month", label: "Month", pxPerDay: 5 },
  { value: "week", label: "Week", pxPerDay: 16 },
]

export type Tick = { x: number; width: number; label: string }

/** The two tiers of P6's timescale for a zoom: a coarse one above, a finer one below. */
export function timescale(zoom: Zoom, from: number, to: number) {
  const px = ZOOMS.find((z) => z.value === zoom)!.pxPerDay
  const x = (day: number) => (day - from) * px
  const first = new Date(from * 86_400_000)
  const months: Array<{ day: number; year: number; month: number }> = []
  for (let y = first.getUTCFullYear(), m = first.getUTCMonth(); ; m++) {
    if (m === 12) {
      m = 0
      y++
    }
    const day = Date.UTC(y, m, 1) / 86_400_000
    if (day > to) break
    months.push({ day: Math.max(day, from), year: y, month: m })
  }
  const span = (starts: Array<{ day: number; label: string }>): Tick[] =>
    starts.map((s, i) => {
      const end = starts[i + 1]?.day ?? to
      return { x: x(s.day), width: (end - s.day) * px, label: s.label }
    })

  const years = span(months.filter((m, i) => i === 0 || m.month === 0).map((m) => ({ day: m.day, label: String(m.year) })))
  const monthTicks = (label: (m: (typeof months)[number]) => string) => span(months.map((m) => ({ day: m.day, label: label(m) })))
  const weeks = () => {
    const starts: Array<{ day: number; label: string }> = []
    // 1970-01-05 was a Monday: P6 weeks start on Monday here.
    for (let d = from + ((((4 - from) % 7) + 7) % 7); d <= to; d += 7) starts.push({ day: d, label: String(new Date(d * 86_400_000).getUTCDate()) })
    return span(starts)
  }

  switch (zoom) {
    case "year":
      return { px, top: years, bottom: span(months.filter((m) => m.month % 3 === 0).map((m) => ({ day: m.day, label: `Q${m.month / 3 + 1}` }))), lines: years }
    case "quarter":
      return { px, top: years, bottom: monthTicks((m) => monthName(m.month)), lines: years }
    case "month":
      return { px, top: monthTicks((m) => `${monthName(m.month)} ${m.year}`), bottom: weeks(), lines: monthTicks(() => "") }
    case "week":
      return { px, top: monthTicks((m) => `${monthName(m.month)} ${m.year}`), bottom: weeks(), lines: weeks() }
  }
}

/** The Gantt's time domain: the schedule's span with a little air either side. */
export function domain(starts: string[], finishes: string[]): { from: number; to: number } {
  const from = Math.min(...starts.map(dayNumber)) - 45
  const to = Math.max(...finishes.map(dayNumber)) + 120
  return { from, to }
}
