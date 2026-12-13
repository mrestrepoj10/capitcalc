const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const
const DAY_MS = 86_400_000

/** Days since 1970-01-01 for a `YYYY-MM-DD` day. Schedule days carry no time zone. */
export function dayNumber(iso: string): number {
  const [y, m, d] = iso.split("-").map(Number)
  return Date.UTC(y!, m! - 1, d!) / DAY_MS
}

export function dayMs(iso: string): number {
  return dayNumber(iso) * DAY_MS
}

export function isoOf(day: number): string {
  return new Date(day * DAY_MS).toISOString().slice(0, 10)
}

/** P6's date format: `16-Jan-27`. */
export function p6Date(iso: string | null | undefined): string {
  if (!iso) return ""
  const [y, m, d] = iso.split("-")
  return `${d}-${MONTHS[Number(m) - 1]}-${y!.slice(2)}`
}

export function monthName(month: number): string {
  return MONTHS[month]!
}

/** `13-Dec-26 14:05`, for the update log. */
export function p6Time(ms: number): string {
  const d = new Date(ms)
  const p = (n: number) => String(n).padStart(2, "0")
  return `${p(d.getDate())}-${MONTHS[d.getMonth()]}-${String(d.getFullYear()).slice(2)} ${p(d.getHours())}:${p(d.getMinutes())}`
}
