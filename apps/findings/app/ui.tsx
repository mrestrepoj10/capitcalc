// Small marks every view shares: the finding-class glyph and chip, the provenance badge.
import { KINDS } from "@/lib/kinds"
import type { Finding, Group, Provenance, Review, SourceSystem, Value } from "@/lib/types"

export const GROUP_LABEL: Record<Group, string> = {
  confirmed: "Confirmed",
  gap: "Gap",
  uncertain: "Uncertain",
  not_assessable: "Not assessable",
  cleared: "Cleared",
}

/** The colour each finding class wears in charts and glyphs (status tokens, never the context colour). */
export const GROUP_COLOR: Record<Group, string> = {
  confirmed: "var(--bad)",
  gap: "var(--warn)",
  uncertain: "var(--info)",
  not_assessable: "var(--grey)",
  cleared: "var(--ok)",
}

export const SYSTEM_LABEL: Record<SourceSystem, string> = { register: "Register", datasheet: "Datasheet", pid: "P&ID" }
export const SYSTEM_PRODUCT: Record<SourceSystem, string> = { register: "iPIMS Asset Register", datasheet: "Equipment datasheet (iPIMS DMS)", pid: "SmartPlant P&ID" }

/** Red square confirmed, amber dot gap, hollow ring uncertain, grey square not assessable, green dot cleared (design/principles.md). */
export function GroupGlyph({ group, className = "" }: { group: Group; className?: string }) {
  const shape = {
    confirmed: "rounded-[1px]",
    gap: "rounded-full",
    uncertain: "rounded-full border-[1.5px] !bg-transparent",
    not_assessable: "rounded-[1px]",
    cleared: "rounded-full",
  }[group]
  return <i aria-hidden className={`inline-block size-2 shrink-0 ${shape} ${className}`} style={{ background: GROUP_COLOR[group], borderColor: GROUP_COLOR[group] }} />
}

/** A finding's class as a chip: the glyph and the word, as the filter chips show it. */
export function GroupChip({ group }: { group: Group }) {
  return (
    <span className="inline-flex h-5 items-center gap-1.5 rounded-full border border-border-strong bg-background px-2 font-medium" data-testid="group-chip" data-group={group}>
      <GroupGlyph group={group} />
      {GROUP_LABEL[group]}
    </span>
  )
}

/** PROVIDED solid; INFERRED with its confidence, dashed amber. Dashed means "not from the source as given". */
export function ProvenanceBadge({ provenance, testId }: { provenance: Provenance; testId?: string }) {
  const inferred = provenance.kind === "inferred"
  const title = [provenance.source, provenance.method, inferred ? `confidence ${provenance.confidence}` : null].filter(Boolean).join(" · ")
  return (
    <span
      title={title}
      data-testid={testId}
      data-provenance={provenance.kind}
      className={`inline-flex h-[18px] shrink-0 items-center gap-1 rounded-[4px] border px-1.5 text-[10px] font-medium tracking-[0.04em] ${inferred ? "border-dashed border-warn-edge bg-warn-tint text-warn" : "border-border-strong bg-muted text-muted-foreground"}`}
    >
      {inferred ? "INFERRED" : "PROVIDED"}
      {inferred && <span className="num">{provenance.confidence.toFixed(2)}</span>}
    </span>
  )
}

/** A unit as an engineer writes it: the class library's `degC` is °C. */
export function formatUnit(unit: string): string {
  return unit === "degC" ? "°C" : unit
}

export function formatValue(v: Value, unit: string | null = null): string {
  if (v === null) return "blank"
  if (typeof v === "number") return `${v.toLocaleString("en-US", { maximumFractionDigits: 3 })}${unit ? ` ${formatUnit(unit)}` : ""}`
  return v
}

export function formatTime(ms: number): string {
  return new Date(ms).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false })
}

/** When a run started, in epoch ms: the nightly run's nominal time is UTC, an on-demand run's ISO time carries its zone. */
export function runTimeMs(iso: string): number {
  return Date.parse(iso.endsWith("Z") ? iso : `${iso}Z`)
}

/** "2026-12-13T02:00:00" (the nightly run's nominal time) as "13 Dec 02:00", without a time zone shift; an on-demand run's ISO time in local time. */
export function formatRunTime(iso: string): string {
  if (iso.endsWith("Z")) return formatTime(Date.parse(iso))
  const [date, time] = iso.split("T")
  const [, m, d] = (date ?? "").split("-")
  const month = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][Number(m) - 1]
  return `${Number(d)} ${month} ${(time ?? "").slice(0, 5)}`
}

export function kindTitle(f: Finding): string {
  return KINDS[f.kind].title
}

/** A finding's review state: proposed (dashed, awaiting a decision), validated, or rejected. */
export function ReviewMark({ review }: { review: Review }) {
  const style = { proposed: "border-dashed border-info-edge bg-info-tint text-info", approved: "border-ok-edge bg-ok-tint text-ok", rejected: "border-border-strong bg-muted text-muted-foreground" }[review.status]
  const word = { proposed: "Proposed", approved: "Validated", rejected: "Rejected" }[review.status]
  return (
    <span className={`inline-flex h-[18px] items-center rounded-[4px] border px-1.5 text-[10.5px] font-medium ${style}`} data-testid="review-mark">
      {word}
    </span>
  )
}
