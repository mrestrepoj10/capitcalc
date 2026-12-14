// Small marks every view shares. Status is a glyph plus a word, in status tokens, never the context colour.
import type {
  Clearance,
  Escalation,
  MilestoneKey,
  RecordStatus,
  RiskStatus,
} from "@/lib/types"

type Tone = "bad" | "warn" | "ok" | "grey" | "info"
const TONE: Record<Tone, string> = {
  bad: "var(--bad)",
  warn: "var(--warn)",
  ok: "var(--ok)",
  grey: "var(--grey)",
  info: "var(--info)",
}

/** Each risk status: its tone, glyph shape and the short word a row shows. */
export const RISK: Record<
  RiskStatus,
  { tone: Tone; shape: "square" | "dot" | "ring" | "diamond"; word: string }
> = {
  "Late for required-on-site": { tone: "bad", shape: "square", word: "Late" },
  "On hold": { tone: "warn", shape: "diamond", word: "On hold" },
  "At risk": { tone: "warn", shape: "dot", word: "At risk" },
  Unknown: { tone: "grey", shape: "ring", word: "Unknown" },
  "Late against plan": { tone: "warn", shape: "ring", word: "Behind plan" },
  "On track": { tone: "grey", shape: "dot", word: "On track" },
  Delivered: { tone: "ok", shape: "dot", word: "Delivered" },
}

function Glyph({
  tone,
  shape,
  className = "",
}: {
  tone: Tone
  shape: "square" | "dot" | "ring" | "diamond"
  className?: string
}) {
  const c = TONE[tone]
  const form = {
    square: "rounded-[1px]",
    dot: "rounded-full",
    ring: "rounded-full border-[1.5px] !bg-transparent",
    diamond: "rotate-45 rounded-[1px] scale-[0.85]",
  }[shape]
  return (
    <i
      aria-hidden
      className={`inline-block size-2 shrink-0 ${form} ${className}`}
      style={{ background: c, borderColor: c }}
    />
  )
}

/** One word for the state; at risk is what it does to delivery, not another state. */
const CONSEQUENCE: Partial<Record<RiskStatus, string>> = {
  "On hold": "On hold, delivery at risk",
}

export function RiskMark({
  status,
  full = false,
  testId,
}: {
  status: RiskStatus
  full?: boolean
  testId?: string
}) {
  const r = RISK[status]
  return (
    <span
      className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap"
      data-testid={testId}
      data-status={status}
    >
      <Glyph tone={r.tone} shape={r.shape} />
      <span
        className={
          r.tone === "bad"
            ? "text-bad"
            : r.tone === "warn"
              ? "text-warn"
              : "text-muted-foreground"
        }
      >
        {full ? (CONSEQUENCE[status] ?? status) : r.word}
      </span>
    </span>
  )
}

const CLEARANCE: Record<
  Clearance,
  { tone: Tone; shape: "square" | "dot" | "ring" }
> = {
  Confirmed: { tone: "ok", shape: "dot" },
  Outstanding: { tone: "warn", shape: "square" },
  Unknown: { tone: "grey", shape: "ring" },
}

export function ClearanceMark({
  status,
  testId,
}: {
  status: Clearance
  testId?: string
}) {
  const c = CLEARANCE[status]
  return (
    <span
      className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap"
      data-testid={testId}
      data-clearance={status}
    >
      <Glyph tone={c.tone} shape={c.shape} />
      <span
        className={
          status === "Outstanding" ? "text-warn" : "text-muted-foreground"
        }
      >
        {status}
      </span>
    </span>
  )
}

export function RecordMark({ status }: { status: RecordStatus }) {
  if (status === "Consistent") return null
  return (
    <span
      className="inline-flex h-[18px] shrink-0 items-center rounded-[4px] border border-dashed border-bad-edge bg-bad-tint px-1.5 text-[10.5px] font-medium text-bad"
      data-testid="record-mark"
    >
      {status}
    </span>
  )
}

/** A milestone cell: confirmed filled, pending hollow, held amber, missing a red dashed box. */
export const MILESTONE_STYLE: Record<
  "confirmed" | "pending" | "missing" | "held",
  { cls: string; word: string }
> = {
  confirmed: { cls: "border-ok bg-ok", word: "Confirmed" },
  pending: { cls: "border-border-strong bg-background", word: "Pending" },
  held: { cls: "border-warn bg-warn", word: "On hold" },
  missing: { cls: "border-dashed border-bad bg-bad-tint", word: "Missing" },
}

/** The eight milestones as a track, each square named on hover, with how many are confirmed. */
export function MilestoneStrip({
  milestones,
  labels,
}: {
  milestones: Record<MilestoneKey, keyof typeof MILESTONE_STYLE>
  labels: Record<string, string>
}) {
  const entries = Object.entries(milestones) as Array<
    [MilestoneKey, keyof typeof MILESTONE_STYLE]
  >
  const done = entries.filter(([, s]) => s === "confirmed").length
  return (
    <span className="flex shrink-0 items-center gap-2">
      <span
        className="flex items-center gap-[3px]"
        aria-label="Supply-chain milestones"
        data-testid="milestone-strip"
      >
        {entries.map(([k, s]) => (
          <i
            key={k}
            title={`${labels[k] ?? k}: ${MILESTONE_STYLE[s].word}`}
            data-milestone={k}
            data-status={s}
            className={`block h-2.5 w-3 rounded-[2px] border ${MILESTONE_STYLE[s].cls}`}
          />
        ))}
      </span>
      <span
        className="num text-[11px] text-muted-foreground"
        data-testid="milestone-count"
      >
        {done} of {entries.length}
      </span>
    </span>
  )
}

/** The shared-context mark: a yellow fill held by an ink hairline, ink text. */
export function CtxPill({ text }: { text: string }) {
  return (
    <span
      key={text}
      className="ctx-in inline-flex h-5 items-center rounded-[4px] border border-ctx-edge bg-ctx px-1.5 font-mono font-medium text-ctx-foreground"
      data-testid="context-tag"
    >
      {text}
    </span>
  )
}

const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
]
/** "2027-01-11" as "11 Jan 2027", without a time zone shift. */
export function formatDate(iso: string | null | undefined): string {
  if (!iso) return "none"
  const [y, m, d] = iso.split("-")
  return `${Number(d)} ${MONTHS[Number(m) - 1]} ${y}`
}

export function formatTime(ms: number): string {
  return new Date(ms).toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  })
}

/** Days against the required-on-site date: "+8 d" late, "−677 d" early. */
export function formatDays(n: number | null): string {
  if (n === null) return ""
  return n > 0 ? `+${n} d` : `${n === 0 ? "" : "−"}${Math.abs(n)} d`
}

export function EscalationMark({ escalation }: { escalation: Escalation }) {
  const agreed = escalation.status === "agreed"
  return (
    <span
      className={`inline-flex h-[18px] shrink-0 items-center rounded-[4px] border px-1.5 text-[10.5px] font-medium ${agreed ? "border-ok-edge bg-ok-tint text-ok" : "border-dashed border-info-edge bg-info-tint text-info"}`}
      data-testid="escalation-mark"
    >
      {agreed ? "Mitigation agreed" : "Escalated"}
    </span>
  )
}
