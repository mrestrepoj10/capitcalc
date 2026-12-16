"use client"

import { AttributeKey, DocumentId, TagId, type PanelStatus, type SelectionTarget } from "@capitcalc/contract"
import { usePanel, usePopupSignIn, type SelectResult, type SessionView } from "@capitcalc/pims-ui"
import { Tabs, TabsList, TabsPanel, TabsTab } from "@ui-sdk/react/tabs"
import { Check, LogOut, RefreshCw, X } from "lucide-react"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"

import { Dashboards } from "@/app/dashboards"
import { FindingDetail } from "@/app/finding-detail"
import { ProvenanceView } from "@/app/provenance"
import { ResolvedDetail, resolvedOf, type Resolved } from "@/app/resolved-detail"
import { formatRunTime, formatUnit, formatValue, GROUP_LABEL, GroupGlyph, kindTitle, ReviewMark, runTimeMs, SYSTEM_LABEL } from "@/app/ui"
import { callJson } from "@/lib/fetch"
import { SIGNIN_MESSAGE } from "@/lib/signin"
import { subjectOf, type Finding, type Group, type Notification, type Review, type RuleId, type RunView, type TagValues } from "@/lib/types"

type Tab = "findings" | "dashboards" | "provenance"
const GROUPS: Group[] = ["confirmed", "gap", "uncertain", "not_assessable", "cleared"]
/** The list's filter: a class of the latest run's findings, or the findings an on-demand run resolved. */
type Filter = Group | "resolved" | "all"
type Note = { text: string; tone: "warn" | "ok" }
const warn = (text: string): Note => ({ text, tone: "warn" })

export function FindingsApp({ shellOrigin, initialSession, initialRun }: { shellOrigin: string | null; initialSession: SessionView; initialRun: RunView | null }) {
  const [session, setSession] = useState(initialSession)
  const [run, setRun] = useState(initialRun)
  const [reviews, setReviews] = useState<Review[]>([])
  const [notifications, setNotifications] = useState<Notification[]>([])
  const [changed, setChanged] = useState<string[]>([])
  const [running, setRunning] = useState(false)
  const [tab, setTab] = useState<Tab>("findings")
  const [group, setGroup] = useState<Filter>("all")
  const [rule, setRule] = useState<RuleId | "all">("all")
  const [context, setContext] = useState<string | null>(null)
  const [onlyContext, setOnlyContext] = useState(false)
  const [selected, setSelected] = useState<string | null>(null)
  const [note, setNote] = useState<Note | null>(null)
  const signedIn = session.state === "signed-in"
  const pending = useRef<{ tag: string; attribute: string | null } | null>(null)
  const turn = useRef(0)

  /** Reviews, notifications and the sources' versions change in other windows and panels; keep them current while signed in. */
  const shownRun = useRef(initialRun?.number ?? null)
  useEffect(() => {
    shownRun.current = run?.number ?? null
  }, [run])
  const loadLive = useCallback(async () => {
    const [r, n, s] = await Promise.all([callJson<Review[]>("/api/reviews"), callJson<Notification[]>("/api/notifications"), callJson<{ run: number; changed: string[] }>("/api/sources")])
    if (r.ok) setReviews(r.body)
    if (n.ok) setNotifications(n.body)
    if (s.ok) setChanged(s.body.changed)
    // A run recorded in another window, or the workspace's reset back to the nightly run.
    if (s.ok && shownRun.current !== null && s.body.run !== shownRun.current) {
      const next = await callJson<RunView>("/api/run")
      if (next.ok) setRun(next.body)
    }
  }, [])

  useEffect(() => {
    if (!signedIn) return
    const first = setTimeout(loadLive, 0)
    const timer = setInterval(loadLive, 8000)
    return () => {
      clearTimeout(first)
      clearInterval(timer)
    }
  }, [signedIn, loadLive])

  /** Re-run the comparison on what the sources publish now (RFP 3.4 step 7); the server decides who may. */
  async function rerun() {
    setRunning(true)
    const res = await callJson<{ status: "ran" | "unchanged"; number: number; resolved?: number; raised?: number }>("/api/runs", {})
    if (res.ok && res.body.status === "ran") {
      const next = await callJson<RunView>("/api/run")
      if (next.ok) setRun(next.body)
      const { resolved = 0, raised = 0 } = res.body
      setNote({ text: `Run ${res.body.number}: ${resolved} ${resolved === 1 ? "finding" : "findings"} resolved, ${raised} raised. Unresolved findings are as they were.`, tone: "ok" })
    } else if (res.ok) {
      setNote(warn(`No source changed since run ${res.body.number}; nothing to re-run.`))
    } else {
      setNote(warn(`${res.status === 403 ? "Refused" : "Not run"}: ${res.error}`))
    }
    await loadLive()
    setRunning(false)
  }

  const status: PanelStatus = {
    auth: signedIn ? { state: "signed-in", persona: { displayName: session.displayName } } : { state: "signed-out" },
    health: "ok",
    ...(run ? { freshness: { syncedAt: runTimeMs(run.run.started), sourceVersion: `Validation run ${run.number}, ${formatRunTime(run.run.started)}, ${run.run.eclVersion.split(" (")[0]}` } } : {}),
  }

  /** A tag from another panel: its findings, the one about the attribute in context first, or a note that the run raised none for it. */
  const openTag = useCallback(
    async (text: string, attribute: string | null, current: RunView): Promise<SelectResult> => {
      const mine = ++turn.current
      const own = [...current.findings.map((f) => ({ id: f.id, tag: f.tag, key: f.attribute?.key })), ...resolvedOf(current).map((r) => ({ id: r.findingId, tag: r.tag, key: r.key }))].filter((f) => f.tag === text || f.tag === text.toUpperCase())
      if (own.length) {
        const first = own.find((f) => attribute && f.key === attribute) ?? own[0]!
        setContext(first.tag)
        setOnlyContext(true)
        setGroup("all")
        setRule("all")
        setSelected(first.id)
        setNote(null)
        return { handled: true }
      }
      const res = await callJson<TagValues>(`/api/tags/${encodeURIComponent(text)}`)
      if (mine !== turn.current) return { handled: false, reason: "a later selection replaced this one" }
      if (!res.ok) {
        setNote(warn(`${text} is in no finding of this run and the register has no record of it.`))
        return { handled: false, reason: res.status === 404 ? `no finding and no register record for ${text}` : res.error }
      }
      setContext(res.body.tag)
      setOnlyContext(true)
      setSelected(null)
      setNote(warn(`No findings for ${res.body.tag} in this run. Its values and their provenance are under Provenance.`))
      return { handled: true }
    },
    []
  )

  const { broadcast } = usePanel({
    id: "findings",
    title: "Validation findings",
    kind: "derived",
    shellOrigin,
    status,
    onSelect: (target: SelectionTarget, selection) => {
      if (target.kind !== "tag") return { handled: false, reason: `validation findings select by tag; a ${target.kind} is not a finding` }
      if (!signedIn || !run) {
        pending.current = { tag: target.id, attribute: selection.attribute ?? null }
        return { handled: false, reason: "not signed in to Validation findings; selection kept for after sign-in" }
      }
      return openTag(target.id, selection.attribute ?? null, run)
    },
    onClear: () => {
      turn.current++
      pending.current = null
      setContext(null)
      setOnlyContext(false)
      setSelected(null)
      setNote(null)
    },
  })

  const { signIn, signOut, error: signInError } = usePopupSignIn(SIGNIN_MESSAGE, async (next) => {
    if (next.state === "signed-out") {
      setSession(next)
      setRun(null)
      setReviews([])
      setNotifications([])
      setSelected(null)
      setContext(null)
      setOnlyContext(false)
      return
    }
    const res = await callJson<RunView>("/api/run")
    if (res.ok) setRun(res.body)
    setSession(next)
  })

  // A selection that arrived before sign-in, once the run is in.
  useEffect(() => {
    if (!signedIn || !run || !pending.current) return
    const { tag, attribute } = pending.current
    pending.current = null
    void openTag(tag, attribute, run)
  }, [signedIn, run, openTag])

  /** A finding chosen here: its tag, with the attribute in question, becomes the shared context, and every panel jumps to it (RFP 3.4 step 3). */
  const choose = (f: Finding) => {
    setSelected(f.id)
    setContext(f.tag)
    setNote(null)
    broadcast({ kind: "tag", id: TagId.parse(f.tag) }, undefined, f.attribute ? AttributeKey.parse(f.attribute.key) : undefined)
  }
  /** A resolved finding chosen here: every panel shows the record whose values now agree (RFP 3.4 step 7). */
  const chooseResolved = (r: Resolved) => {
    setSelected(r.findingId)
    setContext(r.tag)
    setNote(null)
    broadcast({ kind: "tag", id: TagId.parse(r.tag) }, undefined, r.key ? AttributeKey.parse(r.key) : undefined)
  }

  const resolved = useMemo(() => (run ? resolvedOf(run) : []), [run])
  const scoped = useMemo(
    () => ({
      findings: (run?.findings ?? []).filter((f) => (rule === "all" || f.rule === rule) && (!onlyContext || f.tag === context)),
      resolved: resolved.filter((r) => (rule === "all" || r.findingId.startsWith(`${rule}/`)) && (!onlyContext || r.tag === context)),
    }),
    [run, resolved, rule, onlyContext, context]
  )
  const shown = useMemo(
    () => ({ findings: group === "resolved" ? [] : scoped.findings.filter((f) => group === "all" || f.group === group), resolved: group === "all" || group === "resolved" ? scoped.resolved : [] }),
    [scoped, group]
  )
  const counts = {
    all: scoped.findings.length + scoped.resolved.length,
    resolved: scoped.resolved.length,
    ...Object.fromEntries(GROUPS.map((g) => [g, scoped.findings.filter((f) => f.group === g).length])),
  } as Record<Filter, number>
  // Reviews and notifications follow a finding's subject, so a finding a re-run reassessed under another rule keeps them.
  const reviewOf = useMemo(() => {
    const map = new Map<string, Review>()
    for (const r of [...reviews].reverse()) map.set(subjectOf(r.findingId), r) // newest wins
    return map
  }, [reviews])
  const notificationOf = useMemo(() => new Map(notifications.map((n) => [subjectOf(n.findingId), n])), [notifications])
  const finding = run?.findings.find((f) => f.id === selected) ?? null
  const resolvedFinding = finding ? null : (resolved.find((r) => r.findingId === selected) ?? null)
  const role = !signedIn ? null : session.canApprove ? "Can propose and approve" : session.canSubmit ? "Can propose" : "Read only"

  return (
    <div className="flex h-full flex-col" data-testid="findings">
      <span className="sr-only" data-testid="auth-state">
        {signedIn ? `Signed in as ${session.displayName}` : "Signed out"}
      </span>
      {!signedIn || !run ? (
        <div className="grid flex-1 place-items-center bg-rail">
          <div className="flex flex-col items-center gap-3 text-center">
            <p className="text-[14px] font-semibold">Sign in to Validation findings</p>
            <p className="max-w-72 text-muted-foreground">Gaps and discrepancies between the asset register, the datasheets, the P&amp;ID and the class library.</p>
            <button type="button" onClick={signIn} data-guide="sign-in" className="press h-7 rounded-md bg-foreground px-4 font-medium text-background">
              Sign in
            </button>
            {signInError && <p className="text-warn">{signInError}</p>}
          </div>
        </div>
      ) : (
        <>
          <RunStrip run={run} role={role!} changed={changed} running={running} onRerun={rerun} onSignOut={signOut} />
          <Tabs value={tab} onValueChange={(v) => v && setTab(v as Tab)} className="flex min-h-0 flex-1 flex-col">
            <TabsList aria-label="View" className="flex h-9 shrink-0 items-center gap-4 border-b border-border px-3">
              {(
                [
                  ["findings", "Findings", run.findings.length],
                  ["dashboards", "Dashboards", null],
                  ["provenance", "Provenance", null],
                ] as const
              ).map(([value, label, n]) => (
                <TabsTab
                  key={value}
                  value={value}
                  data-testid={`tab-${value}`}
                  className="-mb-px flex h-9 items-center gap-1.5 border-b-2 border-transparent text-[12px] text-muted-foreground outline-none hover:text-foreground focus-visible:text-foreground data-selected:border-foreground data-selected:font-medium data-selected:text-foreground"
                >
                  {label}
                  {n !== null && <span className="num rounded-[3px] bg-muted px-1 text-[11px]">{n}</span>}
                </TabsTab>
              ))}
            </TabsList>
            {note && (
              <div className={`flex shrink-0 items-center gap-2 border-b border-border px-3 py-1.5 ${note.tone === "ok" ? "bg-ok-tint text-ok" : "bg-warn-tint text-warn"}`} role="status" data-testid="notice" data-guide="answer" data-tone={note.tone}>
                <span className="flex-1">{note.text}</span>
                <button type="button" onClick={() => setNote(null)} aria-label="Dismiss" className="grid size-5 place-items-center rounded-[3px] hover:bg-background/60">
                  <X className="size-3" aria-hidden />
                </button>
              </div>
            )}
            <TabsPanel value="findings" className="flex min-h-0 flex-1 flex-col">
              <div className="flex shrink-0 flex-wrap items-center gap-1.5 border-b border-border px-3 py-2" data-testid="filters">
                {(["all", ...GROUPS, ...(counts.resolved ? (["resolved"] as const) : [])] as const).map((g) => (
                  <button
                    key={g}
                    type="button"
                    onClick={() => setGroup(g)}
                    aria-pressed={group === g}
                    data-testid={`chip-${g}`}
                    className={`press inline-flex h-6 items-center gap-1.5 rounded-full border px-2.5 ${group === g ? "border-foreground bg-foreground text-background" : "border-border-strong bg-background text-foreground hover-muted"}`}
                  >
                    {g === "resolved" ? <Check className="size-3 text-ok" aria-hidden /> : g !== "all" && <GroupGlyph group={g} />}
                    {g === "all" ? "All" : g === "resolved" ? "Resolved" : GROUP_LABEL[g]}
                    <b className="num font-medium" data-testid={`count-${g}`}>
                      {counts[g]}
                    </b>
                  </button>
                ))}
                <select
                  value={rule}
                  onChange={(e) => setRule(e.target.value as RuleId | "all")}
                  aria-label="Rule"
                  data-testid="rule-filter"
                  className={`h-6 max-w-48 rounded-full border bg-background px-2 ${rule === "all" ? "border-dashed border-border-strong text-muted-foreground" : "border-foreground"}`}
                >
                  <option value="all">Any rule</option>
                  {run.run.rules.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.id} {r.name}
                    </option>
                  ))}
                </select>
                {onlyContext && context && (
                  <button type="button" onClick={() => setOnlyContext(false)} data-testid="clear-context-filter" className="press hover-muted ml-auto inline-flex h-6 items-center gap-1 rounded-full border border-border-strong px-2.5 text-muted-foreground">
                    Only <span className="font-mono text-foreground">{context}</span>
                    <X className="size-3" aria-hidden />
                  </button>
                )}
              </div>
              <FindingList findings={shown.findings} resolved={shown.resolved} selected={selected} context={context} reviewOf={reviewOf} onChoose={choose} onChooseResolved={chooseResolved} />
              {resolvedFinding && (
                <ResolvedDetail
                  key={resolvedFinding.findingId}
                  resolved={resolvedFinding}
                  notification={notificationOf.get(subjectOf(resolvedFinding.findingId)) ?? null}
                  onOpenTag={(tag) => broadcast({ kind: "tag", id: TagId.parse(tag) })}
                  onClose={() => setSelected(null)}
                />
              )}
              {finding && (
                <FindingDetail
                  key={finding.id}
                  finding={finding}
                  run={run}
                  history={reviews.filter((r) => subjectOf(r.findingId) === subjectOf(finding.id))}
                  notification={notificationOf.get(subjectOf(finding.id)) ?? null}
                  onChanged={loadLive}
                  onOpenTag={(tag) => broadcast({ kind: "tag", id: TagId.parse(tag) })}
                  onOpenDocument={(number) => broadcast({ kind: "document", id: DocumentId.parse(number) })}
                  onClose={() => setSelected(null)}
                />
              )}
            </TabsPanel>
            <TabsPanel value="dashboards" className="min-h-0 flex-1 overflow-auto">
              <Dashboards run={run} />
            </TabsPanel>
            <TabsPanel value="provenance" className="min-h-0 flex-1 overflow-auto">
              <ProvenanceView tag={context} onOpenTag={(tag) => broadcast({ kind: "tag", id: TagId.parse(tag) })} />
            </TabsPanel>
          </Tabs>
        </>
      )}
    </div>
  )
}

/**
 * The run the findings came from, kept apart from the findings (RFP 3.4): which run and when, how
 * findings are refreshed, and the re-run on the first line; the source versions it read on the
 * second. The run number opens the log of every run.
 */
function RunStrip({ run, role, changed, running, onRerun, onSignOut }: { run: RunView; role: string; changed: string[]; running: boolean; onRerun: () => void; onSignOut: () => void }) {
  const [open, setOpen] = useState(false)
  const v = run.run.sourceVersions
  const [refresh, keeps] = run.run.refresh.split("; ")
  const stale = changed.length > 0
  return (
    <header className="flex shrink-0 flex-col border-b border-border bg-rail whitespace-nowrap" data-testid="run-strip">
      <div className="flex min-w-0 flex-col gap-0.5 px-3 py-1.5">
        <div className="flex min-w-0 items-center gap-3">
          <button
            type="button"
            onClick={() => setOpen(!open)}
            aria-expanded={open}
            data-testid="run-number"
            className="press hover-muted -mx-1 rounded-[3px] px-1 text-muted-foreground"
            title="Every run, its time and the source versions it read"
          >
            Run <b className="num font-medium text-foreground">{run.number}</b> · <b className="num font-medium text-foreground" data-testid="run-time">{formatRunTime(run.run.started)}</b>
          </button>
          <span className="min-w-0 truncate text-muted-foreground" data-testid="refresh" title={keeps ? `${refresh}; ${keeps}` : refresh}>
            Refresh <b className="font-medium text-foreground">{refresh}</b>
          </span>
          <span className="ml-auto flex shrink-0 items-center gap-2 text-muted-foreground">
            {stale && (
              <span className="text-[11px] text-warn" data-testid="sources-changed">
                {changed.map((c) => (c === "Asset register" ? "Register" : "P&ID")).join(" and ")} changed
              </span>
            )}
            <button
              type="button"
              onClick={onRerun}
              disabled={running}
              data-testid="rerun"
              data-guide="rerun"
              className={`press inline-flex h-6 items-center gap-1.5 rounded-md px-2 font-medium ${stale ? "bg-foreground text-background" : "border border-border-strong bg-background text-foreground hover-muted"}`}
            >
              <RefreshCw className={`size-3 ${running ? "animate-spin motion-reduce:animate-none" : ""}`} aria-hidden />
              Re-run
            </button>
            <span className={`rounded-[3px] px-1.5 text-[11px] leading-[18px] ${role === "Read only" ? "bg-warn-tint text-warn" : "bg-muted"}`} data-testid="role">
              {role}
            </span>
            <button type="button" onClick={onSignOut} aria-label="Sign out" data-guide="sign-in" className="press hover-muted -my-1 grid size-6 place-items-center rounded-[4px] hover:text-foreground">
              <LogOut className="size-3.5" aria-hidden />
            </button>
          </span>
        </div>
        <div className="flex min-w-0 items-center gap-3 overflow-hidden text-[11px] text-muted-foreground" data-testid="source-versions">
          <span data-testid="version-register">
            Register <b className="font-medium text-foreground">{v["Asset register"]}</b>
          </span>
          <span>
            DMS <b className="font-medium text-foreground">{v["DMS"]}</b>
          </span>
          <span data-testid="version-pid">
            P&amp;ID <b className="font-medium text-foreground">{v["P&ID database"]}</b>
          </span>
          <span data-testid="ecl-version">
            ECL <b className="font-medium text-foreground">{run.run.eclVersion.split(" (")[0]}</b>
          </span>
        </div>
      </div>
      {open && <RunLog run={run} />}
    </header>
  )
}

const VERSION_LABEL: Record<string, string> = { "Asset register": "Register", DMS: "DMS", "P&ID database": "P&ID", ECL: "ECL" }

/** Every run, newest first: when, why, who, what it found, and the source versions it read, the ones new since the run before in bold. */
function RunLog({ run }: { run: RunView }) {
  const runs = [...run.log].reverse()
  return (
    <ol className="fade-in flex max-h-48 flex-col overflow-auto border-t border-border bg-background text-[11.5px] whitespace-normal" data-testid="run-log">
      {runs.map((r, i) => {
        const before = runs[i + 1]
        return (
          <li key={r.number} data-run={r.number} className="flex flex-col gap-0.5 border-b border-border px-3 py-1.5 last:border-b-0">
            <span className="flex flex-wrap items-center gap-x-2">
              <b className="num font-medium">Run {r.number}</b>
              <span className="num">{formatRunTime(r.started)}</span>
              <span className="text-muted-foreground">{r.trigger === "nightly" ? "Nightly" : `On demand, by ${r.byName}`}</span>
              <span className="num ml-auto text-muted-foreground" data-testid="run-counts">
                {r.findings} findings
                {r.trigger !== "nightly" && ` · ${r.resolved.length} resolved · ${r.raised.length} raised`}
              </span>
            </span>
            <span className="flex flex-wrap gap-x-3 text-[11px] text-muted-foreground">
              {Object.entries(r.sourceVersions).map(([source, version]) => {
                const fresh = before && before.sourceVersions[source] !== version
                return (
                  <span key={source} data-fresh={fresh || undefined}>
                    {VERSION_LABEL[source] ?? source} <b className={fresh ? "font-semibold text-foreground" : "font-normal"}>{version}</b>
                  </span>
                )
              })}
            </span>
          </li>
        )
      })}
    </ol>
  )
}

function FindingList({
  findings,
  resolved,
  selected,
  context,
  reviewOf,
  onChoose,
  onChooseResolved,
}: {
  findings: Finding[]
  resolved: Resolved[]
  selected: string | null
  context: string | null
  reviewOf: Map<string, Review>
  onChoose: (f: Finding) => void
  onChooseResolved: (r: Resolved) => void
}) {
  const list = useRef<HTMLDivElement>(null)
  useEffect(() => {
    // Scroll the list only: scrollIntoView would also scroll the shell around this frame.
    const box = list.current
    const row = box?.querySelector<HTMLElement>(`[data-finding="${CSS.escape(selected ?? "")}"]`)
    if (box) box.style.visibility = ""
    if (!box || !row) return
    const reveal = () => {
      if (row.offsetTop < box.scrollTop || row.offsetTop + row.offsetHeight > box.scrollTop + box.clientHeight) box.scrollTop = row.offsetTop
      // Too short for one whole row (the open finding takes the panel): no sliver of a row.
      box.style.visibility = box.clientHeight < row.offsetHeight ? "hidden" : ""
    }
    reveal()
    // The list shrinks when the detail opens or another panel joins the layout: the open finding stays in view.
    const observer = new ResizeObserver(reveal)
    observer.observe(box)
    return () => observer.disconnect()
  }, [selected, resolved.length])
  if (!findings.length && !resolved.length) return <p className="flex-1 px-3 py-4 text-muted-foreground">No findings match these filters.</p>
  const rowClass = (id: string, tag: string) =>
    `flex min-h-[50px] cursor-default snap-start items-center gap-3 border-b border-border px-3 py-1.5 outline-none focus-visible:bg-muted ${id === selected ? "bg-muted" : "hover-muted"} ${tag === context ? "ctx-row" : ""}`
  return (
    <div ref={list} role="listbox" aria-label="Findings" className="relative min-h-0 flex-1 snap-y snap-mandatory overflow-auto" data-testid="finding-list">
      {findings.map((f) => {
        const review = reviewOf.get(subjectOf(f.id))
        const values = f.attribute && f.sources.length > 0
        return (
          <div
            key={f.id}
            role="option"
            aria-selected={f.id === selected}
            tabIndex={0}
            data-finding={f.id}
            data-tag={f.tag}
            data-guide={f.tag === context ? "finding" : undefined}
            onClick={() => onChoose(f)}
            onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), onChoose(f))}
            className={rowClass(f.id, f.tag)}
          >
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span className="flex items-center gap-2">
                <GroupGlyph group={f.group} />
                <b className="truncate font-medium">{kindTitle(f)}</b>
                <span className="font-mono text-[11.5px]">{f.tag}</span>
                {review && <ReviewMark review={review} />}
              </span>
              <span className="flex min-w-0 items-center gap-2 pl-4 text-[11px] text-muted-foreground">
                <span className="shrink-0 font-mono whitespace-nowrap">{f.rule}</span>
                {f.attribute && (
                  <span className="truncate" data-testid="attribute">
                    {f.attribute.label}
                    {f.attribute.unit && ` · ${formatUnit(f.attribute.unit)}`}
                  </span>
                )}
                {!f.attribute && <span className="truncate">{f.summary}</span>}
                {f.po && <span className="shrink-0 font-mono">{f.po}</span>}
              </span>
            </div>
            {values && (
              <div className="flex shrink-0 gap-1">
                {f.sources.map((s) => (
                  <ValueCell key={s.system} system={s.system} value={s.value} differs={s.differs} />
                ))}
              </div>
            )}
          </div>
        )
      })}
      {resolved.map((r) => (
        <div
          key={r.findingId}
          role="option"
          aria-selected={r.findingId === selected}
          tabIndex={0}
          data-finding={r.findingId}
          data-tag={r.tag}
          data-resolved={r.run}
          onClick={() => onChooseResolved(r)}
          onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), onChooseResolved(r))}
          className={rowClass(r.findingId, r.tag)}
        >
          <div className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span className="flex items-center gap-2">
              <Check className="size-2.5 shrink-0 text-ok" strokeWidth={3} aria-hidden />
              <b className="truncate font-medium text-muted-foreground">{r.title}</b>
              <span className="font-mono text-[11.5px]">{r.tag}</span>
              <span className="inline-flex h-[18px] shrink-0 items-center rounded-[4px] border border-ok-edge bg-ok-tint px-1.5 text-[10.5px] font-medium text-ok" data-testid="resolved-mark">
                Resolved, run {r.run}
              </span>
            </span>
            <span className="flex min-w-0 items-center gap-2 pl-4 text-[11px] text-muted-foreground">
              <span className="shrink-0 font-mono whitespace-nowrap">{r.findingId.split("/")[0]}</span>
              {r.label && (
                <span className="truncate">
                  {r.label}
                  {r.unit && ` · ${formatUnit(r.unit)}`}
                </span>
              )}
            </span>
          </div>
          {r.after.length > 0 && (
            <div className="flex shrink-0 gap-1">
              {r.after.map((s) => (
                <ValueCell key={s.system} system={s.system as keyof typeof SYSTEM_LABEL} value={s.value} differs={false} />
              ))}
            </div>
          )}
        </div>
      ))}
    </div>
  )
}

function ValueCell({ system, value, differs }: { system: keyof typeof SYSTEM_LABEL; value: Finding["sources"][number]["value"]; differs: boolean }) {
  return (
    <span data-testid={`cell-${system}`} className={`flex w-[68px] flex-col rounded-[4px] border px-1.5 py-0.5 ${differs ? "border-bad-edge bg-bad-tint" : "border-transparent"}`}>
      <small className={`text-[10px] ${differs ? "text-bad" : "text-faint-foreground"}`}>{SYSTEM_LABEL[system]}</small>
      <b className={`num truncate font-medium ${value === null ? "font-normal text-faint-foreground" : ""}`}>{formatValue(value)}</b>
    </span>
  )
}
