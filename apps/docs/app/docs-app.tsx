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
  const pendingSelection = useRef<SelectionTarget | null>(initialSelection)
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
    (target: SelectionTarget, list: DocsRow[]): SelectResult => {
      if (target.kind === "tag") {
        const indexed = list.filter((d) => d.tags.includes(target.id))
        if (!indexed.length) {
          setNote(`The Document Register indexes no document for tag ${target.id}.`)
          return { handled: false, reason: `no document indexed for tag ${target.id}` }
        }
        const doc = primaryFor(indexed)
        setTagContext(target.id)
        setFilters({})
        if (doc.docStatus !== "Released") setScope("latest")
        setNote(null)
        void select(doc.number)
        setScrollRequest((n) => n + 1)
        return { handled: true }
      }
      if (target.kind === "document") {
        const doc = list.find((d) => d.number === target.id)
        if (!doc) {
          setNote(`Document ${target.id} is not in the Document Register.`)
          return { handled: false, reason: `no document ${target.id}` }
        }
        if (tagContext && !doc.tags.includes(tagContext)) setTagContext(null)
        if (!applyFilters([doc], COLUMNS, filters).length) setFilters({})
        if (doc.docStatus !== "Released") setScope("latest")
        setNote(null)
        void select(doc.number)
        setScrollRequest((n) => n + 1)
        return { handled: true }
      }
      return { handled: false, reason: `the Document Register does not select by ${target.kind}` }
    },
    [filters, tagContext, select]
  )

  const { broadcast } = usePanel({
    id: "docs",
    title: "Document Register",
    shellOrigin,
    status,
    onSelect: (target) => {
      if (!signedIn) {
        pendingSelection.current = target
        return { handled: false, reason: "not signed in to the Document Register; selection kept for after sign-in" }
      }
      return applySelection(target, rows)
    },
  })

  const { signIn, signOut, error: signInError } = usePopupSignIn(SIGNIN_MESSAGE, async (next) => {
    if (next.state === "signed-out") {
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
    setNote(null)
    void select(row.number)
    broadcast({ kind: "document", id: DocumentId.parse(row.number) })
  }

  const gridRows = useMemo(
    () => rows.filter((r) => (scope === "released" ? r.docStatus === "Released" : true) && (!tagContext || r.tags.includes(tagContext))),
    [rows, scope, tagContext]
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
          </div>
          {note && (
            <div className="px-3 pt-2">
              <Notice testId="context-note">{note}</Notice>
            </div>
          )}
          <div className="flex min-h-0 flex-1">
            <section className="flex min-w-0 basis-[58%] flex-col border-r border-[var(--pims-border)]" aria-label="Documents">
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
            <section className="flex min-w-0 flex-1 flex-col" aria-label="Document details">
              {detail && detail.document.number === selected ? (
                <DocumentDetail
                  key={detail.document.number}
                  detail={detail}
                  highlight={highlight}
                  onOpenTag={(tag) => broadcast({ kind: "tag", id: TagId.parse(tag) })}
                />
              ) : (
                <div className="p-4 text-[var(--pims-muted)]">{selected ? "Loading…" : "Select a document to preview it."}</div>
              )}
            </section>
          </div>
        </div>
      )}
    </div>
  )
}

