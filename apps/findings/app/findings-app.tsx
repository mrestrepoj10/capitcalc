"use client"

import { AttributeKey, DocumentId, TagId, type PanelStatus, type SelectionTarget } from "@capitcalc/contract"
import { usePanel, usePopupSignIn, type SelectResult, type SessionView } from "@capitcalc/pims-ui"
import { Tabs, TabsList, TabsPanel, TabsTab } from "@ui-sdk/react/tabs"
import { LogOut, X } from "lucide-react"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"

import { Dashboards } from "@/app/dashboards"
import { FindingDetail } from "@/app/finding-detail"
import { ProvenanceView } from "@/app/provenance"
import { formatRunTime, formatUnit, formatValue, GROUP_LABEL, GroupGlyph, kindTitle, ReviewMark, SYSTEM_LABEL } from "@/app/ui"
import { callJson } from "@/lib/fetch"
import { SIGNIN_MESSAGE } from "@/lib/signin"
import type { Finding, Group, Review, RuleId, Run, TagValues } from "@/lib/types"

type Tab = "findings" | "dashboards" | "provenance"
const GROUPS: Group[] = ["confirmed", "gap", "uncertain", "not_assessable", "cleared"]

export function FindingsApp({ shellOrigin, initialSession, initialRun }: { shellOrigin: string | null; initialSession: SessionView; initialRun: Run | null }) {
  const [session, setSession] = useState(initialSession)
  const [run, setRun] = useState(initialRun)
  const [reviews, setReviews] = useState<Review[]>([])
  const [tab, setTab] = useState<Tab>("findings")
  const [group, setGroup] = useState<Group | "all">("all")
  const [rule, setRule] = useState<RuleId | "all">("all")
  const [context, setContext] = useState<string | null>(null)
  const [onlyContext, setOnlyContext] = useState(false)
  const [selected, setSelected] = useState<string | null>(null)
  const [note, setNote] = useState<string | null>(null)
  const signedIn = session.state === "signed-in"
  const pending = useRef<{ tag: string; attribute: string | null } | null>(null)
  const turn = useRef(0)

  const loadReviews = useCallback(async () => {
    const res = await callJson<Review[]>("/api/reviews")
    if (res.ok) setReviews(res.body)
  }, [])

  // Reviews change in other windows (another persona); keep them current while signed in.
  useEffect(() => {
    if (!signedIn) return
    const first = setTimeout(loadReviews, 0)
    const timer = setInterval(loadReviews, 8000)
    return () => {
      clearTimeout(first)
      clearInterval(timer)
    }
  }, [signedIn, loadReviews])

  const status: PanelStatus = {
    auth: signedIn ? { state: "signed-in", persona: { displayName: session.displayName } } : { state: "signed-out" },
    health: "ok",
    ...(run ? { freshness: { syncedAt: Date.parse(`${run.run.started}Z`), sourceVersion: `Validation run ${formatRunTime(run.run.started)}, ${run.run.eclVersion.split(" (")[0]}` } } : {}),
  }

  /** A tag from another panel: its findings, the one about the attribute in context first, or a note that the run raised none for it. */
  const openTag = useCallback(
    async (text: string, attribute: string | null, current: Run): Promise<SelectResult> => {
      const mine = ++turn.current
      const own = current.findings.filter((f) => f.tag === text || f.tag === text.toUpperCase())
      if (own.length) {
        const first = own.find((f) => attribute && f.attribute?.key === attribute) ?? own[0]!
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
        setNote(`${text} is in no finding of this run and the register has no record of it.`)
        return { handled: false, reason: res.status === 404 ? `no finding and no register record for ${text}` : res.error }
      }
      setContext(res.body.tag)
      setOnlyContext(true)
      setSelected(null)
      setNote(`No findings for ${res.body.tag} in this run. Its values and their provenance are under Provenance.`)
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
  })

  const { signIn, signOut, error: signInError } = usePopupSignIn(SIGNIN_MESSAGE, async (next) => {
    if (next.state === "signed-out") {
      setSession(next)
      setRun(null)
      setReviews([])
      setSelected(null)
      setContext(null)
      return
    }
    const res = await callJson<Run>("/api/run")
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

  const shown = useMemo(
    () => (run?.findings ?? []).filter((f) => (group === "all" || f.group === group) && (rule === "all" || f.rule === rule) && (!onlyContext || f.tag === context)),
    [run, group, rule, onlyContext, context]
  )
  const counts = useMemo(() => {
    const base = (run?.findings ?? []).filter((f) => (rule === "all" || f.rule === rule) && (!onlyContext || f.tag === context))
    return { all: base.length, ...Object.fromEntries(GROUPS.map((g) => [g, base.filter((f) => f.group === g).length])) } as Record<Group | "all", number>
  }, [run, rule, onlyContext, context])
  const reviewOf = useMemo(() => {
    const map = new Map<string, Review>()
    for (const r of [...reviews].reverse()) map.set(r.findingId, r) // newest wins
    return map
  }, [reviews])
  const finding = run?.findings.find((f) => f.id === selected) ?? null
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
            <button type="button" onClick={signIn} className="press h-7 rounded-md bg-foreground px-4 font-medium text-background">
              Sign in
            </button>
            {signInError && <p className="text-warn">{signInError}</p>}
          </div>
        </div>
      ) : (
        <>
          <RunStrip run={run} role={role!} onSignOut={signOut} />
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
              <div className="flex shrink-0 items-center gap-2 border-b border-border bg-warn-tint px-3 py-1.5 text-warn" role="status" data-testid="notice">
                <span className="flex-1">{note}</span>
                <button type="button" onClick={() => setNote(null)} aria-label="Dismiss" className="grid size-5 place-items-center rounded-[3px] hover:bg-background/60">
                  <X className="size-3" aria-hidden />
                </button>
              </div>
            )}
            <TabsPanel value="findings" className="flex min-h-0 flex-1 flex-col">
              <div className="flex shrink-0 flex-wrap items-center gap-1.5 border-b border-border px-3 py-2" data-testid="filters">
                {(["all", ...GROUPS] as const).map((g) => (
                  <button
                    key={g}
                    type="button"
                    onClick={() => setGroup(g)}
                    aria-pressed={group === g}
                    data-testid={`chip-${g}`}
                    className={`press inline-flex h-6 items-center gap-1.5 rounded-full border px-2.5 ${group === g ? "border-foreground bg-foreground text-background" : "border-border-strong bg-background text-foreground hover-muted"}`}
                  >
                    {g !== "all" && <GroupGlyph group={g} />}
                    {g === "all" ? "All" : GROUP_LABEL[g]}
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
              <FindingList findings={shown} selected={selected} context={context} reviewOf={reviewOf} onChoose={choose} />
              {finding && (
                <FindingDetail
                  key={finding.id}
                  finding={finding}
                  run={run}
                  history={reviews.filter((r) => r.findingId === finding.id)}
                  onChanged={loadReviews}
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
 * The run the findings came from, kept apart from the findings (RFP 3.4): when it ran and how it
 * is refreshed on the first line, the source versions it read on the second.
 */
function RunStrip({ run, role, onSignOut }: { run: Run; role: string; onSignOut: () => void }) {
  const v = run.run.sourceVersions
  const [refresh, keeps] = run.run.refresh.split("; ")
  return (
    <header className="flex shrink-0 flex-col gap-0.5 border-b border-border bg-rail px-3 py-1.5 whitespace-nowrap" data-testid="run-strip">
      <div className="flex min-w-0 items-center gap-3">
        <span className="text-muted-foreground">
          Run <b className="num font-medium text-foreground">{formatRunTime(run.run.started)}</b>
        </span>
        <span className="min-w-0 truncate text-muted-foreground" data-testid="refresh" title={keeps ? `${refresh}; ${keeps}` : refresh}>
          Refresh <b className="font-medium text-foreground">{refresh}</b>
        </span>
        <span className="ml-auto flex shrink-0 items-center gap-2 text-muted-foreground">
          <span className={`rounded-[3px] px-1.5 text-[11px] leading-[18px] ${role === "Read only" ? "bg-warn-tint text-warn" : "bg-muted"}`} data-testid="role">
            {role}
          </span>
          <button type="button" onClick={onSignOut} aria-label="Sign out" className="press hover-muted -my-1 grid size-6 place-items-center rounded-[4px] hover:text-foreground">
            <LogOut className="size-3.5" aria-hidden />
          </button>
        </span>
      </div>
      <div className="flex min-w-0 items-center gap-3 overflow-hidden text-[11px] text-muted-foreground" data-testid="source-versions">
        <span>
          Register <b className="font-medium text-foreground">{v["Asset register"]}</b>
        </span>
        <span>
          DMS <b className="font-medium text-foreground">{v["DMS"]}</b>
        </span>
        <span>
          P&amp;ID <b className="font-medium text-foreground">{v["P&ID database"]}</b>
        </span>
        <span data-testid="ecl-version">
          ECL <b className="font-medium text-foreground">{run.run.eclVersion.split(" (")[0]}</b>
        </span>
      </div>
    </header>
  )
}

function FindingList({
  findings,
  selected,
  context,
  reviewOf,
  onChoose,
}: {
  findings: Finding[]
  selected: string | null
  context: string | null
  reviewOf: Map<string, Review>
  onChoose: (f: Finding) => void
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
  }, [selected])
  if (!findings.length) return <p className="flex-1 px-3 py-4 text-muted-foreground">No findings match these filters.</p>
  return (
    <div ref={list} role="listbox" aria-label="Findings" className="relative min-h-0 flex-1 snap-y snap-mandatory overflow-auto" data-testid="finding-list">
      {findings.map((f) => {
        const review = reviewOf.get(f.id)
        const values = f.attribute && f.sources.length > 0
        return (
          <div
            key={f.id}
            role="option"
            aria-selected={f.id === selected}
            tabIndex={0}
            data-finding={f.id}
            data-tag={f.tag}
            onClick={() => onChoose(f)}
            onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), onChoose(f))}
            className={`flex min-h-[50px] cursor-default snap-start items-center gap-3 border-b border-border px-3 py-1.5 outline-none focus-visible:bg-muted ${f.id === selected ? "bg-muted" : "hover-muted"} ${f.tag === context ? "ctx-row" : ""}`}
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
                  <span
                    key={s.system}
                    data-testid={`cell-${s.system}`}
                    className={`flex w-[68px] flex-col rounded-[4px] border px-1.5 py-0.5 ${s.differs ? "border-bad-edge bg-bad-tint" : "border-transparent"}`}
                  >
                    <small className={`text-[10px] ${s.differs ? "text-bad" : "text-faint-foreground"}`}>{SYSTEM_LABEL[s.system]}</small>
                    <b className={`num truncate font-medium ${s.value === null ? "font-normal text-faint-foreground" : ""}`}>{formatValue(s.value)}</b>
                  </span>
                ))}
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}
