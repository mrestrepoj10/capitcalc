"use client"

import { Box, CircleUser, Focus as FocusIcon, Home, LayoutGrid, Search, X } from "lucide-react"
import { useEffect, useLayoutEffect, useRef, useState } from "react"

import { getJson } from "@/lib/fetch"
import { NO_STATUS, noStatusOf, OVERLAYS, overlayIds, paintOf, scopeLabel, type OverlayData, type OverlayId, type OverlayStatus, type Paint, type Scope, type Tally } from "@/lib/overlays"
import type { When } from "@/lib/schedule"
import type { ModelInfo, SearchHit, TagRecord, Viewpoint } from "@/lib/types"
import { cn } from "@/lib/utils"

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
      className="pop-in pointer-events-auto flex w-full items-center gap-2 rounded-md border border-[var(--border)] bg-white px-3 py-1.5 text-[12.5px] shadow-[var(--shadow-pop)]"
    >
      <span className="size-1.5 shrink-0 rounded-full bg-[var(--warn)]" aria-hidden />
      <span className="grow">{text}</span>
      <button type="button" onClick={onDismiss} aria-label="Dismiss" className="text-[var(--faint-foreground)] hover:text-[var(--foreground)]">
        <X className="size-3.5" />
      </button>
    </div>
  )
}

export function FocusChip({ focus, status, raised }: { focus: Focus; status: OverlayStatus | null; raised: boolean }) {
  return (
    <div
      className={cn("pop-in absolute left-3 max-w-[45%] rounded-md px-3 py-2 font-mono", raised ? "bottom-[150px]" : "bottom-3", chrome)}
      data-testid="focus-chip"
      data-activity={focus.kind === "activity" ? focus.activity : undefined}
    >
      <div className="truncate text-[13px] font-medium text-[var(--ctx)]" data-testid="focus-tag">
        {focus.kind === "tag" ? focus.tag : focus.kind === "subsystem" ? focus.subsystem : focus.kind === "activity" ? focus.activity : scopeLabel(focus.scope)}
      </div>
      {focus.kind === "activity" && (
        <div className="truncate font-sans text-[11.5px] text-white/85" data-testid="focus-activity-name">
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
  onSignOut,
  overlay,
  onOverlay,
}: {
  overlay: OverlayId | null
  onOverlay: (id: OverlayId) => void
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
      data-testid={testId}
      className={cn(
        "grid size-7 place-items-center rounded transition-[background-color,transform] hover:bg-white/10 active:scale-[0.94]",
        pressed && "bg-white/15 text-white"
      )}
    >
      {icon}
    </button>
  )
  return (
    <div className={cn("absolute bottom-3 left-1/2 flex -translate-x-1/2 items-center gap-1 rounded-lg p-1", chrome)} role="toolbar" aria-label="Model tools">
      {button("Home view", <Home className="size-4" />, onHome)}
      {button("Search tags", <Search className="size-4" />, onSearch, searching, "search-button")}
      {button("Model browser", <LayoutGrid className="size-4" />, onBrowse, browsing)}
      {button("Fit the selection", <FocusIcon className="size-4" />, onFit)}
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
            <button type="button" onClick={onSignOut} className="w-full rounded px-2 py-1.5 text-left hover:bg-[var(--muted)]">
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

export function ContextCard({
  card,
  onClose,
  onMakeContext,
  onFly,
  onOpenDocument,
}: {
  card: { tag: string; x: number; y: number; record: TagRecord | null; error: string | null }
  onClose: () => void
  onMakeContext: () => void
  onFly: () => void
  onOpenDocument: (number: string) => void
}) {
  const ref = useRef<HTMLDivElement>(null)
  const [place, setPlace] = useState<{ left: number; top: number } | null>(null)
  const { record } = card

  // Open at the pointer, kept inside the frame.
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const { innerWidth: w, innerHeight: h } = window
    const width = el.offsetWidth
    const height = Math.min(el.offsetHeight, h - 16)
    setPlace({ left: Math.max(8, Math.min(card.x + 4, w - width - 8)), top: Math.max(8, Math.min(card.y + 4, h - height - 8)) })
  }, [card.x, card.y, record])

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

  return (
    <div
      ref={ref}
      role="dialog"
      aria-label={`${card.tag} details`}
      tabIndex={-1}
      data-testid="context-card"
      style={place ?? { left: card.x, top: card.y, visibility: "hidden" }}
      className="pop-in absolute z-20 flex max-h-[calc(100%-16px)] w-[360px] origin-top-left flex-col overflow-hidden rounded-lg border border-[var(--border)] bg-white text-[12.5px] shadow-[var(--shadow-pop)] outline-none"
    >
      <div className="min-h-0 overflow-auto">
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
            <ActionButton onClick={onMakeContext} testId="card-make-context">
              Make context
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
            </Section>
            {record.aliases.length > 0 && (
              <Section title="Aliases" note="relationship index">
                {record.aliases.map((a) => (
                  <Row key={a.alias + a.type} label={ALIAS_TYPE[a.type] ?? a.type} value={a.alias} badge={a.provenance === "given" ? "provided" : "inferred"} />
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
                  />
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
            {record.drawings.length > 0 && (
              <Section title="Drawings" note="open on the drawing">
                {record.drawings.map((d) => (
                  <LinkRow
                    key={d.number}
                    label={d.kind}
                    number={d.number}
                    meta={[d.grid, d.revision].filter(Boolean).join(" · ")}
                    onClick={() => onOpenDocument(d.number)}
                    testId={`card-drawing-${d.number}`}
                  />
                ))}
              </Section>
            )}
            <Section title="Documents by type" note="open in iPIMS DMS">
              {[...groups].map(([type, docs]) =>
                docs.map((d, i) => (
                  <LinkRow
                    key={d.number}
                    label={i === 0 ? type : ""}
                    number={d.number}
                    meta={[d.revision, d.provenance === "derived" ? "inferred" : null, STATUS_NOTE[d.status]].filter(Boolean).join(" · ")}
                    onClick={d.inDms ? () => onOpenDocument(d.number) : undefined}
                    testId={`card-document-${d.number}`}
                  />
                ))
              )}
              {!groups.size && <p className="px-3 py-1 text-[var(--muted-foreground)]">No linked documents.</p>}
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

function Row({ label, value, badge, tone }: { label: string; value: string; badge?: string; tone?: "warn" }) {
  return (
    <div className="grid grid-cols-[100px_1fr_auto] items-baseline gap-2 px-3 py-0.5">
      <span className="text-[var(--muted-foreground)]">{label}</span>
      <span className={cn("font-mono text-[12px]", tone === "warn" && "font-sans text-[var(--warn)]")}>{value}</span>
      {badge && <span className="rounded border border-[var(--border)] px-1 text-[10px] tracking-wide text-[var(--muted-foreground)] uppercase">{badge}</span>}
    </div>
  )
}

function LinkRow({ label, number, meta, onClick, testId }: { label: string; number: string; meta: string; onClick?: () => void; testId: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={!onClick}
      data-testid={testId}
      className="grid w-full grid-cols-[100px_1fr_auto] items-baseline gap-2 px-3 py-1 text-left enabled:hover:bg-[var(--muted)] disabled:opacity-60"
    >
      <span className="text-[var(--muted-foreground)]">{label}</span>
      <span className="truncate font-mono text-[12px]">{number}</span>
      <span className="text-[11px] text-[var(--faint-foreground)]">{meta}</span>
    </button>
  )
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
  const rows = [...data.statuses, ...(data.timeline || tally.rows[NO_STATUS.key] || tally.unmodelled[NO_STATUS.key] ? [none] : [])]
  return (
    <section
      ref={legendRef}
      className={cn("pop-in absolute right-3 bottom-3 flex max-h-[calc(100%-24px)] w-[272px] origin-bottom-right flex-col rounded-lg py-2 text-[12px]", chrome)}
      aria-label={`${OVERLAYS[overlay.id].title} legend`}
      data-testid="overlay-legend"
      data-overlay={overlay.id}
      data-scope={scope.kind === "model" ? "model" : scope.kind === "system" ? scope.system : scope.subsystem}
    >
      <header className="flex items-start justify-between gap-2 px-3 pb-1.5">
        <div className="min-w-0">
          <div className="font-medium text-white">{OVERLAYS[overlay.id].title}</div>
          <div className="truncate text-[11px] text-white/60" data-testid="overlay-scope">
            {subtitle ?? scopeLabel(scope)}
          </div>
        </div>
        <button type="button" onClick={onClose} aria-label={`Hide ${OVERLAYS[overlay.id].title.toLowerCase()}`} className="text-white/60 hover:text-white" data-testid="overlay-close">
          <X className="size-3.5" />
        </button>
      </header>
      <table className="w-full shrink-0 tabular-nums">
        <thead>
          <tr className="text-[10.5px] text-white/50">
            <th className="px-3 py-0.5 text-left font-normal">Status</th>
            <th className="py-0.5 text-right font-normal">Tags</th>
            <th className="py-0.5 pr-3 pl-2 text-right font-normal">Objects</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((s) => {
            const tags = (tally.rows[s.key]?.tags ?? 0) + (tally.unmodelled[s.key] ?? 0)
            const objects = tally.rows[s.key]?.objects ?? 0
            return (
              <tr
                key={s.key}
                title={s.source ? `${s.meaning}. Source: ${s.source}.` : s.meaning}
                className="data-[empty=true]:text-white/35"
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
                </td>
                <td className="py-[2px] text-right">{tags}</td>
                <td className="py-[2px] pr-3 pl-2 text-right">{objects}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
      {children}
      <footer className="mt-1.5 shrink-0 space-y-0.5 border-t border-white/10 px-3 pt-1.5 text-[11px] text-white/55">
        {tally.unmodelledTotal > 0 && (
          <p data-testid="overlay-unmodelled">
            {tally.unmodelledTotal} {tally.unmodelledTotal === 1 ? "tag has" : "tags have"} no model object: counted, not drawn.
          </p>
        )}
        <p>Source: {data.source}. Hover a status for its rule.</p>
      </footer>
    </section>
  )
}
