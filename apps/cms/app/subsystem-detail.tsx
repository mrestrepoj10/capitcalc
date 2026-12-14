"use client"

import type { CmsCertificate, CmsStatus, CmsSubsystem } from "@capitcalc/backend/types"
import { Badge, Notice, Property, Section, TabTable, ToolButton } from "@capitcalc/pims-ui"

import { StageMark } from "@/app/columns"
import { formatDate } from "@/lib/format"

const MILESTONES = [
  { key: "mc", gate: "MC", label: "Mechanical completion", certificate: "Mechanical completion certificate" },
  { key: "rfc", gate: "RFC", label: "Ready for commissioning", certificate: "Ready for commissioning certificate" },
  { key: "rfsu", gate: "RFSU", label: "Ready for start-up", certificate: "Ready for start-up certificate" },
] as const

export function TagLink({ tag, onOpen }: { tag: string; onOpen: (tag: string) => void }) {
  return (
    <button type="button" className="text-[var(--pims-link)] hover:underline" onClick={() => onOpen(tag)}>
      {tag}
    </button>
  )
}

export function DocumentLink({ number, onOpen, testId, guide }: { number: string; onOpen: (number: string) => void; testId?: string; guide?: string }) {
  return (
    <button type="button" data-testid={testId} data-guide={guide} className="text-[var(--pims-link)] hover:underline" title="Open in the Document Register" onClick={() => onOpen(number)}>
      {number}
    </button>
  )
}

/** Where the sub-system stands against RFC, under its title so it is never below the fold (RFP 3.2 step 2). */
function RfcStanding({ s }: { s: CmsSubsystem }) {
  if (s.rfc.actual) return <span data-testid="subsystem-rfc">RFC achieved <span className="tabular">{formatDate(s.rfc.actual)}</span></span>
  if (!s.rfc.forecast) return null
  const late = s.rfcSlipDays ?? 0
  return (
    <span data-testid="subsystem-rfc" className={`tabular ${late ? "font-semibold text-[var(--pims-danger)]" : ""}`}>
      RFC forecast {formatDate(s.rfc.forecast)}
      {late ? `, ${late} days late` : ", on plan"}
      <span className="font-normal text-[var(--pims-muted)]"> · planned {formatDate(s.rfc.planned)}</span>
    </span>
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
      <div className="flex flex-col gap-2 border-b border-[var(--pims-border)] px-3 py-2">
        <h2 className="text-[17px] leading-snug font-semibold" data-testid="subsystem-title">
          {s.subsystem} {s.name}
        </h2>
        <RfcStanding s={s} />
        <span className="flex gap-2 whitespace-nowrap">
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
      <Section title="Milestones" testId="milestones">
        <TabTable
          rows={[...MILESTONES]}
          rowKey={(m) => m.key}
          empty=""
          columns={[
            {
              header: "Gate",
              width: "16%",
              cell: (m) => (
                <abbr title={m.label} className="no-underline">
                  {m.gate}
                </abbr>
              ),
            },
            { header: "Planned", width: "28%", cell: (m) => <span className="tabular">{formatDate(s[m.key].planned)}</span> },
            {
              header: "Forecast",
              width: "28%",
              cell: (m) => {
                const late = m.key === "rfc" && s.rfcSlipDays && !s.rfc.actual ? s.rfcSlipDays : 0
                return (
                  <span className={`flex flex-col tabular ${late ? "font-semibold text-[var(--pims-danger)]" : ""}`} data-testid={`forecast-${m.key}`}>
                    <span>{formatDate(s[m.key].forecast)}</span>
                    {late ? <span>{late} days late</span> : null}
                  </span>
                )
              },
            },
            { header: "Actual", cell: (m) => <span className="tabular">{formatDate(s[m.key].actual) || "Not achieved"}</span> },
          ]}
        />
      </Section>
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
      <Section title="Certificates" testId="certificates">
        {MILESTONES.map((m) => {
          const c = certificates.find((x) => x.type === m.certificate)
          return (
            <Property key={m.key} label={m.certificate}>
              {c ? (
                <span className="flex flex-wrap items-center gap-x-2">
                  {c.number} <Badge tone={c.status === "Issued" ? "ok" : "muted"}>{c.status}</Badge>
                  {c.document && <DocumentLink number={c.document} onOpen={onOpenDocument} />}
                </span>
              ) : (
                <span className="text-[var(--pims-muted)]">None</span>
              )}
            </Property>
          )
        })}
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
