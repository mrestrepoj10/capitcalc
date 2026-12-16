"use client"

import type { ScheduleDetail } from "@capitcalc/backend/types"
import { Tabs, TabsList, TabsPanel, TabsTab } from "@ui-sdk/react/tabs"
import { Box } from "lucide-react"
import { useState, type ReactNode } from "react"

import { p6Date, p6Time } from "@/lib/dates"
import { postJson } from "@/lib/fetch"
import { PROJECTS, type Project } from "@/lib/model"

export type DetailTab = "general" | "status" | "relationships" | "model" | "log"
const TABS: Array<[DetailTab, string]> = [
  ["general", "General"],
  ["status", "Status"],
  ["relationships", "Relationships"],
  ["model", "Model"],
  ["log", "Log"],
]

export function ActivityDetail({
  detail,
  loadingId,
  tab,
  onTab,
  project,
  dataDate,
  onSaved,
  onOpen,
  onShowInModel,
}: {
  detail: ScheduleDetail | null
  loadingId: string | null
  tab: DetailTab
  onTab: (tab: DetailTab) => void
  project: Project
  dataDate: string
  onSaved: () => Promise<void>
  onOpen: (id: string) => void
  onShowInModel: (id: string) => void
}) {
  const [message, setMessage] = useState<{ id: string; ok: boolean; text: string } | null>(null)

  return (
    <section aria-label="Activity details" className="flex h-[36%] min-h-[160px] shrink-0 flex-col border-t-2 border-[var(--p6-border-strong)] bg-white">
      <Tabs value={tab} onValueChange={(v) => v && onTab(v as DetailTab)} className="flex min-h-0 flex-1 flex-col">
        <TabsList aria-label="Activity details" className="flex h-8 shrink-0 items-end gap-0.5 border-b border-[var(--p6-border)] bg-[var(--p6-panel)] px-2">
          {TABS.map(([value, label]) => (
            <TabsTab
              key={value}
              value={value}
              data-testid={`tab-${value}`}
              data-guide={value === "status" ? "save-progress" : undefined}
              data-guide-lead={value === "status" || undefined}
              className="-mb-px h-7 rounded-t-[3px] border border-transparent px-3 text-[12px] text-[var(--p6-muted)] outline-none hover:text-[var(--p6-text)] focus-visible:ring-1 focus-visible:ring-[var(--p6-link)] data-selected:border-[var(--p6-border)] data-selected:border-b-white data-selected:bg-white data-selected:font-semibold data-selected:text-[var(--p6-text)]"
            >
              {label}
            </TabsTab>
          ))}
          {detail && (
            <span className="ml-auto self-center truncate pr-1 text-[12px] text-[var(--p6-muted)]">
              <b className="text-[var(--p6-text)]">{detail.activityId}</b> · {detail.name}
            </span>
          )}
        </TabsList>
        {!detail ? (
          <div className="p-3 text-[var(--p6-muted)]">{loadingId ? `Loading ${loadingId}…` : "Select an activity to see its details."}</div>
        ) : (
          <div data-testid="activity-detail" data-activity={detail.activityId} className="min-h-0 flex-1 overflow-auto">
            <TabsPanel value="general" className="p-3">
              <General d={detail} />
            </TabsPanel>
            <TabsPanel value="status" className="p-3">
              <Status
                d={detail}
                project={project}
                dataDate={dataDate}
                message={message?.id === detail.activityId ? message : null}
                onMessage={setMessage}
                onSaved={onSaved}
              />
            </TabsPanel>
            <TabsPanel value="relationships" className="p-3">
              <Relationships d={detail} onOpen={onOpen} />
            </TabsPanel>
            <TabsPanel value="model" className="p-3">
              <Model d={detail} onShowInModel={onShowInModel} />
            </TabsPanel>
            <TabsPanel value="log" className="p-3">
              <Log d={detail} />
            </TabsPanel>
          </div>
        )}
      </Tabs>
    </section>
  )
}

function Fields({ children }: { children: ReactNode }) {
  return <dl className="grid grid-cols-[repeat(auto-fill,minmax(270px,1fr))] gap-x-6 gap-y-1">{children}</dl>
}

function Field({ label, children, testId }: { label: string; children: ReactNode; testId?: string }) {
  return (
    <div className="flex min-w-0 items-baseline gap-2 border-b border-[var(--p6-border)] py-0.5">
      <dt className="w-[112px] shrink-0 text-[var(--p6-muted)]">{label}</dt>
      <dd className="num min-w-0 truncate" data-testid={testId}>
        {children === null || children === "" ? <span className="text-[var(--p6-faint)]">—</span> : children}
      </dd>
    </div>
  )
}

function CriticalMark({ critical }: { critical: boolean }) {
  return critical ? (
    <span className="inline-flex items-center gap-1 font-semibold text-[var(--p6-bad-text)]">
      <span aria-hidden className="h-[10px] w-[4px] rounded-[1px] bg-[var(--bar-critical)]" />
      Critical
    </span>
  ) : (
    <span>Not critical</span>
  )
}

function General({ d }: { d: ScheduleDetail }) {
  const code = (key: string) => (d.codes[key] ? `${d.codes[key]!.value} · ${d.codes[key]!.description}` : null)
  return (
    <Fields>
      <Field label="Activity ID">{d.activityId}</Field>
      <Field label="WBS">{d.wbs}</Field>
      <Field label="Activity type">{d.type}</Field>
      <Field label="Calendar">{d.calendar}</Field>
      <Field label="Activity status">{d.status}</Field>
      <Field label="Constraint">{d.constraint ? `${d.constraint.type} ${p6Date(d.constraint.date)}` : null}</Field>
      <Field label="SYS · System">{code("SYS")}</Field>
      <Field label="SUB · Sub-system">{code("SUB")}</Field>
      <Field label="STAGE">{code("STAGE")}</Field>
      <Field label="VESSEL">{code("VESSEL")}</Field>
      <Field label="AREA">{code("AREA")}</Field>
      <Field label="Vessel">{d.vessel}</Field>
      <Field label="Work area">{d.workArea}</Field>
      <Field label="Work pack">{d.workPack}</Field>
    </Fields>
  )
}

function Status({
  d,
  project,
  dataDate,
  message,
  onMessage,
  onSaved,
}: {
  d: ScheduleDetail
  project: Project
  dataDate: string
  message: { ok: boolean; text: string } | null
  onMessage: (m: { id: string; ok: boolean; text: string } | null) => void
  onSaved: () => Promise<void>
}) {
  const baseline = d.versions.find((v) => v.version === "baseline")
  const s1 = d.versions.find((v) => v.version === "S1")
  const range = (start: string | null | undefined, finish: string | null | undefined) => (start || finish ? `${p6Date(start) || "—"} → ${p6Date(finish) || "—"}` : null)
  return (
    <div className="flex flex-wrap gap-x-8 gap-y-3">
      <div className="min-w-[300px] flex-1">
        <Fields>
          <Field label="Planned" testId="dates-planned">{range(d.plannedStart, d.plannedFinish)}</Field>
          <Field label="Actual" testId="dates-actual">{range(d.actualStart, d.actualFinish)}</Field>
          <Field label="Remaining (early)" testId="dates-remaining">{range(d.remainingStart, d.remainingFinish)}</Field>
          <Field label="Late">{range(d.lateStart, d.lateFinish)}</Field>
          <Field label="Baseline" testId="dates-baseline">{range(baseline?.start, baseline?.finish)}</Field>
          <Field label="What-if S1" testId="dates-s1">{range(s1?.start, s1?.finish)}</Field>
          <Field label="Duration">{`${d.originalDuration}d original · ${d.remainingDuration}d remaining`}</Field>
          <Field label="Total float" testId="total-float">{d.totalFloat === null ? null : `${d.totalFloat}d`}</Field>
          <Field label="Free float">{d.freeFloat === null ? null : `${d.freeFloat}d`}</Field>
          <Field label="Critical" testId="critical">
            <CriticalMark critical={d.critical} />
          </Field>
        </Fields>
      </div>
      <ProgressForm key={`${d.activityId}:${d.actualStart}:${d.actualFinish}:${d.percentComplete}`} d={d} project={project} dataDate={dataDate} message={message} onMessage={onMessage} onSaved={onSaved} />
    </div>
  )
}

function ProgressForm({
  d,
  project,
  dataDate,
  message,
  onMessage,
  onSaved,
}: {
  d: ScheduleDetail
  project: Project
  dataDate: string
  message: { ok: boolean; text: string } | null
  onMessage: (m: { id: string; ok: boolean; text: string } | null) => void
  onSaved: () => Promise<void>
}) {
  const [actualStart, setActualStart] = useState(d.actualStart ?? "")
  const [actualFinish, setActualFinish] = useState(d.actualFinish ?? "")
  const [percent, setPercent] = useState(String(d.percentComplete))
  const [busy, setBusy] = useState(false)
  const readOnly = project !== "current"
  const projectName = PROJECTS.find((p) => p.value === project)!.label

  async function save(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    onMessage(null)
    const res = await postJson<{ changed: boolean; status: string }>(`/api/activities/${encodeURIComponent(d.activityId)}/progress`, {
      actualStart: actualStart || null,
      actualFinish: actualFinish || null,
      percentComplete: Number(percent),
    })
    setBusy(false)
    if (!res.ok) return onMessage({ id: d.activityId, ok: false, text: `Refused: ${res.error}` })
    onMessage({ id: d.activityId, ok: true, text: res.body.changed ? `Saved. ${d.activityId} is ${res.body.status}.` : `Saved. Nothing changed.` })
    await onSaved()
  }

  const input = "num h-7 rounded-[2px] border border-[var(--p6-border-strong)] bg-white px-1.5 text-[12px] outline-none focus:border-[var(--p6-link)] disabled:bg-[var(--p6-panel)] disabled:text-[var(--p6-muted)]"
  return (
    <form onSubmit={save} className="flex w-[280px] shrink-0 flex-col gap-2 rounded-[3px] border border-[var(--p6-border)] bg-[var(--p6-panel)] p-3" aria-label="Progress update">
      <h3 className="text-[12px] font-semibold">Update progress</h3>
      {readOnly && (
        <p className="text-[var(--p6-muted)]" data-testid="read-only-note">
          {projectName} is a read-only project. Open Current schedule to record progress.
        </p>
      )}
      <fieldset disabled={readOnly || busy} className="flex flex-col gap-1.5">
        <label className="flex items-center justify-between gap-2">
          <span>Actual start</span>
          <input type="date" value={actualStart} max={dataDate} onChange={(e) => setActualStart(e.target.value)} className={`${input} w-[150px]`} data-testid="input-actual-start" />
        </label>
        <label className="flex items-center justify-between gap-2">
          <span>Actual finish</span>
          <input type="date" value={actualFinish} max={dataDate} onChange={(e) => setActualFinish(e.target.value)} className={`${input} w-[150px]`} data-testid="input-actual-finish" />
        </label>
        <label className="flex items-center justify-between gap-2">
          <span>% Complete</span>
          <input type="number" min={0} max={100} step={1} value={percent} onChange={(e) => setPercent(e.target.value)} className={`${input} w-[150px] text-right`} data-testid="input-percent" />
        </label>
        <button
          type="submit"
          data-testid="save-progress"
          data-guide="save-progress"
          className="press mt-1 h-7 self-end rounded-[3px] border border-[var(--p6-link)] bg-[var(--p6-link)] px-3 text-[12px] font-semibold text-white disabled:border-[var(--p6-border-strong)] disabled:bg-[var(--p6-border)] disabled:text-[var(--p6-muted)]"
        >
          {busy ? "Saving…" : "Save"}
        </button>
      </fieldset>
      {message && (
        <p
          role="status"
          data-testid="update-message"
          data-guide="answer"
          className={`rounded-[2px] border px-2 py-1 ${message.ok ? "border-[var(--p6-info-edge)] bg-[var(--p6-info-tint)]" : "border-[var(--p6-bad-edge)] bg-[var(--p6-bad-tint)] text-[var(--p6-bad-text)]"}`}
        >
          {message.text}
        </p>
      )}
    </form>
  )
}

function Relationships({ d, onOpen }: { d: ScheduleDetail; onOpen: (id: string) => void }) {
  const rows = [...d.predecessors.map((r) => ({ ...r, direction: "predecessor" as const })), ...d.successors.map((r) => ({ ...r, direction: "successor" as const }))]
  if (!rows.length) return <p className="text-[var(--p6-muted)]">No relationships.</p>
  return (
    <table className="w-full border-collapse text-[12px]">
      <thead>
        <tr className="bg-[var(--p6-header)] text-left text-[11px]">
          {["", "Activity ID", "Activity Name", "Relationship Type", "Lag", "Start", "Finish", "Total Float", "Critical"].map((h) => (
            <th key={h} className="border border-[var(--p6-border)] px-1.5 py-1 font-semibold">
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr
            key={`${r.direction}:${r.activityId}`}
            data-testid="relationship"
            data-activity={r.activityId}
            data-direction={r.direction}
            className="hover:bg-[var(--p6-hover)]"
          >
            <td className="border border-[var(--p6-border)] px-1.5 text-[var(--p6-muted)]">{r.direction === "predecessor" ? "Predecessor" : "Successor"}</td>
            <td className="border border-[var(--p6-border)] px-1.5">
              <button type="button" className="text-[var(--p6-link)] hover:underline" onClick={() => onOpen(r.activityId)}>
                {r.activityId}
              </button>
            </td>
            <td className="max-w-[280px] truncate border border-[var(--p6-border)] px-1.5" title={r.name}>
              {r.name}
            </td>
            <td className="border border-[var(--p6-border)] px-1.5">{r.type}</td>
            <td className="num border border-[var(--p6-border)] px-1.5 text-right">{r.lag}d</td>
            <td className="num border border-[var(--p6-border)] px-1.5">{p6Date(r.start)}</td>
            <td className="num border border-[var(--p6-border)] px-1.5">{p6Date(r.finish)}</td>
            <td className="num border border-[var(--p6-border)] px-1.5 text-right">{r.totalFloat === null ? "" : `${r.totalFloat}d`}</td>
            <td className="border border-[var(--p6-border)] px-1.5">{r.critical ? <CriticalMark critical /> : ""}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

const SCOPE: Record<ScheduleDetail["link"]["scope"], string> = { work_pack: "Work pack", subsystem: "Sub-system", project: "Project" }

function Model({ d, onShowInModel }: { d: ScheduleDetail; onShowInModel: (id: string) => void }) {
  const l = d.link
  const tone = l.status === "confirmed" ? "border-[var(--p6-info-edge)] bg-[var(--p6-info-tint)]" : "border-[var(--p6-warn-edge)] bg-[var(--p6-warn-tint)]"
  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          data-testid="show-in-model"
          onClick={() => onShowInModel(d.activityId)}
          className="press flex h-7 items-center gap-1.5 rounded-[3px] border border-[var(--p6-border-strong)] bg-white px-2.5 text-[12px] font-semibold hoverable"
        >
          <Box className="size-3.5" aria-hidden />
          Show in model
        </button>
        <span className={`rounded-[2px] border px-1.5 py-0.5 text-[11.5px] ${tone}`} data-testid="link-status">
          {l.status} · {l.provenance}
        </span>
      </div>
      <Fields>
        <Field label="Relation">{l.relation}</Field>
        <Field label="Scope">{SCOPE[l.scope]}</Field>
        <Field label="Work pack">{l.workPack}</Field>
        <Field label="Sub-system">{l.subsystem}</Field>
        <Field label="Model objects">{String(l.modelObjects)}</Field>
        <Field label="Cardinality">{l.cardinality}</Field>
        <Field label="Provenance">{l.provenance === "given" ? "Given (source codes)" : "Derived"}</Field>
        <Field label="Confidence">{`${Math.round(l.confidence * 100)}%`}</Field>
        <Field label="Link status">{l.status}</Field>
      </Fields>
      <Field label="Method">
        <span className="whitespace-normal">{l.method}</span>
      </Field>
      <div>
        <div className="mb-1 text-[var(--p6-muted)]">Tags ({l.tags.length})</div>
        {l.tags.length ? (
          <ul className="flex flex-wrap gap-1" data-testid="link-tags">
            {l.tags.map((t) => (
              <li key={t} className="num rounded-[2px] border border-[var(--p6-border)] bg-[var(--p6-panel)] px-1.5 py-px font-mono text-[11px]">
                {t}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-[var(--p6-faint)]">No tag is named by this activity{l.scope === "subsystem" ? "; it reaches the model through its sub-system" : ""}.</p>
        )}
      </div>
    </div>
  )
}

function Log({ d }: { d: ScheduleDetail }) {
  if (!d.log.length) return <p className="text-[var(--p6-muted)]">No progress updates since the seed.</p>
  return (
    <ul className="flex flex-col gap-2">
      {d.log.map((entry) => (
        <li key={`${entry.at}:${entry.actor}`} data-testid="log-entry" className="rounded-[2px] border border-[var(--p6-border)] px-2 py-1.5">
          <div className="mb-0.5">
            <b>{entry.actor}</b> <span className="num text-[var(--p6-muted)]">{p6Time(entry.at)}</span>
          </div>
          <ul className="num text-[11.5px]">
            {entry.changes.map((c) => (
              <li key={c.field}>
                <span className="text-[var(--p6-muted)]">{c.field}</span> {fmt(c.from)} → <b>{fmt(c.to)}</b>
              </li>
            ))}
          </ul>
        </li>
      ))}
    </ul>
  )
}

function fmt(v: string | number | null): string {
  if (v === null) return "—"
  if (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v)) return p6Date(v)
  return String(v)
}
