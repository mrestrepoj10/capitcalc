"use client"

import { Box, BoxDashed, CircleUser, Focus as FocusIcon, Home, LayoutGrid, LocateFixed, Search, X } from "lucide-react"
import { useEffect, useLayoutEffect, useRef, useState } from "react"

import { getJson } from "@/lib/fetch"
import { NO_STATUS, noStatusOf, OVERLAYS, overlayIds, paintOf, scopeLabel, type OverlayData, type OverlayId, type OverlayStatus, type Paint, type Scope, type Tally } from "@/lib/overlays"
import { MARK_KINDS, MARKS, type MarkKind, type When } from "@/lib/schedule"
import type { Scene } from "@/lib/viewer/scene"
import type { ModelInfo, SearchHit, TagRecord, Viewpoint } from "@/lib/types"
import { cn } from "@/lib/utils"
import type { ViewerPrefs } from "@/lib/viewer-prefs"

/** What the model shows for the shared context. */
export type Focus =
  | { kind: "tag"; tag: string; globalIds: string[]; nodes: number; shownFor?: string }
  | { kind: "subsystem"; subsystem: string; nodes: number; shownFor: string }
  | { kind: "group"; scope: Scope }
  /** A schedule activity: the elements of the work pack it installs (selected), or its sub-system (framed). */
  | { kind: "activity"; activity: string; name: string; scope: "work_pack" | "subsystem"; nodes: number }

/** The overlay on the model and what it painted in its scope. */
export interface ShownOverlay {
  id: OverlayId
  data: OverlayData
  scope: Scope
  tally: Tally
  /** For an overlay over time: the date and version painted, as last committed. */
  when?: When
}

const chrome = "bg-[var(--scene-chrome)] text-white/90 backdrop-blur"
/**
 * A press scales a control down a little; under reduced motion it darkens instead. A key press changes
 * it at once: the button is marked while a key works it, and loses the mark on the next pointer press.
 */
const press =
  "transition-[background-color,scale] duration-150 ease-[var(--ease-out)] active:scale-[0.94] motion-reduce:transition-none motion-reduce:active:scale-100 motion-reduce:active:bg-white/25 data-keyboard:transition-none data-keyboard:active:scale-100"
const keyboardPress = {
  onKeyDown: (e: React.KeyboardEvent<HTMLElement>) => e.currentTarget.setAttribute("data-keyboard", ""),
  onPointerDown: (e: React.PointerEvent<HTMLElement>) => e.currentTarget.removeAttribute("data-keyboard"),
}

export function SignedOut({ onSignIn, error }: { onSignIn: () => void; error: string | null }) {
  return (
    <div className="absolute inset-0 grid place-items-center bg-[#2c2f33]">
      <div className="flex w-72 flex-col items-start gap-3 rounded-lg bg-white p-5 shadow-[var(--shadow-pop)]" data-testid="signed-out">
        <div className="flex items-center gap-2 font-medium">
          <Box className="size-4" aria-hidden /> 3D Model
        </div>
        <p className="text-[var(--muted-foreground)]">Sign in to open the model.</p>
        <button
          type="button"
          onClick={onSignIn}
          data-guide="sign-in"
          className="h-8 rounded-md bg-[var(--foreground)] px-3 text-white transition-transform active:scale-[0.97]"
        >
          Sign in
        </button>
        {error && <p className="text-[#c0271f]">{error}</p>}
      </div>
    </div>
  )
}

export function Banner({ text, onDismiss }: { text: string; onDismiss: () => void }) {
  return (
    <div
      role="status"
      data-testid="banner"
      data-scene-avoid
      className="pop-in pointer-events-auto flex min-w-0 flex-1 items-center gap-2 rounded-md border border-[var(--border)] bg-white px-3 py-1.5 text-[12.5px] shadow-[var(--shadow-pop)]"
    >
      <span className="size-1.5 shrink-0 rounded-full bg-[var(--warn)]" aria-hidden />
      <span className="grow">{text}</span>
      <button type="button" onClick={onDismiss} aria-label="Dismiss" className="text-[var(--faint-foreground)] hover:text-[var(--foreground)]">
        <X className="size-3.5" />
      </button>
    </div>
  )
}

/** `onGoTo` is set while Zoom to selection is off: the camera stayed, and Go to flies it there. */
export function FocusChip({ focus, status, raised, onGoTo }: { focus: Focus; status: OverlayStatus | null; raised: boolean; onGoTo: (() => void) | null }) {
  return (
    <div
      // Beside the model toolbar where the panel is wide enough, else above it, so the toolbar never cuts the GlobalId (shot 05).
      className={cn("pop-in absolute left-3 max-w-[calc(100%-300px)] rounded-md px-3 py-2 font-mono min-[1000px]:max-w-[calc(50%-234px)]", raised ? "bottom-[150px]" : "bottom-14 min-[1000px]:bottom-3", chrome)}
      data-testid="focus-chip"
      data-scene-avoid
      data-guide="focus"
      data-activity={focus.kind === "activity" ? focus.activity : undefined}
    >
      {/* A long name wraps rather than being cut (a sub-system's name beside Go to); Go to stays on its first line. */}
      <div className="flex items-start gap-2">
        <div className="min-w-0 text-[13px] font-medium text-[var(--ctx)] [overflow-wrap:anywhere]" data-testid="focus-tag">
          {focus.kind === "tag" ? focus.tag : focus.kind === "subsystem" ? focus.subsystem : focus.kind === "activity" ? focus.activity : scopeLabel(focus.scope)}
        </div>
        {onGoTo && (
          <button
            type="button"
            onClick={onGoTo}
            {...keyboardPress}
            className={cn("ml-auto flex h-5 shrink-0 items-center gap-1 rounded bg-white/10 px-1.5 font-sans text-[11px] text-white/90 hover:bg-white/20", press)}
            data-testid="focus-go-to"
          >
            <LocateFixed className="size-3" aria-hidden />
            Go to
          </button>
        )}
      </div>
      {focus.kind === "activity" && (
        <div className="font-sans text-[11.5px] text-white/85 [overflow-wrap:anywhere]" data-testid="focus-activity-name">
          {focus.name}
        </div>
      )}
      {status && (
        <div className="flex items-center gap-1.5 truncate font-sans text-[11px] text-white/80" data-testid="focus-status">
          <Swatch paint={paintOf(status)} />
          {status.label}
        </div>
      )}
      <div className="truncate text-[11px] text-white/60 tabular-nums">
        {focus.kind === "group" ? null : focus.kind === "activity" ? (
          <>
            {focus.scope === "work_pack" ? `${focus.nodes} objects of its work pack selected` : `sub-system framed, ${focus.nodes} objects`}
          </>
        ) : focus.shownFor ? (
          <>shown for {focus.shownFor}</>
        ) : focus.kind === "tag" ? (
          <>
            GlobalId <span data-testid="focus-globalid">{focus.globalIds[0] ?? "none"}</span>
            {focus.globalIds.length > 1 && ` +${focus.globalIds.length - 1}`}
          </>
        ) : null}
      </div>
    </div>
  )
}

export function Toolbar({
  persona,
  searching,
  browsing,
  onHome,
  onSearch,
  onBrowse,
  onFit,
  prefs,
  onPrefs,
  onSignOut,
  overlay,
  onOverlay,
}: {
  overlay: OverlayId | null
  onOverlay: (id: OverlayId) => void
  prefs: ViewerPrefs
  onPrefs: (change: Partial<ViewerPrefs>) => void
  persona: string
  searching: boolean
  browsing: boolean
  onHome: () => void
  onSearch: () => void
  onBrowse: () => void
  onFit: () => void
  onSignOut: () => void
}) {
  const [menu, setMenu] = useState(false)
  const button = (label: string, icon: React.ReactNode, onClick: () => void, pressed?: boolean, testId?: string) => (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={pressed}
      onClick={onClick}
      {...keyboardPress}
      data-testid={testId}
      // The guide's ids: the 4D overlay leads to its controls while it is off; the material overlay is UC4's first control.
      data-guide={testId === "overlay-schedule" && !pressed ? "look-ahead play conflict compare" : testId === "overlay-materials" ? "late-material" : undefined}
      data-guide-lead={testId === "overlay-schedule" || undefined}
      data-guide-auto={testId === "overlay-schedule" || testId === "overlay-materials" || undefined}
      className={cn("grid size-7 place-items-center rounded hover:bg-white/10", press, pressed && "bg-white/15 text-white")}
    >
      {icon}
    </button>
  )
  return (
    // Centred, the toolbar (278 px) meets the legend (272 px at the right) below an 860 px panel, as in UC0 (614 px):
    // there it stands at the left, legend or not, so it never moves under the pointer.
    <div className={cn("absolute bottom-3 left-3 flex items-center gap-1 rounded-lg p-1 min-[860px]:left-1/2 min-[860px]:-translate-x-1/2", chrome)} role="toolbar" aria-label="Model tools" data-scene-avoid>
      {button("Home view", <Home className="size-4" />, onHome)}
      {button("Search tags", <Search className="size-4" />, onSearch, searching, "search-button")}
      {button("Model browser", <LayoutGrid className="size-4" />, onBrowse, browsing)}
      {button("Fit the selection", <FocusIcon className="size-4" />, onFit)}
      {/* How the model answers a selection, from this panel or another: remembered in this browser. */}
      {button("Zoom to selection", <LocateFixed className="size-4" />, () => onPrefs({ zoomToSelection: !prefs.zoomToSelection }), prefs.zoomToSelection, "toggle-zoom")}
      {button("Ghost others", <BoxDashed className="size-4" />, () => onPrefs({ ghostOthers: !prefs.ghostOthers }), prefs.ghostOthers, "toggle-ghost")}
      <span className="mx-0.5 h-4 w-px bg-white/15" aria-hidden />
      {overlayIds.map((id) => {
        const Icon = OVERLAYS[id].icon
        return <span key={id}>{button(OVERLAYS[id].title, <Icon className="size-4" />, () => onOverlay(id), overlay === id, `overlay-${id}`)}</span>
      })}
      <span className="mx-0.5 h-4 w-px bg-white/15" aria-hidden />
      <div className="relative">
        {button("Account", <CircleUser className="size-4" />, () => setMenu((m) => !m), menu)}
        {menu && (
          <div className="pop-in absolute right-0 bottom-9 w-48 origin-bottom-right rounded-md bg-white p-1 text-[12.5px] text-[var(--foreground)] shadow-[var(--shadow-pop)]">
            <div className="px-2 py-1.5 text-[var(--muted-foreground)]">Signed in as {persona}</div>
            <button type="button" onClick={onSignOut} data-guide="sign-in" className="w-full rounded px-2 py-1.5 text-left hover:bg-[var(--muted)]">
              Sign out
            </button>
          </div>
        )}
      </div>
    </div>
  )
}

export function ModelBrowser({ model, active, onPick, onClose }: { model: ModelInfo; active: string; onPick: (v: Viewpoint) => void; onClose: () => void }) {
  return (
    <aside
      className="pop-in absolute top-11 bottom-16 left-2 flex w-72 origin-top-left flex-col overflow-hidden rounded-lg bg-white shadow-[var(--shadow-pop)]"
      aria-label="Model browser"
      data-testid="model-browser"
    >
      <header className="flex items-center justify-between border-b border-[var(--border)] px-3 py-2">
        <div>
          <div className="font-medium">Model browser</div>
          <div className="font-mono text-[11px] text-[var(--faint-foreground)]">{model.version}</div>
        </div>
        <button type="button" onClick={onClose} aria-label="Close the model browser" className="text-[var(--faint-foreground)] hover:text-[var(--foreground)]">
          <X className="size-4" />
        </button>
      </header>
      <div className="px-3 pt-2 pb-1 text-[11px] font-medium tracking-wide text-[var(--faint-foreground)] uppercase">Views</div>
      <ul className="min-h-0 grow overflow-auto px-1 pb-1">
        {model.viewpoints.map((v) => (
          <li key={v.id}>
            <button
              type="button"
              onClick={() => onPick(v)}
              aria-current={v.id === active}
              data-testid={`viewpoint-${v.id}`}
              className={cn("w-full rounded px-2 py-1.5 text-left hover:bg-[var(--muted)]", v.id === active && "bg-[var(--muted)]")}
            >
              <div className="text-[12.5px]">{v.title}</div>
              <div className="line-clamp-1 text-[11px] text-[var(--faint-foreground)]">{v.description}</div>
            </button>
          </li>
        ))}
      </ul>
    </aside>
  )
}

export function Picker({ alias, tags, onPick, onClose }: { alias: string; tags: { tag: string; description: string }[]; onPick: (tag: string) => void; onClose: () => void }) {
  return (
    <div className="pop-in absolute top-12 left-1/2 w-80 -translate-x-1/2 rounded-lg bg-white p-1 shadow-[var(--shadow-pop)]" role="dialog" aria-label={`Tags matching ${alias}`} data-testid="picker">
      <div className="flex items-center justify-between px-2 py-1.5">
        <span>
          <span className="font-mono">{alias}</span> matches {tags.length} tags
        </span>
        <button type="button" onClick={onClose} aria-label="Close" className="text-[var(--faint-foreground)]">
          <X className="size-3.5" />
        </button>
      </div>
      {tags.map((t) => (
        <button key={t.tag} type="button" onClick={() => onPick(t.tag)} className="flex w-full gap-2 rounded px-2 py-1.5 text-left hover:bg-[var(--muted)]">
          <span className="font-mono">{t.tag}</span>
          <span className="truncate text-[var(--muted-foreground)]">{t.description}</span>
        </button>
      ))}
    </div>
  )
}

export function SearchBox({ onPick, onClose }: { onPick: (tag: string) => void; onClose: () => void }) {
  const [query, setQuery] = useState("")
  const [hits, setHits] = useState<SearchHit[]>([])
  const [expanded, setExpanded] = useState<string | null>(null)
  useEffect(() => {
    if (query.trim().length < 2) return
    const timer = setTimeout(async () => {
      const res = await getJson<SearchHit[]>(`/api/search?q=${encodeURIComponent(query.trim())}`)
      if (res.ok) setHits(res.body)
    }, 120)
    return () => clearTimeout(timer)
  }, [query])
  const shown = query.trim().length < 2 ? [] : hits
  const pickHit = (hit: SearchHit) => {
    if (hit.kind === "tag") return onPick(hit.tag)
    if (hit.tags.length === 1) return onPick(hit.tags[0]!)
    setExpanded(expanded === hit.alias ? null : hit.alias)
  }
  return (
    <div className="pop-in absolute bottom-14 left-1/2 w-96 origin-bottom -translate-x-1/2 overflow-hidden rounded-lg bg-white shadow-[var(--shadow-pop)]" data-testid="search">
      <div className="flex items-center gap-2 border-b border-[var(--border)] px-3">
        <Search className="size-3.5 text-[var(--faint-foreground)]" aria-hidden />
        <input
          autoFocus
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && shown[0]) pickHit(shown[0])
            if (e.key === "Escape") onClose()
          }}
          placeholder="Tag or alias"
          aria-label="Search tags and aliases"
          className="h-9 grow bg-transparent font-mono text-[12.5px] outline-none"
          data-testid="search-input"
        />
      </div>
      <ul className="max-h-64 overflow-auto p-1">
        {shown.map((hit) => (
          <li key={hit.kind === "tag" ? hit.tag : `alias:${hit.alias}`}>
            <button type="button" onClick={() => pickHit(hit)} className="flex w-full items-baseline gap-2 rounded px-2 py-1.5 text-left hover:bg-[var(--muted)]">
              <span className="font-mono">{hit.kind === "tag" ? hit.tag : hit.alias}</span>
              <span className="truncate text-[var(--muted-foreground)]">
                {hit.kind === "tag" ? hit.description : hit.tags.length === 1 ? `alias of ${hit.tags[0]}` : `alias of ${hit.tags.length} tags`}
              </span>
              {hit.kind === "tag" && !hit.modelled && <span className="ml-auto shrink-0 text-[11px] text-[var(--warn)]">no 3D object</span>}
            </button>
            {hit.kind === "alias" && expanded === hit.alias && (
              <ul className="pl-4">
                {hit.tags.map((t) => (
                  <li key={t}>
                    <button type="button" onClick={() => onPick(t)} className="w-full rounded px-2 py-1 text-left font-mono hover:bg-[var(--muted)]">
                      {t}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </li>
        ))}
        {query.trim().length >= 2 && !shown.length && <li className="px-2 py-1.5 text-[var(--muted-foreground)]">No tag or alias matches.</li>}
      </ul>
    </div>
  )
}

const ALIAS_TYPE: Record<string, string> = { vendor_tag: "Vendor tag", pid_tag: "P&ID tag", legacy_tag: "Legacy tag", completions_tag: "Completions tag" }
const STATUS_NOTE: Record<string, string> = { conflicting: "conflicting", duplicate: "duplicate", missing_in_register: "DMS only", unresolved: "not in DMS" }

/** Room kept clear at the panel's foot for the model toolbar. */
const TOOLBAR_CLEAR = 56
const CARD_GAP = 12
const CARD_WIDTH = { min: 272, max: 340 }

/**
 * The right-click card (RFP 3.1 step 4): the tag's systems and check sheets, documents by type and
 * drawings first, then its critical attributes, aliases and vendor data. It opens beside the point
 * clicked, on the side with more room, so the object stays in view, and scrolls inside the panel
 * above the toolbar with its cut edge faded. A critical attribute picked here (the first blank one
 * to begin with) travels with a datasheet opened from the card, so the DMS marks its value (step 5).
 */
export function ContextCard({
  card,
  onClose,
  onSelectEverywhere,
  onFly,
  onOpenDocument,
}: {
  card: { tag: string; x: number; y: number; record: TagRecord | null; error: string | null }
  onClose: () => void
  onSelectEverywhere: () => void
  onFly: () => void
  onOpenDocument: (number: string, attribute: string | null) => void
}) {
  const ref = useRef<HTMLDivElement>(null)
  const body = useRef<HTMLDivElement>(null)
  const { record } = card
  const [picked, setPicked] = useState<string | null>(null)
  const attribute = picked ?? record?.critical?.attributes.find((a) => a.value === null)?.key ?? null
  const attributeLabel = record?.critical?.attributes.find((a) => a.key === attribute)?.label ?? null

  // Beside the point clicked, on the side with more room; never over the toolbar.
  const { innerWidth: w, innerHeight: h } = typeof window === "undefined" ? { innerWidth: 0, innerHeight: 0 } : window
  const toLeft = card.x > w / 2
  const room = (toLeft ? card.x : w - card.x) - CARD_GAP - 8
  const width = Math.max(CARD_WIDTH.min, Math.min(CARD_WIDTH.max, room))
  const left = Math.max(8, Math.min(toLeft ? card.x - CARD_GAP - width : card.x + CARD_GAP, w - width - 8))
  const maxHeight = Math.max(160, h - 8 - TOOLBAR_CLEAR)
  const [top, setTop] = useState(Math.max(8, card.y - 24))
  useLayoutEffect(() => {
    const height = ref.current?.offsetHeight ?? 0
    setTop(Math.max(8, Math.min(card.y - 24, h - TOOLBAR_CLEAR - height)))
  }, [card.y, h, record])

  // The scroll edge fades while more of the card is below it.
  const [more, setMore] = useState(false)
  useLayoutEffect(() => {
    const el = body.current
    if (!el) return
    const update = () => setMore(el.scrollTop + el.clientHeight < el.scrollHeight - 2)
    update()
    el.addEventListener("scroll", update, { passive: true })
    return () => el.removeEventListener("scroll", update)
  }, [record, card.error])

  const close = useRef(onClose)
  useEffect(() => {
    close.current = onClose
  })
  useEffect(() => {
    ref.current?.focus()
    const onDown = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) close.current()
    }
    document.addEventListener("pointerdown", onDown, true)
    return () => document.removeEventListener("pointerdown", onDown, true)
  }, [card.tag, card.x, card.y])

  const groups = new Map<string, TagRecord["documents"]>()
  for (const d of record?.documents ?? []) groups.set(d.type, [...(groups.get(d.type) ?? []), d])
  const sheets = record?.checksheets

  return (
    <div
      ref={ref}
      role="dialog"
      aria-label={`${card.tag} details`}
      tabIndex={-1}
      data-testid="context-card"
      data-side={toLeft ? "left" : "right"}
      style={{ left, top, width, maxHeight, transformOrigin: toLeft ? "top right" : "top left" }}
      className="pop-in absolute z-20 flex flex-col overflow-hidden rounded-lg border border-[var(--border)] bg-white text-[12.5px] shadow-[var(--shadow-pop)] outline-none"
    >
      <div
        ref={body}
        className={cn("min-h-0 overflow-auto", more && "[mask-image:linear-gradient(to_bottom,black_calc(100%-28px),transparent)]")}
        data-testid="card-body"
        data-more={more}
      >
        <header className="px-3 pt-3 pb-2">
          <div className="flex items-center gap-2 font-mono text-[14px] font-semibold">
            <span className="size-2 rounded-full bg-[var(--ctx)] shadow-[0_0_0_1px_var(--ctx-edge)]" aria-hidden />
            {card.tag}
          </div>
          {record && (
            <div className="text-[var(--muted-foreground)]">
              {record.description} · {record.equipmentClass}
            </div>
          )}
          <div className="mt-2 flex gap-1.5">
            <ActionButton onClick={onSelectEverywhere} testId="card-make-context">
              Select in all panels
            </ActionButton>
            {record?.modelStatus === "modelled" && <ActionButton onClick={onFly}>Fly to in 3D</ActionButton>}
          </div>
        </header>
        {card.error && <p className="px-3 pb-3 text-[var(--muted-foreground)]">{card.error}</p>}
        {!record && !card.error && <p className="px-3 pb-3 text-[var(--muted-foreground)]">Loading…</p>}
        {record && (
          <>
            <Section title="Systems">
              <Row label="System" value={record.system} />
              <Row label="Sub-system" value={record.subsystem} />
              {record.parentTag && <Row label="Parent" value={record.parentTag} />}
              {sheets && (
                <LinkRow
                  label="Check sheets"
                  number={[sheets.B ? `${sheets.B} B` : null, sheets.A ? `${sheets.A} A` : null].filter(Boolean).join(", ")}
                  meta="open in iPIMS CMS"
                  onClick={onSelectEverywhere}
                  testId="card-checksheets"
                />
              )}
            </Section>
            <Section title="Documents by type" note="open in iPIMS DMS">
              {[...groups].map(([type, docs]) =>
                docs.map((d, i) => {
                  const marks = isDatasheet(d.type) && attribute
                  return (
                    <LinkRow
                      key={d.number}
                      label={i === 0 ? type : ""}
                      number={d.number}
                      meta={[d.revision, d.provenance === "derived" ? "inferred" : null, STATUS_NOTE[d.status]].filter(Boolean).join(" · ")}
                      hint={marks ? `opens at ${attributeLabel?.toLowerCase()}` : undefined}
                      onClick={d.inDms ? () => onOpenDocument(d.number, marks ? attribute : null) : undefined}
                      testId={`card-document-${d.number}`}
                    />
                  )
                })
              )}
              {!groups.size && <p className="px-3 py-1 text-[var(--muted-foreground)]">No linked documents.</p>}
            </Section>
            {record.drawings.length > 0 && (
              <Section title="Drawings" note="open on the drawing">
                {record.drawings.map((d) => (
                  <LinkRow
                    key={d.number}
                    label={d.kind}
                    number={d.number}
                    meta={[d.grid, d.revision].filter(Boolean).join(" · ")}
                    onClick={() => onOpenDocument(d.number, null)}
                    testId={`card-drawing-${d.number}`}
                  />
                ))}
              </Section>
            )}
            {record.critical && record.critical.attributes.length > 0 && (
              <Section title="Critical attributes" note={`per ${record.critical.library} · Asset Register`}>
                {record.critical.attributes.map((a) => (
                  <Row
                    key={a.key}
                    label={a.label}
                    value={a.value === null ? "blank in register" : `${a.value}${a.unit ? ` ${a.unit}` : ""}`}
                    tone={a.value === null ? "warn" : undefined}
                    marked={a.key === attribute}
                    onPick={() => setPicked(a.key)}
                    testId={`card-attribute-${a.key}`}
                  />
                ))}
              </Section>
            )}
            {record.aliases.length > 0 && (
              <Section title="Aliases" note="relationship index">
                {record.aliases.map((a) => (
                  <Row key={a.alias + a.type} label={ALIAS_TYPE[a.type] ?? a.type} value={a.alias} badge={a.provenance === "given" ? "provided" : "inferred"} />
                ))}
              </Section>
            )}
            <Section title="Vendor data">
              <Row label="Vendor" value={record.vendor.name ?? "none"} />
              {record.vendor.vendorTag && <Row label="Vendor tag" value={record.vendor.vendorTag} />}
              {record.vendor.purchaseOrder && (
                <Row label="Purchase order" value={`${record.vendor.purchaseOrder.number} / ${record.vendor.purchaseOrder.line}`} badge={record.vendor.purchaseOrder.stage} />
              )}
            </Section>
          </>
        )}
      </div>
      <footer className="flex items-center justify-between border-t border-[var(--border)] px-3 py-1.5 text-[11px] text-[var(--faint-foreground)]">
        Right-click any tagged model object
        <kbd className="rounded border border-[var(--border)] px-1 font-mono">esc</kbd>
      </footer>
    </div>
  )
}

const isDatasheet = (type: string) => /datasheet/i.test(type)

function ActionButton({ children, onClick, testId }: { children: React.ReactNode; onClick: () => void; testId?: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      data-testid={testId}
      className="h-7 rounded-md border border-[var(--border-strong)] px-2.5 transition-[background-color,transform] hover:bg-[var(--muted)] active:scale-[0.97]"
    >
      {children}
    </button>
  )
}

function Section({ title, note, children }: { title: string; note?: string; children: React.ReactNode }) {
  return (
    <section className="border-t border-[var(--border)] py-1.5">
      <div className="flex items-baseline justify-between px-3 pt-0.5 pb-1 text-[10.5px] font-medium tracking-wide text-[var(--faint-foreground)] uppercase">
        <span>{title}</span>
        {note && <span className="tracking-normal normal-case">{note}</span>}
      </div>
      {children}
    </section>
  )
}

const CARD_COLUMNS = "grid-cols-[112px_minmax(0,1fr)_auto]"

function Row({
  label,
  value,
  badge,
  tone,
  marked,
  onPick,
  testId,
}: {
  label: string
  value: string
  badge?: string
  tone?: "warn"
  /** The attribute picked to travel with a datasheet: the context yellow, held by an ink hairline. */
  marked?: boolean
  onPick?: () => void
  testId?: string
}) {
  const content = (
    <>
      <span className="text-[var(--muted-foreground)]">{label}</span>
      <span className={cn("font-mono text-[12px]", tone === "warn" && "font-sans text-[var(--warn)]")}>{value}</span>
      {badge && <span className="rounded border border-[var(--border)] px-1 text-[10px] tracking-wide text-[var(--muted-foreground)] uppercase">{badge}</span>}
    </>
  )
  const cls = cn("grid items-baseline gap-2 px-3 py-0.5", CARD_COLUMNS)
  if (!onPick) return <div className={cls}>{content}</div>
  return (
    <button
      type="button"
      onClick={onPick}
      aria-pressed={marked}
      data-testid={testId}
      data-marked={marked}
      title="Pick: a datasheet opened from this card opens at this attribute"
      className={cn(cls, "w-full text-left", marked ? "bg-[var(--ctx)] shadow-[inset_0_0_0_1px_var(--ctx-edge)] [&_span]:text-[var(--foreground)]" : "hover:bg-[var(--muted)]")}
    >
      {content}
    </button>
  )
}

function LinkRow({ label, number, meta, hint, onClick, testId }: { label: string; number: string; meta: string; hint?: string; onClick?: () => void; testId: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={!onClick}
      data-testid={testId}
      className={cn("grid w-full items-baseline gap-x-2 px-3 py-1 text-left enabled:hover:bg-[var(--muted)] disabled:opacity-60", CARD_COLUMNS)}
    >
      <span className="text-[var(--muted-foreground)]">{label}</span>
      {/* The number is never cut: at a narrow panel the meta drops below it, and a long number breaks at its hyphens. */}
      <span className="col-start-2 col-end-4 flex flex-wrap items-baseline gap-x-2">
        <span className="font-mono text-[12px] [overflow-wrap:anywhere]">{number}</span>
        <span className="ml-auto text-[11px] text-[var(--faint-foreground)]">{meta}</span>
      </span>
      {hint && (
        <span className="col-start-2 col-end-4 text-[11px] text-[var(--muted-foreground)]" data-testid="card-document-hint">
          {hint}
        </span>
      )}
    </button>
  )
}

/** Under the legend's title: where it paints, a picked sub-system named with its system. */
function legendScope(scope: Scope): string {
  if (scope.kind === "system" && scope.picked) return `System ${scope.system}, ${scope.picked.code} at full colour`
  return scopeLabel(scope)
}

/** What a legend row says of a status drawn without a tint. */
const LOOK_WORD = { own: "own colours", ghost: "ghosted" } as const

/** A status as the model draws it: its tint, the model's own colours (a split of light and shade), or a ghost (a faint dashed square). */
export function Swatch({ paint }: { paint: Paint }) {
  const base = "size-2.5 shrink-0 rounded-[2px]"
  if (paint === "ghost") return <span className={cn(base, "border border-dashed border-white/50 bg-white/[0.06]")} aria-hidden />
  if (paint === "own")
    return <span className={cn(base, "bg-[linear-gradient(135deg,rgb(255_255_255/0.75)_50%,rgb(255_255_255/0.2)_50%)] shadow-[0_0_0_1px_rgb(255_255_255/0.28)]")} aria-hidden />
  return <span className={cn(base, "shadow-[0_0_0_1px_rgb(255_255_255/0.28)]")} style={{ background: paint }} aria-hidden />
}

/**
 * Writes a tally into a shown legend without React: a timeline repaints once per animation frame
 * and its counts follow the paint, so they go straight to the rows the legend rendered.
 */
export function writeTally(legend: HTMLElement | null, tally: Tally) {
  if (!legend) return
  for (const row of legend.querySelectorAll<HTMLTableRowElement>('[data-testid="legend-row"]')) {
    const key = row.dataset.status!
    const tags = (tally.rows[key]?.tags ?? 0) + (tally.unmodelled[key] ?? 0)
    const objects = tally.rows[key]?.objects ?? 0
    row.dataset.tags = String(tags)
    row.dataset.objects = String(objects)
    row.dataset.empty = String(!tags && !objects)
    row.cells[1]!.textContent = String(tags)
    row.cells[2]!.textContent = String(objects)
  }
}

/**
 * The overlay's legend: every status the source holds, in its order, with the tags and model
 * objects painted in scope. A status's meaning and source rule are its row's title. An overlay
 * over time names the version and date it shows under its title, and adds its review below.
 */
export function OverlayLegend({
  overlay,
  onClose,
  legendRef,
  subtitle,
  children,
}: {
  overlay: ShownOverlay
  onClose: () => void
  legendRef?: React.Ref<HTMLElement>
  subtitle?: React.ReactNode
  children?: React.ReactNode
}) {
  const { data, tally, scope } = overlay
  const none = noStatusOf(data)
  const count = (key: string) => ({ tags: (tally.rows[key]?.tags ?? 0) + (tally.unmodelled[key] ?? 0), objects: tally.rows[key]?.objects ?? 0 })
  const all = [...data.statuses, ...(data.timeline || tally.rows[NO_STATUS.key] || tally.unmodelled[NO_STATUS.key] ? [none] : [])]
  // An overlay over time keeps every row, its counts written per frame. Any other lists the statuses
  // present in its scope with their rule, and folds the rest into one line.
  const rows = data.timeline ? all : all.filter((s) => count(s.key).tags || count(s.key).objects)
  const absent = all.filter((s) => !rows.includes(s))
  return (
    <section
      ref={legendRef}
      className={cn(
        "pop-in absolute right-3 bottom-3 flex w-[272px] origin-bottom-right flex-col rounded-lg py-2 text-[12px]",
        // Over time the legend holds one height, so a conflict appearing at a date never moves it.
        data.timeline ? "top-3" : "max-h-[calc(100%-24px)]",
        chrome
      )}
      aria-label={`${OVERLAYS[overlay.id].title} legend`}
      data-testid="overlay-legend"
      data-scene-avoid
      data-overlay={overlay.id}
      data-scope={scope.kind === "model" ? "model" : scope.kind === "system" ? (scope.picked?.code ?? scope.system) : scope.subsystem}
      data-system={scope.kind === "system" ? scope.system : undefined}
    >
      <header className="flex items-start justify-between gap-2 px-3 pb-1.5">
        <div className="min-w-0">
          <div className="font-medium text-white">{OVERLAYS[overlay.id].title}</div>
          <div className="text-[11px] text-white/60" data-testid="overlay-scope">
            {subtitle ?? legendScope(scope)}
          </div>
        </div>
        <button type="button" onClick={onClose} aria-label={`Hide ${OVERLAYS[overlay.id].title.toLowerCase()}`} className="text-white/60 hover:text-white" data-testid="overlay-close">
          <X className="size-3.5" />
        </button>
      </header>
      {/* In a short panel the statuses scroll and the source line stays; over time the legend holds its rows whole. */}
      <div className={data.timeline ? "shrink-0" : "min-h-0 overflow-y-auto overscroll-contain"} data-testid="legend-rows">
        <table className="w-full tabular-nums">
          <thead>
            <tr className="text-[10.5px] text-white/50">
              <th className="px-3 py-0.5 text-left font-normal">Status</th>
              <th className="py-0.5 text-right font-normal">Tags</th>
              <th className="py-0.5 pr-3 pl-2 text-right font-normal">Objects</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((s) => {
              const { tags, objects } = count(s.key)
              return (
                <tr
                  key={s.key}
                  title={s.source ? `${s.meaning}. Source: ${s.source}.` : s.meaning}
                  className="align-top data-[empty=true]:text-white/35"
                  data-testid="legend-row"
                  data-status={s.key}
                  data-colour={s.colour}
                  data-look={s.look}
                  data-tags={tags}
                  data-objects={objects}
                  data-empty={!tags && !objects}
                >
                  <td className="px-3 py-[2px]">
                    <span className="flex items-center gap-2">
                      <Swatch paint={paintOf(s)} />
                      {s.label}
                      {s.look && s.key !== NO_STATUS.key && <span className="text-[10.5px] text-white/45">{LOOK_WORD[s.look]}</span>}
                    </span>
                    {!data.timeline && (
                      <span className="block pl-[18px] text-[10.5px] leading-snug text-white/55" data-testid="legend-rule">
                        {s.meaning}
                      </span>
                    )}
                  </td>
                  <td className="py-[2px] text-right">{tags}</td>
                  <td className="py-[2px] pr-3 pl-2 text-right">{objects}</td>
                </tr>
              )
            })}
            {absent.length > 0 && (
              <tr className="text-white/40" data-testid="legend-absent" data-count={absent.length} title={absent.map((s) => s.label).join(", ")}>
                <td className="px-3 py-[2px]" colSpan={3}>
                  {absent.length} other {absent.length === 1 ? "status" : "statuses"}: none in this scope
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {children}
      <footer className="mt-1.5 shrink-0 space-y-0.5 border-t border-white/10 px-3 pt-1.5 text-[11px] text-white/55">
        {tally.unmodelledTotal > 0 && (
          <p data-testid="overlay-unmodelled">
            {tally.unmodelledTotal} {tally.unmodelledTotal === 1 ? "tag has" : "tags have"} no model object: counted, not drawn.
          </p>
        )}
        <p>Source: {data.source}.</p>
      </footer>
    </section>
  )
}

/**
 * Below the 4D legend's states: what the review draws over them, with the objects it marks. A row
 * shows while its mark is on: the conflict reviewed, the compared version's differences, the
 * look-ahead's planned work. Counts are written per frame by writeMarks.
 */
export function MarkRows({ tally, compare }: { tally: Record<MarkKind, number> | null; compare: string | null }) {
  if (!tally) return null
  const label = (k: MarkKind) => (k === "differs" && compare ? `${MARKS.differs.label} from ${compare}` : MARKS[k].label)
  return (
    <table className="mt-1 w-full shrink-0 tabular-nums" data-testid="mark-rows">
      <tbody>
        {MARK_KINDS.map((k) => (
          <tr key={k} data-testid="mark-row" data-kind={k} data-objects={tally[k]} hidden={!tally[k]}>
            <td className="px-3 py-[2px]">
              <span className="flex items-center gap-2">
                <Swatch paint={MARKS[k].colour} />
                {label(k)}
                {k === "conflict" && <span className="text-[10.5px] text-white/45">derived</span>}
              </span>
            </td>
            <td className="py-[2px] pr-3 pl-2 text-right" colSpan={2}>
              {tally[k]}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

/** Writes the mark counts into a shown legend without React, as writeTally does for the states. */
export function writeMarks(legend: HTMLElement | null, tally: Record<MarkKind, number>) {
  if (!legend) return
  for (const row of legend.querySelectorAll<HTMLTableRowElement>('[data-testid="mark-row"]')) {
    const n = tally[row.dataset.kind as MarkKind] ?? 0
    row.dataset.objects = String(n)
    row.hidden = !n
    row.cells[1]!.textContent = String(n)
  }
}

/** A label pinned to a point in the scene. */
export type SceneLabel = {
  id: string
  /** Scene coordinates of the point the label stands on. */
  at: [number, number, number]
} & (
  | { tone: "conflict" | "assumption" | "differs"; title: string; note: string; struck: boolean }
  | {
      /** What the late-material overlay flags in one place (RFP 3.5 step 1). */
      tone: "material"
      /** The group's name, or its tag when it is the only one. */
      title: string
      /** Its tags per status word, worst first, each in its status's colour. */
      counts: { status: string; word: string; tags: number; colour: string }[]
      /** What a click selects: its only tag, else its worst. */
      tag: string
      /** The context's tag is among its tags: placed first, so nearest its point, and marked. */
      lead: boolean
      /** What its tags are, on hover. */
      hint: string
    }
)

type Box = { x0: number; y0: number; x1: number; y1: number }
const overlaps = (a: Box, b: Box, gap: number) => a.x0 < b.x1 + gap && b.x0 < a.x1 + gap && a.y0 < b.y1 + gap && b.y0 < a.y1 + gap
/** Pixels kept between a label and what it clears; between it and the panel's edge; from its point up to it. */
const GAP = 3
const MARGIN = 6
const RISE = 14

/**
 * The free place nearest a label's own (above its point) for a box of w by h inside the panel, clear of
 * every block: its own, or one beside, above or below a block, on either axis. Below its point costs
 * double. Null when the panel has no room. A search over every block's edges, not a walk away from
 * one block at a time, which a block hemmed in by others (the legend under the layout note) can trap.
 */
function freeSpot(own: { x: number; y: number }, w: number, h: number, point: number, blocks: Box[], panel: { width: number; height: number }) {
  const xs = [own.x, ...blocks.flatMap((b) => [b.x0 - GAP - w, b.x1 + GAP])]
  const ys = [own.y, ...blocks.flatMap((b) => [b.y0 - GAP - h, b.y1 + GAP])]
  let best: { x: number; y: number; cost: number } | null = null
  for (const x of xs) {
    if (x < MARGIN || x + w > panel.width - MARGIN) continue
    for (const y of ys) {
      if (y < MARGIN || y + h > panel.height - MARGIN) continue
      const cost = Math.hypot(x - own.x, y - own.y) * (y > point ? 2 : 1)
      if (best && cost >= best.cost) continue
      const box = { x0: x, y0: y, x1: x + w, y1: y + h }
      if (!blocks.some((q) => overlaps(box, q, GAP))) best = { x, y, cost }
    }
  }
  return best
}

/**
 * Labels pinned to points in the scene: a derived conflict where its work is, each temporary work's
 * volume (never as model data), the late or at-risk material in one place. They follow the camera
 * through transforms, outside React. A label stands above its point, or at the free place nearest it
 * clear of the labels already placed and the viewer's chrome (marked `data-scene-avoid`), and a leader
 * joins it to its point. One with no room left is hidden.
 */
export function SceneLabels({ scene, labels, onPick }: { scene: Scene; labels: SceneLabel[]; onPick?: (tag: string) => void }) {
  const root = useRef<HTMLDivElement>(null)
  const refs = useRef(new Map<string, HTMLElement>())
  const leaders = useRef(new Map<string, SVGGElement>())
  useLayoutEffect(() => {
    const place = () => {
      const area = root.current
      if (!area) return
      const frame = area.getBoundingClientRect()
      const width = area.clientWidth
      const height = area.clientHeight
      const chrome: Box[] = [...area.ownerDocument.querySelectorAll<HTMLElement>("[data-scene-avoid]")]
        .map((el) => el.getBoundingClientRect())
        .filter((r) => r.width && r.height)
        .map((r) => ({ x0: r.left - frame.left, y0: r.top - frame.top, x1: r.right - frame.left, y1: r.bottom - frame.top }))
      const placed: Box[] = []
      const lead = (l: SceneLabel) => Number(l.tone === "material" && l.lead)
      const shown = labels
        .map((l) => ({ l, el: refs.current.get(l.id), leader: leaders.current.get(l.id), p: scene.project(l.at) }))
        .filter((x): x is typeof x & { el: HTMLElement } => Boolean(x.el))
        // The context's first, so it stays nearest its point; then from the bottom of the view up.
        .sort((a, b) => lead(b.l) - lead(a.l) || b.p.y - a.p.y)
      for (const { el, leader, p } of shown) {
        const w = el.offsetWidth
        const h = el.offsetHeight
        const inView = p.visible && p.x >= 0 && p.x <= width && p.y >= 0 && p.y <= height
        const spot = inView ? freeSpot({ x: Math.min(Math.max(p.x - w / 2, MARGIN), width - MARGIN - w), y: p.y - RISE - h }, w, h, p.y, [...chrome, ...placed], { width, height }) : null
        const clear = spot !== null
        const { x, y } = spot ?? { x: 0, y: 0 }
        el.style.visibility = clear ? "visible" : "hidden"
        if (leader) leader.style.display = clear ? "" : "none"
        if (!clear) continue
        placed.push({ x0: x, y0: y, x1: x + w, y1: y + h })
        el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`
        // The leader runs from the point to the nearest point of the label's box.
        const [line, dot] = leader ? [...leader.children] : []
        line?.setAttribute("x1", p.x.toFixed(1))
        line?.setAttribute("y1", p.y.toFixed(1))
        line?.setAttribute("x2", Math.min(Math.max(p.x, x + 3), x + w - 3).toFixed(1))
        line?.setAttribute("y2", Math.min(Math.max(p.y, y), y + h).toFixed(1))
        dot?.setAttribute("cx", p.x.toFixed(1))
        dot?.setAttribute("cy", p.y.toFixed(1))
      }
    }
    place()
    const resized = new ResizeObserver(place)
    if (root.current) resized.observe(root.current)
    const off = scene.onCamera(place)
    return () => {
      off()
      resized.disconnect()
    }
  }, [scene, labels])
  return (
    <div ref={root} className="pointer-events-none absolute inset-0 overflow-hidden" data-testid="scene-labels">
      <svg className="absolute inset-0 size-full" aria-hidden>
        {labels.map((l) => (
          <g
            key={l.id}
            ref={(el) => {
              if (el) leaders.current.set(l.id, el)
              else leaders.current.delete(l.id)
            }}
            style={{ display: "none" }}
          >
            <line stroke="rgb(255 255 255 / 0.6)" strokeWidth={1} />
            <circle r={2} fill={l.tone === "material" ? l.counts[0]!.colour : "rgb(255 255 255 / 0.8)"} />
          </g>
        ))}
      </svg>
      {labels.map((l) => (
        <div
          key={l.id}
          ref={(el) => {
            if (el) refs.current.set(l.id, el)
            else refs.current.delete(l.id)
          }}
          className={cn("absolute top-0 left-0", l.tone === "material" && l.lead && "z-10")}
          style={{ visibility: "hidden" }}
          data-testid="scene-label"
          data-label={l.id}
          data-tone={l.tone}
          {...(l.tone === "material"
            ? { "data-tag": l.tag, "data-lead": l.lead, "data-counts": JSON.stringify(tagsByStatus(l.counts)) }
            : { "data-struck": l.struck, "aria-hidden": true })}
        >
          {l.tone === "material" ? (
            <MaterialLabel label={l} onPick={onPick} />
          ) : (
            <div className={cn("rounded px-1.5 py-0.5 text-[11px] leading-tight whitespace-nowrap", chrome, l.tone === "conflict" ? "border border-[#f4f4f4]/70" : l.tone === "differs" ? "border border-[#36e0b0]/80" : "border border-dashed border-white/40")}>
              <span className={cn(l.tone !== "assumption" && "font-mono", l.struck && "line-through decoration-white/70")}>{l.title}</span>
              <span className="ml-1 text-[10px] text-white/55">· {l.note}</span>
            </div>
          )}
        </div>
      ))}
    </div>
  )
}

/** A material label's tags per overlay status ("on hold" counts as at risk), as the legend counts them: for the scripted checks. */
const tagsByStatus = (counts: { status: string; tags: number }[]) => counts.reduce<Record<string, number>>((n, c) => ({ ...n, [c.status]: (n[c.status] ?? 0) + c.tags }), {})

/**
 * The late or at-risk material in one place: its name (or its one tag) and its tags per status in the
 * overlay's colours, edged in its worst. The context's is ringed in the context yellow, the scene's
 * mark for the context. A click selects its tag in every panel; it eases in from below, as a popover.
 */
function MaterialLabel({ label, onPick }: { label: Extract<SceneLabel, { tone: "material" }>; onPick?: (tag: string) => void }) {
  const single = label.counts.length === 1 && label.counts[0]!.tags === 1
  return (
    <button
      type="button"
      onClick={() => onPick?.(label.tag)}
      {...keyboardPress}
      title={label.hint}
      aria-label={`${label.title}: ${label.counts.map((c) => `${c.tags} ${c.word}`).join(", ")}. Select ${label.tag}`}
      className={cn(
        "pop-in pointer-events-auto flex origin-bottom items-center gap-1.5 rounded border px-1.5 py-0.5 text-[11px] leading-tight whitespace-nowrap hover:bg-[rgb(40_42_46/0.94)]",
        chrome,
        press,
        label.lead && "outline-2 outline-offset-1 outline-[var(--ctx)]"
      )}
      style={{ borderColor: label.counts[0]!.colour }}
    >
      <span className={cn(single && "font-mono", label.lead ? "font-medium text-[var(--ctx)]" : "text-white")}>{label.title}</span>
      {label.counts.map((c) => (
        <span key={c.word} className="flex items-center gap-1 text-[10.5px] text-white/75 tabular-nums">
          <span className="size-1.5 rounded-full" style={{ background: c.colour }} aria-hidden />
          {single ? c.word : `${c.tags} ${c.word}`}
        </span>
      ))}
    </button>
  )
}
