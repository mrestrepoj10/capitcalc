"use client"

import type { DocsDetail, DocsRow } from "@capitcalc/backend/types"
import { DocumentId, TagId, type PanelStatus, type SelectionTarget } from "@capitcalc/contract"
import {
  Grid,
  Notice,
  PIMS_CONTEXT,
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
import { PanelLeftClose, PanelLeftOpen } from "lucide-react"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"

import { DocumentDetail } from "@/app/document-detail"
import { getJson } from "@/lib/fetch"
import { formatDate } from "@/lib/format"

const SIGNIN_MESSAGE = "capitcalc-docs.signin-code"

const COLUMNS: Column<DocsRow>[] = [
  { key: "revision", header: "Rev", width: 50, text: (r) => r.revision },
  { key: "number", header: "Document No.", width: 210, text: (r) => r.number, link: true },
  { key: "title", header: "Title", width: 300, text: (r) => r.title },
  {
    key: "docStatus",
    header: "Doc Status",
    width: 95,
    text: (r) => r.docStatus,
    render: (r) => <span className={r.docStatus === "Planned" ? "text-[var(--pims-muted)]" : ""}>{r.docStatus}</span>,
  },
  { key: "releaseCode", header: "Release Code", width: 110, text: (r) => r.releaseCode ?? "" },
  { key: "documentType", header: "Document Type", width: 190, text: (r) => r.documentType },
  { key: "discipline", header: "Discipline", width: 120, text: (r) => r.discipline },
  { key: "revisionDate", header: "Rev. Date", width: 90, text: (r) => formatDate(r.revisionDate) },
]

type Scope = "latest" | "released"

/** A system or sub-system arrives as its code or with its name ("21", "21 Liquid Pumping", "21-01 Liquid Pump Module A"). */
const codeOf = (id: string) => id.trim().split(/\s+/)[0]!
const groupKind = (id: string) => (codeOf(id).includes("-") ? "Sub-system" : "System")
/** A document's sub-system ("21-01 Liquid Pump Module A") lies under a system or sub-system ("21", "21-01 ..."). */
const under = (subsystem: string, id: string) => subsystem.startsWith(`${codeOf(id)} `) || subsystem.startsWith(`${codeOf(id)}-`)

/** Within the documents the DMS indexes for a tag, the one to open first. */
function primaryFor(docs: DocsRow[]): DocsRow {
  return docs.find((d) => d.documentType === "Datasheet" && d.docStatus === "Released") ?? docs.find((d) => d.documentType === "Datasheet") ?? docs[0]!
}

export function DocsApp({
  shellOrigin,
  initialSession,
  initialRows,
  initialSelection,
  highlight,
}: {
  shellOrigin: string | null
  initialSession: SessionView
  initialRows: DocsRow[] | null
  initialSelection: SelectionTarget | null
  highlight: string | null
}) {
  const [session, setSession] = useState(initialSession)
  const [rows, setRows] = useState<DocsRow[]>(initialRows ?? [])
  const [selected, setSelected] = useState<string | null>(null)
  const [detail, setDetail] = useState<DocsDetail | null>(null)
  const [filters, setFilters] = useState<Filters>({})
  const [scope, setScope] = useState<Scope>("latest")
  const [tagContext, setTagContext] = useState<string | null>(null)
  const [scrollRequest, setScrollRequest] = useState(0)
  const [note, setNote] = useState<string | null>(null)
  const [groupContext, setGroupContext] = useState<string | null>(null)
  /** The attribute the shared context is about (RFP 3.4): its value is marked on the preview. */
  const [focus, setFocus] = useState<string | null>(null)
  /** The documents list gives the preview the panel's width, as Omega's layout toggle does. */
  const [listHidden, setListHidden] = useState(false)
  const pendingSelection = useRef<SelectionTarget | null>(initialSelection)
  /** The context this panel last showed; a new session opens on it again. */
  const held = useRef<SelectionTarget | null>(initialSelection)
  const signedIn = session.state === "signed-in"

  const status: PanelStatus = {
    auth: signedIn ? { state: "signed-in", persona: { displayName: session.displayName } } : { state: "signed-out" },
    health: "ok",
  }

  const select = useCallback(async (number: string | null) => {
    setSelected(number)
    if (!number) return setDetail(null)
    const res = await getJson<DocsDetail>(`/api/documents/${encodeURIComponent(number)}`)
    if (res.ok) setDetail(res.body)
  }, [])

  const applySelection = useCallback(
    (target: SelectionTarget, list: DocsRow[], attribute: string | null = null): SelectResult => {
      held.current = target
      /** Says why the context has no document here, and shows no document of an earlier context under it. */
      const none = (text: string, reason: string): SelectResult => {
        setNote(text)
        setTagContext(null)
        setGroupContext(null)
        setFocus(null)
        void select(null)
        return { handled: false, reason }
      }
      if (target.kind === "tag") {
        const indexed = list.filter((d) => d.tags.includes(target.id))
        if (!indexed.length) return none(`The Document Register indexes no document for tag ${target.id}.`, `no document indexed for tag ${target.id}`)
        const doc = primaryFor(indexed)
        setTagContext(target.id)
        setGroupContext(null)
        setFocus(attribute)
        setListHidden(Boolean(attribute))
        setFilters({})
        if (doc.docStatus !== "Released") setScope("latest")
        setNote(null)
        void select(doc.number)
        setScrollRequest((n) => n + 1)
        return { handled: true }
      }
      if (target.kind === "document") {
        const doc = list.find((d) => d.number === target.id)
        if (!doc) return none(`Document ${target.id} is not in the Document Register.`, `no document ${target.id}`)
        const sameTag = Boolean(tagContext && doc.tags.includes(tagContext))
        if (!sameTag) setTagContext(null)
        if (groupContext && !under(doc.subsystem, groupContext)) setGroupContext(null)
        // A document opened on the tag in context keeps the attribute that context is about.
        const next = attribute ?? (sameTag ? focus : null)
        setFocus(next)
        setListHidden(Boolean(next))
        if (!applyFilters([doc], COLUMNS, filters).length) setFilters({})
        if (doc.docStatus !== "Released") setScope("latest")
        setNote(null)
        void select(doc.number)
        setScrollRequest((n) => n + 1)
        return { handled: true }
      }
      if (target.kind === "system") {
        // RFP 3.2: a system or sub-system opens its supporting documents, none chosen for the user.
        if (!list.some((d) => under(d.subsystem, target.id))) {
          const kind = groupKind(target.id).toLowerCase()
          return none(`The Document Register holds no document for ${kind} ${target.id}.`, `no document for ${kind} ${target.id}`)
        }
        setGroupContext(target.id)
        setTagContext(null)
        setFocus(null)
        setListHidden(false)
        setFilters({})
        setNote(null)
        void select(null)
        return { handled: true }
      }
      return { handled: false, reason: `the Document Register does not select by ${target.kind}` }
    },
    [filters, tagContext, groupContext, focus, select]
  )

  const { broadcast } = usePanel({
    id: "docs",
    title: "Document Register",
    shellOrigin,
    status,
    onSelect: (target, selection) => {
      if (!signedIn) {
        pendingSelection.current = held.current = target
        return { handled: false, reason: "not signed in to the Document Register; selection kept for after sign-in" }
      }
      return applySelection(target, rows, selection.attribute ?? null)
    },
    onClear: () => {
      pendingSelection.current = held.current = null
      setTagContext(null)
      setGroupContext(null)
      setFocus(null)
      setListHidden(false)
      setNote(null)
      void select(null)
    },
  })

  const { signIn, signOut, error: signInError } = usePopupSignIn(SIGNIN_MESSAGE, async (next) => {
    if (next.state === "signed-out") {
      // The shell still holds the context: whoever signs in next opens on it.
      pendingSelection.current = held.current
      setSession(next)
      setRows([])
      void select(null)
      return
    }
    // The documents load before the session shows as signed in, so a selection that
    // arrives meanwhile is kept for after sign-in instead of answered against no rows.
    const res = await getJson<DocsRow[]>("/api/documents")
    setSession(next)
    if (res.ok) {
      setRows(res.body)
      const target = pendingSelection.current
      pendingSelection.current = null
      if (target) applySelection(target, res.body)
    }
  })

  const appliedInitial = useRef(false)
  useEffect(() => {
    if (appliedInitial.current || !signedIn || !rows.length || !pendingSelection.current) return
    appliedInitial.current = true
    const target = pendingSelection.current
    pendingSelection.current = null
    applySelection(target, rows)
  }, [signedIn, rows, applySelection])

  function selectRow(row: DocsRow) {
    held.current = { kind: "document", id: DocumentId.parse(row.number) }
    setFocus(null)
    setNote(null)
    void select(row.number)
    broadcast({ kind: "document", id: DocumentId.parse(row.number) })
  }

  const gridRows = useMemo(
    () => rows.filter((r) => (scope === "released" ? r.docStatus === "Released" : true) && (!tagContext || r.tags.includes(tagContext)) && (!groupContext || under(r.subsystem, groupContext))),
    [rows, scope, tagContext, groupContext]
  )

  return (
    <div className="pims flex h-full flex-col">
      <TopBar
        context={PIMS_CONTEXT}
        module="Document Register"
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
          <Notice testId="signed-out-notice">Sign in to open the Document Register.</Notice>
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="flex min-h-14 shrink-0 flex-wrap items-center gap-x-4 gap-y-2 border-b border-[var(--pims-border)] bg-[#f7f8f9] px-4 py-2">
            <h1 className="text-[20px] font-semibold tracking-tight">Document Register</h1>
            <ToolButton>Filter &#9662;</ToolButton>
            <ToolButton>Common Tasks &#9662;</ToolButton>
            <ToolButton>Reports &#9662;</ToolButton>
            <fieldset className="flex items-center gap-4 text-[14px]" aria-label="Revisions shown">
              {(["latest", "released"] as const).map((s) => (
                <label key={s} className="flex items-center gap-1.5">
                  <input
                    type="radio"
                    name="scope"
                    value={s}
                    checked={scope === s}
                    onChange={() => setScope(s)}
                    data-testid={`scope-${s}`}
                    className="accent-[var(--pims-accent)]"
                  />
                  {s === "latest" ? "Latest" : "Released"}
                </label>
              ))}
            </fieldset>
            {tagContext && (
              <span className="flex items-center gap-1 rounded-[3px] bg-[var(--pims-band)] px-2 py-0.5 text-[12.5px]" data-testid="tag-context">
                Tag {tagContext}
                <button type="button" aria-label="Clear tag context" onClick={() => setTagContext(null)} className="px-1">
                  &times;
                </button>
              </span>
            )}
            {groupContext && (
              <span className="flex items-center gap-1 rounded-[3px] bg-[var(--pims-band)] px-2 py-0.5 text-[12.5px]" data-testid="group-context">
                {groupKind(groupContext)} {groupContext}
                <button type="button" aria-label={`Clear ${groupKind(groupContext).toLowerCase()} context`} onClick={() => setGroupContext(null)} className="px-1">
                  &times;
                </button>
              </span>
            )}
            <button
              type="button"
              aria-label={listHidden ? "Show the documents list" : "Hide the documents list"}
              aria-pressed={listHidden}
              data-testid="toggle-list"
              onClick={() => setListHidden((h) => !h)}
              className="ml-auto grid size-7 place-items-center rounded-[3px] border border-[var(--pims-accent)] bg-white text-[var(--pims-accent)] transition-colors hover:bg-[var(--pims-hover)]"
            >
              {listHidden ? <PanelLeftOpen className="size-4" aria-hidden /> : <PanelLeftClose className="size-4" aria-hidden />}
            </button>
          </div>
          {note && (
            <div className="px-3 pt-2">
              <Notice testId="context-note">{note}</Notice>
            </div>
          )}
          <div className="flex min-h-0 flex-1">
            <section
              className={`min-w-0 flex-col border-r border-[var(--pims-border)] ${listHidden && selected ? "hidden" : "flex"} ${selected ? "basis-[58%]" : "flex-1"}`}
              aria-label="Documents"
            >
              <Grid
                label="Documents"
                testId="document-grid"
                columns={COLUMNS}
                rows={gridRows}
                rowKey={(r) => r.number}
                selected={selected}
                onSelect={selectRow}
                filters={filters}
                onFiltersChange={setFilters}
                scrollRequest={scrollRequest}
              />
            </section>
            {selected && (
              <section className="flex min-w-0 flex-1 flex-col" aria-label="Document details">
                {detail && detail.document.number === selected ? (
                  <DocumentDetail
                    key={detail.document.number}
                    detail={detail}
                    highlight={focus ?? highlight}
                    onOpenTag={(tag) => broadcast({ kind: "tag", id: TagId.parse(tag) })}
                  />
                ) : (
                  <div className="p-4 text-[var(--pims-muted)]">Loading…</div>
                )}
              </section>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

