"use client"

import { Filter, Search } from "lucide-react"
import { useEffect, useMemo, useRef, type ReactNode } from "react"

export interface Column<T> {
  key: string
  header: string
  width: number
  /** Text used for filtering and, without `render`, for the cell. */
  text: (row: T) => string
  render?: (row: T) => ReactNode
  link?: boolean
}

export type Filters = Record<string, string>

/** Dense register grid with a filter row, in the Pims manner. */
export function Grid<T>({
  label,
  columns,
  rows,
  rowKey,
  selected,
  onSelect,
  filters,
  onFiltersChange,
  scrollRequest,
  testId,
  empty,
}: {
  label: string
  columns: Column<T>[]
  rows: T[]
  rowKey: (row: T) => string
  selected: string | null
  onSelect: (row: T) => void
  filters: Filters
  onFiltersChange: (filters: Filters) => void
  /** Bump to scroll the selected row into view (an outside selection). */
  scrollRequest: number
  testId: string
  empty?: ReactNode
}) {
  const visible = useMemo(() => applyFilters(rows, columns, filters), [rows, columns, filters])
  const body = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!scrollRequest || !selected) return
    const container = body.current
    const row = container?.querySelector<HTMLElement>(`[data-row-key="${CSS.escape(selected)}"]`)
    if (!container || !row) return
    // Scroll the grid alone: scrollIntoView would also scroll every ancestor, the framed document included.
    const view = container.getBoundingClientRect()
    const at = row.getBoundingClientRect()
    container.scrollTop += at.top - view.top - (view.height - at.height) / 2
  }, [scrollRequest, selected])

  const template = `24px ${columns.map((c) => `${c.width}px`).join(" ")} minmax(0,1fr)`
  return (
    <div className="flex min-h-0 flex-1 flex-col" data-testid={testId}>
      <div role="table" aria-label={label} className="flex min-h-0 flex-1 flex-col overflow-auto" ref={body}>
        <div role="rowgroup" className="sticky top-0 z-10">
          <div role="row" className="grid h-8 items-center bg-[var(--pims-header)] text-[13px] font-semibold text-[var(--pims-header-text)]" style={{ gridTemplateColumns: template }}>
            <span />
            {columns.map((c) => (
              <span role="columnheader" key={c.key} className="truncate border-l border-white/60 px-2">
                {c.header}
              </span>
            ))}
            <span />
          </div>
          <div role="row" className="grid h-8 items-center border-b-2 border-[#5b6470] bg-[var(--pims-filter)]" style={{ gridTemplateColumns: template }}>
            <Search className="mx-auto size-3.5 text-[var(--pims-accent)]" aria-hidden />
            {columns.map((c) => (
              <label key={c.key} className="flex h-full items-center gap-1 border-l border-[var(--pims-border)] px-1.5">
                <input
                  aria-label={`Filter ${c.header}`}
                  data-testid={`filter-${c.key}`}
                  value={filters[c.key] ?? ""}
                  onChange={(e) => onFiltersChange({ ...filters, [c.key]: e.target.value })}
                  className="h-6 min-w-0 flex-1 bg-transparent text-[12.5px] outline-none placeholder:text-[#9aa5b1] focus:bg-[var(--pims-hover)]"
                />
                <Filter className={`size-3 shrink-0 ${filters[c.key] ? "text-[#e0701b]" : "text-[var(--pims-accent)]"}`} aria-hidden />
              </label>
            ))}
            <span />
          </div>
        </div>
        <div role="rowgroup">
          {visible.length === 0 ? (
            <div className="px-3 py-6 text-[var(--pims-muted)]">{empty ?? "No records match the filters."}</div>
          ) : (
            visible.map((row) => {
              const key = rowKey(row)
              const isSelected = key === selected
              return (
                <div
                  role="row"
                  key={key}
                  data-row-key={key}
                  aria-selected={isSelected}
                  onClick={() => onSelect(row)}
                  className={`grid h-[30px] cursor-default items-center border-b border-[var(--pims-border)] text-[13px] ${
                    isSelected ? "bg-[var(--pims-select)]" : "hover:bg-[var(--pims-hover)]"
                  }`}
                  style={{ gridTemplateColumns: template }}
                >
                  <span className="text-center text-[10px] text-[#333]" aria-hidden>
                    {isSelected ? "▶" : ""}
                  </span>
                  {columns.map((c) => (
                    <span role="cell" key={c.key} className={`truncate px-2 ${c.link ? "text-[var(--pims-link)]" : ""}`}>
                      {c.render ? c.render(row) : c.text(row)}
                    </span>
                  ))}
                  <span />
                </div>
              )
            })
          )}
        </div>
      </div>
      <div className="flex h-8 shrink-0 items-center gap-3 border-t border-[var(--pims-border)] px-3 text-[12.5px] text-[var(--pims-muted)] tabular">
        <span data-testid={`${testId}-count`}>
          {visible.length === rows.length ? `${rows.length} records` : `${visible.length} of ${rows.length} records`}
        </span>
      </div>
    </div>
  )
}

export function applyFilters<T>(rows: T[], columns: Column<T>[], filters: Filters): T[] {
  const active = columns.filter((c) => filters[c.key]?.trim())
  if (!active.length) return rows
  return rows.filter((row) => active.every((c) => c.text(row).toLowerCase().includes(filters[c.key]!.trim().toLowerCase())))
}
