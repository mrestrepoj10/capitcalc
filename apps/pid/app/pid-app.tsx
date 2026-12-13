"use client"

import type { PidDrawingDetail, PidIndex, PidItemRow } from "@capitcalc/backend/types"
import { DocumentId, TagId, type PanelStatus, type SelectionTarget } from "@capitcalc/contract"
import { Notice, usePanel, usePopupSignIn, useHydrated, type SelectResult, type SessionView } from "@capitcalc/pims-ui"
import { Tabs, TabsList, TabsPanel, TabsTab } from "@ui-sdk/react/tabs"
import { Box, LayoutGrid, Maximize, Search, Tag, X, ZoomIn, ZoomOut } from "lucide-react"
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react"

import { SheetCanvas, type CanvasHandle } from "@/app/sheet-canvas"
import { getJson } from "@/lib/fetch"

const SIGNIN_MESSAGE = "capitcalc-pid.signin-code"

type DrawingRow = PidIndex["drawings"][number]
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
  const [focusRequest, setFocusRequest] = useState(0)
  const [details, setDetails] = useState<Record<string, PidDrawingDetail>>({})
  const [note, setNote] = useState<string | null>(null)
  const [pane, setPane] = useState<Pane>("properties")
  const [bubble, setBubble] = useState<string | null>(null)
  const [showHotspots, setShowHotspots] = useState(true)
  const [finding, setFinding] = useState(false)
  const canvas = useRef<CanvasHandle | null>(null)
  const pending = useRef<SelectionTarget | null>(initialSelection)
  const signedIn = session.state === "signed-in"

  const number = view.kind === "drawing" ? view.number : null
  const detail = number ? (details[number] ?? null) : null
  const row = number ? (index?.drawings.find((d) => d.number === number) ?? null) : null
  const focusItem = detail?.items.find((i) => i.tag === focus) ?? null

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
    setBubble(null)
    setFinding(false)
    setFocusRequest((n) => n + 1)
  }, [])

  const applySelection = useCallback(
    (target: SelectionTarget, idx: PidIndex): SelectResult => {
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
    onSelect: (target) => {
      if (!signedIn || !index) {
        pending.current = target
        return { handled: false, reason: "not signed in to SmartPlant P&ID; selection kept for after sign-in" }
      }
      return applySelection(target, index)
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
      const target = pending.current
      pending.current = null
      if (target) applySelection(target, res.body)
    }
  })

  const appliedInitial = useRef(false)
  useEffect(() => {
    if (appliedInitial.current || !signedIn || !index || !pending.current) return
    appliedInitial.current = true
    const target = pending.current
    pending.current = null
    applySelection(target, index)
  }, [signedIn, index, applySelection])

  /** The user picked an item here: put it in context and tell the other panels. */
  const pick = useCallback(
    (item: { tag: string; pidTag: string }, opts: { bubble: boolean; pan: boolean }) => {
      setFocus(item.tag)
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
          <aside className="hidden w-[232px] shrink-0 flex-col border-l border-[var(--sdx-border)] bg-white @[640px]:flex" aria-label="Item">
            <SidePane
              pane={pane}
              onPane={setPane}
              item={view.kind === "drawing" ? focusItem : null}
              detail={detail}
              row={row}
              onPick={(item) => pick(item, { bubble: false, pan: true })}
              onOpenDocument={openDocument}
            />
          </aside>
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
      <span className="min-w-0 truncate text-[var(--sdx-crumb)]" data-testid="breadcrumb">
        {row ? (
          <>
            JIC &rsaquo; {row.area} &rsaquo; {discipline} &rsaquo;{" "}
            <span className="text-white" data-testid="drawing-number">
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
          <span className="rounded-[10px] bg-[var(--sdx-chip)] px-[7px] py-[2px] text-[11px]" data-testid="drawing-revision">
            Rev {row.revision}
          </span>
          <span className={`rounded-[10px] px-[7px] py-[2px] text-[11px] ${approved ? "bg-[var(--sdx-ok)]" : "bg-[var(--sdx-warn)]"}`}>{row.status}</span>
        </>
      )}
      <span className="mx-1 h-4 w-px bg-white/20" aria-hidden />
      {persona ? (
        <span className="flex items-center gap-2 text-[11.5px]">
          <span data-testid="auth-state">Signed in as {persona}</span>
          <span className="rounded-[10px] bg-[var(--sdx-chip)] px-[7px] py-[2px] text-[11px]">Read-only</span>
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
    <div className="absolute top-2 left-2 z-10 flex gap-1" role="toolbar" aria-label="Drawing">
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
            {["Drawing No.", "Title", "Rev", "Status", "Items", "Sheet"].map((h) => (
              <th key={h} className="border-b border-[var(--sdx-border)] px-2.5 py-1.5 font-semibold">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {drawings.map((d) => (
            <tr key={d.number} data-row-key={d.number} onClick={() => onOpen(d.number)} className="cursor-pointer border-b border-[var(--sdx-line)] hover:bg-[#eef4fb]">
              <td className="px-2.5 py-1 font-mono text-[var(--sdx-blue)]">{d.number}</td>
              <td className="max-w-[280px] truncate px-2.5 py-1">{d.title}</td>
              <td className="px-2.5 py-1">{d.revision}</td>
              <td className="px-2.5 py-1">{d.status}</td>
              <td className="tabular px-2.5 py-1 text-right">{d.items}</td>
              <td className="px-2.5 py-1 text-[var(--sdx-muted)]">{d.generated ? "Generated" : "Not generated"}</td>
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
  detail,
  row,
  onPick,
  onOpenDocument,
}: {
  pane: Pane
  onPane: (pane: Pane) => void
  item: PidItemRow | null
  detail: PidDrawingDetail | null
  row: DrawingRow | null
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
        {item && row ? <Properties item={item} row={row} /> : empty}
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

function Kv({ label, children, testId }: { label: string; children: ReactNode; testId?: string }) {
  return (
    <div className="grid grid-cols-[84px_1fr] gap-1.5 border-b border-[var(--sdx-line)] px-2.5 py-[5px]">
      <span className="text-[var(--sdx-muted)]">{label}</span>
      <span className="tabular min-w-0 break-words" data-testid={testId}>
        {children}
      </span>
    </div>
  )
}

function Properties({ item, row }: { item: PidItemRow; row: DrawingRow }) {
  return (
    <div data-testid="properties">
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
        <Kv key={d.key} label={d.label} testId={`prop-${d.key}`}>
          {valueText(d.value, d.unit)}
        </Kv>
      ))}
      <Kv label="Drawing">{item.drawing}</Kv>
      <Kv label="Revision">{row.revision}</Kv>
      {item.layoutDrawing && <Kv label="Layout">{item.layoutDrawing}</Kv>}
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
