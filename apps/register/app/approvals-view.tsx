"use client"

import type { RegisterApprovals, RegisterChange } from "@capitcalc/backend/types"
import { Badge, Notice, TabTable, ToolButton } from "@capitcalc/pims-ui"
import { useState } from "react"

import { postJson } from "@/lib/fetch"
import { formatTime, formatValue } from "@/lib/format"

/** The approval queue. Everyone who can read sees it; only the approver's session may decide. */
export function ApprovalsView({
  approvals,
  canApprove,
  onBack,
  onOpenTag,
  onDecided,
}: {
  approvals: RegisterApprovals | null
  canApprove: boolean
  onBack: () => void
  onOpenTag: (tag: string) => void
  onDecided: () => Promise<void>
}) {
  const [result, setResult] = useState<{ status: number; message: string } | null>(null)

  async function decide(change: RegisterChange, decision: "approve" | "reject") {
    const res = await postJson<{ status: string }>(`/api/approvals/${change._id}`, { decision })
    setResult(
      res.ok
        ? {
            status: res.status,
            message: `${change.tag} ${change.label}: ${formatValue(change.newValue, change.unit)} ${res.body.status}.`,
          }
        : { status: res.status, message: res.status === 403 ? `Refused by the Asset Register: ${res.error}.` : `Not decided: ${res.error}.` }
    )
    await onDecided()
  }

  const tagCell = (c: RegisterChange) => (
    <button type="button" className="text-[var(--pims-link)] hover:underline" onClick={() => onOpenTag(c.tag)}>
      {c.tag}
    </button>
  )

  return (
    <section className="flex min-h-0 flex-1 flex-col overflow-auto" aria-label="Approvals" data-testid="approvals-view">
      <div className="flex h-12 shrink-0 items-center gap-3 px-3">
        <h1 className="text-[22px] font-normal tracking-tight">Approvals</h1>
        <ToolButton onClick={onBack} testId="back-to-register">
          Object Register
        </ToolButton>
        {!canApprove && <span className="text-[var(--pims-muted)]">You can view the queue. Approving needs the approver role.</span>}
      </div>
      {result && (
        <div className="px-3 pb-2">
          <Notice tone={result.status === 200 ? "ok" : "error"} testId="decision-result" guide="answer">
            <span data-status={result.status}>{result.message}</span>
          </Notice>
        </div>
      )}
      <h2 className="bg-[var(--pims-band)] px-3 py-1.5 text-[14px] font-semibold">Waiting for approval</h2>
      <TabTable
        testId="pending-approvals"
        rows={approvals?.pending ?? []}
        rowKey={(c) => c._id}
        empty={approvals ? "No change is waiting for approval." : "Loading…"}
        columns={[
          { header: "Tag No", width: "14%", cell: tagCell },
          { header: "Attribute", cell: (c) => c.label },
          { header: "Current value", width: "12%", cell: (c) => <span className="tabular">{formatValue(c.oldValue, c.unit) || "(blank)"}</span> },
          { header: "Proposed value", width: "12%", cell: (c) => <span className="tabular font-semibold">{formatValue(c.newValue, c.unit)}</span> },
          { header: "Submitted", width: "22%", cell: (c) => `${c.submittedBy}, ${formatTime(c.submittedAt)}` },
          {
            header: "Decision",
            width: "18%",
            cell: (c) => (
              <span className="flex gap-2">
                <button type="button" data-testid={`approve-${c.tag}-${c.attribute}`} data-guide="approve" onClick={() => decide(c, "approve")} className="h-7 rounded-[3px] bg-[var(--pims-ok)] px-2.5 text-white">
                  Approve
                </button>
                <button type="button" data-testid={`reject-${c.tag}-${c.attribute}`} onClick={() => decide(c, "reject")} className="h-7 rounded-[3px] bg-[#9aa3ad] px-2.5 text-white">
                  Reject
                </button>
              </span>
            ),
          },
        ]}
      />
      <h2 className="mt-4 bg-[var(--pims-band)] px-3 py-1.5 text-[14px] font-semibold">Recently decided</h2>
      <TabTable
        rows={approvals?.decided ?? []}
        rowKey={(c) => c._id}
        empty="Nothing decided yet."
        columns={[
          { header: "Tag No", width: "14%", cell: tagCell },
          { header: "Attribute", cell: (c) => c.label },
          { header: "Value", width: "12%", cell: (c) => <span className="tabular">{formatValue(c.newValue, c.unit)}</span> },
          { header: "Decision", width: "12%", cell: (c) => <Badge tone={c.status === "approved" ? "ok" : "danger"}>{c.status === "approved" ? "Approved" : "Rejected"}</Badge> },
          { header: "By", width: "22%", cell: (c) => `${c.decidedBy ?? ""}, ${c.decidedAt ? formatTime(c.decidedAt) : ""}` },
          { header: "Submitted by", width: "18%", cell: (c) => c.submittedBy },
        ]}
      />
    </section>
  )
}
