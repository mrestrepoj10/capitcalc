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
import { LogOut, X } from "lucide-react"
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
            sourceVersion: `Procurement feed as of ${formatDate(procurement.asOf)}`,
          },
        }
      : {}),
  }

  /** Rows of one sub-system or one purchase order, from this app's server. */
  const loadRows = useCallback(
    async (scope: { subsystem: string } | { po: string }) => {
      setRows(null)
      const query =
        "subsystem" in scope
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
  const showSubsystem = useCallback(
    (name: string) => {
      setTab("subsystems")
      setSubsystem(name)
      void loadRows({ subsystem: name })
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
      if (target.kind === "system") {
        const match = current.subsystems.find(
          (s) =>
            s.subsystem === target.id || s.subsystem.startsWith(`${target.id} `)
        )
        if (!match)
          return {
            handled: false,
            reason: `no sub-system ${target.id} in the procurement feed`,
          }
        setDetail(null)
        setNote(null)
        showSubsystem(match.subsystem)
        return { handled: true }
      }
      return {
        handled: false,
        reason: `material tracking selects by tag, purchase order or sub-system; not by ${target.kind}`,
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
  const role = !signedIn
    ? null
    : session.canApprove
      ? "Escalate, agree"
      : session.canSubmit
        ? "Escalate"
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
                className="-mb-px flex h-9 items-center gap-1.5 border-b-2 border-transparent text-[12px] text-muted-foreground outline-none hover:text-foreground focus-visible:text-foreground data-selected:border-foreground data-selected:font-medium data-selected:text-foreground"
              >
                {label}
                <span className="num rounded-[3px] bg-muted px-1 text-[11px]">
                  {n}
                </span>
              </TabsTab>
            ))}
            {context && (
              <span className="ml-auto flex items-center gap-1.5">
                {onlyContext && (
                  <span className="text-muted-foreground">Only</span>
                )}
                <CtxPill text={context.id} />
                {onlyContext && (
                  <button
                    type="button"
                    onClick={() => setOnlyContext(false)}
                    aria-label="Show every material"
                    data-testid="clear-context"
                    className="press hover-muted grid size-5 place-items-center rounded-[3px] text-muted-foreground"
                  >
                    <X className="size-3" aria-hidden />
                  </button>
                )}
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
  return (
    <header
      className="flex h-9 shrink-0 items-center gap-3 overflow-hidden border-b border-border bg-rail px-3 whitespace-nowrap"
      data-testid="feed-strip"
    >
      {summary.feeds.map((f) => (
        <span
          key={f.feed}
          className="text-muted-foreground max-[760px]:[&:not(:first-child)]:hidden"
          title={f.source}
          data-testid={`feed-${f.feed}`}
        >
          {label[f.feed]}{" "}
          <b className="num font-medium text-foreground">
            as of {formatDate(f.asOf)}
          </b>
        </span>
      ))}
      <span
        className="text-muted-foreground"
        title={summary.rules
          .map((r) => `${r.id} ${r.status}: ${r.when}`)
          .join("\n")}
        data-testid="rules"
      >
        Rules <b className="font-mono font-medium text-foreground">M-01–M-07</b>
      </span>
      <span className="ml-auto flex items-center gap-2 text-muted-foreground">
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
  if (!rows.length)
    return <p className="flex-1 px-3 py-4 text-muted-foreground">{empty}</p>
  return (
    <div
      role="listbox"
      aria-label="Materials"
      className="min-h-0 flex-1 overflow-auto"
      data-testid="watch-list"
    >
      {rows.map((r) => {
        const e = escalationOf.get(r.materialId)
        return (
          <div
            key={r.materialId}
            role="option"
            aria-selected={context?.kind === "tag" && context.id === r.tag}
            tabIndex={0}
            data-material={r.materialId}
            data-tag={r.tag}
            data-status={r.risk.status}
            onClick={() => onOpen(r)}
            onKeyDown={(ev) =>
              (ev.key === "Enter" || ev.key === " ") &&
              (ev.preventDefault(), onOpen(r))
            }
            className={`hover-muted flex min-h-[50px] cursor-default items-center gap-3 border-b border-border px-3 py-1.5 outline-none focus-visible:bg-muted ${context?.kind === "tag" && context.id === r.tag ? "ctx-row" : ""}`}
          >
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span className="flex min-w-0 items-center gap-2">
                <RiskMark status={r.risk.status} />
                <span className="shrink-0 font-mono text-[11.5px] font-medium">
                  {r.tag}
                </span>
                <span className="truncate text-muted-foreground">
                  {r.description}
                </span>
                <RecordMark status={r.record} />
                {e && <EscalationMark escalation={e} />}
              </span>
              <span className="flex min-w-0 items-center gap-2 pl-[22px] text-[11px] text-muted-foreground">
                <span className="shrink-0 font-mono">{r.po}</span>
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
              </span>
            </div>
            <MilestoneStrip milestones={r.milestones} labels={labels} />
          </div>
        )
      })}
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
