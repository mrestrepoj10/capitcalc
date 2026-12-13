"use client"

import type { CmsApprovals, CmsChange } from "@capitcalc/backend/types"
import { Badge, Notice, TabTable } from "@capitcalc/pims-ui"
import { useState } from "react"

import { postJson } from "@/lib/fetch"
import { formatTime } from "@/lib/format"

/** Completions waiting for an approver. Everyone who can read sees the queue; the server decides. */
export function ApprovalsView({
  approvals,
  canApprove,
  onOpenItr,
  onDecided,
}: {
  approvals: CmsApprovals | null
  canApprove: boolean
  onOpenItr: (change: CmsChange) => void
  onDecided: () => Promise<void>
}) {
  const [result, setResult] = useState<{ status: number; message: string } | null>(null)

  async function decide(change: CmsChange, decision: "approve" | "reject") {
    const res = await postJson<{ status: string }>(`/api/approvals/${change._id}`, { decision })
    setResult(
      res.ok
        ? { status: res.status, message: `${change.itrId} (${change.result}) ${res.body.status}.` }
        : { status: res.status, message: res.status === 403 ? `Refused by the CMS: ${res.error}.` : `Not decided: ${res.error}.` }
    )
    await onDecided()
  }

  const itrCell = (c: CmsChange) => (
    <button type="button" className="text-left text-[var(--pims-link)] hover:underline" onClick={() => onOpenItr(c)}>
      {c.itrId}
    </button>
  )

  return (
    <section className="flex min-h-0 flex-1 flex-col overflow-auto" aria-label="Approvals" data-testid="approvals-view">
      {!canApprove && <p className="px-3 pb-2 text-[var(--pims-muted)]">You can view the queue. Approving needs the approver role.</p>}
      {result && (
        <div className="px-3 pb-2">
          <Notice tone={result.status === 200 ? "ok" : "error"} testId="decision-result">
            <span data-status={result.status}>{result.message}</span>
          </Notice>
        </div>
      )}
      <h2 className="bg-[var(--pims-band)] px-3 py-1.5 text-[14px] font-semibold">Completions waiting for approval</h2>
      <TabTable
        testId="pending-approvals"
        rows={approvals?.pending ?? []}
        rowKey={(c) => c._id}
        empty={approvals ? "No completion is waiting for approval." : "Loading…"}
        columns={[
          { header: "ITR No", width: "24%", cell: itrCell },
          { header: "Title", cell: (c) => c.title },
          { header: "Result", width: "8%", cell: (c) => c.result },
          { header: "Submitted", width: "22%", cell: (c) => `${c.submittedBy}, ${formatTime(c.submittedAt)}` },
          {
            header: "Decision",
            width: "18%",
            cell: (c) => (
              <span className="flex gap-2">
                <button type="button" data-testid={`approve-${c.itrId}`} onClick={() => decide(c, "approve")} className="h-7 rounded-[3px] bg-[var(--pims-ok)] px-2.5 text-white">
                  Approve
                </button>
                <button type="button" data-testid={`reject-${c.itrId}`} onClick={() => decide(c, "reject")} className="h-7 rounded-[3px] bg-[#9aa3ad] px-2.5 text-white">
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
          { header: "ITR No", width: "24%", cell: itrCell },
          { header: "Result", width: "8%", cell: (c) => c.result },
          { header: "Decision", width: "12%", cell: (c) => <Badge tone={c.status === "approved" ? "ok" : "danger"}>{c.status === "approved" ? "Approved" : "Rejected"}</Badge> },
          { header: "By", width: "24%", cell: (c) => `${c.decidedBy ?? ""}, ${c.decidedAt ? formatTime(c.decidedAt) : ""}` },
          { header: "Submitted by", cell: (c) => c.submittedBy },
        ]}
      />
    </section>
  )
}
