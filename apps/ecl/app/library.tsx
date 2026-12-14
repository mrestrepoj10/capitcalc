"use client"

import { useEffect, useRef } from "react"

import type { ApplicableTag, AuthoritativeSource, EclAttribute, EclClass, Library } from "@/lib/types"

/** The shared tag, as this library sees it: the class that applies to it. */
export interface TagContext {
  tag: string
  description: string
  classId: string
}

const SOURCE: Record<AuthoritativeSource, string> = {
  datasheet: "Equipment datasheet",
  register: "Asset register",
  pid: "P&ID database",
}

/** The shared-context mark: a yellow fill held by an ink hairline, ink text. */
function CtxPill({ tag, className = "" }: { tag: string; className?: string }) {
  return (
    <span key={tag} className={`ctx-in ${className} inline-flex h-5 items-center rounded-[4px] border border-ctx-edge bg-ctx px-1.5 font-mono font-medium text-ctx-foreground`} data-testid="context-tag">
      {tag}
    </span>
  )
}

function matches(cls: EclClass, q: string) {
  if (!q) return true
  const hay = [cls.name, cls.id, cls.discipline, ...cls.codes, ...cls.attributes.flatMap((a) => [a.label, a.property])].join(" ").toLowerCase()
  return q
    .toLowerCase()
    .split(/\s+/)
    .every((w) => hay.includes(w))
}

/** Every class, by discipline, filterable by name, code or attribute. */
export function ClassList({
  library,
  open,
  contextClass,
  filter,
  onFilter,
  onOpen,
}: {
  library: Library
  open: string | null
  contextClass: string | null
  filter: string
  onFilter: (q: string) => void
  onOpen: (id: string) => void
}) {
  const list = useRef<HTMLDivElement>(null)
  useEffect(() => {
    // Scroll the list only: scrollIntoView would also scroll the shell around this frame.
    const box = list.current
    const item = box?.querySelector<HTMLElement>(`[data-class-item="${open}"]`)
    if (!box || !item) return
    const top = item.offsetTop
    if (top < box.scrollTop || top + item.offsetHeight > box.scrollTop + box.clientHeight) box.scrollTop = top - box.clientHeight / 2
  }, [open])
  const shown = library.classes.filter((c) => matches(c, filter.trim()))
  const disciplines = [...new Set(shown.map((c) => c.discipline))].sort()
  return (
    <nav aria-label="Equipment classes" className="flex w-60 shrink-0 flex-col border-r border-border bg-rail">
      <div className="border-b border-border p-2">
        <input
          type="search"
          value={filter}
          onChange={(e) => onFilter(e.target.value)}
          placeholder="Filter classes, codes, attributes"
          aria-label="Filter classes"
          data-testid="class-filter"
          className="h-7 w-full rounded-[4px] border border-border-strong bg-background px-2 outline-none placeholder:text-faint-foreground focus-visible:border-foreground"
        />
      </div>
      <div ref={list} className="relative min-h-0 flex-1 overflow-auto py-1">
        {disciplines.map((d) => (
          <div key={d} className="pb-1">
            <p className="px-3 pt-2 pb-1 text-[11px] font-semibold text-muted-foreground uppercase">{d}</p>
            {shown
              .filter((c) => c.discipline === d)
              .sort((a, b) => a.name.localeCompare(b.name))
              .map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => onOpen(c.id)}
                  aria-current={c.id === open ? "true" : undefined}
                  data-class-item={c.id}
                  data-testid={`class-item-${c.id}`}
                  className="flex h-6 w-full items-center gap-2 px-3 text-left hover:bg-muted aria-[current]:bg-background aria-[current]:font-semibold aria-[current]:shadow-[inset_2px_0_0_var(--foreground)]"
                >
                  <span className="min-w-0 flex-1 truncate">{c.name}</span>
                  {c.id === contextClass && <span className="size-2 shrink-0 rounded-[2px] border border-ctx-edge bg-ctx" aria-label="class of the selected tag" />}
                  <span className="max-w-20 shrink-0 truncate font-mono text-[11px] font-normal text-faint-foreground">{c.codes.join(" ") || "–"}</span>
                </button>
              ))}
          </div>
        ))}
        {shown.length === 0 && <p className="px-3 py-2 text-muted-foreground">No class matches.</p>}
      </div>
    </nav>
  )
}

/** Shown before a class is open: what this library is and which version it is. */
export function Overview({ library }: { library: Library }) {
  const attributes = library.classes.reduce((n, c) => n + c.attributes.length, 0)
  const tags = library.classes.reduce((n, c) => n + c.tags, 0)
  return (
    <div className="p-5" data-testid="overview">
      <h1 className="text-[15px] font-semibold">Engineering Class Library</h1>
      <p className="mt-1 text-muted-foreground">
        {library.version}. Each equipment class lists the attributes a tag of that class must carry, and the deliverable each value of record comes from.
      </p>
      <dl className="mt-4 grid w-fit grid-cols-3 gap-6">
        {[
          ["Classes", library.classes.length],
          ["Required attributes", attributes],
          ["Tags classed", tags],
        ].map(([label, n]) => (
          <div key={label}>
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="text-[15px] font-semibold tabular-nums">{n.toLocaleString("en")}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-6 text-muted-foreground">Open a class on the left, or select a tag in any panel to open its class.</p>
    </div>
  )
}

/** The open class: identity, the selected tag when it is of this class, then its attributes or tags. */
export function ClassHeader({ cls, context }: { cls: EclClass; context: TagContext | null }) {
  return (
    <div className="border-b border-border px-4 pt-3 pb-3">
      <div className="flex items-baseline gap-2">
        <h1 className="text-[15px] font-semibold" data-testid="class-title" data-class={cls.id}>
          {cls.name}
        </h1>
        <span className="font-mono text-muted-foreground">{cls.id}</span>
      </div>
      <p className="mt-0.5 text-muted-foreground">
        {cls.discipline} · Tag class code <span className="font-mono text-foreground">{cls.codes.join(" ") || "none"}</span> · <span className="tabular-nums">{cls.itrs}</span> inspection and test records
      </p>
      {context?.classId === cls.id && (
        <div className="mt-2 flex min-w-0 items-center gap-2" data-testid="context-strip">
          <span className="text-muted-foreground">Selected tag</span>
          <CtxPill tag={context.tag} />
          <span className="min-w-0 truncate">{context.description}</span>
          <span className="shrink-0 text-muted-foreground">· classed {cls.name} in the asset register</span>
        </div>
      )}
    </div>
  )
}

/** The deliverable of record as a narrow panel names it. */
const SOURCE_SHORT: Record<AuthoritativeSource, string> = {
  datasheet: "Datasheet",
  register: "Asset register",
  pid: "P&ID",
}

/**
 * Every attribute the class lists is required; critical ones are marked. The attribute the shared
 * context is about wears the context mark and is scrolled to the top. Below 640 px the identifier
 * and data type columns give way (both stay in the attribute's detail).
 */
export function AttributeTable({ cls, selected, context, onSelect }: { cls: EclClass; selected: string | null; context: string | null; onSelect: (key: string | null) => void }) {
  const table = useRef<HTMLTableElement>(null)
  useEffect(() => {
    // Scroll the attributes pane only: scrollIntoView would also scroll the shell around this frame.
    const box = table.current?.parentElement
    const row = table.current?.querySelector<HTMLElement>('tr[data-context="true"]')
    const head = table.current?.tHead
    if (!box || !row || !head) return
    box.scrollTop = row.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop - head.offsetHeight
  }, [cls.id, context])
  const wide = "hidden @[640px]:table-cell"
  return (
    <table ref={table} className="w-full border-collapse text-left" data-testid="attributes">
      <thead className="sticky top-0 z-10 bg-background">
        <tr className="border-b border-border text-[11px] text-muted-foreground [&>th]:h-7 [&>th]:px-2 [&>th]:font-medium [&>th]:whitespace-nowrap [&>th:first-child]:pl-4">
          <th>Attribute</th>
          <th className={wide}>Property</th>
          <th>Unit</th>
          <th className={wide}>Data type</th>
          <th>Requirement</th>
          <th>
            <span className="@[640px]:hidden">Of record</span>
            <span className="hidden @[640px]:inline">Value of record from</span>
          </th>
        </tr>
      </thead>
      <tbody>
        {cls.attributes.map((a) => (
          <tr
            key={a.key}
            onClick={() => onSelect(a.key === selected ? null : a.key)}
            aria-selected={a.key === selected}
            data-testid={`attr-${a.key}`}
            data-required="true"
            data-critical={a.critical}
            data-context={a.key === context || undefined}
            className="h-7 cursor-default border-b border-border hover:bg-rail aria-selected:bg-muted [&>td]:px-2 [&>td:first-child]:pl-4"
          >
            <td className="font-medium">
              {a.key === context ? (
                <span className="ctx-in -ml-[7px] inline-flex h-5 items-center rounded-[4px] border border-ctx-edge bg-ctx px-1.5 text-ctx-foreground" data-testid="context-attribute">
                  {a.label}
                </span>
              ) : (
                a.label
              )}
            </td>
            <td className={`${wide} font-mono text-muted-foreground`}>{a.property}</td>
            <td className="font-mono">{a.unit ?? <span className="text-faint-foreground">–</span>}</td>
            <td className={`${wide} text-muted-foreground`}>{a.dataType ?? "–"}</td>
            <td>
              <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                Required
                {a.critical && <span className="rounded-[3px] border border-border-strong px-1 text-[11px] leading-4 font-medium">Critical</span>}
              </span>
            </td>
            <td>
              {a.source ? (
                <>
                  <span className="@[640px]:hidden">{SOURCE_SHORT[a.source]}</span>
                  <span className="hidden @[640px]:inline">{SOURCE[a.source]}</span>
                </>
              ) : (
                "–"
              )}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

/** One attribute in full, and every other class that requires it. */
export function AttributeDetail({ attribute, library, cls, onOpen }: { attribute: EclAttribute; library: Library; cls: EclClass; onOpen: (id: string) => void }) {
  const others = library.classes.filter((c) => c.id !== cls.id && c.attributes.some((a) => a.key === attribute.key))
  const rows: [string, React.ReactNode][] = [
    ["Key", <span key="k" className="font-mono">{attribute.key}</span>],
    ["Property", <span key="p" className="font-mono">{attribute.property}</span>],
    ["Unit", attribute.unit ? <span className="font-mono">{attribute.unit}</span> : "none"],
    ["Data type", attribute.dataType ?? "not in the data dictionary"],
    ["Requirement", attribute.critical ? `Required, critical, for every ${cls.name.toLowerCase()} tag` : `Required for every ${cls.name.toLowerCase()} tag`],
    ["Value of record from", attribute.source ? SOURCE[attribute.source] : "not stated"],
    ["Basis", attribute.basis ?? "not stated"],
  ]
  return (
    <section className="border-t border-border bg-rail px-4 py-3" data-testid="attribute-detail" aria-label={`${attribute.label} attribute`}>
      <h2 className="font-semibold">{attribute.label}</h2>
      <dl className="mt-2 grid grid-cols-[150px_minmax(0,1fr)] gap-x-3 gap-y-1">
        {rows.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-muted-foreground">{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
        <dt className="text-muted-foreground">Also required by</dt>
        <dd className="flex flex-wrap gap-x-3 gap-y-1">
          {others.length === 0 && <span className="text-muted-foreground">no other class</span>}
          {others.map((c) => (
            <button key={c.id} type="button" onClick={() => onOpen(c.id)} className="underline decoration-border-strong underline-offset-2 hover:decoration-foreground">
              {c.name}
            </button>
          ))}
        </dd>
      </dl>
    </section>
  )
}

/** The register tags this class applies to. Choosing one makes it the shared context. */
export function TagTable({ tags, context, onPick }: { tags: ApplicableTag[] | null; context: string | null; onPick: (tag: ApplicableTag) => void }) {
  if (!tags) return <p className="px-4 py-3 text-muted-foreground">Loading tags…</p>
  if (tags.length === 0) return <p className="px-4 py-3 text-muted-foreground">No register tag is of this class.</p>
  return (
    <table className="w-full border-collapse text-left" data-testid="applicable-tags">
      <thead className="sticky top-0 z-10 bg-background">
        <tr className="border-b border-border text-[11px] text-muted-foreground [&>th]:h-7 [&>th]:px-2 [&>th]:font-medium [&>th:first-child]:pl-4">
          <th className="w-44">Tag</th>
          <th>Description</th>
        </tr>
      </thead>
      <tbody>
        {tags.map((t) => (
          <tr key={t.tag} onClick={() => onPick(t)} data-testid={`tag-${t.tag}`} className="h-6 cursor-default border-b border-border hover:bg-rail [&>td]:px-2 [&>td:first-child]:pl-4">
            <td className="font-mono">{t.tag === context ? <CtxPill tag={t.tag} className="-ml-[7px]" /> : t.tag}</td>
            <td className="truncate">{t.description}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}
