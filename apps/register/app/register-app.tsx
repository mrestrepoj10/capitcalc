"use client"

import type { RegisterApprovals, RegisterDetail, RegisterRow } from "@capitcalc/backend/types"
import { AttributeKey, DocumentId, TagId, type PanelStatus, type SelectionTarget } from "@capitcalc/contract"
import {
  Badge,
  Grid,
  Notice,
  PIMS_CONTEXT,
  SideRail,
  ToolButton,
  TopBar,
  applyFilters,
  usePanel,
  usePopupSignIn,
  type Column,
  type Filters,
  type SelectResult,
  type SessionView,
} from "@capitcalc/pims-ui"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"

import { ApprovalsView } from "@/app/approvals-view"
import { ObjectDetail } from "@/app/object-detail"
import { getJson } from "@/lib/fetch"

const SIGNIN_MESSAGE = "capitcalc-register.signin-code"

const COLUMNS: Column<RegisterRow>[] = [
  { key: "tag", header: "Tag No", width: 150, text: (r) => r.tag, link: true },
  { key: "description", header: "Description", width: 230, text: (r) => r.description },
  { key: "objectType", header: "Object Type", width: 100, text: (r) => r.objectType },
  { key: "discipline", header: "Discipline", width: 110, text: (r) => r.discipline },
  { key: "system", header: "System", width: 150, text: (r) => r.system },
  { key: "subsystem", header: "Sub-system", width: 200, text: (r) => r.subsystem },
  {
    key: "attributes",
    header: "Req. Attributes",
    width: 110,
    text: (r) => (r.requiredFilled < r.requiredTotal ? `missing ${r.requiredTotal - r.requiredFilled}` : "complete"),
    render: (r) => (
      <span className={`tabular ${r.requiredFilled < r.requiredTotal ? "text-[var(--pims-danger)]" : "text-[var(--pims-muted)]"}`}>
        {r.requiredFilled} / {r.requiredTotal}
      </span>
    ),
  },
  {
    key: "approval",
    header: "Approval",
    width: 120,
    text: (r) => (r.pending ? "pending" : ""),
    render: (r) =>
      r.pending ? (
        <Badge tone="pending" testId={`grid-pending-${r.tag}`}>
          Pending approval
        </Badge>
      ) : null,
  },
]

export function RegisterApp({
  shellOrigin,
  initialSession,
  initialRows,
  initialSelection,
}: {
  shellOrigin: string | null
  initialSession: SessionView
  initialRows: RegisterRow[] | null
  initialSelection: SelectionTarget | null
}) {
  const [session, setSession] = useState(initialSession)
  const [rows, setRows] = useState<RegisterRow[]>(initialRows ?? [])
  const [selected, setSelected] = useState<string | null>(null)
  const [detail, setDetail] = useState<RegisterDetail | null>(null)
  const [filters, setFilters] = useState<Filters>({})
  const [documentContext, setDocumentContext] = useState<string | null>(null)
  const [scrollRequest, setScrollRequest] = useState(0)
  const [view, setView] = useState<"register" | "approvals">("register")
  const [approvals, setApprovals] = useState<RegisterApprovals | null>(null)
  const [note, setNote] = useState<string | null>(null)
  /** The attribute of the selected object the shared context is about (RFP 3.4). */
  const [attributeFocus, setAttributeFocus] = useState<string | null>(null)
  const pendingSelection = useRef<SelectionTarget | null>(initialSelection)
  /** The context this panel last showed; a new session opens on it again. */
  const held = useRef<SelectionTarget | null>(initialSelection)
  const signedIn = session.state === "signed-in"

  const status: PanelStatus = {
    auth: signedIn ? { state: "signed-in", persona: { displayName: session.displayName } } : { state: "signed-out" },
    health: "ok",
  }

  const reloadList = useCallback(async () => {
    const res = await getJson<RegisterRow[]>("/api/objects")
    if (res.ok) setRows(res.body)
  }, [])
  const reloadDetail = useCallback(async (objectId: string | null) => {
    if (!objectId) return setDetail(null)
    const res = await getJson<RegisterDetail>(`/api/objects/${encodeURIComponent(objectId)}`)
    if (res.ok) setDetail(res.body)
  }, [])
  const reloadApprovals = useCallback(async () => {
    const res = await getJson<RegisterApprovals>("/api/approvals")
    if (res.ok) setApprovals(res.body)
  }, [])

  // The open record, also read by the poller; every selection goes through `select`.
  const selectedRef = useRef<string | null>(null)
  const select = useCallback(
    (objectId: string | null) => {
      selectedRef.current = objectId
      setSelected(objectId)
      void reloadDetail(objectId)
    },
    [reloadDetail]
  )
  const openApprovals = useCallback(() => {
    setView("approvals")
    void reloadApprovals()
  }, [reloadApprovals])

  /** Select from a context message or a deep link: the record is chosen, never broadcast back. */
  const applySelection = useCallback(
    (target: SelectionTarget, list: RegisterRow[], attribute: string | null = null): SelectResult => {
      held.current = target
      setAttributeFocus(target.kind === "tag" ? attribute : null)
      if (target.kind === "tag") {
        const match = list.find((r) => r.tag === target.id)
        if (!match) {
          setNote(`No object with tag ${target.id} in the Asset Register.`)
          return { handled: false, reason: `no register object for tag ${target.id}` }
        }
        setDocumentContext(null)
        if (!applyFilters([match], COLUMNS, filters).length) setFilters({})
        setNote(null)
        setView("register")
        select(match.objectId)
        setScrollRequest((n) => n + 1)
        return { handled: true }
      }
      if (target.kind === "document") {
        const matches = list.filter((r) => r.documents.includes(target.id))
        if (!matches.length) {
          setNote(`No object in the Asset Register references document ${target.id}.`)
          return { handled: false, reason: `no register object references ${target.id}` }
        }
        setDocumentContext(matches.length > 1 ? target.id : null)
        setFilters({})
        setNote(null)
        setView("register")
        select(matches[0]!.objectId)
        setScrollRequest((n) => n + 1)
        return { handled: true }
      }
      return { handled: false, reason: `the Asset Register does not select by ${target.kind}` }
    },
    [filters, select]
  )

  const { broadcast } = usePanel({
    id: "register",
    title: "Asset Register",
    shellOrigin,
    status,
    onSelect: (target, selection) => {
      if (!signedIn) {
        pendingSelection.current = held.current = target
        return { handled: false, reason: "not signed in to the Asset Register; selection kept for after sign-in" }
      }
      return applySelection(target, rows, selection.attribute ?? null)
    },
    onClear: () => {
      pendingSelection.current = held.current = null
      setAttributeFocus(null)
      setDocumentContext(null)
      setNote(null)
      select(null)
    },
  })

  const { signIn, signOut, error: signInError } = usePopupSignIn(SIGNIN_MESSAGE, async (next) => {
    setSession(next)
    if (next.state === "signed-out") {
      // The shell still holds the context: whoever signs in next opens on it.
      pendingSelection.current = held.current
      setRows([])
      select(null)
      setApprovals(null)
      return
    }
    const res = await getJson<RegisterRow[]>("/api/objects")
    if (res.ok) {
      setRows(res.body)
      const target = pendingSelection.current
      pendingSelection.current = null
      if (target) applySelection(target, res.body)
    }
  })

  // A deep link applies once the first list is in hand.
  const appliedInitial = useRef(false)
  useEffect(() => {
    if (appliedInitial.current || !signedIn || !rows.length || !pendingSelection.current) return
    appliedInitial.current = true
    const target = pendingSelection.current
    pendingSelection.current = null
    applySelection(target, rows)
  }, [signedIn, rows, applySelection])

  // Another window (the approver's) may change the register: follow its log.
  const version = useRef<string | null>(null)
  useEffect(() => {
    if (!signedIn) return
    const timer = setInterval(async () => {
      if (document.visibilityState !== "visible") return
      const res = await getJson<{ version: string }>("/api/version")
      if (!res.ok) return
      if (version.current !== null && version.current !== res.body.version) {
        void reloadList()
        void reloadDetail(selectedRef.current)
        void reloadApprovals()
      }
      version.current = res.body.version
    }, 2500)
    return () => clearInterval(timer)
  }, [signedIn, reloadList, reloadDetail, reloadApprovals])
  async function refreshAll() {
    await Promise.all([reloadList(), reloadDetail(selected), view === "approvals" ? reloadApprovals() : null])
  }

  function selectRow(row: RegisterRow) {
    held.current = { kind: "tag", id: TagId.parse(row.tag) }
    setAttributeFocus(null)
    select(row.objectId)
    setNote(null)
    broadcast({ kind: "tag", id: TagId.parse(row.tag) })
  }

  function openTag(tag: string) {
    const row = rows.find((r) => r.tag === tag)
    if (!row) return setNote(`No object with tag ${tag} in the Asset Register.`)
    setView("register")
    setDocumentContext(null)
    setFilters({})
    select(row.objectId)
    setScrollRequest((n) => n + 1)
    setAttributeFocus(null)
    held.current = { kind: "tag", id: TagId.parse(tag) }
    broadcast(held.current)
  }

  const gridRows = useMemo(
    () => (documentContext ? rows.filter((r) => r.documents.includes(documentContext)) : rows),
    [rows, documentContext]
  )
  const pendingCount = rows.reduce((n, r) => n + r.pending, 0)

  return (
    <div className="pims flex h-full flex-col">
      <TopBar
        context={PIMS_CONTEXT}
        module="Object Register"
        crumb={view === "approvals" ? "Approvals" : undefined}
        persona={signedIn ? session.displayName : null}
        onSignIn={signIn}
        onSignOut={signOut}
      />
      {signInError && (
        <div className="p-2">
          <Notice tone="error">{signInError}</Notice>
        </div>
      )}
      {!signedIn ? (
        <div className="p-4">
          <Notice testId="signed-out-notice">Sign in to open the Object Register.</Notice>
        </div>
      ) : view === "approvals" ? (
        <ApprovalsView
          approvals={approvals}
          canApprove={session.canApprove}
          onBack={() => setView("register")}
          onOpenTag={openTag}
          onDecided={refreshAll}
        />
      ) : (
        <div className="flex min-h-0 flex-1">
          <section className={`@container flex min-w-0 flex-col ${selected ? "basis-[46%]" : "flex-1"}`} aria-label="Object register">
            <div className="flex h-12 shrink-0 items-center gap-3 overflow-clip px-3">
              <h1 className="text-[22px] font-normal tracking-tight whitespace-nowrap @max-md:text-[18px]">
                Object Register <span className="text-[14px]">&#9662;</span>
              </h1>
              {/* At the narrowest widths the title and the approvals count keep one line; Tasks gives way first. */}
              <span className="contents @max-sm:hidden">
                <ToolButton>Tasks &#9662;</ToolButton>
              </span>
              <ToolButton active={false} testId="open-approvals" guide="approve" guideLead onClick={openApprovals}>
                Approvals{pendingCount ? ` (${pendingCount})` : ""}
              </ToolButton>
              {documentContext && (
                <span className="flex items-center gap-1 rounded-[3px] bg-[var(--pims-band)] px-2 py-0.5 text-[12px]" data-testid="document-context">
                  Document {documentContext}
                  <button type="button" aria-label="Clear document context" onClick={() => setDocumentContext(null)} className="px-1">
                    &times;
                  </button>
                </span>
              )}
            </div>
            {note && (
              <div className="px-3 pb-2">
                <Notice testId="context-note">{note}</Notice>
              </div>
            )}
            <Grid
              label="Objects"
              testId="object-grid"
              columns={COLUMNS}
              rows={gridRows}
              rowKey={(r) => r.objectId}
              selected={selected}
              onSelect={selectRow}
              filters={filters}
              onFiltersChange={setFilters}
              scrollRequest={scrollRequest}
            />
          </section>
          <SideRail />
          {selected && (
            <section className="flex min-w-0 flex-1 flex-col" aria-label="Object details">
              {detail && detail.object.objectId === selected ? (
                <ObjectDetail
                  key={detail.object.objectId}
                  detail={detail}
                  rows={rows}
                  onChanged={refreshAll}
                  onOpenTag={openTag}
                  onOpenDocument={(number) => broadcast({ kind: "document", id: DocumentId.parse(number) })}
                  onReload={refreshAll}
                  focus={attributeFocus}
                  onFocusAttribute={(key) => {
                    setAttributeFocus(key)
                    broadcast({ kind: "tag", id: TagId.parse(detail.object.tag) }, undefined, AttributeKey.parse(key))
                  }}
                />
              ) : (
                <div className="p-4 text-[var(--pims-muted)]">Loading…</div>
              )}
            </section>
          )}
        </div>
      )}
    </div>
  )
}
