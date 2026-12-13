"use client"

import type { CmsPunchDetail } from "@capitcalc/backend/types"
import { Badge, Notice, Property, Section, TabTable } from "@capitcalc/pims-ui"
import { useState } from "react"

import { TagLink } from "@/app/subsystem-detail"
import { postJson } from "@/lib/fetch"
import { formatDate, formatTime } from "@/lib/format"

export function PunchDetail({ detail, onOpenTag }: { detail: CmsPunchDetail; onOpenTag: (tag: string) => void }) {
  const { punch: p, subsystem: s, log } = detail
  return (
    <div className="min-h-0 flex-1 overflow-auto" data-testid="punch-detail" data-punch={p.punchId}>
      <div className="flex h-11 items-center gap-3 border-b border-[var(--pims-border)] px-3">
        <h2 className="shrink-0 text-[17px] font-semibold" data-testid="detail-title">
          {p.punchId}
        </h2>
        <Badge tone={p.status === "Open" ? (p.category === "A" ? "danger" : "pending") : "muted"}>{p.status}</Badge>
      </div>
      <Section title="Punch item">
        <Property label="Description">{p.description}</Property>
        <Property label="Category">{p.category === "A" ? "A, must be cleared before mechanical completion" : "B, may be carried past MC"}</Property>
        <Property label="Blocks">{p.blocks}</Property>
        <Property label="Tag No">
          <TagLink tag={p.tag} onOpen={onOpenTag} />
        </Property>
        <Property label="Sub-system">
          {s.subsystem} {s.name}
        </Property>
        <Property label="Discipline">{p.discipline}</Property>
        <Property label="Raised">
          <span className="tabular">{formatDate(p.raised)}</span>
          {p.raisedBy ? ` by ${p.raisedBy}` : ""}
        </Property>
        <Property label="Cleared">
          <span className="tabular">{formatDate(p.cleared)}</span>
        </Property>
      </Section>
      <Section title="Journal">
        <TabTable
          rows={log}
          rowKey={(e) => e._id}
          empty="No CMS entries for this punch item yet."
          columns={[
            { header: "When", width: "24%", cell: (e) => <span className="tabular">{formatTime(e.at)}</span> },
            { header: "By", width: "22%", cell: (e) => e.actor },
            { header: "Action", width: "20%", cell: (e) => e.action },
            { header: "Detail", cell: (e) => e.detail ?? "" },
          ]}
        />
      </Section>
    </div>
  )
}

/** Raise a punch item on a tag. It is open at once; the server decides who may. */
export function RaisePunch({ tag, onRaised, onCancel }: { tag: string; onRaised: (punchId: string) => Promise<void>; onCancel: () => void }) {
  const [category, setCategory] = useState<"A" | "B">("B")
  const [description, setDescription] = useState("")
  const [outcome, setOutcome] = useState<{ status: number; message: string } | null>(null)
  const [busy, setBusy] = useState(false)

  async function raise() {
    setBusy(true)
    const res = await postJson<{ punchId: string }>("/api/punch", { tag, category, description })
    setBusy(false)
    if (res.ok) return onRaised(res.body.punchId)
    setOutcome({ status: res.status, message: res.status === 403 ? `Refused by the CMS: ${res.error}. Nothing was raised.` : `Not raised: ${res.error}.` })
  }

  return (
    <div className="min-h-0 flex-1 overflow-auto" data-testid="raise-punch">
      <div className="flex h-11 items-center border-b border-[var(--pims-border)] px-3">
        <h2 className="text-[17px] font-semibold">New punch item on {tag}</h2>
      </div>
      {outcome && (
        <div className="p-2">
          <Notice tone="error" testId="raise-result">
            <span data-status={outcome.status}>{outcome.message}</span>
          </Notice>
        </div>
      )}
      <form
        className="flex flex-col gap-3 p-3"
        onSubmit={(e) => {
          e.preventDefault()
          void raise()
        }}
      >
        <fieldset className="flex items-center gap-4">
          <legend className="mb-1 text-[13px] font-semibold">Category</legend>
          {(["A", "B"] as const).map((c) => (
            <label key={c} className="flex items-center gap-1.5">
              <input type="radio" name="category" checked={category === c} onChange={() => setCategory(c)} className="accent-[var(--pims-accent)]" data-testid={`category-${c}`} />
              {c === "A" ? "A, blocks MC" : "B, blocks RFSU"}
            </label>
          ))}
        </fieldset>
        <label className="flex flex-col gap-1">
          <span className="text-[13px] font-semibold">Description</span>
          <textarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            maxLength={200}
            rows={3}
            className="rounded-[2px] border border-[var(--pims-border)] p-2 text-[13px] outline-none focus:border-[var(--pims-accent)]"
            data-testid="punch-description"
          />
        </label>
        <span className="flex gap-2">
          <button type="submit" disabled={busy} className="h-7 rounded-[3px] bg-[var(--pims-accent)] px-2.5 text-white disabled:opacity-60" data-testid="submit-punch">
            Raise punch item
          </button>
          <button type="button" onClick={onCancel} className="h-7 rounded-[3px] bg-[#9aa3ad] px-2.5 text-white">
            Cancel
          </button>
        </span>
      </form>
    </div>
  )
}
