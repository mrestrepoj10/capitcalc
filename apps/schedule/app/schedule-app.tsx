"use client"

import type { ScheduleDetail, ScheduleOverview } from "@capitcalc/backend/types"
import { ActivityId, type PanelStatus, type SelectionTarget } from "@capitcalc/contract"
import { useHydrated, usePanel, usePopupSignIn, type SelectResult, type SessionView } from "@capitcalc/pims-ui"
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from "@ui-sdk/react/menu"
import { ChevronDown, Search, X } from "lucide-react"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"

import { Activities, type ScrollRequest } from "@/app/activities"
import { ActivityDetail, type DetailTab } from "@/app/activity-detail"
import { dayMs, p6Date } from "@/lib/dates"
import { getJson } from "@/lib/fetch"
import { ancestors, buildTree, flatten, PROJECTS, shown, type Project } from "@/lib/model"
import { SIGNIN_MESSAGE } from "@/lib/signin"
import { domain, ZOOMS, type Zoom } from "@/lib/timescale"

type Context = { kind: "tag" | "system"; id: string; ids: ReadonlySet<string> }
type Note = { tone: "info" | "error"; text: string }

const MODULES = ["Dashboards", "Portfolios", "Projects", "Resources", "Reports", "Administration"]
const PROJECT_TABS = ["EPS", "Activities", "WBS", "Assignments", "Issues", "Risks"]

export function ScheduleApp({
  shellOrigin,
  initialSession,
  initialOverview,
}: {
  shellOrigin: string | null
  initialSession: SessionView
  initialOverview: ScheduleOverview | null
}) {
  const [session, setSession] = useState(initialSession)
  const [overview, setOverview] = useState(initialOverview)
  const [project, setProject] = useState<Project>("current")
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set())
  const [criticalOnly, setCriticalOnly] = useState(false)
  const [search, setSearch] = useState("")
  const [context, setContext] = useState<Context | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const [detail, setDetail] = useState<ScheduleDetail | null>(null)
  const [tab, setTab] = useState<DetailTab>("general")
  const [zoom, setZoom] = useState<Zoom>("quarter")
  const [note, setNote] = useState<Note | null>(null)
  const [scrollRequest, setScrollRequest] = useState<ScrollRequest>(null)
  const [dataDateRequest, setDataDateRequest] = useState(0)
  const signedIn = session.state === "signed-in"
  const hydrated = useHydrated()
  const pendingTarget = useRef<SelectionTarget | null>(null)
  const selectedRef = useRef<string | null>(null)
  /** Bumped by every selection received and by a clear: an answer to an older one is dropped. */
  const turn = useRef(0)

  const tree = useMemo(() => (overview ? buildTree(overview) : null), [overview])
  const current = overview?.projects.find((p) => p.version === "current") ?? null
  const open = overview?.projects.find((p) => p.version === project) ?? current
  const dataDate = current?.dataDate ?? null

  const status: PanelStatus = {
    auth: signedIn ? { state: "signed-in", persona: { displayName: session.displayName } } : { state: "signed-out" },
    health: "ok",
    ...(signedIn && dataDate ? { freshness: { syncedAt: dayMs(dataDate), sourceVersion: current!.shortName } } : {}),
  }

  // ---- loading ----------------------------------------------------------------------------------
  const reloadOverview = useCallback(async () => {
    const res = await getJson<ScheduleOverview>("/api/overview")
    if (res.ok) setOverview(res.body)
  }, [])
  const reloadDetail = useCallback(async (id: string | null = selectedRef.current) => {
    if (!id) return setDetail(null)
    const res = await getJson<ScheduleDetail>(`/api/activities/${encodeURIComponent(id)}`)
    if (selectedRef.current === id) setDetail(res.ok ? res.body : null)
  }, [])

  /** Select and open an activity, expanding the WBS bands above it. */
  const openActivity = useCallback(
    (id: string, scroll: boolean) => {
      const row = tree?.byId.get(id)
      if (row) {
        const above = ancestors(row.wbs)
        setCollapsed((c) => (above.some((a) => c.has(a)) ? new Set([...c].filter((a) => !above.includes(a))) : c))
      }
      if (selectedRef.current !== id) {
        selectedRef.current = id
        setSelected(id)
        setDetail(null)
      }
      void reloadDetail(id)
      if (scroll) setScrollRequest((r) => ({ id, n: (r?.n ?? 0) + 1 }))
    },
    [tree, reloadDetail]
  )

  /** Clear whichever filter would hide an activity. */
  const reveal = useCallback(
    (id: string) => {
      const row = tree?.byId.get(id)
      if (!row || !overview) return
      if (context && !context.ids.has(id)) setContext(null)
      if (criticalOnly && !shown(row, project, overview.versions).critical) setCriticalOnly(false)
      const q = search.trim().toLowerCase()
      if (q && !`${row.activityId} ${row.name}`.toLowerCase().includes(q)) setSearch("")
    },
    [tree, overview, context, criticalOnly, project, search]
  )

  // ---- context in ---------------------------------------------------------------------------------
  /** A selection from another panel: shown here, never broadcast back. */
  const apply = useCallback(
    async (target: SelectionTarget): Promise<SelectResult> => {
      if (!tree) return { handled: false, reason: "the schedule is still loading" }
      const mine = ++turn.current
      if (target.kind === "tag") {
        const res = await getJson<{ tag: string; activities: string[] }>(`/api/tags/${encodeURIComponent(target.id)}`)
        if (mine !== turn.current) return { handled: false, reason: "a later selection replaced this one" }
        if (!res.ok && res.status !== 404) return { handled: false, reason: `Primavera could not load ${target.id}: ${res.error}`.slice(0, 200) }
        const ids = res.ok ? res.body.activities.filter((id) => tree.byId.has(id)) : []
        if (!ids.length) {
          setContext(null)
          setNote({ tone: "info", text: `No activity in the schedule is linked to ${target.id}.` })
          return { handled: false, reason: `no activity in the schedule is linked to ${target.id}` }
        }
        // The tag's installation activity is the one carrying its work pack.
        const install = ids.find((id) => tree.byId.get(id)!.workPack) ?? ids[0]!
        setContext({ kind: "tag", id: target.id, ids: new Set(ids) })
        setSearch("")
        setCriticalOnly(false)
        setNote(null)
        openActivity(install, true)
        return { handled: true }
      }
      if (target.kind === "activity") {
        if (!tree.byId.has(target.id)) {
          setNote({ tone: "info", text: `No activity ${target.id} in the current schedule.` })
          return { handled: false, reason: `no activity ${target.id} in the current schedule` }
        }
        reveal(target.id)
        setNote(null)
        openActivity(target.id, true)
        return { handled: true }
      }
      if (target.kind === "system") {
        // A sub-system arrives as "21-01" or "21-01 Liquid Pump A"; a system as "21".
        const code = target.id.trim().split(/\s+/)[0]!
        const ids = [...tree.byId.values()].filter((a) => a.subsystem && (code.includes("-") ? a.subsystem === code : a.subsystem.startsWith(`${code}-`))).map((a) => a.activityId)
        if (!ids.length) {
          setNote({ tone: "info", text: `No activity in the schedule is coded to sub-system ${target.id}.` })
          return { handled: false, reason: `no activity in the schedule is coded to sub-system ${target.id}`.slice(0, 200) }
        }
        setContext({ kind: "system", id: code, ids: new Set(ids) })
        setSearch("")
        setCriticalOnly(false)
        setNote(null)
        const first = ids.find((id) => tree.byId.get(id)!.workPack) ?? ids[0]!
        const above = ancestors(tree.byId.get(first)!.wbs)
        setCollapsed((c) => new Set([...c].filter((a) => !above.includes(a))))
        setScrollRequest((r) => ({ id: first, n: (r?.n ?? 0) + 1 }))
        return { handled: true }
      }
      return { handled: false, reason: `Primavera does not select by ${target.kind}` }
    },
    [tree, openActivity, reveal]
  )

  const { broadcast } = usePanel({
    id: "schedule",
    title: "Primavera",
    kind: "live",
    shellOrigin,
    status,
    onSelect: (target) => {
      if (!signedIn) {
        pendingTarget.current = target
        return { handled: false, reason: "not signed in to Primavera; selection kept for after sign-in" }
      }
      return apply(target)
    },
    onClear: () => {
      turn.current++
      pendingTarget.current = null
      setContext(null)
      selectedRef.current = null
      setSelected(null)
      setDetail(null)
      setNote(null)
    },
  })

  const { signIn, signOut, error: signInError } = usePopupSignIn(SIGNIN_MESSAGE, async (next) => {
    setSession(next)
    if (next.state === "signed-out") {
      setOverview(null)
      setContext(null)
      selectedRef.current = null
      setSelected(null)
      setDetail(null)
      setNote(null)
      return
    }
    await reloadOverview()
  })

  // A selection held while signed out applies once the schedule is in hand.
  useEffect(() => {
    if (!signedIn || !tree || !pendingTarget.current) return
    const target = pendingTarget.current
    pendingTarget.current = null
    void apply(target)
  }, [signedIn, tree, apply])

  // Another window may update the schedule: follow its version.
  const version = useRef<string | null>(null)
  useEffect(() => {
    if (!signedIn) return
    const timer = setInterval(async () => {
      if (document.visibilityState !== "visible") return
      const res = await getJson<{ version: string }>("/api/version")
      if (!res.ok) return
      if (version.current !== null && version.current !== res.body.version) void Promise.all([reloadOverview(), reloadDetail()])
      version.current = res.body.version
    }, 2500)
    return () => clearInterval(timer)
  }, [signedIn, reloadOverview, reloadDetail])

  // ---- context out --------------------------------------------------------------------------------
  const share = useCallback((id: string) => broadcast({ kind: "activity", id: ActivityId.parse(id) }), [broadcast])
  const selectRow = useCallback(
    (id: string) => {
      setNote(null)
      openActivity(id, true)
      share(id)
    },
    [openActivity, share]
  )
  function openRelated(id: string) {
    reveal(id)
    setNote(null)
    openActivity(id, true)
    share(id)
  }

  const onToggle = useCallback((code: string) => {
    setCollapsed((c) => {
      const next = new Set(c)
      if (!next.delete(code)) next.add(code)
      return next
    })
  }, [])

  // ---- what the grid shows ------------------------------------------------------------------------
  const rows = useMemo(() => {
    if (!tree || !overview) return []
    const q = search.trim().toLowerCase()
    return flatten(
      tree,
      overview,
      project,
      (row, s) => (!context || context.ids.has(row.activityId)) && (!criticalOnly || s.critical) && (!q || `${row.activityId} ${row.name}`.toLowerCase().includes(q)),
      collapsed
    )
  }, [tree, overview, project, context, criticalOnly, search, collapsed])
  const total = useMemo(() => {
    if (!tree || !overview) return 0
    const q = search.trim().toLowerCase()
    return overview.activities.filter((row) => (!context || context.ids.has(row.activityId)) && (!criticalOnly || shown(row, project, overview.versions).critical) && (!q || `${row.activityId} ${row.name}`.toLowerCase().includes(q))).length
  }, [tree, overview, project, context, criticalOnly, search])
  const span = useMemo(() => {
    if (!overview) return null
    const versions = Object.values(overview.versions).flatMap((v) => Object.values(v))
    return domain(
      [...overview.activities.map((a) => a.actualStart ?? a.remainingStart ?? a.plannedStart), ...versions.map((v) => v.start)],
      [...overview.activities.map((a) => a.actualFinish ?? a.remainingFinish ?? a.plannedFinish), ...versions.map((v) => v.finish)]
    )
  }, [overview])

  function onAction(value: string) {
    if (!overview) return
    if (value === "expand") setCollapsed(new Set())
    if (value === "collapse") setCollapsed(new Set(overview.wbs.filter((w) => w.parent !== null).map((w) => w.code)))
    if (value === "data-date") setDataDateRequest((n) => n + 1)
    if (value === "selected" && selectedRef.current) openActivity(selectedRef.current, true)
  }

  const readOnlyProject = project !== "current"

  return (
    <div className="flex h-full flex-col bg-white" data-testid="schedule">
      <span className="sr-only" data-testid="auth-state">
        {signedIn ? `Signed in as ${session.displayName}` : "Signed out"}
      </span>
      <header className="flex h-9 shrink-0 items-center gap-4 overflow-hidden bg-[var(--p6-band)] pr-2 pl-3 text-[var(--p6-band-text)]">
        <span className="shrink-0 text-[13px] whitespace-nowrap">
          <b className="font-semibold">Primavera</b>
          <span className="ml-1.5 opacity-80">P6 EPPM</span>
        </span>
        <nav aria-label="Modules" className="flex h-full min-w-0 items-end gap-0.5 overflow-hidden">
          {MODULES.map((m) => (
            <span
              key={m}
              aria-current={m === "Projects" ? "page" : undefined}
              className={`h-[26px] shrink-0 rounded-t-[3px] px-2.5 text-[12px] leading-[26px] whitespace-nowrap ${m === "Projects" ? "bg-[var(--p6-band-2)] font-semibold text-white" : "bg-white/8 text-white/75"}`}
            >
              {m}
            </span>
          ))}
        </nav>
        {signedIn && (
          <span className="ml-auto flex shrink-0 items-center gap-2 text-[12px] whitespace-nowrap">
            <span className="text-white/80">
              Welcome, <span className="text-white">{session.displayName}</span>
            </span>
            <button type="button" onClick={() => void signOut()} data-guide="sign-in" className="press h-6 rounded-[3px] border border-white/25 px-2 text-white/90 hover:bg-white/10">
              Sign out
            </button>
          </span>
        )}
      </header>
      <nav aria-label="Project views" className="flex h-7 shrink-0 items-stretch gap-4 overflow-hidden bg-[var(--p6-band-2)] px-3 text-[11.5px] font-semibold text-white/75">
        {PROJECT_TABS.map((t) => (
          <span key={t} aria-current={t === "Activities" ? "page" : undefined} className={`flex items-center border-b-2 whitespace-nowrap ${t === "Activities" ? "border-[var(--p6-red-line)] text-white" : "border-transparent"}`}>
            {t}
          </span>
        ))}
      </nav>
      {signInError && <Banner tone="error">{signInError}</Banner>}

      {!signedIn ? (
        <div className="flex flex-1 items-start justify-center bg-[var(--p6-panel)] p-8">
          <div className="flex w-[340px] flex-col gap-3 rounded-[3px] border border-[var(--p6-border)] bg-white p-5" data-testid="signed-out-card">
            <h1 className="text-[15px] font-semibold">Activities</h1>
            <p className="text-[var(--p6-muted)]">Sign in to Primavera to open the project schedule.</p>
            <button type="button" onClick={signIn} disabled={!hydrated} data-guide="sign-in" className="press h-8 self-start disabled:opacity-60 rounded-[3px] border border-[var(--p6-link)] bg-[var(--p6-link)] px-4 text-[13px] font-semibold text-white">
              Sign in
            </button>
          </div>
        </div>
      ) : !overview || !tree || !current || !open || !span || !dataDate ? (
        <div className="p-4 text-[var(--p6-muted)]">Loading the schedule…</div>
      ) : (
        <>
          <div className="flex min-h-10 shrink-0 items-center gap-3 overflow-hidden px-3 pt-1.5 pb-1 whitespace-nowrap">
            <h1 className="min-w-0 truncate text-[15px] font-semibold" title={open.name}>
              Activities of {open.shortName} <span className="font-normal text-[var(--p6-muted)]">· {open.name}</span>
            </h1>
            <span className="num shrink-0 rounded-[3px] bg-[var(--p6-panel)] px-2 py-0.5 text-[11.5px] ring-1 ring-[var(--p6-border)]" data-testid="data-date">
              Data Date: {p6Date(open.dataDate)}
            </span>
            {readOnlyProject && <span className="shrink-0 rounded-[3px] bg-[var(--p6-warn-tint)] px-2 py-0.5 text-[11.5px] ring-1 ring-[var(--p6-warn-edge)]">Read-only project</span>}
          </div>

          <div role="toolbar" aria-label="Activities toolbar" className="flex h-9 shrink-0 items-center gap-2 overflow-x-auto border-y border-[var(--p6-border)] bg-[var(--p6-panel)] px-2 whitespace-nowrap [&>*]:shrink-0">
            <Menu onAction={(v) => onAction(String(v))}>
              <MenuTrigger className="press hoverable flex h-6 items-center gap-1 rounded-[3px] px-2 text-[12px] data-open:bg-[var(--p6-hover)]">
                Actions <ChevronDown className="size-3" aria-hidden />
              </MenuTrigger>
              <MenuContent className="menu-pop z-50 min-w-[180px] rounded-[3px] border border-[var(--p6-border-strong)] bg-white py-1 text-[12px] shadow-[0_4px_14px_rgb(0_0_0/0.12)] outline-none">
                <MenuItem value="expand" className="px-3 py-1 outline-none data-highlighted:bg-[var(--p6-hover)]">
                  Expand all
                </MenuItem>
                <MenuItem value="collapse" className="px-3 py-1 outline-none data-highlighted:bg-[var(--p6-hover)]">
                  Collapse all
                </MenuItem>
                <MenuSeparator className="my-1 h-px bg-[var(--p6-border)]" />
                <MenuItem value="data-date" className="px-3 py-1 outline-none data-highlighted:bg-[var(--p6-hover)]">
                  Go to data date
                </MenuItem>
                <MenuItem value="selected" className="px-3 py-1 outline-none data-highlighted:bg-[var(--p6-hover)]">
                  Go to selected activity
                </MenuItem>
              </MenuContent>
            </Menu>
            <Divider />
            <label className="flex items-center gap-1.5 text-[12px]">
              <span className="text-[var(--p6-muted)]">Open:</span>
              <select
                data-testid="project-select"
                data-guide="version"
                value={project}
                onChange={(e) => setProject(e.target.value as Project)}
                className="h-6 rounded-[2px] border border-[var(--p6-border-strong)] bg-white px-1 text-[12px]"
              >
                {PROJECTS.map((p) => (
                  <option key={p.value} value={p.value}>
                    {p.label}
                  </option>
                ))}
              </select>
            </label>
            <Divider />
            <label className="flex items-center gap-1.5 text-[12px]">
              <input type="checkbox" checked={criticalOnly} onChange={(e) => setCriticalOnly(e.target.checked)} data-testid="critical-only" className="accent-[var(--bar-critical)]" />
              Critical only
            </label>
            <label className="flex h-6 items-center gap-1 rounded-[2px] border border-[var(--p6-border-strong)] bg-white px-1.5">
              <Search className="size-3 text-[var(--p6-muted)]" aria-hidden />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search"
                aria-label="Search activities"
                data-testid="activity-search"
                data-guide="activity"
                className="h-full w-[130px] bg-transparent text-[12px] outline-none"
              />
            </label>
            <Divider />
            <div role="group" aria-label="Gantt zoom" className="flex overflow-hidden rounded-[3px] border border-[var(--p6-border-strong)]">
              {ZOOMS.map((z) => (
                <button
                  key={z.value}
                  type="button"
                  aria-pressed={zoom === z.value}
                  data-testid={`zoom-${z.value}`}
                  onClick={() => setZoom(z.value)}
                  className={`h-[22px] border-l border-[var(--p6-border)] px-2 text-[11.5px] first:border-l-0 ${zoom === z.value ? "bg-[var(--p6-band-2)] text-white" : "bg-white hover:bg-[var(--p6-hover)]"}`}
                >
                  {z.label}
                </button>
              ))}
            </div>
            {context && (
              <span className="ctx-chip flex items-center gap-1 rounded-[3px] border border-[var(--ctx-edge)] bg-[var(--ctx)] py-px pr-0.5 pl-2 text-[12px] text-[var(--ctx-foreground)]" data-testid="context-filter" data-kind={context.kind} data-id={context.id}>
                {context.kind === "tag" ? `Tag ${context.id}` : `Sub-system ${context.id}`} · {context.ids.size} {context.ids.size === 1 ? "activity" : "activities"}
                <button type="button" aria-label="Clear context filter" data-testid="clear-context" onClick={() => setContext(null)} className="press flex size-5 items-center justify-center rounded-[2px] hover:bg-black/10">
                  <X className="size-3" aria-hidden />
                </button>
              </span>
            )}
          </div>
          {readOnlyProject && (
            <Banner tone="info" testId="project-basis">
              <b>{open.title}.</b> {open.basis}. Current dates show as a dashed ghost; changed dates are shaded.
            </Banner>
          )}
          {note && (
            <Banner tone={note.tone} testId="notice">
              {note.text}
            </Banner>
          )}

          <Activities
            rows={rows}
            project={project}
            baseline={overview.versions.baseline}
            selected={selected}
            onSelect={selectRow}
            onToggle={onToggle}
            zoom={zoom}
            from={span.from}
            to={span.to}
            dataDate={open.dataDate}
            scrollRequest={scrollRequest}
            dataDateRequest={dataDateRequest}
          />
          <footer className="flex h-7 shrink-0 items-center gap-4 overflow-hidden border-t border-[var(--p6-border)] bg-[var(--p6-panel)] px-3 text-[11.5px] whitespace-nowrap text-[var(--p6-muted)]">
            <span className="num" data-testid="activity-total">
              Total: {total}
            </span>
            <Legend project={project} />
          </footer>
          <ActivityDetail
            detail={detail}
            loadingId={selected}
            tab={tab}
            onTab={setTab}
            project={project}
            dataDate={dataDate}
            onSaved={async () => {
              await Promise.all([reloadOverview(), reloadDetail()])
            }}
            onOpen={openRelated}
            onShowInModel={share}
          />
        </>
      )}
    </div>
  )
}

function Divider() {
  return <span aria-hidden className="h-4 w-px bg-[var(--p6-border-strong)]" />
}

function Banner({ tone, testId, children }: { tone: "info" | "error"; testId?: string; children: React.ReactNode }) {
  return (
    <div
      role={tone === "error" ? "alert" : "status"}
      data-testid={testId}
      className={`shrink-0 border-b px-3 py-1 text-[12px] ${tone === "error" ? "border-[var(--p6-bad-edge)] bg-[var(--p6-bad-tint)] text-[var(--p6-bad-text)]" : "border-[var(--p6-info-edge)] bg-[var(--p6-info-tint)]"}`}
    >
      {children}
    </div>
  )
}

function Legend({ project }: { project: Project }) {
  const swatch = (colour: string, label: string, thin = false) => (
    <span className="flex items-center gap-1">
      <span aria-hidden className={`w-4 rounded-[1px] ${thin ? "h-[3px]" : "h-[7px]"}`} style={{ background: colour }} />
      {label}
    </span>
  )
  return (
    <span className="flex items-center gap-3" aria-label="Gantt legend">
      {swatch("var(--bar-actual)", "Actual")}
      {swatch("var(--bar-remaining)", "Remaining")}
      {swatch("var(--bar-critical)", "Critical remaining")}
      {project !== "baseline" && swatch("var(--bar-baseline)", "Baseline", true)}
      {project !== "current" && (
        <span className="flex items-center gap-1">
          <span aria-hidden className="h-[9px] w-4 rounded-[1px] border border-dashed border-[var(--bar-ghost)]" />
          Current
        </span>
      )}
      <span className="flex items-center gap-1">
        <span aria-hidden className="h-3 border-l-[1.5px] border-dashed border-[var(--data-date)]" />
        Data date
      </span>
    </span>
  )
}
