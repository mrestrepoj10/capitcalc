import type { CmsSubsystem } from "@capitcalc/backend/types"

import { StageMark } from "@/app/columns"
import { formatDate } from "@/lib/format"
import type { Tally } from "@/lib/scope"

/** Days a sub-system's RFC forecast runs past its plan, or 0 when it is on plan or achieved. */
export const rfcLate = (s: CmsSubsystem) => (s.rfc.actual ? 0 : (s.rfcSlipDays ?? 0))

/** The counts the overview holds for a set of sub-systems. Pending approvals live in the records, not here. */
export function tallyOf(subsystems: CmsSubsystem[]): Omit<Tally, "pending"> {
  const sum = (f: (s: CmsSubsystem) => number) => subsystems.reduce((n, s) => n + f(s), 0)
  return {
    aTotal: sum((s) => s.counts.itrATotal),
    aComplete: sum((s) => s.counts.itrAComplete),
    bTotal: sum((s) => s.counts.itrBTotal),
    bComplete: sum((s) => s.counts.itrBComplete),
    blocked: sum((s) => s.counts.itrBlocked),
    punchAOpen: sum((s) => s.counts.punchAOpen),
    punchBOpen: sum((s) => s.counts.punchBOpen),
  }
}

function Rfc({ s }: { s: CmsSubsystem }) {
  if (s.rfc.actual) return <span data-testid="summary-rfc">RFC achieved <b className="tabular">{formatDate(s.rfc.actual)}</b></span>
  if (!s.rfc.forecast) return null
  const late = rfcLate(s)
  return (
    <span data-testid="summary-rfc" className={late ? "font-semibold text-[var(--pims-danger)]" : ""}>
      RFC forecast <b className="tabular">{formatDate(s.rfc.forecast)}</b>
      {late ? `, ${late} days late` : ", on plan"}
    </span>
  )
}

/**
 * The strip above the records whenever the CMS shows one tag, one sub-system or one system: stage,
 * RFC standing and the completion counts, so the milestone a record holds up is never below the fold.
 */
export function ScopeSummary({
  testId,
  tag,
  system,
  subsystems,
  counts,
}: {
  testId: string
  tag?: string
  /** Set when the scope is a whole system. */
  system?: string
  subsystems: CmsSubsystem[]
  counts: Omit<Tally, "pending"> & { pending?: number }
}) {
  const behind = subsystems.filter(rfcLate).sort((a, b) => rfcLate(b) - rfcLate(a))
  const one = !system && subsystems.length === 1 ? subsystems[0] : null
  return (
    <div
      className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-1 border-y border-[var(--pims-border)] bg-[#fafbfc] px-3 py-1.5 text-[12.5px] tabular"
      data-testid={testId}
      data-tag={tag}
      data-system={system}
    >
      {one && (
        <>
          <span>
            <StageMark stage={`${one.subsystem} ${one.stage}`} colour={one.colour} />
          </span>
          <Rfc s={one} />
        </>
      )}
      {system && (
        <>
          <span>
            {system} <span className="text-[var(--pims-muted)]">· {subsystems.length} sub-systems</span>
          </span>
          <span data-testid="summary-behind" data-guide="rfc-behind" className={behind.length ? "font-semibold text-[var(--pims-danger)]" : ""}>
            Behind for RFC{" "}
            {behind.length ? behind.map((s) => `${s.subsystem} (${rfcLate(s)} days late)`).join(", ") : <b>none</b>}
          </span>
        </>
      )}
      <span>
        A check sheets <b data-testid="summary-a">{counts.aComplete} / {counts.aTotal}</b>
      </span>
      <span>
        B check sheets <b data-testid="summary-b">{counts.bComplete} / {counts.bTotal}</b>
      </span>
      <span className={counts.blocked ? "text-[var(--pims-danger)]" : ""}>
        Blocked <b data-testid="summary-blocked">{counts.blocked}</b>
      </span>
      {counts.pending !== undefined && (
        <span>
          Pending approval <b data-testid="summary-pending">{counts.pending}</b>
        </span>
      )}
      <span>
        Open punch A / B{" "}
        <b data-testid="summary-punch">
          {counts.punchAOpen} / {counts.punchBOpen}
        </b>
      </span>
    </div>
  )
}
