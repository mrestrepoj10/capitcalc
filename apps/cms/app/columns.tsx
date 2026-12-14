import type { CmsChecksheetRow, CmsPunchRow, CmsSubsystem } from "@capitcalc/backend/types"
import { Badge, type Column } from "@capitcalc/pims-ui"

import { formatDate } from "@/lib/format"

/** The stage's colour as a swatch beside its name, the colour the 3D model paints it. */
export function StageMark({ stage, colour }: { stage: string; colour: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className="size-2.5 shrink-0 rounded-[2px] ring-1 ring-black/15" style={{ background: colour }} data-colour={colour} aria-hidden />
      {stage}
    </span>
  )
}

export function ChecksheetStatus({ row, testId }: { row: Pick<CmsChecksheetRow, "status" | "itrId"> & { pending: unknown }; testId?: string }) {
  if (row.pending) return <Badge tone="pending" testId={testId}>Pending approval</Badge>
  if (row.status === "Complete") return <Badge tone="ok">Complete</Badge>
  if (row.status === "Blocked") return <Badge tone="danger">Blocked</Badge>
  return <Badge tone="muted">Open</Badge>
}

const ratio = (done: number, total: number) => (total ? `${done} / ${total}` : "–")

/** RFC forecast with its slip beside it, so the sub-system behind for RFC reads from the grid (RFP 3.2 step 2). */
function RfcForecast({ s }: { s: CmsSubsystem }) {
  if (s.rfc.actual)
    return (
      <span className="tabular text-[var(--pims-muted)]" title="Actual" data-testid="rfc-forecast" data-late="false">
        {formatDate(s.rfc.actual)} A
      </span>
    )
  const late = s.rfcSlipDays ?? 0
  return (
    <span className="tabular" data-testid="rfc-forecast" data-late={late > 0}>
      {formatDate(s.rfc.forecast)}
      {late > 0 && <b className="ml-1.5 font-semibold text-[var(--pims-danger)]" title={`${late} days late`}>+{late} d</b>}
    </span>
  )
}

export const SUBSYSTEM_COLUMNS: Column<CmsSubsystem>[] = [
  { key: "subsystem", header: "Sub-system", width: 94, text: (s) => s.subsystem, link: true },
  { key: "name", header: "Name", width: 156, text: (s) => s.name },
  { key: "stage", header: "Stage", width: 148, text: (s) => s.stage, render: (s) => <StageMark stage={s.stage} colour={s.colour} /> },
  { key: "rfcForecast", header: "RFC forecast", width: 124, text: (s) => formatDate(s.rfc.actual ?? s.rfc.forecast), render: (s) => <RfcForecast s={s} /> },
  { key: "a", header: "A ITRs", width: 76, text: (s) => ratio(s.counts.itrAComplete, s.counts.itrATotal), render: (s) => <span className="tabular">{ratio(s.counts.itrAComplete, s.counts.itrATotal)}</span> },
  { key: "b", header: "B ITRs", width: 76, text: (s) => ratio(s.counts.itrBComplete, s.counts.itrBTotal), render: (s) => <span className="tabular">{ratio(s.counts.itrBComplete, s.counts.itrBTotal)}</span> },
  {
    key: "blocked",
    header: "Blocked",
    width: 70,
    text: (s) => String(s.counts.itrBlocked),
    render: (s) => <span className={`tabular ${s.counts.itrBlocked ? "font-semibold text-[var(--pims-danger)]" : "text-[var(--pims-muted)]"}`}>{s.counts.itrBlocked}</span>,
  },
  { key: "punch", header: "Punch A / B", width: 90, text: (s) => `${s.counts.punchAOpen} / ${s.counts.punchBOpen}`, render: (s) => <span className="tabular">{s.counts.punchAOpen} / {s.counts.punchBOpen}</span> },
  { key: "rfcPlanned", header: "RFC planned", width: 92, text: (s) => formatDate(s.rfc.planned), render: (s) => <span className="tabular">{formatDate(s.rfc.planned)}</span> },
  { key: "system", header: "System", width: 170, text: (s) => s.system },
]

export const CHECKSHEET_COLUMNS: Column<CmsChecksheetRow>[] = [
  { key: "itrId", header: "ITR No", width: 172, text: (c) => c.itrId, link: true },
  { key: "status", header: "Status", width: 128, text: (c) => (c.pending ? "Pending approval" : c.status), render: (c) => <ChecksheetStatus row={c} testId={`grid-pending-${c.itrId}`} /> },
  { key: "title", header: "Title", width: 250, text: (c) => c.title },
  { key: "type", header: "Type", width: 46, text: (c) => c.type },
  { key: "planned", header: "Planned", width: 86, text: (c) => formatDate(c.planned), render: (c) => <span className="tabular">{formatDate(c.planned)}</span> },
  { key: "completed", header: "Completed", width: 86, text: (c) => formatDate(c.completed), render: (c) => <span className="tabular">{formatDate(c.completed)}</span> },
  { key: "tag", header: "Tag No", width: 124, text: (c) => c.tag },
  { key: "form", header: "Form", width: 56, text: (c) => c.form },
  { key: "discipline", header: "Discipline", width: 100, text: (c) => c.discipline },
]

export const PUNCH_COLUMNS: Column<CmsPunchRow>[] = [
  { key: "punchId", header: "Punch No", width: 186, text: (p) => p.punchId, link: true },
  {
    key: "status",
    header: "Status",
    width: 72,
    text: (p) => p.status,
    render: (p) => <Badge tone={p.status === "Open" ? (p.category === "A" ? "danger" : "pending") : "muted"}>{p.status}</Badge>,
  },
  { key: "category", header: "Cat.", width: 44, text: (p) => p.category },
  { key: "description", header: "Description", width: 240, text: (p) => p.description },
  { key: "raised", header: "Raised", width: 86, text: (p) => formatDate(p.raised), render: (p) => <span className="tabular">{formatDate(p.raised)}</span> },
  { key: "cleared", header: "Cleared", width: 86, text: (p) => formatDate(p.cleared), render: (p) => <span className="tabular">{formatDate(p.cleared)}</span> },
  { key: "tag", header: "Tag No", width: 128, text: (p) => p.tag },
  { key: "blocks", header: "Blocks", width: 200, text: (p) => p.blocks },
]
