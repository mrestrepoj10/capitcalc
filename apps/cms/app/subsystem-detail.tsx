"use client"

import type { CmsCertificate, CmsStatus, CmsSubsystem } from "@capitcalc/backend/types"
import { Badge, Notice, Property, Section, TabTable, ToolButton } from "@capitcalc/pims-ui"

import { StageMark } from "@/app/columns"
import { formatDate } from "@/lib/format"

const MILESTONES = [
  { key: "mc", label: "Mechanical completion (MC)", certificate: "Mechanical completion certificate" },
  { key: "rfc", label: "Ready for commissioning (RFC)", certificate: "Ready for commissioning certificate" },
  { key: "rfsu", label: "Ready for start-up (RFSU)", certificate: "Ready for start-up certificate" },
] as const

export function TagLink({ tag, onOpen }: { tag: string; onOpen: (tag: string) => void }) {
  return (
    <button type="button" className="text-[var(--pims-link)] hover:underline" onClick={() => onOpen(tag)}>
      {tag}
    </button>
  )
}

export function DocumentLink({ number, onOpen, testId }: { number: string; onOpen: (number: string) => void; testId?: string }) {
  return (
    <button type="button" data-testid={testId} className="text-[var(--pims-link)] hover:underline" title="Open in the Document Register" onClick={() => onOpen(number)}>
      {number}
    </button>
  )
}

/** A sub-system's stage, milestones with planned, forecast and actual dates, certificates and counts. */
export function SubsystemDetail({
  subsystem: s,
  statuses,
  certificates,
  onOpenRecords,
  onOpenTag,
  onOpenDocument,
}: {
  subsystem: CmsSubsystem
  statuses: CmsStatus[]
  certificates: CmsCertificate[]
  onOpenRecords: (view: "checksheets" | "punch") => void
  onOpenTag: (tag: string) => void
  onOpenDocument: (number: string) => void
}) {
  const status = statuses.find((x) => x.stage === s.stage)
  const issues: Array<[string, string[]]> = [
    ["Conflicting records", s.recordIssues.conflicting],
    ["Incomplete records", s.recordIssues.incomplete],
    ["No completion records", s.recordIssues.noRecords],
  ]
  return (
    <div className="min-h-0 flex-1 overflow-auto" data-testid="subsystem-detail" data-subsystem={s.subsystem}>
      <div className="flex h-11 items-center gap-3 border-b border-[var(--pims-border)] px-3">
        <h2 className="min-w-0 truncate text-[17px] font-semibold" data-testid="subsystem-title">
          {s.subsystem} {s.name}
        </h2>
        <span className="ml-auto flex shrink-0 gap-2 whitespace-nowrap">
          <ToolButton testId="open-subsystem-checksheets" onClick={() => onOpenRecords("checksheets")}>
            Check sheets
          </ToolButton>
          <ToolButton testId="open-subsystem-punch" onClick={() => onOpenRecords("punch")}>
            Punch items
          </ToolButton>
        </span>
      </div>
      {s.vendorHold && (
        <div className="p-2">
          <Notice tone="error" testId="vendor-hold">
            {s.vendorHold.reason}. Awaiting <DocumentLink number={s.vendorHold.awaitingDocument} onOpen={onOpenDocument} />.
          </Notice>
        </div>
      )}
      <Section title="Sub-system">
        <Property label="System">{s.system}</Property>
        <Property label="Stage">
          <span className="flex flex-col py-0.5">
            <StageMark stage={s.stage} colour={s.colour} />
            {status && (
              <span className="text-[12px] text-[var(--pims-muted)]">
                {status.meaning}. Source: {status.sourceRule}.
              </span>
            )}
          </span>
        </Property>
        <Property label="MC status">{s.mcStatus ?? "No MC records"}</Property>
        <Property label="Commissioning status">{s.commissioningStatus}</Property>
        <Property label="Tags">
          <span className="tabular">{s.tags}</span>
          {s.tagsWithoutModel.length > 0 && <span className="text-[var(--pims-muted)]"> ({s.tagsWithoutModel.length} without a model object)</span>}
        </Property>
      </Section>
      <Section title="Milestones" testId="milestones">
        <TabTable
          rows={[...MILESTONES]}
          rowKey={(m) => m.key}
          empty=""
          columns={[
            { header: "Milestone", width: "34%", cell: (m) => m.label },
            { header: "Planned", cell: (m) => <span className="tabular">{formatDate(s[m.key].planned)}</span> },
            {
              header: "Forecast",
              cell: (m) => (
                <span className={`tabular ${m.key === "rfc" && s.rfcSlipDays && !s.rfc.actual ? "font-semibold text-[var(--pims-danger)]" : ""}`} data-testid={`forecast-${m.key}`}>
                  {formatDate(s[m.key].forecast)}
                  {m.key === "rfc" && s.rfcSlipDays && !s.rfc.actual ? ` (${s.rfcSlipDays} days late)` : ""}
                </span>
              ),
            },
            { header: "Actual", cell: (m) => <span className="tabular">{formatDate(s[m.key].actual) || "Not achieved"}</span> },
            {
              header: "Certificate",
              width: "22%",
              cell: (m) => {
                const c = certificates.find((x) => x.type === m.certificate)
                if (!c) return <span className="text-[var(--pims-muted)]">None</span>
                return (
                  <span className="flex flex-col">
                    <span>
                      {c.number} <Badge tone={c.status === "Issued" ? "ok" : "muted"}>{c.status}</Badge>
                    </span>
                    {c.document && <DocumentLink number={c.document} onOpen={onOpenDocument} />}
                  </span>
                )
              },
            },
          ]}
        />
      </Section>
      <Section title="Completion records" testId="subsystem-counts">
        <Property label="A check sheets complete">
          <span className="tabular">
            {s.counts.itrAComplete} / {s.counts.itrATotal}
          </span>
        </Property>
        <Property label="B check sheets complete">
          <span className="tabular">
            {s.counts.itrBComplete} / {s.counts.itrBTotal}
          </span>
        </Property>
        <Property label="Blocked check sheets">
          <span className={`tabular ${s.counts.itrBlocked ? "font-semibold text-[var(--pims-danger)]" : ""}`}>{s.counts.itrBlocked}</span>
        </Property>
        <Property label="Open punch items A / B">
          <span className="tabular">
            {s.counts.punchAOpen} / {s.counts.punchBOpen}
          </span>
        </Property>
      </Section>
      {issues.some(([, tags]) => tags.length) && (
        <Section title="Record issues" testId="record-issues">
          {issues
            .filter(([, tags]) => tags.length)
            .map(([label, tags]) => (
              <Property key={label} label={label}>
                <span className="flex flex-wrap gap-x-3">
                  {tags.map((t) => (
                    <TagLink key={t} tag={t} onOpen={onOpenTag} />
                  ))}
                </span>
              </Property>
            ))}
        </Section>
      )}
    </div>
  )
}
