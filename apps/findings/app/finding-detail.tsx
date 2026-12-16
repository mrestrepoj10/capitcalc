"use client"

import { X } from "lucide-react"
import { useState } from "react"

import { formatTime, formatUnit, formatValue, GroupChip, kindTitle, ProvenanceBadge, ReviewMark, SYSTEM_LABEL, SYSTEM_PRODUCT } from "@/app/ui"
import { callJson } from "@/lib/fetch"
import type { Finding, Notification, Review, Run, SourceSystem } from "@/lib/types"

/** Where a value is corrected, once validated: the owner of each source, never this panel (RFP 3.4 steps 5 and 6). */
const OWNER: Record<SourceSystem, string> = {
  register: "Submit it in the iPIMS Asset Register panel; it takes effect when the register's approver approves it",
  datasheet: "Raise it with the vendor through the DMS; the datasheet is the vendor's deliverable",
  pid: "Notify the engineering company that owns the SmartPlant P&ID database, with the tag, the value and unit, and the datasheet revision",
}

export function FindingDetail({
  finding: f,
  run,
  history,
  notification,
  onChanged,
  onOpenTag,
  onOpenDocument,
  onClose,
}: {
  finding: Finding
  run: Run
  history: Review[]
  notification: Notification | null
  onChanged: () => Promise<void>
  onOpenTag: (tag: string) => void
  onOpenDocument: (number: string) => void
  onClose: () => void
}) {
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)
  const rule = run.run.rules.find((r) => r.id === f.rule)
  const current = history.find((r) => r.status !== "rejected") ?? null
  const unit = f.attribute?.unit ?? null

  async function act(path: string, body: unknown, done: string) {
    setBusy(true)
    setMessage(null)
    const res = await callJson<{ status: string }>(path, body)
    setBusy(false)
    setMessage(res.ok ? { ok: true, text: done } : { ok: false, text: `${res.status === 403 ? "Refused" : "Not done"}: ${res.error}` })
    await onChanged()
  }

  return (
    <section aria-label="Finding" className="fade-in flex max-h-full shrink-0 flex-col overflow-auto border-t border-border-strong" data-testid="finding-detail" data-finding={f.id}>
      <div className="flex items-start gap-2 px-3 pt-2.5">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="flex flex-wrap items-center gap-2">
            <b className="text-[13px] font-semibold">{kindTitle(f)}</b>
            <button type="button" onClick={() => onOpenTag(f.tag)} className="press hover-muted rounded-[3px] px-0.5 font-mono font-medium underline decoration-border-strong underline-offset-2" title="Select this tag in every panel">
              {f.tag}
            </button>
            <GroupChip group={f.group} />
          </span>
          <p className="text-muted-foreground" data-testid="summary">
            {f.summary}
          </p>
        </div>
        <button type="button" onClick={onClose} aria-label="Close finding" className="press hover-muted grid size-6 shrink-0 place-items-center rounded-[4px] text-muted-foreground">
          <X className="size-3.5" aria-hidden />
        </button>
      </div>

      <dl className="grid grid-cols-[88px_1fr] gap-x-3 gap-y-1 px-3 py-2 text-[11.5px]" data-testid="finding-facts">
        <dt className="text-faint-foreground">Rule</dt>
        <dd data-testid="fact-rule">
          <span className="font-mono">{f.rule}</span> {rule?.name}
          {rule && <span className="text-muted-foreground"> · Expected: {rule.description}</span>}
        </dd>
        {f.attribute && (
          <>
            <dt className="text-faint-foreground">Attribute</dt>
            <dd data-testid="fact-attribute">
              {f.attribute.label} <span className="font-mono text-muted-foreground">{f.attribute.property}</span>
              {unit && <span className="text-muted-foreground"> · {formatUnit(unit)}</span>}
            </dd>
            <dt className="text-faint-foreground">ECL</dt>
            <dd data-testid="fact-ecl">
              {f.attribute.required ? "Required" : "Optional"}
              {f.attribute.critical ? ", critical" : ""} for class {f.equipmentClass} in {run.run.eclVersion}
              {f.attribute.authority && (
                <span className="text-muted-foreground">
                  {" "}
                  · deliverable of record: {SYSTEM_PRODUCT[f.attribute.authority.source]}. {f.attribute.authority.basis}
                </span>
              )}
            </dd>
          </>
        )}
        <dt className="text-faint-foreground">Purchase order</dt>
        <dd className="font-mono" data-testid="fact-po">
          {f.po ?? "none in the procurement records"}
        </dd>
        <dt className="text-faint-foreground">Context</dt>
        <dd>
          {[f.equipmentClass, f.subsystem, f.discipline].filter(Boolean).join(" · ")}
          {f.objectId && <span className="font-mono text-muted-foreground"> · {f.objectId}</span>}
        </dd>
        {f.subject && (
          <>
            <dt className="text-faint-foreground">{f.subject.label}</dt>
            <dd className="flex flex-wrap items-center gap-2" data-testid="fact-subject">
              <span className="font-mono">{f.subject.value}</span>
              {f.subject.revision && <span className="text-muted-foreground">rev {f.subject.revision}</span>}
              {f.subject.provenance && <ProvenanceBadge provenance={f.subject.provenance} />}
              {f.subject.provenance && <span className="text-muted-foreground">{f.subject.provenance.method ?? f.subject.provenance.source}</span>}
            </dd>
          </>
        )}
      </dl>

      {f.sources.length > 0 && (
        <table className="mx-3 mb-2 border-separate border-spacing-0 text-left text-[11.5px]" data-testid="sources">
          <thead>
            <tr className="text-[10.5px] text-faint-foreground">
              <th className="border-b border-border py-1 pr-2 font-normal">Source</th>
              <th className="border-b border-border py-1 pr-2 font-normal">Record</th>
              <th className="border-b border-border py-1 pr-2 font-normal">Revision</th>
              <th className="border-b border-border py-1 pr-2 text-right font-normal">Value</th>
              <th className="border-b border-border py-1 font-normal">Provenance</th>
            </tr>
          </thead>
          <tbody>
            {f.sources.map((s) => (
              <tr key={s.system} data-testid={`source-${s.system}`} data-differs={s.differs}>
                <td className="border-b border-border py-1.5 pr-2 font-medium">{SYSTEM_LABEL[s.system]}</td>
                <td className="border-b border-border py-1.5 pr-2 font-mono">
                  {s.record && s.system !== "register" ? (
                    <button type="button" onClick={() => onOpenDocument(s.record!)} className="press hover-muted rounded-[3px] underline decoration-border-strong underline-offset-2" title="Open in its panel">
                      {s.record}
                    </button>
                  ) : (
                    (s.record ?? "no record")
                  )}
                </td>
                <td className="border-b border-border py-1.5 pr-2 text-muted-foreground">{s.revision ?? ""}</td>
                <td className="border-b border-border py-1.5 pr-2 text-right">
                  <span className={`num inline-block rounded-[3px] px-1 font-medium ${s.differs ? "bg-bad-tint text-bad" : ""} ${s.value === null ? "font-normal text-faint-foreground" : ""}`} data-testid="value">
                    {formatValue(s.value, s.value === null ? null : (s.unit ?? unit))}
                  </span>
                </td>
                <td className="border-b border-border py-1.5">
                  <span className="flex items-center gap-1.5">
                    <ProvenanceBadge provenance={s.provenance} testId="provenance" />
                    <span className="truncate text-muted-foreground">{s.provenance.method ?? s.provenance.source}</span>
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {f.proposable && (
        <div className="mx-3 mb-3 flex flex-col gap-2 rounded-md border border-border bg-rail p-2.5" data-testid="review">
          <div className="flex items-center gap-2">
            <b className="font-medium">Review</b>
            {current ? <ReviewMark review={current} /> : <span className="text-muted-foreground">No value proposed yet. The run does not choose between sources.</span>}
          </div>
          {!current && (
            <div className="flex flex-wrap gap-1.5">
              {f.sources
                .filter((s) => s.value !== null && s.value !== "N/A")
                .map((s) => (
                  <button
                    key={s.system}
                    type="button"
                    disabled={busy}
                    onClick={() => act("/api/reviews", { findingId: f.id, source: s.system }, `Proposed ${formatValue(s.value, unit)} from the ${SYSTEM_LABEL[s.system].toLowerCase()}`)}
                    data-testid={`propose-${s.system}`}
                    data-guide={s.system === "datasheet" ? "propose" : undefined}
                    className="press hover-muted h-7 rounded-md border border-border-strong bg-background px-2.5"
                  >
                    Propose <b className="num font-medium">{formatValue(s.value, unit)}</b>
                    <span className="text-muted-foreground">
                      {" "}
                      from {SYSTEM_LABEL[s.system]}
                      {s.revision && s.system !== "register" ? ` ${s.revision}` : ""}
                      {f.attribute?.authority?.source === s.system ? ", of record" : ""}
                    </span>
                  </button>
                ))}
            </div>
          )}
          {current?.status === "proposed" && (
            <div className="flex flex-wrap items-center gap-2">
              <span>
                <b className="num font-medium">{formatValue(current.value, current.unit)}</b> from {SYSTEM_LABEL[current.source]} {current.record} {current.revision && current.source !== "register" ? `rev ${current.revision}` : ""}, proposed by {current.proposedByName} at {formatTime(current.at)}
              </span>
              <span className="ml-auto flex gap-1.5">
                <button type="button" disabled={busy} onClick={() => act(`/api/reviews/${current._id}`, { decision: "reject" }, "Rejected")} data-testid="reject" className="press hover-muted h-7 rounded-md border border-border-strong bg-background px-2.5">
                  Reject
                </button>
                <button type="button" disabled={busy} onClick={() => act(`/api/reviews/${current._id}`, { decision: "approve" }, "Approved: the value is validated")} data-testid="approve" data-guide="approve" className="press h-7 rounded-md bg-foreground px-3 font-medium text-background">
                  Approve
                </button>
              </span>
            </div>
          )}
          {current?.status === "approved" && (
            <div className="flex flex-col gap-1.5" data-testid="validated">
              <span>
                Validated <b className="num font-medium">{formatValue(current.value, current.unit)}</b> from {SYSTEM_LABEL[current.source]} {current.record} {current.revision && current.source !== "register" ? `rev ${current.revision}` : ""}. Proposed by {current.proposedByName}, approved by {current.decidedByName} at {formatTime(current.decidedAt!)}.
              </span>
              <span className="text-muted-foreground">Correct at the source. This panel changes no source record:</span>
              <ul className="flex flex-col gap-1">
                {f.sources
                  .filter((s) => s.value === null || formatValue(s.value) !== formatValue(current.value))
                  .map((s) => (
                    <li key={s.system} className="flex items-start gap-2" data-testid={`route-${s.system}`}>
                      <span className="w-16 shrink-0 font-medium">{SYSTEM_LABEL[s.system]}</span>
                      <span className="flex-1 text-muted-foreground">
                        {formatValue(s.value, s.value === null ? null : unit)} to {formatValue(current.value, current.unit)}. {OWNER[s.system]}.
                      </span>
                      {s.system === "register" && (
                        <button type="button" onClick={() => onOpenTag(f.tag)} className="press hover-muted h-6 shrink-0 rounded-md border border-border-strong bg-background px-2">
                          Open in register
                        </button>
                      )}
                      {s.system === "pid" && !notification && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => act("/api/notifications", { findingId: f.id }, "Notified: the engineering company has the tag, the value and unit, and the datasheet revision")}
                          data-testid="notify"
                          data-guide="notify"
                          className="press hover-muted h-6 shrink-0 rounded-md border border-border-strong bg-background px-2"
                        >
                          Notify
                        </button>
                      )}
                    </li>
                  ))}
              </ul>
              {notification && <NotificationRecord notification={notification} />}
            </div>
          )}
          {message && (
            <p className={message.ok ? "text-ok" : "text-bad"} role="status" data-testid="review-message" data-guide="answer">
              {message.text}
            </p>
          )}
          {history.length > 0 && (
            <ol className="flex flex-col gap-0.5 border-t border-border pt-1.5 text-[11px] text-muted-foreground" data-testid="audit">
              {history.map((r) => (
                <li key={r._id}>
                  {formatTime(r.at)} · {formatValue(r.value, r.unit)} from {SYSTEM_LABEL[r.source]} proposed by {r.proposedByName}
                  {r.decidedByName ? `, ${r.status} by ${r.decidedByName}` : ", awaiting an approver"}
                </li>
              ))}
            </ol>
          )}
        </div>
      )}
    </section>
  )
}

/** The notification as the engineering company received it (RFP 3.4 step 6), and whether a run has seen the correction. */
function NotificationRecord({ notification: n }: { notification: Notification }) {
  return (
    <div className="flex flex-col gap-1 rounded-[4px] border border-border bg-background px-2 py-1.5" data-testid="notification" data-status={n.corrected ? "corrected" : "sent"}>
      <span className="flex items-center gap-2">
        <b className="font-medium">Notified {n.to}</b>
        <span className="text-muted-foreground">
          {formatTime(n.at)} by {n.sentByName}
        </span>
        <span
          className={`ml-auto inline-flex h-[18px] items-center rounded-[4px] border px-1.5 text-[10.5px] font-medium ${n.corrected ? "border-ok-edge bg-ok-tint text-ok" : "border-dashed border-info-edge bg-info-tint text-info"}`}
          data-testid="notification-status"
        >
          {n.corrected ? `Corrected in ${n.corrected.version}` : "Awaiting correction"}
        </span>
      </span>
      <span className="text-muted-foreground" data-testid="notification-content">
        <span className="font-mono text-foreground">{n.tag}</span> {n.label.toLowerCase()}: <b className="num font-medium text-foreground">{formatValue(n.value, n.unit)}</b> per {n.basis.document} rev {n.basis.revision}; {n.pid.drawing}
        {n.pid.revision ? ` rev ${n.pid.revision}` : ""} holds {formatValue(n.pid.value, n.unit)}. {n.request}.
      </span>
    </div>
  )
}
