"use client"

import type { CmsChecksheetDetail } from "@capitcalc/backend/types"
import { Badge, DetailTabs, Notice, Property, Section, TabTable } from "@capitcalc/pims-ui"
import { useState } from "react"

import { ChecksheetStatus } from "@/app/columns"
import { DocumentLink, TagLink } from "@/app/subsystem-detail"
import { postJson } from "@/lib/fetch"
import { formatDate, formatTime } from "@/lib/format"

type Outcome = { status: number; message: string } | null

/** One ITR: its record, the native completion workflow, and its journal. */
export function ChecksheetDetail({
  detail,
  canSubmit,
  onChanged,
  onOpenTag,
  onOpenDocument,
  onRaisePunch,
}: {
  detail: CmsChecksheetDetail
  canSubmit: boolean
  onChanged: () => Promise<void>
  onOpenTag: (tag: string) => void
  onOpenDocument: (number: string) => void
  onRaisePunch: (tag: string) => void
}) {
  const { checksheet: c, subsystem: s, log, pending } = detail
  const [tab, setTab] = useState("details")
  const [result, setResult] = useState<"Pass" | "N/A">("Pass")
  const [comment, setComment] = useState("")
  const [outcome, setOutcome] = useState<Outcome>(null)
  const [busy, setBusy] = useState(false)

  async function submit() {
    setBusy(true)
    const res = await postJson<{ status: string }>(`/api/checksheets/${encodeURIComponent(c.itrId)}/complete`, { result, comment })
    setBusy(false)
    setOutcome(
      res.ok
        ? { status: res.status, message: `${c.itrId} submitted as ${result}. It completes when an approver accepts it.` }
        : { status: res.status, message: res.status === 403 ? `Refused by the CMS: ${res.error}. Nothing was submitted.` : `Not submitted: ${res.error}.` }
    )
    if (res.ok) setComment("")
    await onChanged()
  }

  const milestone = c.type === "A" ? { label: "MC", dates: s.mc } : { label: "RFC", dates: s.rfc }

  const details = (
    <div>
      {outcome && (
        <div className="p-2">
          <Notice tone={outcome.status === 200 ? "ok" : "error"} testId="complete-result" guide="answer">
            <span data-status={outcome.status}>{outcome.message}</span>
          </Notice>
        </div>
      )}
      {c.status === "Blocked" && (
        <div className="p-2">
          <Notice tone="error" testId="blocked-reason">
            {c.blockedReason}
            {c.awaitingDocument && (
              <>
                . Awaiting <DocumentLink number={c.awaitingDocument} onOpen={onOpenDocument} testId="awaiting-document" guide="blocked" />.
              </>
            )}
          </Notice>
        </div>
      )}
      <Section title={`Milestone it counts toward: ${milestone.label}`} testId="milestone-impact">
        <Property label="Planned">
          <span className="tabular">{formatDate(milestone.dates.planned)}</span>
        </Property>
        <Property label="Forecast">
          <span className={`tabular ${c.type === "B" && s.rfcSlipDays && !s.rfc.actual ? "font-semibold text-[var(--pims-danger)]" : ""}`} data-testid="checksheet-rfc">
            {formatDate(milestone.dates.forecast)}
            {c.type === "B" && s.rfcSlipDays && !s.rfc.actual ? ` (${s.rfcSlipDays} days late)` : ""}
          </span>
        </Property>
        <Property label="Actual">
          <span className="tabular">{formatDate(milestone.dates.actual) || "Not achieved"}</span>
        </Property>
      </Section>
      <Section title="Completion" testId="completion">
        {pending ? (
          <div className="px-3 py-2">
            <Badge tone="pending" testId="pending-completion">
              Pending approval: {pending.result} by {pending.submittedBy}, {formatTime(pending.submittedAt)}
            </Badge>
          </div>
        ) : c.status === "Open" ? (
          <form
            className="flex flex-wrap items-center gap-3 px-3 py-2"
            onSubmit={(e) => {
              e.preventDefault()
              void submit()
            }}
          >
            <fieldset className="flex items-center gap-3">
              <legend className="sr-only">Result</legend>
              {(["Pass", "N/A"] as const).map((r) => (
                <label key={r} className="flex items-center gap-1.5">
                  <input type="radio" name="result" value={r} checked={result === r} onChange={() => setResult(r)} className="accent-[var(--pims-accent)]" data-testid={`result-${r}`} />
                  {r}
                </label>
              ))}
            </fieldset>
            <input
              aria-label="Comment"
              placeholder="Comment"
              value={comment}
              maxLength={500}
              onChange={(e) => setComment(e.target.value)}
              className="h-7 min-w-0 flex-1 rounded-[2px] border border-[var(--pims-border)] px-2 text-[13px] outline-none focus:border-[var(--pims-accent)]"
              data-testid="complete-comment"
            />
            <button type="submit" disabled={busy} className="h-7 rounded-[3px] bg-[var(--pims-accent)] px-2.5 text-white disabled:opacity-60" data-testid="submit-completion" data-guide="complete">
              Submit for approval
            </button>
            <button type="button" onClick={() => onRaisePunch(c.tag)} className="h-7 rounded-[3px] border border-[var(--pims-accent)] px-2.5 text-[var(--pims-accent)] hover:bg-[var(--pims-hover)]">
              Failed: raise punch item
            </button>
            {!canSubmit && <span className="w-full text-[12px] text-[var(--pims-muted)]">Your role has read-only access in the CMS; the server refuses a submission.</span>}
          </form>
        ) : (
          <p className="px-3 py-2 text-[var(--pims-muted)]">{c.status === "Blocked" ? "Blocked check sheets cannot be completed until the hold is cleared." : "Complete."}</p>
        )}
      </Section>
      <Section title="Check sheet">
        <Property label="ITR No">{c.itrId}</Property>
        <Property label="Title">{c.title}</Property>
        <Property label="Type">{c.type === "A" ? "A, construction (mechanical completion)" : "B, pre-commissioning"}</Property>
        <Property label="Form">{c.form}</Property>
        <Property label="Discipline">{c.discipline}</Property>
        <Property label="Tag No">
          <TagLink tag={c.tag} onOpen={onOpenTag} />
        </Property>
        <Property label="Sub-system">
          {s.subsystem} {s.name}
        </Property>
        <Property label="Status" testId="checksheet-status">
          <ChecksheetStatus row={{ ...c, pending }} />
        </Property>
        <Property label="Planned">
          <span className="tabular">{formatDate(c.planned)}</span>
        </Property>
        <Property label="Completed">
          <span className="tabular">{formatDate(c.completed)}</span>
        </Property>
        <Property label="Result">{c.result ?? (c.completed ? "Not recorded in the CMS" : "")}</Property>
        <Property label="Completed by">{c.completedBy ?? ""}</Property>
      </Section>
    </div>
  )

  const journal = (
    <TabTable
      testId="journal"
      rows={log}
      rowKey={(e) => e._id}
      empty="No CMS entries for this check sheet yet."
      columns={[
        { header: "When", width: "22%", cell: (e) => <span className="tabular">{formatTime(e.at)}</span> },
        { header: "By", width: "20%", cell: (e) => e.actor },
        { header: "Action", width: "22%", cell: (e) => e.action },
        { header: "Detail", cell: (e) => e.detail ?? "" },
      ]}
    />
  )

  return (
    <div className="flex min-h-0 flex-1 flex-col" data-testid="checksheet-detail" data-itr={c.itrId}>
      <div className="flex shrink-0 flex-col border-b border-[var(--pims-border)] px-3 py-1.5">
        <h2 className="text-[17px] font-semibold" data-testid="detail-title">
          {c.itrId}
        </h2>
        <span className="text-[var(--pims-muted)]" data-testid="detail-subtitle">
          {c.title}
        </span>
      </div>
      <DetailTabs
        label="Check sheet"
        value={tab}
        onValueChange={setTab}
        tabs={[
          { value: "details", label: "Details", content: details },
          { value: "journal", label: `Journal (${log.length})`, content: journal },
        ]}
      />
    </div>
  )
}
