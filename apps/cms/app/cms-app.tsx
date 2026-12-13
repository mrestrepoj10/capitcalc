"use client"

import type { CmsApprovals, CmsChecksheetDetail, CmsOverview, CmsPunchDetail, CmsRecords } from "@capitcalc/backend/types"
import { DocumentId, SystemId, TagId, type PanelStatus, type SelectionTarget } from "@capitcalc/contract"
import { Grid, Notice, PIMS_CONTEXT, SideRail, ToolButton, TopBar, usePanel, usePopupSignIn, type Filters, type SelectResult, type SessionView } from "@capitcalc/pims-ui"
import { Link2 } from "lucide-react"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"

import { ApprovalsView } from "@/app/approvals-view"
import { ChecksheetDetail } from "@/app/checksheet-detail"
import { CHECKSHEET_COLUMNS, PUNCH_COLUMNS, StageMark, SUBSYSTEM_COLUMNS } from "@/app/columns"
import { PunchDetail, RaisePunch } from "@/app/punch-detail"
import { SubsystemDetail } from "@/app/subsystem-detail"
import { getJson } from "@/lib/fetch"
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
  const [link, setLink] = useState<string | null>(null)
  const [scrollRequest, setScrollRequest] = useState(0)
  const signedIn = session.state === "signed-in"
  const pendingTarget = useRef<SelectionTarget | Initial | null>(initial)
  const contextTag = useRef<string | null>(null)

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
      if (target.kind === "tag") {
        contextTag.current = target.id
        const res = await getJson<CmsRecords>(recordsUrl({ kind: "tag", id: target.id }))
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
        setNote(null)
        setView("systems")
        choose(next.kind === "subsystem" ? { kind: "subsystem", id: next.id } : null)
        setScrollRequest((n) => n + 1)
        return { handled: true }
      }
      if (target.kind === "itr" || target.kind === "punch") {
        const url = target.kind === "itr" ? `/api/checksheets/${encodeURIComponent(target.id)}` : `/api/punch/${encodeURIComponent(target.id)}`
        const res = await getJson<CmsChecksheetDetail | CmsPunchDetail>(url)
        if (!res.ok) {
          setNote({ tone: "info", text: `No ${target.kind === "itr" ? "check sheet" : "punch item"} ${target.id} in the CMS.` })
          return { handled: false, reason: res.error }
        }
        const record = "checksheet" in res.body ? res.body.checksheet : res.body.punch
        await enter({ kind: "tag", id: record.tag })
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

  /** The CMS's own link to what is on screen: a check sheet, a punch item, a tag or a sub-system. No token. */
  function copyLink() {
    const path =
      selected?.kind === "itr" || selected?.kind === "punch"
        ? `/${selected.kind}/${encodeURIComponent(selected.id)}`
        : scope && scope.kind !== "system"
          ? `/${scope.kind}/${encodeURIComponent(scope.id)}`
          : "/"
    const url = `${window.location.origin}${path}`
    setLink(url)
    void navigator.clipboard?.writeText(url).catch(() => {})
  }

  // ---- what the grid shows -----------------------------------------------------------------------
  const subsystems = useMemo(
    () => (overview?.subsystems ?? []).filter((s) => scope?.kind !== "system" || s.system === scope.id),
    [overview, scope]
  )
  const checksheetRows = useMemo(() => (records?.checksheets ?? []).filter((c) => includeCompleted || outstanding(c)), [records, includeCompleted])
  const punchRows = useMemo(() => (records?.punch ?? []).filter((p) => includeCompleted || p.status === "Open"), [records, includeCompleted])
  const counts = records ? tally(records.checksheets, records.punch) : null
  const currentSubsystem = overview?.subsystems.find((s) => s.subsystem === (selected?.kind === "subsystem" ? selected.id : scope?.kind === "subsystem" ? scope.id : records?.checksheets[0]?.subsystem))

  const scopeLabel = scope ? (scope.kind === "tag" ? `Tag ${scope.id}` : scope.kind === "subsystem" ? `Sub-system ${scope.id}` : `System ${scope.id}`) : null
  const crumb = VIEWS.find(([v]) => v === view)![1]
  const needsScope = (view === "checksheets" || view === "punch") && (!scope || scope.kind === "system")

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
    return <div className="p-4 text-[var(--pims-muted)]">Select a sub-system, check sheet or punch item to see its details.</div>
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
            {view === "punch" && scope?.kind === "tag" && (
              <ToolButton testId="raise-punch-button" onClick={() => setRaising(scope.id)}>
                + Punch
              </ToolButton>
            )}
            {scopeLabel && (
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
            <div className="flex items-center gap-2 px-3 pb-2 text-[12.5px]">
              <span className="text-[var(--pims-muted)]">Link copied. Whoever opens it signs in to the CMS themselves.</span>
              <input readOnly value={link} onFocus={(e) => e.currentTarget.select()} className="h-6 min-w-0 flex-1 rounded-[2px] border border-[var(--pims-border)] px-1.5" data-testid="cms-link" aria-label="Link" />
            </div>
          )}
          {note && (
            <div className="px-3 pb-2">
              <Notice tone={note.tone} testId="context-note">
                {note.text}
              </Notice>
            </div>
          )}
          {counts && scope?.kind === "tag" && view !== "approvals" && view !== "systems" && (
            <div className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-1 border-y border-[var(--pims-border)] bg-[#fafbfc] px-3 py-1.5 text-[12.5px] tabular" data-testid="tag-summary" data-tag={scope.id}>
              {currentSubsystem && (
                <span>
                  <StageMark stage={`${currentSubsystem.subsystem} ${currentSubsystem.stage}`} colour={currentSubsystem.colour} />
                </span>
              )}
              <span>
                A check sheets <b data-testid="summary-a">{counts.aComplete} / {counts.aTotal}</b>
              </span>
              <span>
                B check sheets <b data-testid="summary-b">{counts.bComplete} / {counts.bTotal}</b>
              </span>
              <span className={counts.blocked ? "text-[var(--pims-danger)]" : ""}>
                Blocked <b data-testid="summary-blocked">{counts.blocked}</b>
              </span>
              <span>
                Pending approval <b data-testid="summary-pending">{counts.pending}</b>
              </span>
              <span>
                Open punch A / B{" "}
                <b data-testid="summary-punch">
                  {counts.punchAOpen} / {counts.punchBOpen}
                </b>
              </span>
            </div>
          )}
          {view === "approvals" ? (
            <ApprovalsView
              approvals={approvals}
              canApprove={session.canApprove}
              onDecided={refreshAll}
              onOpenItr={(c) => void apply({ kind: "itr", id: c.itrId })}
            />
          ) : (
            <div className="flex min-h-0 flex-1">
              <section className="flex min-w-0 basis-[58%] flex-col" aria-label="Completion records">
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
              <section className="flex min-w-0 flex-1 flex-col" aria-label="Details">
                {detailPane}
              </section>
            </div>
          )}
        </>
      )}
    </div>
  )
}
