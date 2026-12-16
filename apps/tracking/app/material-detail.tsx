"use client"

import { useState } from "react"

import {
  ClearanceMark,
  EscalationMark,
  formatDate,
  formatDays,
  formatTime,
  MILESTONE_STYLE,
  RecordMark,
  RiskMark,
} from "@/app/ui"
import { callJson } from "@/lib/fetch"
import { MITIGATIONS } from "@/lib/mitigations"
import type {
  Escalation,
  MaterialDetail,
  Mitigation,
  Summary,
} from "@/lib/types"

/** One material's integrated history (RFP 3.5 steps 2 to 6): each status with its rule, source and as-of date. */
export function MaterialDetailView({
  material: m,
  summary,
  escalation,
  onChanged,
  onBack,
  onOpenTag,
  onOpenOrder,
  onOpenDocument,
}: {
  material: MaterialDetail
  summary: Summary
  escalation: Escalation | null
  onChanged: () => Promise<void>
  onBack: () => void
  onOpenTag: (tag: string) => void
  onOpenOrder: (po: string) => void
  onOpenDocument: (number: string) => void
}) {
  const rule = summary.rules.find((r) => r.id === m.risk.rule)!
  const def = Object.fromEntries(summary.milestones.map((d) => [d.key, d]))
  const asOf = Object.fromEntries(summary.feeds.map((f) => [f.feed, f.asOf]))
  const insp = m.inspection.record
  const a = m.installation
  const registerAgrees =
    m.register.records > 0 && m.register.vendorTags.includes(m.vendorTag)

  return (
    <section
      aria-label="Material"
      className="fade-in flex min-h-0 flex-1 flex-col overflow-auto"
      data-testid="material-detail"
      data-tag={m.tag}
      data-material={m.materialId}
    >
      <div className="flex items-start gap-2 border-b border-border px-3 py-2">
        <button
          type="button"
          onClick={onBack}
          className="press hover-muted shrink-0 rounded-[4px] px-1.5 leading-6 text-muted-foreground"
          data-testid="back"
          data-guide="watch-list"
          data-guide-lead
        >
          ← List
        </button>
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onOpenTag(m.tag)}
              className="press hover-muted rounded-[3px] px-0.5 font-mono text-[13px] font-semibold underline decoration-border-strong underline-offset-2"
              title="Select this tag in every panel"
              data-testid="detail-tag"
            >
              {m.tag}
            </button>
            <span className="text-muted-foreground">{m.description}</span>
            <RiskMark status={m.risk.status} full testId="detail-risk" />
            <RecordMark status={m.record} />
            {escalation && <EscalationMark escalation={escalation} />}
            {m.risk.exposure && !escalation && (
              <button
                type="button"
                onClick={() =>
                  document
                    .getElementById("escalation")
                    ?.scrollIntoView({ block: "nearest" })
                }
                className="press ml-auto h-6 rounded-md bg-foreground px-2.5 font-medium text-background"
                data-testid="escalate-jump"
              >
                Escalate…
              </button>
            )}
          </span>
          <p data-testid="risk-reason">
            {m.risk.reason ?? rule.when}
            <span className="text-muted-foreground">
              {" "}
              · <span className="font-mono">{rule.id}</span> {rule.when}
            </span>
          </p>
        </div>
      </div>

      <dl
        className="grid grid-cols-[96px_1fr_96px_1fr] gap-x-3 gap-y-1 px-3 py-2 text-[11.5px]"
        data-testid="material-facts"
      >
        <dt className="text-faint-foreground">Material</dt>
        <dd className="font-mono">
          {m.materialId}{" "}
          <span className="text-muted-foreground">line {m.poLine}</span>
        </dd>
        <dt className="text-faint-foreground">Purchase order</dt>
        <dd>
          <button
            type="button"
            onClick={() => onOpenOrder(m.po)}
            className="press hover-muted rounded-[3px] font-mono underline decoration-border-strong underline-offset-2"
            data-testid="fact-po"
            title="Select this purchase order in every panel"
          >
            {m.po}
          </button>{" "}
          <span className="text-muted-foreground">
            {m.order.stage}
            {m.order.daysLate ? `, ${m.order.daysLate} d behind plan` : ""}
          </span>
        </dd>
        <dt className="text-faint-foreground">Vendor</dt>
        <dd data-testid="fact-vendor">
          {m.vendor}{" "}
          <span className="font-mono text-muted-foreground">{m.vendorTag}</span>
          {!registerAgrees && (
            <span className="text-bad" data-testid="register-disagrees">
              {" "}
              ·{" "}
              {m.register.records
                ? `register says ${m.register.vendorTags.join(", ")}`
                : "not in the asset register"}
            </span>
          )}
        </dd>
        <dt className="text-faint-foreground">Sub-system</dt>
        <dd>{m.subsystem}</dd>
        <dt className="text-faint-foreground">Required on site</dt>
        <dd className="num" data-testid="fact-ros">
          {formatDate(m.requiredOnSite)}
        </dd>
        <dt className="text-faint-foreground">Forecast on site</dt>
        <dd className="num" data-testid="fact-forecast">
          {formatDate(m.forecastOnSite)}
          {m.daysLate !== null && (
            <span
              className={
                m.daysLate > 0
                  ? "font-medium text-bad"
                  : "text-muted-foreground"
              }
            >
              {" "}
              {formatDays(m.daysLate)}
            </span>
          )}
        </dd>
        <dt className="text-faint-foreground">Model object</dt>
        <dd>
          {m.hasModelObject
            ? "In the 3D model"
            : "None; the model has no object for this tag"}
        </dd>
        <dt className="text-faint-foreground">Stage</dt>
        <dd>{m.stage}</dd>
      </dl>

      <Heading>Material history</Heading>
      <table
        className="mx-3 mb-2 border-separate border-spacing-0 text-left text-[11.5px]"
        data-testid="chain"
      >
        <thead className="text-[11px] text-faint-foreground">
          <tr>
            {[
              "Milestone",
              "Planned",
              "Forecast",
              "Actual",
              "Record",
              "Source, as of",
            ].map((h) => (
              <th
                key={h}
                className="h-6 border-b border-border pr-3 font-normal"
              >
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {m.chain.map((c) => {
            const d = def[c.key]!
            return (
              <tr
                key={c.key}
                data-testid={`milestone-${c.key}`}
                data-status={c.status}
                data-guide={c.status === "held" ? "milestones" : undefined}
                className={
                  c.status === "missing"
                    ? "bg-bad-tint"
                    : c.status === "held"
                      ? "bg-warn-tint"
                      : ""
                }
              >
                <td className="h-6 border-b border-border pr-3">
                  <span className="flex items-center gap-1.5 whitespace-nowrap">
                    <i
                      aria-hidden
                      className={`block h-2.5 w-3 shrink-0 rounded-[2px] border ${MILESTONE_STYLE[c.status].cls}`}
                    />
                    {d.label}
                    <span
                      className={`text-[11px] ${c.status === "missing" ? "text-bad" : c.status === "held" ? "text-warn" : "text-faint-foreground"}`}
                      data-testid="milestone-status"
                    >
                      {MILESTONE_STYLE[c.status].word}
                    </span>
                  </span>
                </td>
                <td className="num border-b border-border pr-3 whitespace-nowrap text-muted-foreground">
                  {formatDate(c.planned)}
                </td>
                <td className="num border-b border-border pr-3 whitespace-nowrap">
                  {c.actual ? "" : formatDate(c.forecast)}
                </td>
                <td
                  className="num border-b border-border pr-3 whitespace-nowrap"
                  data-testid="milestone-actual"
                >
                  {c.actual ? formatDate(c.actual) : ""}
                </td>
                <td className="border-b border-border pr-3 font-mono whitespace-nowrap">
                  {c.record ?? ""}
                </td>
                <td
                  className="border-b border-border pr-3 whitespace-nowrap text-muted-foreground"
                  data-testid="milestone-source"
                >
                  {d.source}, as of {formatDate(asOf[d.feed])}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
      {m.recordIssue && (
        <p className="mx-3 mb-2 text-bad" data-testid="record-issue">
          {m.recordIssue}. Not counted as progress.
        </p>
      )}

      <Heading>Vendor inspection</Heading>
      <dl
        className="grid grid-cols-[96px_1fr] gap-x-3 gap-y-1 px-3 pb-2 text-[11.5px]"
        data-testid="inspection"
        data-guide="inspection"
      >
        <dt className="text-faint-foreground">Release note</dt>
        <dd>
          <span className="font-mono">{m.inspection.id}</span>{" "}
          <span className="text-muted-foreground">{insp?.type}</span>{" "}
          <b
            className={`font-medium ${m.inspection.status === "Released" ? "text-ok" : "text-warn"}`}
            data-testid="inspection-status"
          >
            {m.inspection.status === "Hold" ? "On hold" : m.inspection.status}
          </b>
          {insp && (
            <span className="num text-muted-foreground">
              {" "}
              · planned {formatDate(insp.planned)},{" "}
              {insp.actual
                ? `released ${formatDate(insp.actual)}`
                : `forecast ${formatDate(insp.forecast)}`}
            </span>
          )}
        </dd>
        {m.inspection.outstandingVendorAction && (
          <>
            <dt className="text-faint-foreground">Vendor action</dt>
            <dd className="text-warn" data-testid="vendor-action">
              {m.inspection.outstandingVendorAction}
            </dd>
          </>
        )}
        {m.ncrs.map((n) => (
          <div key={n.ncr} className="contents" data-testid="ncr">
            <dt className="text-faint-foreground">Non-conformance</dt>
            <dd>
              <span className="font-mono">{n.ncr}</span>{" "}
              <b
                className={`font-medium ${n.status === "Open" ? "text-warn" : "text-muted-foreground"}`}
              >
                {n.status}
              </b>{" "}
              {n.description}
              <span className="text-muted-foreground">
                {" "}
                · {n.raisedAt}, raised {formatDate(n.raised)}
                {n.closed ? `, closed ${formatDate(n.closed)}` : ""} ·{" "}
                {n.disposition}
              </span>
            </dd>
          </div>
        ))}
      </dl>

      {a && (
        <>
          <Heading>Installation it is needed for</Heading>
          <dl
            className="grid grid-cols-[96px_1fr] gap-x-3 gap-y-1 px-3 pb-2 text-[11.5px]"
            data-testid="installation"
          >
            <dt className="text-faint-foreground">Activity</dt>
            <dd>
              <span className="font-mono">{a.activityId}</span> {a.name}
              {a.critical && (
                <b className="font-medium text-bad"> · critical</b>
              )}
            </dd>
            <dt className="text-faint-foreground">Dates</dt>
            <dd className="num" data-testid="installation-dates">
              baseline start {formatDate(a.baselineStart)},{" "}
              {a.actualStart
                ? `started ${formatDate(a.actualStart)}`
                : `forecast start ${formatDate(a.forecastStart)}`}
              <span className="text-muted-foreground">
                {" "}
                · total float {a.totalFloatDays ?? "?"} d
                {a.vessel ? ` · ${a.vessel}` : ""}
                {a.workArea ? ` · ${a.workArea}` : ""}
              </span>
            </dd>
            <dt className="text-faint-foreground">Source</dt>
            <dd className="text-muted-foreground">
              Primavera, as of {formatDate(asOf.schedule)}
            </dd>
          </dl>
        </>
      )}

      <Heading>
        Document clearance{" "}
        <ClearanceMark status={m.clearance} testId="clearance" />
      </Heading>
      <div className="px-3 pb-2 text-[11.5px]" data-testid="requirements">
        {m.requirements.length === 0 ? (
          <p className="text-muted-foreground">
            {m.clearance === "Unknown"
              ? "Document control holds no clearance record for this tag. Not treated as cleared."
              : "Inspection released, vendor data book accepted, no open non-conformance."}
          </p>
        ) : (
          <ul className="flex flex-col gap-1">
            {m.requirements.map((r) => (
              <li
                key={`${r.kind}-${r.id}`}
                className="flex items-center gap-2"
                data-testid="requirement"
                data-kind={r.kind}
              >
                <span className="w-20 shrink-0 text-faint-foreground">
                  {
                    {
                      document: "Document",
                      inspection: "Inspection",
                      ncr: "NCR",
                    }[r.kind]
                  }
                </span>
                <span className="font-mono">{r.id}</span>
                <span className="text-muted-foreground">{r.requirement}</span>
                {r.kind === "document" &&
                  m.order.vendorDataBookStatus !== "Not submitted" && (
                    <button
                      type="button"
                      onClick={() => onOpenDocument(r.id)}
                      className="press hover-muted rounded-[4px] border border-border-strong px-1.5 leading-[18px]"
                      data-testid="open-document"
                    >
                      Open in DMS
                    </button>
                  )}
              </li>
            ))}
          </ul>
        )}
      </div>

      {m.risk.exposure && (
        <EscalationBox
          material={m}
          escalation={escalation}
          onChanged={onChanged}
        />
      )}
    </section>
  )
}

function Heading({ children }: { children: React.ReactNode }) {
  return (
    <h3 className="flex items-center gap-2 border-t border-border px-3 pt-2 pb-1 text-[11px] font-medium tracking-[0.02em] text-muted-foreground uppercase">
      {children}
    </h3>
  )
}

/** RFP 3.5 steps 5 and 6: escalate the constraint, then record the mitigation agreed. Rights are the tracking server's. */
function EscalationBox({
  material: m,
  escalation,
  onChanged,
}: {
  material: MaterialDetail
  escalation: Escalation | null
  onChanged: () => Promise<void>
}) {
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(
    null
  )
  const [choice, setChoice] = useState<Mitigation>("accelerate-vendor-action")

  async function act(path: string, body: unknown, done: string) {
    setBusy(true)
    setMessage(null)
    const res = await callJson<{ status: string }>(path, body)
    setBusy(false)
    setMessage(
      res.ok
        ? { ok: true, text: done }
        : {
            ok: false,
            text: `${res.status === 403 ? "Refused" : "Not done"}: ${res.error}`,
          }
    )
    await onChanged()
  }

  return (
    <>
      <Heading>Escalation</Heading>
      <div
        id="escalation"
        className="flex flex-col gap-2 px-3 pb-3 text-[11.5px]"
        data-testid="escalation"
        data-state={escalation?.status ?? "none"}
      >
        {escalation ? (
          <div
            className="flex flex-col gap-1 rounded-[6px] border border-border p-2"
            data-testid="escalation-record"
          >
            <span>
              <b className="font-medium">
                To {escalation.stakeholders.join(", ")}
              </b>
              <span className="text-muted-foreground">
                {" "}
                · raised by {escalation.raisedByName},{" "}
                {formatTime(escalation.at)}
              </span>
            </span>
            <span>
              {escalation.constraint}{" "}
              <span className="text-muted-foreground">
                · {escalation.tag}, required on site{" "}
                {formatDate(escalation.requiredOnSite)}, activity{" "}
                {escalation.activity} {escalation.activityName}
              </span>
            </span>
            {escalation.status === "agreed" && (
              <span className="text-ok" data-testid="agreed">
                Mitigation agreed:{" "}
                {
                  MITIGATIONS.find((x) => x.key === escalation.mitigation)
                    ?.label
                }{" "}
                by {escalation.decidedByName}
                {escalation.decidedAt
                  ? `, ${formatTime(escalation.decidedAt)}`
                  : ""}
                . Source records are unchanged.
              </span>
            )}
          </div>
        ) : (
          <p className="text-muted-foreground">
            Sends the constraint, {m.tag}, the required-on-site date{" "}
            {formatDate(m.requiredOnSite)} and installation{" "}
            {m.installation?.activityId} to procurement, expediting and
            engineering.
          </p>
        )}
        <div className="flex flex-wrap items-center gap-2">
          {!escalation && (
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                act(
                  "/api/escalations",
                  { materialId: m.materialId },
                  "Escalated"
                )
              }
              className="press h-7 rounded-md bg-foreground px-3 font-medium text-background disabled:opacity-60"
              data-testid="escalate"
              data-guide="escalate"
            >
              Escalate
            </button>
          )}
          {escalation?.status === "open" && (
            <>
              <select
                value={choice}
                onChange={(e) => setChoice(e.target.value as Mitigation)}
                aria-label="Mitigation"
                data-testid="mitigation"
                className="h-7 rounded-md border border-border-strong bg-background px-2"
              >
                {MITIGATIONS.map((x) => (
                  <option key={x.key} value={x.key}>
                    {x.label}
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  act(
                    `/api/escalations/${escalation._id}`,
                    { mitigation: choice },
                    "Mitigation agreed"
                  )
                }
                className="press h-7 rounded-md border border-border-strong px-3 font-medium disabled:opacity-60"
                data-testid="agree"
                data-guide="agree"
              >
                Agree mitigation
              </button>
            </>
          )}
          {message && (
            <span
              className={message.ok ? "text-ok" : "text-bad"}
              role="status"
              data-testid="escalation-message"
              data-guide="answer"
            >
              {message.text}
            </span>
          )}
        </div>
      </div>
    </>
  )
}
