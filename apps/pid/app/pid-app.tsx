"use client"

import type { PidDrawingDetail, PidIndex, PidItemRow } from "@capitcalc/backend/types"
import { DocumentId, TagId, type PanelStatus, type SelectionTarget } from "@capitcalc/contract"
import { Notice, usePanel, usePopupSignIn, useHydrated, type SelectResult, type SessionView } from "@capitcalc/pims-ui"
import { Tabs, TabsList, TabsPanel, TabsTab } from "@ui-sdk/react/tabs"
import { Box, LayoutGrid, Maximize, Search, Tag, X, ZoomIn, ZoomOut } from "lucide-react"
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react"

import { SheetCanvas, type CanvasHandle } from "@/app/sheet-canvas"
import { getJson, postJson } from "@/lib/fetch"

const SIGNIN_MESSAGE = "capitcalc-pid.signin-code"

type DrawingRow = PidIndex["drawings"][number]
type Drop = PidIndex["drops"][number]
/** What the canvas area shows: the drawing list, or one drawing. */
type View = { kind: "list" } | { kind: "drawing"; number: string }
type Pane = "properties" | "related"

const DISCIPLINE: Record<string, string> = { PR: "Process", EL: "Electrical", IC: "Instrumentation", PL: "Pipelines", MA: "Marine", SA: "Safety", TE: "Telecom", SU: "SURF", ST: "Structural" }

function unitText(unit: string | null) {
  return unit === "degC" || unit === "C" ? "°C" : (unit ?? "")
}
function valueText(value: number | string | null, unit: string | null) {
  if (value === null || value === "") return ""
  return `${value}${unit ? ` ${unitText(unit)}` : ""}`
}
const kindText = (kind: string) => kind.replace(/_/g, " ")
/** The issue status as a narrow drawing bar and the drawing list show it. */
const STATUS_SHORT: Record<string, string> = { "Approved for construction": "AFC" }

/** Native tag first, then the plant tag; a native tag that names two items is not a match. */
function findItem(index: PidIndex, id: string) {
  const exact = index.items.find((i) => i.tag === id)
  if (exact) return exact
  const native = index.items.filter((i) => i.pidTag === id)
  return native.length === 1 ? native[0]! : null
}

export function PidApp({
  shellOrigin,
  initialSession,
  initialIndex,
  initialSelection,
}: {
  shellOrigin: string | null
  initialSession: SessionView
  initialIndex: PidIndex | null
  initialSelection: SelectionTarget | null
}) {
  const [session, setSession] = useState(initialSession)
  const [index, setIndex] = useState<PidIndex | null>(initialIndex)
  const [view, setView] = useState<View>({ kind: "list" })
  const [focus, setFocus] = useState<string | null>(null)
  /** The attribute of the focused item that the shared context is about (RFP 3.4), by its library key. */
  const [attribute, setAttribute] = useState<string | null>(null)
  const [focusRequest, setFocusRequest] = useState(0)
  const [details, setDetails] = useState<Record<string, PidDrawingDetail>>({})
  const [note, setNote] = useState<string | null>(null)
  const [pane, setPane] = useState<Pane>("properties")
  const [bubble, setBubble] = useState<string | null>(null)
  const [showHotspots, setShowHotspots] = useState(true)
  const [finding, setFinding] = useState(false)
  const canvas = useRef<CanvasHandle | null>(null)
  const pending = useRef<{ target: SelectionTarget; attribute: string | null } | null>(initialSelection && { target: initialSelection, attribute: null })
  const signedIn = session.state === "signed-in"

  const number = view.kind === "drawing" ? view.number : null
  const detail = number ? (details[number] ?? null) : null
  const row = number ? (index?.drawings.find((d) => d.number === number) ?? null) : null
  const focusItem = detail?.items.find((i) => i.tag === focus) ?? null
  const drops = index?.drops
  const sheetVersion = (drops ?? []).map((d) => `${d.drop}:${d.appliedAt ?? "staged"}`).join(",")

  /** The index and the open drawing again, after a data drop was applied or undone; the drawing stays on screen meanwhile. */
  const reload = useCallback(async (open: string | null) => {
    const [res, drawing] = await Promise.all([getJson<PidIndex>("/api/index"), open ? getJson<PidDrawingDetail>(`/api/drawings/${encodeURIComponent(open)}`) : null])
    if (res.ok) setIndex(res.body)
    setDetails(open && drawing?.ok ? { [open]: drawing.body } : {})
  }, [])

  // A drop applied in another window, or undone by the workspace's reset, changes the values shown here.
  useEffect(() => {
    if (!signedIn || !drops) return
    const known = JSON.stringify(drops)
    const timer = setInterval(async () => {
      const res = await getJson<Drop[]>("/api/drops")
      if (res.ok && JSON.stringify(res.body) !== known) void reload(number)
    }, 5000)
    return () => clearInterval(timer)
  }, [signedIn, drops, reload, number])

  async function applyDrop(drop: number) {
    const res = await postJson<{ changed: boolean }>("/api/drops", { drop })
    if (!res.ok) setNote(`Drop ${drop} not applied: ${res.error}`)
    await reload(number)
  }

  useEffect(() => {
    if (!number || details[number]) return
    let live = true
    void getJson<PidDrawingDetail>(`/api/drawings/${encodeURIComponent(number)}`).then((res) => {
      if (live && res.ok) setDetails((d) => ({ ...d, [number]: res.body }))
    })
    return () => {
      live = false
    }
  }, [number, details])

  const status: PanelStatus = {
    auth: signedIn ? { state: "signed-in", persona: { displayName: session.displayName } } : { state: "signed-out" },
    health: "ok",
  }

  /** Open a drawing, optionally with an item in context, and bring that item into view. */
  const open = useCallback((drawing: string, tag: string | null) => {
    setView({ kind: "drawing", number: drawing })
    setFocus(tag)
    setAttribute(null)
    setBubble(null)
    setFinding(false)
    setFocusRequest((n) => n + 1)
  }, [])

  const applySelection = useCallback(
    (target: SelectionTarget, idx: PidIndex, attribute: string | null): SelectResult => {
      if (target.kind === "tag") {
        const item = findItem(idx, target.id)
        if (!item) {
          setFocus(null)
          setBubble(null)
          setNote(`Not on a P&ID: ${target.id} is on no drawing in the P&ID database.`)
          return { handled: false, reason: `${target.id} is not on any P&ID drawing` }
        }
        setNote(null)
        setPane("properties")
        open(item.drawing, item.tag)
        setAttribute(attribute)
        return { handled: true }
      }
      if (target.kind === "document") {
        const drawing = idx.drawings.find((d) => d.number === target.id)
        if (!drawing) return { handled: false, reason: `${target.id} is not a P&ID drawing` }
        setNote(null)
        open(drawing.number, null)
        return { handled: true }
      }
      return { handled: false, reason: `SmartPlant P&ID does not select by ${target.kind}` }
    },
    [open]
  )

  const { broadcast } = usePanel({
    id: "pid",
    title: "SmartPlant P&ID",
    shellOrigin,
    status,
    onSelect: (target, selection) => {
      if (!signedIn || !index) {
        pending.current = { target, attribute: selection.attribute ?? null }
        return { handled: false, reason: "not signed in to SmartPlant P&ID; selection kept for after sign-in" }
      }
      return applySelection(target, index, selection.attribute ?? null)
    },
    onClear: () => {
      pending.current = null
      setView({ kind: "list" })
      setFocus(null)
      setAttribute(null)
      setBubble(null)
      setFinding(false)
      setNote(null)
    },
  })

  const { signIn, signOut, error: signInError } = usePopupSignIn(SIGNIN_MESSAGE, async (next) => {
    if (next.state === "signed-out") {
      setSession(next)
      setIndex(null)
      setDetails({})
      setView({ kind: "list" })
      setFocus(null)
      return
    }
    // The index loads before the session shows as signed in, so a selection that arrives
    // meanwhile is kept for after sign-in instead of answered against no index.
    const res = await getJson<PidIndex>("/api/index")
    setSession(next)
    if (res.ok) {
      setIndex(res.body)
      const kept = pending.current
      pending.current = null
      if (kept) applySelection(kept.target, res.body, kept.attribute)
    }
  })

  const appliedInitial = useRef(false)
  useEffect(() => {
    if (appliedInitial.current || !signedIn || !index || !pending.current) return
    appliedInitial.current = true
    const kept = pending.current
    pending.current = null
    applySelection(kept.target, index, kept.attribute)
  }, [signedIn, index, applySelection])

  /** The user picked an item here: put it in context and tell the other panels. */
  const pick = useCallback(
    (item: { tag: string; pidTag: string }, opts: { bubble: boolean; pan: boolean }) => {
      setFocus(item.tag)
      setAttribute(null)
      setNote(null)
      setBubble(opts.bubble ? item.tag : null)
      if (opts.pan) setFocusRequest((n) => n + 1)
      broadcast({ kind: "tag", id: TagId.parse(item.tag) }, item.pidTag !== item.tag ? item.pidTag : undefined)
    },
    [broadcast]
  )

  const openDocument = (number: string) => broadcast({ kind: "document", id: DocumentId.parse(number) })
  const onReady = useCallback((handle: CanvasHandle) => {
    canvas.current = handle
  }, [])

  return (
    <div className="sdx @container flex h-full flex-col">
      <DrawingBar
        row={row}
        listCount={index?.drawings.length ?? null}
        persona={signedIn ? session.displayName : null}
        onList={() => {
          setView({ kind: "list" })
          setBubble(null)
        }}
        onSignIn={signIn}
        onSignOut={signOut}
      />
      {signInError && (
        <div className="p-2">
          <Notice tone="error">{signInError}</Notice>
        </div>
      )}
      {!signedIn || !index ? (
        <div className="p-4">
          <Notice testId="signed-out-notice">Sign in to open SmartPlant P&amp;ID.</Notice>
        </div>
      ) : (
        <div className="flex min-h-0 flex-1">
          <div className="relative min-w-0 flex-1 bg-[var(--sdx-canvas)]">
            {view.kind === "list" ? (
              <DrawingList drawings={index.drawings} onOpen={(n) => open(n, null)} />
            ) : (
              <>
                <Toolbar
                  onZoomIn={() => canvas.current?.zoom(1.4)}
                  onZoomOut={() => canvas.current?.zoom(1 / 1.4)}
                  onList={() => setView({ kind: "list" })}
                  showHotspots={showHotspots}
                  onToggleHotspots={() => setShowHotspots((s) => !s)}
                  finding={finding}
                  onFind={() => setFinding((f) => !f)}
                  onFit={() => canvas.current?.fit()}
                />
                {finding && detail && (
                  <FindBox
                    items={detail.items}
                    onPick={(item) => {
                      setFinding(false)
                      pick(item, { bubble: true, pan: true })
                    }}
                  />
                )}
                {!row ? null : !row.generated ? (
                  <NotGenerated row={row} item={focusItem} />
                ) : detail?.drawing.sheet ? (
                  <SheetCanvas
                    drawing={{ ...detail.drawing, sheet: detail.drawing.sheet }}
                    focus={focus}
                    focusRequest={focusRequest}
                    showHotspots={showHotspots}
                    bubbleTag={bubble}
                    onReady={onReady}
                    sheetVersion={sheetVersion}
                    onHotspot={(h) => pick(h, { bubble: true, pan: false })}
                    renderBubble={(h) => (
                      <HotspotBubble
                        item={detail.items.find((i) => i.tag === h.tag) ?? null}
                        pidTag={h.pidTag}
                        onShowInModel={() => {
                          setBubble(null)
                          broadcast({ kind: "tag", id: TagId.parse(h.tag) }, h.pidTag !== h.tag ? h.pidTag : undefined)
                        }}
                        onPane={(p) => {
                          setPane(p)
                          setBubble(null)
                        }}
                        onClose={() => setBubble(null)}
                      />
                    )}
                  />
                ) : (
                  <p className="p-12 text-[var(--sdx-muted)]">Loading drawing…</p>
                )}
              </>
            )}
            {note && (
              <div className="absolute right-3 bottom-3 left-3 z-20 rounded-[3px] border border-[var(--sdx-border)] bg-white px-3 py-2 shadow-[0_2px_8px_rgb(0_0_0/0.12)]" role="status" data-testid="context-note">
                {note}
              </div>
            )}
          </div>
          {/* Properties beside the drawing from 560 px, so the item's record shows at UC0's and UC3's slot size. */}
          {view.kind === "drawing" && (
            <aside className="hidden w-[200px] shrink-0 flex-col border-l border-[var(--sdx-border)] bg-white @[560px]:flex @[800px]:w-[232px]" aria-label="Item" data-testid="side-pane">
              <SidePane
                pane={pane}
                onPane={setPane}
                item={focusItem}
                attribute={attribute}
                detail={detail}
                row={row}
                drops={drops ?? []}
                onApplyDrop={applyDrop}
                onPick={(item) => pick(item, { bubble: false, pan: true })}
                onOpenDocument={openDocument}
              />
            </aside>
          )}
        </div>
      )}
    </div>
  )
}

// ---- chrome ------------------------------------------------------------------

function DrawingBar({
  row,
  listCount,
  persona,
  onList,
  onSignIn,
  onSignOut,
}: {
  row: DrawingRow | null
  listCount: number | null
  persona: string | null
  onList: () => void
  onSignIn: () => void
  onSignOut: () => void
}) {
  const hydrated = useHydrated()
  const discipline = row ? (DISCIPLINE[row.number.split("-")[2] ?? ""] ?? row.discipline) : null
  const approved = row && (row.status === "Approved for construction" || row.status === "As built")
  return (
    <header className="flex h-[30px] shrink-0 items-center gap-2.5 overflow-hidden bg-[var(--sdx-bar)] px-2.5 whitespace-nowrap text-[var(--sdx-bar-text)]">
      <button type="button" onClick={onList} className="font-semibold hover:underline" data-testid="drawings-link">
        Drawings
      </button>
      {/* The path gives way before the drawing number does. */}
      <span className="flex min-w-0 text-[var(--sdx-crumb)]" data-testid="breadcrumb">
        {row ? (
          <>
            <span className="min-w-0 truncate">
              JIC &rsaquo; {row.area} &rsaquo; {discipline} &rsaquo;&nbsp;
            </span>
            <span className="shrink-0 text-white" data-testid="drawing-number">
              {row.number}
            </span>
          </>
        ) : listCount !== null ? (
          `All drawings (${listCount})`
        ) : null}
      </span>
      <span className="grow" />
      {row && (
        <>
          <span className="shrink-0 rounded-[10px] bg-[var(--sdx-chip)] px-[7px] py-[2px] text-[11px]" data-testid="drawing-revision">
            Rev {row.revision}
          </span>
          <span className={`shrink-0 rounded-[10px] px-[7px] py-[2px] text-[11px] ${approved ? "bg-[var(--sdx-ok)]" : "bg-[var(--sdx-warn)]"}`} title={row.status} data-testid="drawing-status">
            <span className="hidden @[900px]:inline">{row.status}</span>
            <span className="@[900px]:hidden">{STATUS_SHORT[row.status] ?? row.status}</span>
          </span>
        </>
      )}
      <span className="mx-1 h-4 w-px bg-white/20" aria-hidden />
      {persona ? (
        <span className="flex items-center gap-2 text-[11.5px]">
          {/* Narrow, the shell's header names the persona and the drawing number keeps the room. */}
          <span data-testid="auth-state" className="sr-only @[900px]:not-sr-only">
            Signed in as {persona}
          </span>
          <span className="rounded-[10px] bg-[var(--sdx-chip)] px-[7px] py-[2px] text-[11px]" title="SmartPlant P&ID is the engineering company's database: viewed here, corrected by its owner">
            Read-only source
          </span>
          <button type="button" onClick={onSignOut} className="text-[var(--sdx-crumb)] hover:text-white hover:underline">
            Sign out
          </button>
        </span>
      ) : (
        <span className="flex items-center gap-2 text-[11.5px]">
          <span data-testid="auth-state">Signed out</span>
          <button type="button" onClick={onSignIn} disabled={!hydrated} className="rounded-[3px] border border-white/60 px-2 py-px hover:bg-white/15">
            Sign in
          </button>
        </span>
      )}
    </header>
  )
}

function ToolButton({ label, onClick, active, children }: { label: string; onClick: () => void; active?: boolean; children: ReactNode }) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={active}
      onClick={onClick}
      className={`grid h-[26px] w-7 place-items-center rounded-[3px] border transition-transform duration-[120ms] active:scale-[0.97] ${
        active ? "border-[var(--sdx-blue)] bg-[#e3eefa] text-[var(--sdx-blue)]" : "border-[#cfd4da] bg-[#f3f4f6] text-[#4a5560] hover:bg-white"
      }`}
    >
      {children}
    </button>
  )
}

function Toolbar(props: {
  onZoomIn: () => void
  onZoomOut: () => void
  onList: () => void
  showHotspots: boolean
  onToggleHotspots: () => void
  finding: boolean
  onFind: () => void
  onFit: () => void
}) {
  return (
    <div className="absolute top-2 left-2 z-10 flex gap-1 rounded-[4px] border border-[#cfd4da] bg-white p-[3px] shadow-[0_1px_3px_rgb(0_0_0/0.1)]" role="toolbar" aria-label="Drawing">
      <ToolButton label="Zoom in" onClick={props.onZoomIn}>
        <ZoomIn className="size-3.5" />
      </ToolButton>
      <ToolButton label="Zoom out" onClick={props.onZoomOut}>
        <ZoomOut className="size-3.5" />
      </ToolButton>
      <ToolButton label="Drawing list" onClick={props.onList}>
        <LayoutGrid className="size-3.5" />
      </ToolButton>
      <ToolButton label="Show tagged items" active={props.showHotspots} onClick={props.onToggleHotspots}>
        <Tag className="size-3.5" />
      </ToolButton>
      <ToolButton label="Find item" active={props.finding} onClick={props.onFind}>
        <Search className="size-3.5" />
      </ToolButton>
      <ToolButton label="Fit drawing" onClick={props.onFit}>
        <Maximize className="size-3.5" />
      </ToolButton>
    </div>
  )
}

function FindBox({ items, onPick }: { items: PidItemRow[]; onPick: (item: PidItemRow) => void }) {
  const [q, setQ] = useState("")
  const matches = useMemo(() => {
    const s = q.trim().toUpperCase()
    return s ? items.filter((i) => i.pidTag.includes(s) || i.tag.includes(s)).slice(0, 8) : []
  }, [items, q])
  return (
    <div className="absolute top-[42px] left-2 z-20 w-60 rounded-[3px] border border-[#cfd4da] bg-white shadow-[0_2px_8px_rgb(0_0_0/0.12)]">
      <input
        autoFocus
        value={q}
        onChange={(e) => setQ(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && matches[0]) onPick(matches[0])
        }}
        placeholder="Item tag on this drawing"
        aria-label="Find item"
        className="h-7 w-full border-b border-[var(--sdx-border)] px-2 font-mono text-[12px] outline-none"
      />
      {matches.map((i) => (
        <button key={i.tag} type="button" onClick={() => onPick(i)} className="flex w-full justify-between gap-2 px-2 py-1 text-left hover:bg-[#eef4fb]">
          <b className="font-mono font-semibold">{i.pidTag}</b>
          <span className="truncate text-[var(--sdx-muted)]">{i.description ?? kindText(i.kind)}</span>
        </button>
      ))}
    </div>
  )
}

function HotspotBubble({
  item,
  pidTag,
  onShowInModel,
  onPane,
  onClose,
}: {
  item: PidItemRow | null
  pidTag: string
  onShowInModel: () => void
  onPane: (pane: Pane) => void
  onClose: () => void
}) {
  const action = "flex w-full items-center gap-2 px-2.5 py-1.5 text-left hover:bg-[#eef4fb]"
  return (
    <div className="bubble w-[196px] rounded-[4px] border border-[#cfd4da] bg-white shadow-[0_4px_14px_rgb(0_0_0/0.16)]" data-testid="hotspot-bubble" role="dialog" aria-label={pidTag}>
      <div className="flex items-start gap-2 border-b border-[var(--sdx-line)] px-2.5 py-2">
        <div className="min-w-0 flex-1">
          <b className="block font-mono text-[12px]">{pidTag}</b>
          <small className="block truncate text-[var(--sdx-muted)]">{item?.description ?? (item ? kindText(item.kind) : "")}</small>
        </div>
        <button type="button" aria-label="Close" onClick={onClose} className="text-[var(--sdx-muted)] hover:text-[var(--sdx-text)]">
          <X className="size-3.5" />
        </button>
      </div>
      <button type="button" className={action} onClick={onShowInModel}>
        <Box className="size-3.5 text-[var(--sdx-blue)]" /> Show in Model
      </button>
      <button type="button" className={action} onClick={() => onPane("properties")}>
        <Tag className="size-3.5 text-[var(--sdx-blue)]" /> Properties
      </button>
      <button type="button" className={`${action} pb-2`} onClick={() => onPane("related")}>
        <LayoutGrid className="size-3.5 text-[var(--sdx-blue)]" /> Related Items
      </button>
    </div>
  )
}

function NotGenerated({ row, item }: { row: DrawingRow; item: PidItemRow | null }) {
  return (
    <div className="grid h-full place-items-center p-8" data-testid="not-generated">
      <div className="max-w-[360px] rounded-[3px] border border-dashed border-[#b8bec6] bg-white/70 px-5 py-4 text-center">
        <p className="font-semibold">Not on a generated drawing</p>
        <p className="mt-1 text-[var(--sdx-muted)]">
          {item ? (
            <>
              <span className="font-mono">{item.pidTag}</span> is on {row.number} rev {row.revision}.{" "}
            </>
          ) : (
            <>
              {row.number} rev {row.revision} lists {row.items} items.{" "}
            </>
          )}
          No sheet has been generated for this drawing yet{item ? "; its P&ID record is in Properties" : ""}.
        </p>
      </div>
    </div>
  )
}

function DrawingList({ drawings, onOpen }: { drawings: DrawingRow[]; onOpen: (number: string) => void }) {
  return (
    <div className="h-full overflow-auto bg-white" data-testid="drawing-list">
      <table className="w-full border-collapse text-left">
        <thead className="sticky top-0 bg-[#f3f4f6] text-[11.5px] text-[var(--sdx-muted)]">
          <tr>
            {["Drawing No.", "Title", "Rev", "Status", "Items"].map((h) => (
              <th key={h} className="border-b border-[var(--sdx-border)] px-2.5 py-1.5 font-semibold whitespace-nowrap">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {drawings.map((d) => (
            <tr key={d.number} data-row-key={d.number} onClick={() => onOpen(d.number)} className="cursor-pointer border-b border-[var(--sdx-line)] hover:bg-[#eef4fb]">
              <td className="px-2.5 py-1 font-mono whitespace-nowrap text-[var(--sdx-blue)]">{d.number}</td>
              <td className="w-full max-w-0 truncate px-2.5 py-1" title={d.title}>
                {d.title}
              </td>
              <td className="px-2.5 py-1">{d.revision}</td>
              <td className="px-2.5 py-1 whitespace-nowrap" title={d.status}>
                {STATUS_SHORT[d.status] ?? d.status}
              </td>
              <td className="tabular px-2.5 py-1 text-right">{d.items}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

// ---- right pane ----------------------------------------------------------------

function SidePane({
  pane,
  onPane,
  item,
  attribute,
  detail,
  row,
  drops,
  onApplyDrop,
  onPick,
  onOpenDocument,
}: {
  pane: Pane
  onPane: (pane: Pane) => void
  item: PidItemRow | null
  attribute: string | null
  detail: PidDrawingDetail | null
  row: DrawingRow | null
  drops: Drop[]
  onApplyDrop: (drop: number) => Promise<void>
  onPick: (item: PidItemRow) => void
  onOpenDocument: (number: string) => void
}) {
  const tab = "relative px-2.5 py-[7px] text-[var(--sdx-muted)] outline-none data-[selected]:font-semibold data-[selected]:text-[var(--sdx-blue)] data-[selected]:shadow-[inset_0_-2px_0_var(--sdx-blue)] focus-visible:ring-2 focus-visible:ring-[var(--sdx-blue)]/40"
  const empty = <p className="px-2.5 py-3.5 text-[var(--sdx-muted)]">Select an item on the drawing.</p>
  return (
    <Tabs value={pane} onValueChange={(v) => v && onPane(v as Pane)} className="flex min-h-0 flex-1 flex-col">
      <TabsList aria-label="Item" className="flex shrink-0 border-b border-[var(--sdx-border)]">
        <TabsTab value="properties" className={tab} data-testid="tab-properties">
          Properties
        </TabsTab>
        <TabsTab value="related" className={tab} data-testid="tab-related">
          Related Items
        </TabsTab>
      </TabsList>
      <TabsPanel value="properties" className="min-h-0 flex-1 overflow-auto">
        {item && row ? <Properties item={item} row={row} attribute={attribute} drops={drops} onApplyDrop={onApplyDrop} /> : empty}
      </TabsPanel>
      <TabsPanel value="related" className="min-h-0 flex-1 overflow-auto">
        {item && row && detail ? <Related item={item} row={row} detail={detail} onPick={onPick} onOpenDocument={onOpenDocument} /> : empty}
      </TabsPanel>
    </Tabs>
  )
}

function ItemHeader({ item }: { item: PidItemRow }) {
  return (
    <div className="flex items-center gap-2 border-b border-[#e6e9ed] p-2.5">
      <span className="grid size-[26px] shrink-0 place-items-center rounded-full border border-[#cfd4da] text-[#d9a514]" aria-hidden>
        <Tag className="size-3.5" />
      </span>
      <div className="min-w-0">
        <b className="block font-mono text-[12px]" data-testid="props-title">
          {item.pidTag}
        </b>
        <small className="block text-[var(--sdx-muted)]">{item.description ?? kindText(item.kind)}</small>
      </div>
    </div>
  )
}

function Kv({ label, children, testId, context }: { label: string; children: ReactNode; testId?: string; context?: boolean }) {
  return (
    <div className="kv grid grid-cols-[84px_1fr] gap-1.5 border-b border-[var(--sdx-line)] px-2.5 py-[5px]" data-context={context || undefined}>
      <span className="text-[var(--sdx-muted)]">{label}</span>
      <span className="tabular min-w-0 break-words" data-testid={testId}>
        {children}
      </span>
    </div>
  )
}

function Properties({ item, row, attribute, drops, onApplyDrop }: { item: PidItemRow; row: DrawingRow; attribute: string | null; drops: Drop[]; onApplyDrop: (drop: number) => Promise<void> }) {
  const mine = drops.filter((d) => d.changes.some((c) => c.tag === item.tag))
  const applied = mine.filter((d) => d.status === "applied").at(-1)
  const staged = mine.find((d) => d.status === "staged")
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    // The attribute in context comes into view in this pane only: scrollIntoView would also scroll the shell.
    const el = box.current?.querySelector<HTMLElement>('[data-context="true"]')
    const pane = box.current?.parentElement
    if (!el || !pane) return
    const top = el.getBoundingClientRect().top - pane.getBoundingClientRect().top + pane.scrollTop
    if (top < pane.scrollTop || top + el.offsetHeight > pane.scrollTop + pane.clientHeight) pane.scrollTop = top - pane.clientHeight / 3
  }, [item.tag, attribute])
  return (
    <div ref={box} data-testid="properties">
      <ItemHeader item={item} />
      <Kv label="Item tag" testId="props-item-tag">
        {item.pidTag}
      </Kv>
      {item.tag !== item.pidTag && (
        <Kv label="Plant tag" testId="props-plant-tag">
          {item.tag}
        </Kv>
      )}
      <Kv label="Kind">{kindText(item.kind)}</Kv>
      {item.data.map((d) => (
        <Kv key={d.key} label={d.label} testId={`prop-${d.key}`} context={d.key === attribute}>
          {valueText(d.value, d.unit)}
        </Kv>
      ))}
      <Kv label="Drawing">{item.drawing}</Kv>
      <Kv label="Revision">{row.revision}</Kv>
      {applied && (
        <Kv label="Record" testId="props-record">
          Drop {applied.drop}, {formatDropTime(applied.appliedAt!)}, from {applied.originator}
        </Kv>
      )}
      {item.layoutDrawing && <Kv label="Layout">{item.layoutDrawing}</Kv>}
      {staged && <StagedDrop drop={staged} tag={item.tag} onApply={onApplyDrop} />}
    </div>
  )
}

function formatDropTime(ms: number) {
  return new Date(ms).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false })
}

/**
 * A presenter's demo event, kept apart from the record: the engineering company's correction is
 * staged as its next data drop, and receiving it stands in for the owner correcting its database.
 * Nobody edits the P&ID here.
 */
function StagedDrop({ drop, tag, onApply }: { drop: Drop; tag: string; onApply: (drop: number) => Promise<void> }) {
  const [busy, setBusy] = useState(false)
  return (
    <div className="m-2.5 flex flex-col gap-1.5 rounded-[3px] border border-dashed border-[#b8c0c8] bg-[#f7f8f9] p-2 text-[11.5px]" data-testid="staged-drop" data-drop={drop.drop}>
      <span className="text-[10.5px] font-semibold tracking-[0.04em] text-[var(--sdx-muted)] uppercase">Demo event</span>
      <span>
        Simulates the engineering company&apos;s correction: drop {drop.drop} from {drop.originator} sets
      </span>
      <ul className="flex flex-col gap-0.5">
        {drop.changes
          .filter((c) => c.tag === tag)
          .map((c) => (
            <li key={c.key} className="tabular">
              {c.label} {valueText(c.from, c.unit)} → <b>{valueText(c.to, c.unit)}</b>
              <small className="block text-[var(--sdx-muted)]">
                per {c.basis.document} rev {c.basis.revision}
              </small>
            </li>
          ))}
      </ul>
      <button
        type="button"
        disabled={busy}
        onClick={async () => {
          setBusy(true)
          await onApply(drop.drop)
          setBusy(false)
        }}
        className="h-6 self-start rounded-[3px] border border-[var(--sdx-blue)] bg-white px-2 text-[var(--sdx-blue)] transition-transform duration-[120ms] hover:bg-[#eef4fb] active:scale-[0.97] motion-reduce:active:scale-100"
        data-testid="apply-drop"
        data-guide="receive-drop"
      >
        Receive drop {drop.drop}
      </button>
    </div>
  )
}

function Related({
  item,
  row,
  detail,
  onPick,
  onOpenDocument,
}: {
  item: PidItemRow
  row: DrawingRow
  detail: PidDrawingDetail
  onPick: (item: PidItemRow) => void
  onOpenDocument: (number: string) => void
}) {
  const connected = detail.drawing.connections
    .flatMap(([a, b]) => (a === item.tag ? [b] : b === item.tag ? [a] : []))
    .filter((tag, i, all) => all.indexOf(tag) === i)
    .map((tag) => detail.items.find((i) => i.tag === tag))
    .filter((i): i is PidItemRow => Boolean(i))
  const heading = "bg-[#f3f4f6] px-2.5 py-1 text-[11px] font-semibold text-[var(--sdx-muted)]"
  const link = "flex w-full flex-col items-start px-2.5 py-1 text-left hover:bg-[#eef4fb]"
  return (
    <div data-testid="related">
      <ItemHeader item={item} />
      <h3 className={heading}>Connected on this drawing</h3>
      {connected.length ? (
        connected.map((c) => (
          <button key={c.tag} type="button" className={link} onClick={() => onPick(c)} data-testid={`related-${c.tag}`}>
            <b className="font-mono text-[var(--sdx-blue)]">{c.pidTag}</b>
            <small className="text-[var(--sdx-muted)]">{c.description ?? kindText(c.kind)}</small>
          </button>
        ))
      ) : (
        <p className="px-2.5 py-1.5 text-[var(--sdx-muted)]">{row.generated ? "No connections drawn." : "The drawing has no generated sheet."}</p>
      )}
      <h3 className={heading}>Drawings</h3>
      {[
        { number: row.number, label: `P&ID, rev ${row.revision}` },
        ...(item.layoutDrawing ? [{ number: item.layoutDrawing, label: "Layout drawing" }] : []),
      ].map((d) => (
        <button key={d.number} type="button" className={link} onClick={() => onOpenDocument(d.number)} title="Open in the document register">
          <b className="font-mono text-[var(--sdx-blue)]">{d.number}</b>
          <small className="text-[var(--sdx-muted)]">{d.label}</small>
        </button>
      ))}
    </div>
  )
}
