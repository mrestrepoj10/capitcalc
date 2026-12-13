export type Value = number | string | null

export function formatValue(value: Value, unit: string | null): string {
  if (value === null || value === "") return ""
  return unit && typeof value === "number" ? `${value} ${unit}` : String(value)
}

/** Pims shows dates as dd.mm.yyyy hh:mm. */
export function formatTime(ms: number): string {
  const d = new Date(ms)
  const p = (n: number) => String(n).padStart(2, "0")
  return `${p(d.getDate())}.${p(d.getMonth() + 1)}.${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}`
}

export function formatDate(iso: string | null): string {
  if (!iso) return ""
  const [y, m, d] = iso.split("-")
  return `${d}.${m}.${y}`
}
