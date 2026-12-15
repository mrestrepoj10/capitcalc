"use client"

import type { CmsApprovals, CmsChecksheetDetail, CmsOverview, CmsPunchDetail, CmsRecords } from "@capitcalc/backend/types"
import { DocumentId, SystemId, TagId, type PanelStatus, type SelectionTarget } from "@capitcalc/contract"
import { Grid, Notice, PIMS_CONTEXT, SideRail, ToolButton, TopBar, usePanel, usePopupSignIn, type Filters, type SelectResult, type SessionView } from "@capitcalc/pims-ui"
import { Link2 } from "lucide-react"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"

import { ApprovalsView } from "@/app/approvals-view"
import { ChecksheetDetail } from "@/app/checksheet-detail"
import { CHECKSHEET_COLUMNS, PUNCH_COLUMNS, SUBSYSTEM_COLUMNS } from "@/app/columns"
import { PunchDetail, RaisePunch } from "@/app/punch-detail"
import { rfcLate, ScopeSummary, tallyOf } from "@/app/scope-summary"
import { SubsystemDetail } from "@/app/subsystem-detail"
import { getJson } from "@/lib/fetch"
import { formatDate } from "@/lib/format"
import { outstanding, scopeForSystem, tally, type Initial, type Scope, type Selected, type View } from "@/lib/scope"

const SIGNIN_MESSAGE = "capitcalc-cms.signin-code"
const VIEWS: Array<[View, string]> = [
  ["systems", "Systems"],
  ["checksheets", "Check Sheets"],
  ["punch", "Punch Items"],
  ["approvals", "Approvals"],
]

type Detail = { kind: "itr"; data: CmsChecksheetDetail } | { kind: "punch"; data: CmsPunchDetail } | null

const recordsUrl = (scope: Scope) => `/api/records?${scope.kind === "tag" ? "tag" : "subsystem"}=${encodeURIComponent(scope.id)}`

export function CmsApp({
  shellOrigin,
  initialSession,
  initialOverview,
  initial,
}: {
  shellOrigin: string | null
  initialSession: SessionView
  initialOverview: CmsOverview | null
  initial: Initial | null
}) {
  const [session, setSession] = useState(initialSession)
  const [overview, setOverview] = useState(initialOverview)
  const [scope, setScope] = useState<Scope | null>(null)
  const [records, setRecords] = useState<CmsRecords | null>(null)
  const [view, setView] = useState<View>("systems")
  const [includeCompleted, setIncludeCompleted] = useState(false)
  const [selected, setSelected] = useState<Selected | null>(null)
  const [detail, setDetail] = useState<Detail>(null)
  const [raising, setRaising] = useState<string | null>(null)
  const [filters, setFilters] = useState<Record<View, Filters>>({ systems: {}, checksheets: {}, punch: {}, approvals: {} })
  const [approvals, setApprovals] = useState<CmsApprovals | null>(null)
  const [note, setNote] = useState<{ tone: "info" | "ok"; text: string } | null>(null)
  const [link, setLink] = useState<{ url: string; says: string } | null>(null)
  const [scrollRequest, setScrollRequest] = useState(0)
  const signedIn = session.state === "signed-in"
  const pendingTarget = useRef<SelectionTarget | Initial | null>(initial)
  const contextTag = useRef<string | null>(null)
  /** Bumped by every selection received and by a clear: an answer to an older one is dropped. */
  const turn = useRef(0)

  const status: PanelStatus = {
    auth: signedIn ? { state: "signed-in", persona: { displayName: session.displayName } } : { state: "signed-out" },
    health: "ok",
  }

  // ---- loading -----------------------------------------------------------------------------
  const reloadOverview = useCallback(async () => {
    const res = await getJson<CmsOverview>("/api/overview")
    if (res.ok) setOverview(res.body)
  }, [])
  const scopeRef = useRef<Scope | null>(null)
  const reloadRecords = useCallback(async (s: Scope | null = scopeRef.current) => {
    if (!s || s.kind === "system") return setRecords(null)
    const res = await getJson<CmsRecords>(recordsUrl(s))
    if (res.ok && scopeRef.current === s) setRecords(res.body)
    return res.ok ? res.body : null
  }, [])
  const selectedRef = useRef<Selected | null>(null)
  const reloadDetail = useCallback(async (sel: Selected | null = selectedRef.current) => {
    if (!sel || sel.kind === "subsystem") return setDetail(null)
    const res =
      sel.kind === "itr"
        ? await getJson<CmsChecksheetDetail>(`/api/checksheets/${encodeURIComponent(sel.id)}`).then((r) => (r.ok ? ({ kind: "itr", data: r.body } as const) : null))
        : await getJson<CmsPunchDetail>(`/api/punch/${encodeURIComponent(sel.id)}`).then((r) => (r.ok ? ({ kind: "punch", data: r.body } as const) : null))
    if (selectedRef.current === sel) setDetail(res)
  }, [])
  const reloadApprovals = useCallback(async () => {
    const res = await getJson<CmsApprovals>("/api/approvals")
    if (res.ok) setApprovals(res.body)
  }, [])

  const choose = useCallback(
    (sel: Selected | null) => {
      selectedRef.current = sel
      setSelected(sel)
      setRaising(null)
      setDetail(null)
      void reloadDetail(sel)
    },
    [reloadDetail]
  )
  /** Show the records of a tag or sub-system; returns them, or null when the scope is a system. */
  const enter = useCallback(
    async (next: Scope) => {
      scopeRef.current = next
      setScope(next)
      setRecords(null)
      setFilters((f) => ({ ...f, checksheets: {}, punch: {}, systems: {} }))
      return reloadRecords(next)
    },
    [reloadRecords]
  )

  // ---- context in -----------------------------------------------------------------------------
  /** Apply a selection from another panel or a deep link. It is shown, never broadcast back. */
  const apply = useCallback(
    async (target: SelectionTarget | Initial): Promise<SelectResult> => {
      setLink(null)
      const mine = ++turn.current
      if (target.kind === "tag") {
        contextTag.current = target.id
        const res = await getJson<CmsRecords>(recordsUrl({ kind: "tag", id: target.id }))
        if (mine !== turn.current) return { handled: false, reason: "a later selection replaced this one" }
        if (!res.ok) return { handled: false, reason: `the CMS could not load ${target.id}: ${res.error}` }
        if (!res.body.checksheets.length && !res.body.punch.length) {
          setNote({ tone: "info", text: `The CMS holds no check sheets or punch items for ${target.id}. Completion is not inferred.` })
          return { handled: false, reason: `no completion records for ${target.id} in the CMS` }
        }
        const next: Scope = { kind: "tag", id: target.id }
        scopeRef.current = next
        setScope(next)
        setRecords(res.body)
        setFilters((f) => ({ ...f, checksheets: {}, punch: {} }))
        setNote(null)
        setView((v) => (v === "punch" ? "punch" : "checksheets"))
        choose({ kind: "subsystem", id: (res.body.checksheets[0] ?? res.body.punch[0])!.subsystem })
        return { handled: true }
      }
      if (target.kind === "system" || target.kind === "subsystem") {
        const next = overview ? (target.kind === "subsystem" ? { kind: "subsystem" as const, id: target.id } : scopeForSystem(target.id, overview.subsystems)) : null
        if (!next || (next.kind === "subsystem" && !overview?.subsystems.some((s) => s.subsystem === next.id))) {
          setNote({ tone: "info", text: `No sub-system ${target.id} in the CMS.` })
          return { handled: false, reason: `no CMS sub-system or system matches ${target.id}` }
        }
        await enter(next)
        if (mine !== turn.current) return { handled: false, reason: "a later selection replaced this one" }
        setNote(null)
        setView("systems")
        choose(next.kind === "subsystem" ? { kind: "subsystem", id: next.id } : null)
        setScrollRequest((n) => n + 1)
        return { handled: true }
      }
      if (target.kind === "itr" || target.kind === "punch") {
        const url = target.kind === "itr" ? `/api/checksheets/${encodeURIComponent(target.id)}` : `/api/punch/${encodeURIComponent(target.id)}`
        const res = await getJson<CmsChecksheetDetail | CmsPunchDetail>(url)
        if (mine !== turn.current) return { handled: false, reason: "a later selection replaced this one" }
        if (!res.ok) {
          setNote({ tone: "info", text: `No ${target.kind === "itr" ? "check sheet" : "punch item"} ${target.id} in the CMS.` })
          return { handled: false, reason: res.error }
        }
        const record = "checksheet" in res.body ? res.body.checksheet : res.body.punch
        await enter({ kind: "tag", id: record.tag })
        if (mine !== turn.current) return { handled: false, reason: "a later selection replaced this one" }
        if ("checksheet" in res.body ? res.body.checksheet.status === "Complete" : res.body.punch.status === "Closed") setIncludeCompleted(true)
        setView(target.kind === "itr" ? "checksheets" : "punch")
        choose({ kind: target.kind, id: target.id })
        setScrollRequest((n) => n + 1)
        return { handled: true }
      }
      return { handled: false, reason: `the CMS does not select by ${target.kind}` }
    },
    [overview, enter, choose]
  )

  const { broadcast } = usePanel({
    id: "cms",
    title: "Completions",
    shellOrigin,
    status,
    onSelect: (target) => {
      if (!signedIn) {
        pendingTarget.current = target
        return { handled: false, reason: "not signed in to the CMS; selection kept for after sign-in" }
      }
      return apply(target)
    },
    onClear: () => {
      turn.current++
      pendingTarget.current = null
      contextTag.current = null
      scopeRef.current = null
      setScope(null)
      setRecords(null)
      choose(null)
      setNote(null)
      setLink(null)
      // Check sheets and punch items are a tag's or a sub-system's; with neither, the CMS opens on its systems.
      setView((v) => (v === "approvals" ? v : "systems"))
    },
  })

  const { signIn, signOut, error: signInError } = usePopupSignIn(SIGNIN_MESSAGE, async (next) => {
    setSession(next)
    if (next.state === "signed-out") {
      setOverview(null)
      scopeRef.current = null
      setScope(null)
      setRecords(null)
      choose(null)
      setApprovals(null)
      return
    }
    await reloadOverview()
  })

  // A selection held while signed out, or a deep link, applies once the overview is in hand.
  useEffect(() => {
    if (!signedIn || !overview || !pendingTarget.current) return
    const target = pendingTarget.current
    pendingTarget.current = null
    void apply(target)
  }, [signedIn, overview, apply])

  // Another window (the approver's) may change the CMS: follow its log.
  const version = useRef<string | null>(null)
  const refreshAll = useCallback(async () => {
    await Promise.all([reloadOverview(), reloadRecords(), reloadDetail(), reloadApprovals()])
  }, [reloadOverview, reloadRecords, reloadDetail, reloadApprovals])
  useEffect(() => {
    if (!signedIn) return
    const timer = setInterval(async () => {
      if (document.visibilityState !== "visible") return
      const res = await getJson<{ version: string }>("/api/version")
      if (!res.ok) return
      if (version.current !== null && version.current !== res.body.version) void refreshAll()
      version.current = res.body.version
    }, 2500)
    return () => clearInterval(timer)
  }, [signedIn, refreshAll])

  // ---- context out ----------------------------------------------------------------------------
  function shareTag(tag: string) {
    if (contextTag.current === tag) return
    contextTag.current = tag
    broadcast({ kind: "tag", id: TagId.parse(tag) })
  }
  /** UC1 steps 1 and 2: a system picked here shows its sub-systems by stage here and in the 3D model. */
  function chooseSystem(name: string) {
    setNote(null)
    setLink(null)
    setFilters((f) => ({ ...f, systems: {} }))
    choose(null)
    if (!name) {
      if (scopeRef.current?.kind === "system") {
        scopeRef.current = null
        setScope(null)
      }
      return
    }
    scopeRef.current = { kind: "system", id: name }
    setScope(scopeRef.current)
    setRecords(null)
    contextTag.current = null
    broadcast({ kind: "system", id: SystemId.parse(name) })
  }
  /** UC1: a sub-system picked here colours by completion stage in the 3D model. */
  function shareSubsystem(code: string) {
    contextTag.current = null
    broadcast({ kind: "system", id: SystemId.parse(code) })
  }
  async function openTag(tag: string) {
    setLink(null)
    const found = await enter({ kind: "tag", id: tag })
    if (!found?.checksheets.length && !found?.punch.length) setNote({ tone: "info", text: `The CMS holds no check sheets or punch items for ${tag}.` })
    else setNote(null)
    setView((v) => (v === "punch" ? "punch" : "checksheets"))
    choose(found?.checksheets[0] ? { kind: "subsystem", id: found.checksheets[0].subsystem } : null)
    shareTag(tag)
  }
  function openDocument(number: string) {
    broadcast({ kind: "document", id: DocumentId.parse(number) })
    setNote({ tone: "ok", text: `Sent ${number} to the Document Register.` })
  }
  function switchView(next: View) {
    setView(next)
    setLink(null)
    if (next === "approvals") void reloadApprovals()
    if ((next === "checksheets" || next === "punch") && scope && scope.kind !== "system" && !records) void reloadRecords(scope)
  }

  /** The CMS's own link to what is on screen, and what it opens (RFP 3.2 step 5). No token. */
  function copyLink() {
    const item = selected?.kind === "itr" || selected?.kind === "punch" ? selected : null
    const path = item ? `/${item.kind}/${encodeURIComponent(item.id)}` : scope && scope.kind !== "system" ? `/${scope.kind}/${encodeURIComponent(scope.id)}` : "/"
    const url = `${window.location.origin}${path}`
    setLink({ url, says: linkSays(item) })
    void navigator.clipboard?.writeText(url).catch(() => {})
  }
  /** One sentence for the person the link is sent to: which records, what they wait for, what they hold up. */
  function linkSays(item: Selected | null): string {
    const sub = currentSubsystem
    const rfc = sub?.rfc.forecast && !sub.rfc.actual ? `RFC forecast ${formatDate(sub.rfc.forecast)}${sub && rfcLate(sub) ? `, ${rfcLate(sub)} days late` : ", on plan"}` : null
    if (item?.kind === "itr" && detail?.kind === "itr") {
      const c = detail.data.checksheet
      return [`Opens ${c.itrId} (${c.status === "Blocked" ? `blocked${c.awaitingDocument ? `, awaiting ${c.awaitingDocument}` : ""}` : c.status.toLowerCase()})`, c.type === "B" ? rfc : null].filter(Boolean).join("; ") + "."
    }
    if (item) return `Opens ${item.id}.`
    if (!scope || scope.kind === "system" || !records) return scopeLabel ? `Opens the CMS on ${scopeLabel}.` : "Opens the CMS."
    const open = records.checksheets.filter(outstanding)
    const blocked = open.filter((c) => c.status === "Blocked")
    const awaiting = [...new Set(blocked.map((c) => c.awaitingDocument).filter(Boolean))]
    return (
      [
        `Opens ${scopeLabel}'s ${open.length} outstanding check sheets`,
        blocked.length ? `${blocked.length} blocked${awaiting.length ? `, awaiting ${awaiting.join(", ")}` : ""}` : null,
        rfc,
      ]
        .filter(Boolean)
        .join("; ") + "."
    )
  }

  // ---- what the grid shows -----------------------------------------------------------------------
  const subsystems = useMemo(
    () => (overview?.subsystems ?? []).filter((s) => scope?.kind !== "system" || s.system === scope.id),
    [overview, scope]
  )
  const checksheetRows = useMemo(() => (records?.checksheets ?? []).filter((c) => includeCompleted || outstanding(c)), [records, includeCompleted])
  const punchRows = useMemo(() => (records?.punch ?? []).filter((p) => includeCompleted || p.status === "Open"), [records, includeCompleted])
  const counts = records && scope?.kind === "tag" ? tally(records.checksheets, records.punch) : null
  const currentSubsystem = overview?.subsystems.find((s) => s.subsystem === (selected?.kind === "subsystem" ? selected.id : scope?.kind === "subsystem" ? scope.id : records?.checksheets[0]?.subsystem))

  const scopeLabel = scope ? (scope.kind === "tag" ? `Tag ${scope.id}` : scope.kind === "subsystem" ? `Sub-system ${scope.id}` : `System ${scope.id}`) : null
  const crumb = VIEWS.find(([v]) => v === view)![1]
  const needsScope = (view === "checksheets" || view === "punch") && (!scope || scope.kind === "system")
  const systems = useMemo(() => {
    const by = new Map<string, number>()
    for (const s of overview?.subsystems ?? []) by.set(s.system, (by.get(s.system) ?? 0) + (rfcLate(s) ? 1 : 0))
    return [...by].sort(([a], [b]) => a.localeCompare(b))
  }, [overview])
  /** The strip above the records: the tag's own counts, or the sub-system's or system's from the overview. */
  const summary = (() => {
    if (!scope || view === "approvals" || !overview) return null
    if (scope.kind === "tag")
      return counts ? <ScopeSummary testId="tag-summary" tag={scope.id} subsystems={currentSubsystem ? [currentSubsystem] : []} counts={counts} /> : null
    const inScope = overview.subsystems.filter((s) => (scope.kind === "system" ? s.system === scope.id : s.subsystem === scope.id))
    const pending = scope.kind === "subsystem" && records ? tally(records.checksheets, records.punch).pending : undefined
    return <ScopeSummary testId="scope-summary" system={scope.kind === "system" ? scope.id : undefined} subsystems={inScope} counts={{ ...tallyOf(inScope), pending }} />
  })()

  const detailPane = (() => {
    if (raising) {
      return (
        <RaisePunch
          tag={raising}
          onCancel={() => setRaising(null)}
          onRaised={async (punchId) => {
            setView("punch")
            await reloadRecords()
            await reloadOverview()
            choose({ kind: "punch", id: punchId })
            setNote({ tone: "ok", text: `${punchId} raised.` })
          }}
        />
      )
    }
    if (view !== "systems" && (selected?.kind === "itr" || selected?.kind === "punch")) {
      if (!detail) return <div className="p-4 text-[var(--pims-muted)]">Loading…</div>
      return detail.kind === "itr" ? (
        <ChecksheetDetail
          key={detail.data.checksheet.itrId}
          detail={detail.data}
          canSubmit={signedIn && session.canSubmit}
          onChanged={refreshAll}
          onOpenTag={openTag}
          onOpenDocument={openDocument}
          onRaisePunch={setRaising}
        />
      ) : (
        <PunchDetail key={detail.data.punch.punchId} detail={detail.data} onOpenTag={openTag} />
      )
    }
    if (currentSubsystem && overview) {
      return (
        <SubsystemDetail
          subsystem={currentSubsystem}
          statuses={overview.statuses}
          certificates={overview.certificates.filter((c) => c.subsystem === currentSubsystem.subsystem)}
          onOpenTag={openTag}
          onOpenDocument={openDocument}
          onOpenRecords={(v) => {
            if (scope?.kind !== "subsystem" || scope.id !== currentSubsystem.subsystem || !records) void enter({ kind: "subsystem", id: currentSubsystem.subsystem })
            setView(v)
          }}
        />
      )
    }
    return null
  })()

  return (
    <div className="pims flex h-full flex-col" data-testid="cms">
      <TopBar context={PIMS_CONTEXT} module="Completions" crumb={signedIn ? crumb : undefined} persona={signedIn ? session.displayName : null} onSignIn={signIn} onSignOut={signOut} />
      {signInError && (
        <div className="p-2">
          <Notice tone="error">{signInError}</Notice>
        </div>
      )}
      {!signedIn ? (
        <div className="p-4">
          <Notice testId="signed-out-notice">Sign in to open Completions.</Notice>
        </div>
      ) : (
        <>
          <div className="flex min-h-12 shrink-0 items-center gap-2 overflow-hidden px-3 py-2 whitespace-nowrap [&>*]:shrink-0">
            <h1 className="mr-1 text-[22px] font-normal tracking-tight">Completions</h1>
            {VIEWS.map(([v, label]) => (
              <ToolButton key={v} active={view === v} testId={`view-${v}`} onClick={() => switchView(v)}>
                {label}
                {v === "approvals" && overview?.pending ? ` (${overview.pending})` : ""}
              </ToolButton>
            ))}
            {(view === "checksheets" || view === "punch") && (
              <label className="ml-1 flex items-center gap-1.5 text-[13px]">
                <input type="checkbox" checked={includeCompleted} onChange={(e) => setIncludeCompleted(e.target.checked)} className="accent-[var(--pims-accent)]" data-testid="include-completed" />
                Include {view === "punch" ? "closed" : "completed"}
              </label>
            )}
            {view === "systems" && (
              <select
                aria-label="System"
                data-testid="system-select"
                data-guide="system-picker"
                value={scope?.kind === "system" ? scope.id : ""}
                onChange={(e) => chooseSystem(e.target.value)}
                className="h-7 max-w-[300px] rounded-[3px] border border-[var(--pims-accent)] bg-white px-1.5 text-[13px] text-[var(--pims-accent)] outline-none hover:bg-[var(--pims-hover)] focus-visible:ring-2 focus-visible:ring-[var(--pims-accent)]/40"
              >
                <option value="">All systems</option>
                {systems.map(([name, behind]) => (
                  <option key={name} value={name}>
                    {name}
                    {behind ? ` · ${behind} late for RFC` : ""}
                  </option>
                ))}
              </select>
            )}
            {view === "punch" && scope?.kind === "tag" && (
              <ToolButton testId="raise-punch-button" onClick={() => setRaising(scope.id)}>
                + Punch
              </ToolButton>
            )}
            {scopeLabel && !(view === "systems" && scope?.kind === "system") && (
              <span className="flex min-w-0 shrink! items-center gap-1 rounded-[3px] bg-[var(--pims-band)] px-2 py-0.5 text-[12px]" data-testid="scope">
                <span className="truncate" data-testid="scope-label">{scopeLabel}</span>
                <button
                  type="button"
                  aria-label="Clear context"
                  className="px-1"
                  onClick={() => {
                    scopeRef.current = null
                    setScope(null)
                    setRecords(null)
                    choose(null)
                    setLink(null)
                  }}
                >
                  &times;
                </button>
              </span>
            )}
            <button type="button" onClick={copyLink} className="ml-auto flex h-7 items-center gap-1 rounded-[3px] px-2 text-[13px] text-[var(--pims-accent)] hover:bg-[var(--pims-hover)]" data-testid="copy-link">
              <Link2 className="size-3.5" aria-hidden />
              Copy link
            </button>
          </div>
          {link && (
            <div className="flex flex-col gap-1 px-3 pb-2 text-[12.5px]">
              <span className="flex items-center gap-2">
                <span className="shrink-0 text-[var(--pims-muted)]">Link copied</span>
                <input readOnly value={link.url} onFocus={(e) => e.currentTarget.select()} className="h-6 min-w-0 flex-1 rounded-[2px] border border-[var(--pims-border)] px-1.5" data-testid="cms-link" aria-label="Link" />
              </span>
              <span data-testid="cms-link-summary">
                {link.says} <span className="text-[var(--pims-muted)]">Whoever opens it signs in to the CMS themselves.</span>
              </span>
            </div>
          )}
          {note && (
            <div className="px-3 pb-2">
              <Notice tone={note.tone} testId="context-note">
                {note.text}
              </Notice>
            </div>
          )}
          {summary}
          {view === "approvals" ? (
            <ApprovalsView
              approvals={approvals}
              canApprove={session.canApprove}
              onDecided={refreshAll}
              onOpenItr={(c) => void apply({ kind: "itr", id: c.itrId })}
            />
          ) : (
            <div className="flex min-h-0 flex-1">
              <section className={`flex min-w-0 flex-col ${detailPane ? "basis-[58%]" : "flex-1"}`} aria-label="Completion records">
                {view === "systems" ? (
                  <Grid
                    label="Sub-systems"
                    testId="subsystem-grid"
                    columns={SUBSYSTEM_COLUMNS}
                    rows={subsystems}
                    rowKey={(s) => s.subsystem}
                    selected={currentSubsystem?.subsystem ?? null}
                    onSelect={(s) => {
                      setNote(null)
                      setLink(null)
                      if (scope?.kind !== "system") {
                        scopeRef.current = { kind: "subsystem", id: s.subsystem }
                        setScope(scopeRef.current)
                        setRecords(null)
                      }
                      choose({ kind: "subsystem", id: s.subsystem })
                      shareSubsystem(s.subsystem)
                    }}
                    filters={filters.systems}
                    onFiltersChange={(f) => setFilters((all) => ({ ...all, systems: f }))}
                    scrollRequest={scrollRequest}
                  />
                ) : needsScope ? (
                  <div className="p-4 text-[var(--pims-muted)]">Choose a sub-system under Systems, or select a tag in another panel.</div>
                ) : !records ? (
                  <div className="p-4 text-[var(--pims-muted)]">Loading…</div>
                ) : view === "checksheets" ? (
                  <Grid
                    label="Check sheets"
                    testId="checksheet-grid"
                    columns={CHECKSHEET_COLUMNS}
                    rows={checksheetRows}
                    rowKey={(c) => c.itrId}
                    selected={selected?.kind === "itr" ? selected.id : null}
                    onSelect={(c) => {
                      setLink(null)
                      choose({ kind: "itr", id: c.itrId })
                      shareTag(c.tag)
                    }}
                    filters={filters.checksheets}
                    onFiltersChange={(f) => setFilters((all) => ({ ...all, checksheets: f }))}
                    scrollRequest={scrollRequest}
                    empty={includeCompleted ? "No check sheets." : "No outstanding check sheets. Include completed to see the rest."}
                  />
                ) : (
                  <Grid
                    label="Punch items"
                    testId="punch-grid"
                    columns={PUNCH_COLUMNS}
                    rows={punchRows}
                    rowKey={(p) => p.punchId}
                    selected={selected?.kind === "punch" ? selected.id : null}
                    onSelect={(p) => {
                      setLink(null)
                      choose({ kind: "punch", id: p.punchId })
                      shareTag(p.tag)
                    }}
                    filters={filters.punch}
                    onFiltersChange={(f) => setFilters((all) => ({ ...all, punch: f }))}
                    scrollRequest={scrollRequest}
                    empty={includeCompleted ? "No punch items." : "No open punch items. Include closed to see the rest."}
                  />
                )}
              </section>
              <SideRail />
              {detailPane && (
                <section className="flex min-w-0 flex-1 flex-col" aria-label="Details">
                  {detailPane}
                </section>
              )}
            </div>
          )}
        </>
      )}
    </div>
  )
}
