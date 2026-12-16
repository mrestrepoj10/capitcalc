"use client"

import type { RegisterDetail, RegisterRow } from "@capitcalc/backend/types"
import { Badge, DetailTabs, Notice, Property, Section, TabTable } from "@capitcalc/pims-ui"
import { ChevronLeft, ChevronRight, Pencil, RotateCw } from "lucide-react"
import { useEffect, useRef, useState } from "react"

import { postJson } from "@/lib/fetch"
import { formatDate, formatTime, formatValue } from "@/lib/format"

type Attribute = RegisterDetail["object"]["attributes"][number]
/** The server's answer to a submit, shown at the attribute it was for. */
type Result = { attribute: string; status: number; message: string } | null

export function ObjectDetail({
  detail,
  rows,
  onChanged,
  onOpenTag,
  onOpenDocument,
  onReload,
  focus,
  onFocusAttribute,
}: {
  detail: RegisterDetail
  rows: RegisterRow[]
  onChanged: () => Promise<void>
  onOpenTag: (tag: string) => void
  onOpenDocument: (number: string) => void
  onReload: () => Promise<void>
  /** The attribute the shared context is about, if any. */
  focus: string | null
  /** The user picked an attribute row: it becomes part of the context. */
  onFocusAttribute: (key: string) => void
}) {
  const { object, activities, log, pending } = detail
  const [tab, setTab] = useState("details")
  const [query, setQuery] = useState("")
  const [hideBlanks, setHideBlanks] = useState(false)
  const [editing, setEditing] = useState<string | null>(null)
  const [draft, setDraft] = useState("")
  const [result, setResult] = useState<Result>(null)
  const [opened, setOpened] = useState<string | null>(null)
  const pendingByKey = new Map(pending.map((c) => [c.attribute, c]))
  const pane = useRef<HTMLDivElement>(null)

  // Bring the attribute in context into view, or else the first required attribute that is
  // blank (RFP 3.1 step 3). Only the tab's own scroll moves, never the framed document.
  useEffect(() => {
    const scroller = pane.current?.closest<HTMLElement>('[role="tabpanel"]')
    const row = pane.current?.querySelector<HTMLElement>(focus ? `[data-testid="attr-${CSS.escape(focus)}"]` : "[data-blank-required]")
    if (!scroller || !row) return
    const view = scroller.getBoundingClientRect()
    const at = row.getBoundingClientRect()
    scroller.scrollTop += at.top - view.top - view.height / 3
  }, [focus])
  const describe = (tag: string) => rows.find((r) => r.tag === tag)?.description ?? ""

  const shows = (label: string, value: string) =>
    (!query || `${label} ${value}`.toLowerCase().includes(query.toLowerCase())) && (!hideBlanks || value !== "")

  async function submit(attribute: Attribute) {
    const res = await postJson<{ status: string }>("/api/changes", { objectId: object.objectId, attribute: attribute.key, value: draft })
    if (res.ok) {
      setEditing(null)
      setResult({ attribute: attribute.key, status: res.status, message: `Submitted for approval: ${draft.trim()}${attribute.unit ? ` ${attribute.unit}` : ""}. The value changes when an approver approves it.` })
      await onChanged()
    } else if (res.status === 403) {
      // Refused: back to the stored value, with the server's answer where the user is looking.
      setEditing(null)
      const stored = formatValue(attribute.value, attribute.unit) || "blank"
      setResult({ attribute: attribute.key, status: res.status, message: `Refused by the Asset Register: ${res.error} (403). Stored value unchanged: ${stored}.` })
    } else {
      setResult({ attribute: attribute.key, status: res.status, message: `Not submitted: ${res.error}.` })
    }
  }

  const general: Array<[string, string]> = [
    ["Source", "Asset Register"],
    ["Discipline", object.discipline],
    ["System", object.system],
    ["Sub-system", object.subsystem],
    ["Area", object.area],
    ["Equipment class", object.equipmentClassName],
    ["Supplied By", object.vendor],
    ["Vendor tag", object.vendorTag],
    ["P&ID tag", object.pidTag],
    ["Work package", object.workPackage],
    ["Model status", object.modelStatus === "modelled" ? "Modelled" : "No model object"],
    ["IFC class", object.ifcClass ?? ""],
    ["GlobalId", object.globalId ?? ""],
  ]

  const details = (
    <div ref={pane}>
      <div className="flex h-11 items-center justify-between gap-3 bg-[var(--pims-band)] px-3">
        <input
          placeholder="Search..."
          aria-label="Search properties"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className="h-7 w-44 rounded-[2px] border border-[var(--pims-border)] bg-white px-2 text-[13px] outline-none"
        />
        <label className="flex items-center gap-2 text-[13px]">
          <input type="checkbox" checked={hideBlanks} onChange={(e) => setHideBlanks(e.target.checked)} className="accent-[var(--pims-accent)]" />
          Hide blanks
        </label>
      </div>
      <Section title="Details">
        {general.filter(([l, v]) => shows(l, v)).map(([label, value]) => (
          <Property key={label} label={label}>
            {value}
          </Property>
        ))}
      </Section>
      <Section title="Engineering Attributes" testId="engineering-attributes">
        {object.attributes
          .filter((a) => shows(a.label, formatValue(a.value, a.unit)) || pendingByKey.has(a.key) || editing === a.key)
          .map((a) => {
            const change = pendingByKey.get(a.key)
            return (
              <Property
                key={a.key}
                label={a.unit ? `${a.label} (${a.unit})` : a.label}
                required={a.required}
                testId={`attr-${a.key}`}
                marked={focus === a.key}
                onSelect={() => onFocusAttribute(a.key)}
              >
                {editing === a.key ? (
                  <form
                    className="flex flex-wrap items-center gap-2"
                    onSubmit={(e) => {
                      e.preventDefault()
                      void submit(a)
                    }}
                  >
                    <input
                      autoFocus
                      data-testid={`edit-${a.key}`}
                      aria-label={a.label}
                      value={draft}
                      onChange={(e) => setDraft(e.target.value)}
                      className="h-7 w-28 rounded-[2px] border border-[var(--pims-accent)] px-2 text-[13px] outline-none tabular"
                    />
                    <span className="text-[var(--pims-muted)]">{a.unit}</span>
                    <button type="submit" className="h-7 rounded-[3px] bg-[var(--pims-accent)] px-2.5 whitespace-nowrap text-white" data-testid={`submit-${a.key}`} data-guide="submit edit">
                      Submit for approval
                    </button>
                    <button type="button" className="h-7 rounded-[3px] bg-[#9aa3ad] px-2.5 whitespace-nowrap text-white" onClick={() => setEditing(null)}>
                      Cancel
                    </button>
                  </form>
                ) : (
                  <div
                    className="flex min-h-6 items-center gap-2"
                    data-blank-required={(a.required && a.value === null && !a.notApplicable) || undefined}
                    data-guide={a.required && a.value === null && !a.notApplicable ? "blank-attribute" : undefined}
                  >
                    <span className="tabular" data-testid={`value-${a.key}`}>
                      {formatValue(a.value, a.unit)}
                    </span>
                    {a.required && a.value === null && !a.notApplicable && <span className="text-[var(--pims-muted)] italic">No value</span>}
                    {a.notApplicable && (
                      <Badge tone="muted">
                        N/A{a.notApplicable.confirmed ? ` confirmed by ${a.notApplicable.confirmedBy}` : ", not confirmed"}
                      </Badge>
                    )}
                    {change && (
                      <Badge tone="pending" testId={`pending-${a.key}`}>
                        Pending approval: {formatValue(change.newValue, change.unit)} by {change.submittedBy}
                      </Badge>
                    )}
                    {!change && (
                      <button
                        type="button"
                        aria-label={`Edit ${a.label}`}
                        data-testid={`edit-button-${a.key}`}
                        data-guide={(a.required && a.value === null) || focus === a.key ? "submit edit" : "edit"}
                        data-guide-lead
                        onClick={() => {
                          setEditing(a.key)
                          setDraft(a.value === null ? "" : String(a.value))
                          setResult(null)
                        }}
                        className="ml-auto rounded p-1 text-[var(--pims-accent)] hover:bg-[var(--pims-hover)]"
                      >
                        <Pencil className="size-3.5" />
                      </button>
                    )}
                  </div>
                )}
                {/* A submit's answer lasts while the change waits for the approver; a refusal until the next edit. */}
                {result?.attribute === a.key && (result.status !== 200 || change) && (
                  <div className="mt-1 mb-0.5">
                    <Notice tone={result.status === 200 ? "ok" : "error"} testId="submit-result" guide="answer">
                      <span data-status={result.status}>{result.message}</span>
                    </Notice>
                  </div>
                )}
              </Property>
            )
          })}
      </Section>
      <Section title="Aliases">
        {object.aliases.map((a) => (
          <Property key={a.alias} label={a.type.replace("_", " ")}>
            {a.alias} <span className="text-[var(--pims-muted)]">({a.source})</span>
          </Property>
        ))}
      </Section>
    </div>
  )

  const documents = (
    <div>
      {opened && (
        <div className="p-2">
          <Notice testId="document-opened">Sent {opened} to the Document Register.</Notice>
        </div>
      )}
      <TabTable
        testId="object-documents"
        rows={object.documents}
        rowKey={(d) => `${d.type}:${d.number}`}
        empty="No documents linked."
        columns={[
          { header: "Document Type", width: "18%", cell: (d) => d.type },
          {
            header: "Document No.",
            width: "28%",
            cell: (d) => (
              <button
                type="button"
                className="text-left text-[var(--pims-link)] hover:underline"
                onClick={() => {
                  setOpened(d.number)
                  onOpenDocument(d.number)
                }}
              >
                {d.number}
              </button>
            ),
          },
          { header: "Title", cell: (d) => d.title ?? <span className="text-[var(--pims-danger)]">Not found in the DMS</span> },
          { header: "Rev", width: "7%", cell: (d) => d.revision ?? "" },
          { header: "Status", width: "18%", cell: (d) => d.status ?? "" },
        ]}
      />
    </div>
  )

  const related = (
    <TabTable
      rows={object.related}
      rowKey={(r) => `${r.relation}:${r.tag}`}
      empty="No related objects."
      columns={[
        { header: "Relation", width: "20%", cell: (r) => r.relation },
        {
          header: "Tag No",
          width: "30%",
          cell: (r) => (
            <button type="button" className="text-[var(--pims-link)] hover:underline" onClick={() => onOpenTag(r.tag)}>
              {r.tag}
            </button>
          ),
        },
        { header: "Description", cell: (r) => describe(r.tag) },
      ]}
    />
  )

  const workflows = (
    <div className="flex flex-col gap-3 p-2">
      <h3 className="px-1 text-[14px] font-semibold">Workflows</h3>
      <TabTable
        rows={pending}
        rowKey={(c) => c._id}
        empty="No change waiting for approval."
        columns={[
          { header: "Workflow", width: "22%", cell: () => "Attribute change" },
          { header: "Attribute", cell: (c) => c.label },
          { header: "Proposed", cell: (c) => <span className="tabular">{formatValue(c.newValue, c.unit)}</span> },
          { header: "Step", cell: () => <Badge tone="pending">Waiting for approver</Badge> },
          { header: "Submitted", cell: (c) => `${c.submittedBy}, ${formatTime(c.submittedAt)}` },
        ]}
      />
      <h3 className="px-1 text-[14px] font-semibold">Completion activities</h3>
      <TabTable
        rows={activities}
        rowKey={(a) => a.activityId}
        empty="The completions system holds no activities for this tag."
        columns={[
          { header: "Activity", width: "24%", cell: (a) => a.activityId },
          { header: "Type", width: "12%", cell: (a) => a.kind },
          { header: "Title", cell: (a) => a.title },
          {
            header: "Status",
            width: "12%",
            cell: (a) => <Badge tone={a.status === "Complete" ? "ok" : a.status === "Blocked" ? "danger" : "muted"}>{a.status}</Badge>,
          },
          { header: "Planned", width: "11%", cell: (a) => formatDate(a.planned) },
          { header: "Completed", width: "11%", cell: (a) => formatDate(a.completed) },
        ]}
      />
    </div>
  )

  const logEntries = (
    <TabTable
      testId="log-entries"
      rows={log}
      rowKey={(e) => e._id}
      empty="No log entries."
      columns={[
        { header: "When", width: "16%", cell: (e) => <span className="tabular">{formatTime(e.at)}</span> },
        { header: "Who", width: "15%", cell: (e) => e.actor },
        { header: "Action", width: "17%", cell: (e) => e.action },
        { header: "Attribute", cell: (e) => e.label },
        { header: "Old value", width: "12%", cell: (e) => <span className="tabular">{formatValue(e.oldValue, e.unit) || "(blank)"}</span> },
        { header: "New value", width: "12%", cell: (e) => <span className="tabular">{formatValue(e.newValue, e.unit)}</span> },
        { header: "Comment", cell: (e) => e.comment ?? "" },
      ]}
    />
  )

  return (
    <div className="flex min-h-0 flex-1 flex-col" data-testid="object-detail" data-tag={object.tag}>
      <div className="flex h-10 shrink-0 items-center justify-center gap-5 border-b border-[var(--pims-border)] text-[var(--pims-accent)]">
        <ChevronLeft className="size-4" aria-hidden />
        <ChevronRight className="size-4" aria-hidden />
        <button type="button" onClick={() => void onReload()} className="flex items-center gap-1 text-[13px]">
          <RotateCw className="size-3.5" /> Reload
        </button>
      </div>
      <div className="grid shrink-0 grid-cols-4 gap-x-5 gap-y-2 px-3 pt-3 pb-3">
        <HeaderField label="Object Type" value={object.objectType} />
        <HeaderField label="Name / Tag No" value={object.tag} testId="detail-tag" />
        <HeaderField label="Org Unit" value={`JIC - ${object.area}`} />
        <HeaderField label="Component Type" value={object.equipmentClassName} />
        <HeaderField label="Description" value={object.description} />
        <HeaderField label="System" value={object.system} />
        <HeaderField label="Sub-system" value={object.subsystem} />
        <HeaderField label="Parent" value={object.related.find((r) => r.relation === "Parent")?.tag ?? ""} />
      </div>
      <div className="flex shrink-0 gap-2 px-3 pb-3">
        <button type="button" className="h-7 rounded-[3px] border border-[var(--pims-accent)] px-2.5 text-[13px] text-[var(--pims-accent)]" onClick={() => setTab("log")}>
          Audit Trail
        </button>
        <button type="button" className="h-7 rounded-[3px] border border-[var(--pims-accent)] px-2.5 text-[13px] text-[var(--pims-accent)]" onClick={() => setTab("documents")}>
          Documents
        </button>
      </div>
      <DetailTabs
        label="Object"
        value={tab}
        onValueChange={setTab}
        tabs={[
          { value: "details", label: "Details", content: details },
          { value: "documents", label: `Documents (${object.documents.length})`, content: documents },
          { value: "related", label: "Related Objects", content: related },
          { value: "activities", label: "Activities & Workflows", content: workflows },
          { value: "log", label: "Log Entries", content: logEntries },
        ]}
      />
    </div>
  )
}

function HeaderField({ label, value, testId }: { label: string; value: string; testId?: string }) {
  return (
    <label className="flex min-w-0 flex-col gap-1 text-[12.5px]">
      <span className="truncate">{label}</span>
      <span className="flex h-8 items-center truncate rounded-[2px] border border-[var(--pims-border)] px-2 text-[13px]" data-testid={testId}>
        {value}
      </span>
    </label>
  )
}
