"use client"

import {
  DocumentId,
  OrderId,
  TagId,
  type PanelStatus,
  type SelectionTarget,
} from "@capitcalc/contract"
import {
  usePanel,
  usePopupSignIn,
  type SelectResult,
  type SessionView,
} from "@capitcalc/pims-ui"
import { Tabs, TabsList, TabsPanel, TabsTab } from "@ui-sdk/react/tabs"
import { ChevronRight, LogOut, X } from "lucide-react"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"

import { MaterialDetailView } from "@/app/material-detail"
import {
  ClearanceMark,
  CtxPill,
  EscalationMark,
  formatDate,
  formatDays,
  MILESTONE_STYLE,
  MilestoneStrip,
  RecordMark,
  RiskMark,
} from "@/app/ui"
import { callJson } from "@/lib/fetch"
import { SIGNIN_MESSAGE } from "@/lib/signin"
import type {
  Escalation,
  MaterialDetail,
  MaterialRow,
  OrderRow,
  Summary,
} from "@/lib/types"

type Tab = "watch" | "subsystems" | "orders"
type Watch = "all" | "late" | "at-risk" | "unknown"
type Context = { kind: "tag" | "order"; id: string } | null

/** A system or sub-system arrives as its code or with its name ("21", "21 Liquid Pumping", "21-01 Liquid Pump Module A"). */
const codeOf = (id: string) => id.trim().split(/\s+/)[0]!
/** A system's code has no dash; a sub-system's does ("21-01"). */
const isSystem = (id: string) => !codeOf(id).includes("-")

export function TrackingApp({
  shellOrigin,
  initialSession,
  initialSummary,
}: {
  shellOrigin: string | null
  initialSession: SessionView
  initialSummary: Summary | null
}) {
  const [session, setSession] = useState(initialSession)
  const [summary, setSummary] = useState(initialSummary)
  const [tab, setTab] = useState<Tab>("watch")
  const [watch, setWatch] = useState<Watch>("all")
  const [subsystem, setSubsystem] = useState<string | null>(null)
  const [po, setPo] = useState<string | null>(null)
  /** An installation activity from the schedule: the material lines it installs (RFP 3.3, activity context with its tags). */
  const [activity, setActivity] = useState<{ id: string; rows: MaterialRow[] } | null>(null)
  const [rows, setRows] = useState<MaterialRow[] | null>(null)
  const [detail, setDetail] = useState<MaterialDetail | null>(null)
  const [context, setContext] = useState<Context>(null)
  /** An incoming tag narrows the list to it; a material chosen here only marks it. */
  const [onlyContext, setOnlyContext] = useState(false)
  const [escalations, setEscalations] = useState<Escalation[]>([])
  const [note, setNote] = useState<string | null>(null)
  const signedIn = session.state === "signed-in"
  const pending = useRef<SelectionTarget | null>(null)
  const turn = useRef(0)

  const loadEscalations = useCallback(async () => {
    const res = await callJson<Escalation[]>("/api/escalations")
    if (res.ok) setEscalations(res.body)
  }, [])
  // Escalations change in other windows (another persona); keep them current while signed in.
  useEffect(() => {
    if (!signedIn) return
    const first = setTimeout(loadEscalations, 0)
    const timer = setInterval(loadEscalations, 8000)
    return () => {
      clearTimeout(first)
      clearInterval(timer)
    }
  }, [signedIn, loadEscalations])

  const procurement = summary?.feeds.find((f) => f.feed === "procurement")
  const status: PanelStatus = {
    auth: signedIn
      ? { state: "signed-in", persona: { displayName: session.displayName } }
      : { state: "signed-out" },
    health: "ok",
    ...(procurement
      ? {
          freshness: {
            syncedAt: Date.parse(`${procurement.asOf}T00:00:00Z`),
            sourceVersion: `Procurement ${formatDate(procurement.asOf)}`,
          },
        }
      : {}),
  }

  /** Rows of one system, one sub-system or one purchase order, from this app's server. */
  const loadRows = useCallback(
    async (scope: { system: string } | { subsystem: string } | { po: string }) => {
      setRows(null)
      const query =
        "system" in scope
          ? `system=${encodeURIComponent(scope.system)}`
          : "subsystem" in scope
            ? `subsystem=${encodeURIComponent(scope.subsystem)}`
            : `po=${encodeURIComponent(scope.po)}`
      const res = await callJson<MaterialRow[]>(`/api/materials?${query}`)
      if (res.ok) setRows(res.body)
    },
    []
  )

  const showOrder = useCallback(
    (number: string) => {
      setTab("orders")
      setPo(number)
      setDetail(null)
      void loadRows({ po: number })
    },
    [loadRows]
  )
  /** A sub-system by its name, or a system ("21 Liquid Pumping") with every sub-system under it. */
  const showSubsystem = useCallback(
    (name: string) => {
      setTab("subsystems")
      setSubsystem(name)
      void loadRows(isSystem(name) ? { system: codeOf(name) } : { subsystem: name })
    },
    [loadRows]
  )

  /** A selection from another panel: a tag opens its material, an order its lines, a system its sub-system. */
  const apply = useCallback(
    async (
      target: SelectionTarget,
      current: Summary
    ): Promise<SelectResult> => {
      const mine = ++turn.current
      if (target.kind !== "activity") setActivity(null)
      if (target.kind === "tag") {
        const res = await callJson<MaterialDetail>(
          `/api/materials/${encodeURIComponent(target.id)}`
        )
        if (mine !== turn.current)
          return {
            handled: false,
            reason: "a later selection replaced this one",
          }
        if (!res.ok) {
          setNote(
            `The procurement feed holds no material record for ${target.id}. Its supply-chain status is unknown, not confirmed.`
          )
          return {
            handled: false,
            reason:
              res.status === 404
                ? `no material record for ${target.id} in the procurement feed`
                : res.error,
          }
        }
        setContext({ kind: "tag", id: res.body.tag })
        setOnlyContext(true)
        setDetail(res.body)
        setNote(null)
        return { handled: true }
      }
      if (target.kind === "order") {
        if (!current.orders.some((o) => o.po === target.id))
          return {
            handled: false,
            reason: `no purchase order ${target.id} in the procurement feed`,
          }
        setContext({ kind: "order", id: target.id })
        setNote(null)
        showOrder(target.id)
        return { handled: true }
      }
      if (target.kind === "activity") {
        const res = await callJson<MaterialRow[]>(
          `/api/materials?activity=${encodeURIComponent(target.id)}`
        )
        if (mine !== turn.current)
          return { handled: false, reason: "a later selection replaced this one" }
        if (!res.ok) return { handled: false, reason: res.error }
        if (!res.body.length)
          return {
            handled: false,
            reason: `no material line in the procurement feed is installed by ${target.id}`,
          }
        setDetail(null)
        setNote(null)
        setActivity({ id: target.id, rows: res.body })
        return { handled: true }
      }
      if (target.kind === "system") {
        const code = codeOf(target.id)
        const system = isSystem(target.id)
        const match = current.subsystems.find((s) =>
          s.subsystem.startsWith(system ? `${code}-` : `${code} `)
        )
        if (!match)
          return {
            handled: false,
            reason: `no ${system ? "system" : "sub-system"} ${target.id} in the procurement feed`,
          }
        setDetail(null)
        setNote(null)
        showSubsystem(system ? target.id : match.subsystem)
        return { handled: true }
      }
      return {
        handled: false,
        reason: `material tracking selects by tag, purchase order, sub-system or installation activity; not by ${target.kind}`,
      }
    },
    [showOrder, showSubsystem]
  )

  const { broadcast } = usePanel({
    id: "tracking",
    title: "Material tracking",
    kind: "derived",
    shellOrigin,
    status,
    onSelect: (target) => {
      if (!signedIn || !summary) {
        pending.current = target
        return {
          handled: false,
          reason:
            "not signed in to Material tracking; selection kept for after sign-in",
        }
      }
      return apply(target, summary)
    },
    onClear: () => {
      turn.current++
      pending.current = null
      setContext(null)
      setOnlyContext(false)
      setDetail(null)
      setActivity(null)
      setSubsystem(null)
      setPo(null)
      setNote(null)
    },
  })

  const {
    signIn,
    signOut,
    error: signInError,
  } = usePopupSignIn(SIGNIN_MESSAGE, async (next) => {
    if (next.state === "signed-out") {
      setSession(next)
      setSummary(null)
      setDetail(null)
      setRows(null)
      setContext(null)
      setEscalations([])
      return
    }
    const res = await callJson<Summary>("/api/summary")
    if (res.ok) setSummary(res.body)
    setSession(next)
  })

  // A selection that arrived before sign-in, once the summary is in.
  useEffect(() => {
    if (!signedIn || !summary || !pending.current) return
    const target = pending.current
    pending.current = null
    void apply(target, summary)
  }, [signedIn, summary, apply])

  /** A material chosen here: its tag becomes the shared context and its record opens. */
  const open = useCallback(
    async (row: Pick<MaterialRow, "materialId" | "tag">) => {
      const mine = ++turn.current
      setContext({ kind: "tag", id: row.tag })
      setOnlyContext(false)
      setNote(null)
      broadcast({ kind: "tag", id: TagId.parse(row.tag) })
      const res = await callJson<MaterialDetail>(
        `/api/materials/${encodeURIComponent(row.materialId)}`
      )
      if (res.ok && mine === turn.current) setDetail(res.body)
    },
    [broadcast]
  )
  const chooseOrder = (number: string) => {
    setContext({ kind: "order", id: number })
    broadcast({ kind: "order", id: OrderId.parse(number) })
    showOrder(number)
  }

  const escalationOf = useMemo(() => {
    const map = new Map<string, Escalation>()
    for (const e of [...escalations].reverse()) map.set(e.materialId, e) // newest wins
    return map
  }, [escalations])

  const labels = useMemo(
    () =>
      Object.fromEntries(
        (summary?.milestones ?? []).map((m) => [m.key, m.label])
      ),
    [summary]
  )
  // A permission, not a control: says what this persona may do here.
  const role = !signedIn
    ? null
    : session.canApprove
      ? "Can escalate and agree"
      : session.canSubmit
        ? "Can escalate"
        : "Read only"

  if (!signedIn || !summary) {
    return (
      <div className="flex h-full flex-col" data-testid="tracking">
        <span className="sr-only" data-testid="auth-state">
          Signed out
        </span>
        <div className="grid flex-1 place-items-center bg-rail">
          <div className="flex flex-col items-center gap-3 text-center">
            <p className="text-[14px] font-semibold">
              Sign in to Material tracking
            </p>
            <p className="max-w-72 text-muted-foreground">
              Tag and material status from purchase order to verification, with
              what is late or at risk against its need date.
            </p>
            <button
              type="button"
              onClick={signIn}
              data-guide="sign-in"
              className="press h-7 rounded-md bg-foreground px-4 font-medium text-background"
            >
              Sign in
            </button>
            {signInError && <p className="text-warn">{signInError}</p>}
          </div>
        </div>
      </div>
    )
  }

  const c = summary.counts
  const watched = summary.watch.filter(
    (r) =>
      (watch === "all" ||
        (watch === "unknown"
          ? r.risk.status === "Unknown"
          : r.risk.exposure === watch)) &&
      (!onlyContext || context?.kind !== "tag" || r.tag === context.id)
  )

  return (
    <div className="flex h-full flex-col" data-testid="tracking">
      <span className="sr-only" data-testid="auth-state">
        Signed in as {session.displayName}
      </span>
      <FeedStrip
        summary={summary}
        who={session.displayName}
        role={role!}
        onSignOut={signOut}
      />
      {note && (
        <div
          className="flex shrink-0 items-center gap-2 border-b border-border bg-warn-tint px-3 py-1.5 text-warn"
          role="status"
          data-testid="notice"
        >
          <span className="flex-1">{note}</span>
          <button
            type="button"
            onClick={() => setNote(null)}
            aria-label="Dismiss"
            className="grid size-5 place-items-center rounded-[3px] hover:bg-background/60"
          >
            <X className="size-3" aria-hidden />
          </button>
        </div>
      )}
      {detail ? (
        <MaterialDetailView
          key={detail.materialId}
          material={detail}
          summary={summary}
          escalation={escalationOf.get(detail.materialId) ?? null}
          onChanged={loadEscalations}
          onBack={() => setDetail(null)}
          onOpenTag={(tag) => broadcast({ kind: "tag", id: TagId.parse(tag) })}
          onOpenOrder={chooseOrder}
          onOpenDocument={(number) =>
            broadcast({ kind: "document", id: DocumentId.parse(number) })
          }
        />
      ) : activity ? (
        <section
          aria-label="Activity"
          className="flex min-h-0 flex-1 flex-col"
          data-testid="activity-view"
          data-activity={activity.id}
        >
          <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-b border-border px-3 py-2">
            <button
              type="button"
              onClick={() => setActivity(null)}
              className="press hover-muted rounded-[4px] px-1.5 text-muted-foreground"
              data-testid="activity-back"
              data-guide="watch-list"
              data-guide-lead
            >
              ← List
            </button>
            <span>
              Installed by <b className="font-mono font-medium">{activity.id}</b>
            </span>
            <span className="num text-muted-foreground">
              {activity.rows.length} material {activity.rows.length === 1 ? "line" : "lines"}
            </span>
          </div>
          <StateTable rows={activity.rows} summary={summary} context={context} onOpen={open} />
        </section>
      ) : (
        <Tabs
          value={tab}
          onValueChange={(v) => v && setTab(v as Tab)}
          className="flex min-h-0 flex-1 flex-col"
        >
          <TabsList
            aria-label="View"
            className="flex h-9 shrink-0 items-center gap-4 border-b border-border px-3"
          >
            {(
              [
                ["watch", "Late and at risk", c.late + c.atRisk],
                ["subsystems", "Sub-systems", summary.subsystems.length],
                ["orders", "Orders", summary.orders.length],
              ] as const
            ).map(([value, label, n]) => (
              <TabsTab
                key={value}
                value={value}
                data-testid={`tab-${value}`}
                data-guide={value === "watch" && tab !== "watch" ? "watch-list" : undefined}
                data-guide-lead={(value === "watch" && tab !== "watch") || undefined}
                className="-mb-px flex h-9 items-center gap-1.5 border-b-2 border-transparent text-[12px] text-muted-foreground outline-none hover:text-foreground focus-visible:text-foreground data-selected:border-foreground data-selected:font-medium data-selected:text-foreground"
              >
                {label}
                <span className="num rounded-[3px] bg-muted px-1 text-[11px]">
                  {n}
                </span>
              </TabsTab>
            ))}
            {context && onlyContext && (
              <span className="ml-auto flex items-center gap-1.5">
                <span className="text-muted-foreground">Only</span>
                <CtxPill text={context.id} />
                <button
                  type="button"
                  onClick={() => setOnlyContext(false)}
                  aria-label="Show every material"
                  data-testid="clear-context"
                  className="press hover-muted grid size-5 place-items-center rounded-[3px] text-muted-foreground"
                >
                  <X className="size-3" aria-hidden />
                </button>
              </span>
            )}
          </TabsList>

          <TabsPanel value="watch" className="flex min-h-0 flex-1 flex-col">
            <div
              className="grid shrink-0 grid-cols-4 border-b border-border"
              data-testid="tiles"
            >
              <Tile
                id="late"
                label="Late for need date"
                value={c.late}
                detail={`forecast after required-on-site`}
                active={watch === "late"}
                onClick={() => setWatch(watch === "late" ? "all" : "late")}
              />
              <Tile
                id="at-risk"
                label="At risk"
                value={c.atRisk}
                detail={`${c.risk["On hold"]} on hold, ${c.risk["At risk"]} under ${summary.threshold} d`}
                active={watch === "at-risk"}
                onClick={() =>
                  setWatch(watch === "at-risk" ? "all" : "at-risk")
                }
              />
              <Tile
                id="unknown"
                label="Unknown"
                value={c.risk.Unknown}
                detail={`${c.record["Missing records"]} missing, ${c.record["Conflicting reports"]} conflicting`}
                active={watch === "unknown"}
                onClick={() =>
                  setWatch(watch === "unknown" ? "all" : "unknown")
                }
              />
              <Tile
                id="clearance"
                label="Not cleared"
                value={c.clearance.Outstanding + c.clearance.Unknown}
                detail={`${c.clearance.Outstanding} outstanding, ${c.clearance.Unknown} unknown`}
                onClick={() => setTab("subsystems")}
              />
            </div>
            <MaterialList
              rows={watched}
              labels={labels}
              context={context}
              escalationOf={escalationOf}
              onOpen={open}
              empty={
                onlyContext && context?.kind === "tag"
                  ? `${context.id} is neither late, at risk nor unknown.`
                  : "Nothing matches."
              }
            />
          </TabsPanel>

          <TabsPanel
            value="subsystems"
            className="flex min-h-0 flex-1 flex-col"
          >
            <div className="flex shrink-0 items-center gap-2 border-b border-border px-3 py-2">
              <select
                value={subsystem ?? ""}
                onChange={(e) =>
                  e.target.value && showSubsystem(e.target.value)
                }
                aria-label="Sub-system"
                data-testid="subsystem-select"
                className="h-6 max-w-80 rounded-full border border-border-strong bg-background px-2"
              >
                <option value="">Choose a sub-system</option>
                {subsystem && isSystem(subsystem) && (
                  <option value={subsystem}>System {subsystem}</option>
                )}
                {summary.subsystems.map((s) => (
                  <option key={s.subsystem} value={s.subsystem}>
                    {s.subsystem} ({s.materials}
                    {s.late + s.atRisk
                      ? `, ${s.late + s.atRisk} late or at risk`
                      : ""}
                    )
                  </option>
                ))}
              </select>
              <MilestoneLegend />
            </div>
            {subsystem ? (
              <StateTable
                rows={rows}
                summary={summary}
                context={context}
                onOpen={open}
              />
            ) : (
              <SubsystemList summary={summary} onChoose={showSubsystem} />
            )}
          </TabsPanel>

          <TabsPanel value="orders" className="flex min-h-0 flex-1 flex-col">
            {po ? (
              <>
                <OrderHeader
                  order={summary.orders.find((o) => o.po === po)!}
                  onBack={() => setPo(null)}
                />
                <StateTable
                  rows={rows}
                  summary={summary}
                  context={context}
                  onOpen={open}
                />
              </>
            ) : (
              <OrderList orders={summary.orders} onChoose={chooseOrder} />
            )}
          </TabsPanel>
        </Tabs>
      )}
    </div>
  )
}

/** Where every status comes from and how fresh it is: each feed's as-of date, and the rules (RFP 3.5: derived-view freshness). */
function FeedStrip({
  summary,
  who,
  role,
  onSignOut,
}: {
  summary: Summary
  who: string
  role: string
  onSignOut: () => void
}) {
  const label = {
    procurement: "Procurement",
    schedule: "Schedule",
    completions: "Completions",
  } as const
  // Feeds that share an as-of date read as one clause, so the strip fits a narrow panel without
  // hiding a feed; the persona and its rights never truncate.
  const same = summary.feeds.every((f) => f.asOf === summary.feeds[0]?.asOf)
  return (
    <header
      className="flex h-9 shrink-0 items-center gap-3 border-b border-border bg-rail px-3 whitespace-nowrap"
      data-testid="feed-strip"
    >
      <span className="flex min-w-0 items-center gap-3 overflow-hidden">
        {same ? (
          <span
            className="truncate text-muted-foreground"
            title={summary.feeds.map((f) => f.source).join("\n")}
            data-testid="feeds"
          >
            {summary.feeds.map((f, i) => (
              <span key={f.feed} data-testid={`feed-${f.feed}`}>
                {i ? (i === summary.feeds.length - 1 ? " and " : ", ") : ""}
                {i ? label[f.feed].toLowerCase() : label[f.feed]}
              </span>
            ))}{" "}
            <b className="num font-medium text-foreground">
              as of {formatDate(summary.feeds[0]!.asOf)}
            </b>
          </span>
        ) : (
          summary.feeds.map((f) => (
            <span
              key={f.feed}
              className="truncate text-muted-foreground"
              title={f.source}
              data-testid={`feed-${f.feed}`}
            >
              {label[f.feed]}{" "}
              <b className="num font-medium text-foreground">
                as of {formatDate(f.asOf)}
              </b>
            </span>
          ))
        )}
        <span
          className="shrink-0 text-muted-foreground max-[520px]:hidden"
          title={summary.rules
            .map((r) => `${r.id} ${r.status}: ${r.when}`)
            .join("\n")}
          data-testid="rules"
        >
          Rules <b className="font-mono font-medium text-foreground">M-01–M-07</b>
        </span>
      </span>
      <span className="ml-auto flex shrink-0 items-center gap-2 text-muted-foreground" data-testid="who">
        <span>{who}</span>
        <span
          className={`rounded-[3px] px-1.5 text-[11px] leading-[18px] ${role === "Read only" ? "bg-warn-tint text-warn" : "bg-muted"}`}
          data-testid="role"
        >
          {role}
        </span>
        <button
          type="button"
          onClick={onSignOut}
          aria-label="Sign out"
          data-guide="sign-in"
          className="press hover-muted grid size-6 place-items-center rounded-[4px] hover:text-foreground"
        >
          <LogOut className="size-3.5" aria-hidden />
        </button>
      </span>
    </header>
  )
}

function Tile({
  id,
  label,
  value,
  detail,
  active,
  onClick,
}: {
  id: string
  label: string
  value: number
  detail: string
  active?: boolean
  onClick: () => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active ?? false}
      data-testid={`tile-${id}`}
      className={`press flex min-w-0 flex-col items-start gap-0.5 border-r border-border px-3 py-2 text-left last:border-r-0 ${active ? "bg-muted" : "hover-muted"}`}
    >
      <span className="text-[11px] text-muted-foreground">{label}</span>
      <b
        className="num text-[20px] leading-6 font-semibold tracking-[-0.02em]"
        data-testid="tile-value"
      >
        {value}
      </b>
      <span className="w-full truncate text-[11px] text-faint-foreground">
        {detail}
      </span>
    </button>
  )
}

/** Rows of one purchase order that say the same thing (status, need and arrival dates, sub-system). */
type Run = { key: string; rows: MaterialRow[] }
const runKey = (r: MaterialRow) =>
  [r.po, r.risk.status, r.requiredOnSite, r.forecastOnSite, r.subsystem].join("|")
/** Three or more lines of an order with the same status and dates read as one fact: one group row. */
function runsOf(rows: MaterialRow[]): Run[] {
  const runs: Run[] = []
  for (const r of rows) {
    const last = runs.at(-1)
    if (last && last.key === runKey(r)) last.rows.push(r)
    else runs.push({ key: runKey(r), rows: [r] })
  }
  return runs.flatMap((run) =>
    run.rows.length >= 3 ? [run] : run.rows.map((r) => ({ key: r.materialId, rows: [r] }))
  )
}

function MaterialList({
  rows,
  labels,
  context,
  escalationOf,
  onOpen,
  empty,
}: {
  rows: MaterialRow[]
  labels: Record<string, string>
  context: Context
  escalationOf: Map<string, Escalation>
  onOpen: (row: MaterialRow) => void
  empty: string
}) {
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set())
  const runs = useMemo(() => runsOf(rows), [rows])
  if (!rows.length)
    return <p className="flex-1 px-3 py-4 text-muted-foreground">{empty}</p>
  const inContext = (r: MaterialRow) =>
    context?.kind === "tag" && context.id === r.tag
  return (
    <div
      role="listbox"
      aria-label="Materials"
      className="min-h-0 flex-1 overflow-auto"
      data-testid="watch-list"
      // The guide points at the row of the tag in context; at the list while none is.
      data-guide="watch-list"
      data-guide-lead
    >
      {runs.map((run) => {
        if (run.rows.length === 1)
          return (
            <MaterialItem
              key={run.key}
              row={run.rows[0]!}
              labels={labels}
              selected={inContext(run.rows[0]!)}
              escalation={escalationOf.get(run.rows[0]!.materialId)}
              onOpen={onOpen}
            />
          )
        const first = run.rows[0]!
        const expanded = open.has(run.key) || run.rows.some(inContext)
        return (
          <div
            key={run.key}
            role="group"
            aria-label={`${first.po}, ${run.rows.length} lines`}
            data-testid="watch-group"
            data-po={first.po}
            data-count={run.rows.length}
          >
            <button
              type="button"
              aria-expanded={expanded}
              onClick={() =>
                setOpen((s) => {
                  const next = new Set(s)
                  if (next.has(run.key)) next.delete(run.key)
                  else next.add(run.key)
                  return next
                })
              }
              className="hover-muted flex min-h-[50px] w-full cursor-default items-center gap-3 border-b border-border px-3 py-1.5 text-left outline-none focus-visible:bg-muted"
            >
              <span className="flex w-full max-w-[600px] min-w-0 flex-col gap-0.5">
                <span className="flex min-w-0 items-center gap-2">
                  <RiskMark status={first.risk.status} />
                  <span className="shrink-0 font-mono text-[11.5px] font-medium">
                    {first.po}
                  </span>
                  <span className="num shrink-0 rounded-[3px] bg-muted px-1 text-[11px]">
                    {run.rows.length} lines
                  </span>
                  <span className="truncate text-muted-foreground">
                    {run.rows.map((r) => r.tag).join(", ")}
                  </span>
                </span>
                <span className="flex min-w-0 items-center gap-2 pl-[22px] text-[11px] text-muted-foreground">
                  <ChevronRight
                    className={`-ml-[18px] size-3 shrink-0 transition-transform duration-150 motion-reduce:transition-none ${expanded ? "rotate-90" : ""}`}
                    aria-hidden
                  />
                  <Dates row={first} />
                </span>
              </span>
            </button>
            {expanded &&
              run.rows.map((r) => (
                <MaterialItem
                  key={r.materialId}
                  row={r}
                  labels={labels}
                  selected={inContext(r)}
                  escalation={escalationOf.get(r.materialId)}
                  onOpen={onOpen}
                  nested
                />
              ))}
          </div>
        )
      })}
    </div>
  )
}

/** Need date, arrival, slip and sub-system: the second line of a material or a group. */
function Dates({ row: r }: { row: MaterialRow }) {
  return (
    <>
      <span className="num shrink-0">
        needed {formatDate(r.requiredOnSite)}, arrives{" "}
        {formatDate(r.forecastOnSite)}
      </span>
      {r.daysLate !== null && r.daysLate > 0 && (
        <b className="num shrink-0 font-medium text-bad">
          {formatDays(r.daysLate)}
        </b>
      )}
      <span className="truncate">{r.subsystem}</span>
    </>
  )
}

function MaterialItem({
  row: r,
  labels,
  selected,
  escalation: e,
  onOpen,
  nested = false,
}: {
  row: MaterialRow
  labels: Record<string, string>
  selected: boolean
  escalation: Escalation | undefined
  onOpen: (row: MaterialRow) => void
  nested?: boolean
}) {
  return (
    <div
      role="option"
      aria-selected={selected}
      data-guide={selected ? "watch-list" : undefined}
      tabIndex={0}
      data-material={r.materialId}
      data-tag={r.tag}
      data-status={r.risk.status}
      onClick={() => onOpen(r)}
      onKeyDown={(ev) =>
        (ev.key === "Enter" || ev.key === " ") && (ev.preventDefault(), onOpen(r))
      }
      className={`hover-muted flex cursor-default items-center gap-3 border-b border-border py-1.5 pr-3 outline-none focus-visible:bg-muted ${nested ? "min-h-[34px] pl-8" : "min-h-[50px] pl-3"} ${selected ? "ctx-row" : ""}`}
    >
      <div className="flex w-full max-w-[600px] min-w-0 flex-col gap-0.5">
        <span className="flex min-w-0 items-center gap-2">
          <RiskMark status={r.risk.status} />
          <span className="shrink-0 font-mono text-[11.5px] font-medium">
            {r.tag}
          </span>
          <span className="truncate text-muted-foreground">{r.description}</span>
          <RecordMark status={r.record} />
          {e && <EscalationMark escalation={e} />}
        </span>
        {/* A line inside a group shares the group's order, dates and sub-system. */}
        {!nested && (
          <span className="flex min-w-0 items-center gap-2 pl-[22px] text-[11px] text-muted-foreground">
            <span className="shrink-0 font-mono">{r.po}</span>
            <Dates row={r} />
          </span>
        )}
      </div>
      <MilestoneStrip milestones={r.milestones} labels={labels} />
    </div>
  )
}

function MilestoneLegend() {
  return (
    <span className="ml-auto flex items-center gap-2.5 text-[11px] text-muted-foreground max-[640px]:hidden">
      {(
        Object.keys(MILESTONE_STYLE) as Array<keyof typeof MILESTONE_STYLE>
      ).map((k) => (
        <span key={k} className="flex items-center gap-1">
          <i
            className={`block h-2.5 w-3 rounded-[2px] border ${MILESTONE_STYLE[k].cls}`}
            aria-hidden
          />
          {MILESTONE_STYLE[k].word}
        </span>
      ))}
    </span>
  )
}

function SubsystemList({
  summary,
  onChoose,
}: {
  summary: Summary
  onChoose: (s: string) => void
}) {
  return (
    <div className="min-h-0 flex-1 overflow-auto" data-testid="subsystem-list">
      <table className="w-full border-separate border-spacing-0 text-left">
        <thead className="sticky top-0 bg-background text-[11px] text-faint-foreground">
          <tr>
            {[
              "Sub-system",
              "Materials",
              "Late",
              "At risk",
              "Unknown",
              "Not cleared",
              "Next need",
            ].map((h, i) => (
              <th
                key={h}
                className={`h-7 border-b border-border px-3 font-normal ${i ? "text-right" : ""}`}
              >
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {summary.subsystems.map((s) => (
            <tr
              key={s.subsystem}
              onClick={() => onChoose(s.subsystem)}
              className="hover-muted h-7 cursor-default"
              data-subsystem={s.subsystem}
            >
              <td className="border-b border-border px-3">{s.subsystem}</td>
              <td className="num border-b border-border px-3 text-right">
                {s.materials}
              </td>
              <td
                className={`num border-b border-border px-3 text-right ${s.late ? "font-medium text-bad" : "text-faint-foreground"}`}
              >
                {s.late}
              </td>
              <td
                className={`num border-b border-border px-3 text-right ${s.atRisk ? "font-medium text-warn" : "text-faint-foreground"}`}
              >
                {s.atRisk}
              </td>
              <td
                className={`num border-b border-border px-3 text-right ${s.unknown ? "" : "text-faint-foreground"}`}
              >
                {s.unknown}
              </td>
              <td
                className={`num border-b border-border px-3 text-right ${s.notCleared ? "" : "text-faint-foreground"}`}
              >
                {s.notCleared}
              </td>
              <td className="num border-b border-border px-3 text-right text-muted-foreground">
                {s.nextNeed ? formatDate(s.nextNeed) : ""}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/** Every tag of a sub-system or an order with its reported states (RFP 3.5: receipt, inspection, installation, verification). */
function StateTable({
  rows,
  summary,
  context,
  onOpen,
}: {
  rows: MaterialRow[] | null
  summary: Summary
  context: Context
  onOpen: (r: MaterialRow) => void
}) {
  const short: Record<string, string> = {
    po_acknowledged: "PO",
    fabrication_complete: "Fab",
    inspection_released: "Insp",
    shipped: "Ship",
    received: "Recv",
    receiving_inspection: "RI",
    installed: "Inst",
    verified: "Ver",
  }
  if (!rows)
    return <p className="flex-1 px-3 py-4 text-muted-foreground">Loading…</p>
  return (
    <div className="min-h-0 flex-1 overflow-auto" data-testid="state-table">
      <table className="w-full border-separate border-spacing-0 text-left">
        <thead className="sticky top-0 z-[1] bg-background text-[11px] text-faint-foreground">
          <tr>
            <th className="h-7 border-b border-border px-3 font-normal">Tag</th>
            {summary.milestones.map((m) => (
              <th
                key={m.key}
                title={`${m.label} (${m.source})`}
                className="h-7 w-9 border-b border-border px-0.5 text-center font-normal"
              >
                {short[m.key]}
              </th>
            ))}
            <th className="h-7 border-b border-border px-3 font-normal">
              Clearance
            </th>
            <th className="h-7 border-b border-border px-3 font-normal">
              Status
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr
              key={r.materialId}
              onClick={() => onOpen(r)}
              data-material={r.materialId}
              data-tag={r.tag}
              className="hover-muted h-7 cursor-default"
            >
              {/* The context mark sits on the first cell: a pseudo-element on a row would become a cell of its own. */}
              <td
                className={`max-w-56 truncate border-b border-border px-3 ${context?.kind === "tag" && context.id === r.tag ? "ctx-row" : ""}`}
                title={r.description}
              >
                <span className="font-mono text-[11.5px]">{r.tag}</span>
              </td>
              {summary.milestones.map((m) => {
                const s = r.milestones[m.key]
                return (
                  <td
                    key={m.key}
                    className="border-b border-border text-center"
                    data-milestone={m.key}
                    data-status={s}
                  >
                    <i
                      title={`${m.label}: ${MILESTONE_STYLE[s].word}`}
                      className={`mx-auto block h-2.5 w-3 rounded-[2px] border ${MILESTONE_STYLE[s].cls}`}
                    />
                  </td>
                )
              })}
              <td className="border-b border-border px-3">
                <ClearanceMark status={r.clearance} />
              </td>
              <td className="border-b border-border px-3">
                <span className="flex items-center gap-2">
                  <RiskMark status={r.risk.status} />
                  <RecordMark status={r.record} />
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function OrderList({
  orders,
  onChoose,
}: {
  orders: OrderRow[]
  onChoose: (po: string) => void
}) {
  return (
    <div className="min-h-0 flex-1 overflow-auto" data-testid="order-list">
      <table className="w-full border-separate border-spacing-0 text-left">
        <thead className="sticky top-0 bg-background text-[11px] text-faint-foreground">
          <tr>
            {[
              "PO",
              "Vendor",
              "Package",
              "Stage",
              "Behind plan",
              "Late or at risk",
            ].map((h, i) => (
              <th
                key={h}
                className={`h-7 border-b border-border px-3 font-normal ${i > 3 ? "text-right" : ""}`}
              >
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {orders
            .filter((o) => o.materials > 0)
            .map((o) => (
              <tr
                key={o.po}
                onClick={() => onChoose(o.po)}
                className="hover-muted h-7 cursor-default"
                data-po={o.po}
              >
                <td className="border-b border-border px-3 font-mono text-[11.5px]">
                  {o.po}
                </td>
                <td className="max-w-40 truncate border-b border-border px-3">
                  {o.vendor}
                </td>
                <td className="max-w-56 truncate border-b border-border px-3 text-muted-foreground">
                  {o.subsystem}
                </td>
                <td className="border-b border-border px-3">{o.stage}</td>
                <td
                  className={`num border-b border-border px-3 text-right ${o.daysLate ? "text-warn" : "text-faint-foreground"}`}
                >
                  {o.daysLate ? `${o.daysLate} d` : "0"}
                </td>
                <td
                  className={`num border-b border-border px-3 text-right ${o.late + o.atRisk ? "font-medium text-bad" : "text-faint-foreground"}`}
                >
                  {o.late + o.atRisk}
                </td>
              </tr>
            ))}
        </tbody>
      </table>
    </div>
  )
}

function OrderHeader({
  order,
  onBack,
}: {
  order: OrderRow
  onBack: () => void
}) {
  return (
    <div
      className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-b border-border px-3 py-2"
      data-testid="order-header"
      data-po={order.po}
    >
      <button
        type="button"
        onClick={onBack}
        className="press hover-muted rounded-[4px] px-1.5 text-muted-foreground"
      >
        ← Orders
      </button>
      <b className="font-mono font-medium">{order.po}</b>
      <span>{order.vendor}</span>
      <span className="text-muted-foreground">{order.subsystem}</span>
      <span className="text-muted-foreground">
        {order.stage}
        {order.daysLate ? `, ${order.daysLate} d behind plan` : ""}
      </span>
      <span className="text-muted-foreground">
        Vendor data book {order.vendorDataBookStatus.toLowerCase()}
      </span>
    </div>
  )
}
