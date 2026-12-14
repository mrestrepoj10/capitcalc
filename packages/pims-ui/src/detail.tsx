"use client"

import { Tabs, TabsList, TabsPanel, TabsTab } from "@ui-sdk/react/tabs"
import { ChevronDown } from "lucide-react"
import type { ReactNode } from "react"

export interface DetailTab {
  value: string
  label: string
  content: ReactNode
}

/** The detail pane's tab row: blue bold labels, orange underline on the open tab. */
export function DetailTabs({
  label,
  tabs,
  value,
  onValueChange,
}: {
  label: string
  tabs: DetailTab[]
  value: string
  onValueChange: (value: string) => void
}) {
  return (
    <Tabs value={value} onValueChange={(v) => v && onValueChange(String(v))} className="flex min-h-0 flex-1 flex-col">
      <TabsList aria-label={label} className="flex shrink-0 gap-1 overflow-x-auto border-b border-[var(--pims-border)] bg-[#fafbfc] px-2">
        {tabs.map((t) => (
          <TabsTab
            key={t.value}
            value={t.value}
            data-testid={`tab-${t.value}`}
            className="relative h-9 shrink-0 px-3 text-[13px] font-semibold whitespace-nowrap text-[var(--pims-tab)] outline-none hover:text-[#174f86] focus-visible:ring-2 focus-visible:ring-[var(--pims-accent)]/40 data-[selected]:text-[var(--pims-tab-active)] data-[selected]:after:absolute data-[selected]:after:inset-x-2 data-[selected]:after:bottom-0 data-[selected]:after:h-[3px] data-[selected]:after:bg-[var(--pims-tab-active)]"
          >
            {t.label}
          </TabsTab>
        ))}
      </TabsList>
      {tabs.map((t) => (
        <TabsPanel key={t.value} value={t.value} className="min-h-0 flex-1 overflow-auto data-[selected]:block">
          {t.content}
        </TabsPanel>
      ))}
    </Tabs>
  )
}

/** A collapsible property section: light band header, label/value rows. */
export function Section({ title, children, testId }: { title: string; children: ReactNode; testId?: string }) {
  return (
    <details open className="group border-b border-[var(--pims-border)]" data-testid={testId}>
      <summary className="flex h-8 cursor-default list-none items-center justify-between bg-[var(--pims-band)] px-3 text-[14px] font-semibold">
        {title}
        <ChevronDown className="size-4 text-[var(--pims-accent)] transition-transform group-not-open:-rotate-90 motion-reduce:transition-none" aria-hidden />
      </summary>
      <dl>{children}</dl>
    </details>
  )
}

/**
 * One label/value row. `marked` paints it as the attribute the shared context is about (the
 * context yellow as a fill, held by an ink hairline); `onSelect` makes the row pickable.
 */
export function Property({
  label,
  required,
  children,
  testId,
  marked,
  onSelect,
}: {
  label: string
  required?: boolean
  children: ReactNode
  testId?: string
  marked?: boolean
  onSelect?: () => void
}) {
  return (
    <div
      className={`grid min-h-[30px] grid-cols-[minmax(160px,45%)_1fr] items-center border-t border-[var(--pims-border)] first:border-t-0 ${
        marked ? "bg-[var(--pims-context)] shadow-[inset_0_0_0_1px_var(--pims-context-edge)]" : onSelect ? "hover:bg-[var(--pims-hover)]" : ""
      }`}
      data-testid={testId}
      data-marked={marked || undefined}
      onClick={
        onSelect &&
        ((e) => {
          // The row's own controls (edit, submit) keep their clicks.
          if (!(e.target as HTMLElement).closest("button, input, form, a")) onSelect()
        })
      }
    >
      <dt className="px-6 text-[13px] text-[#3a4450]">
        {label}
        {required ? <span className="text-[var(--pims-danger)]">*</span> : null}
      </dt>
      {/* Stretched to the row so the divider runs full height even with no value; content stays centred. */}
      <dd className="min-w-0 self-stretch content-center border-l border-[var(--pims-border)] px-3 py-1 text-[13px]">{children}</dd>
    </div>
  )
}

/** A plain table for tab content (documents, log entries, activities). */
export function TabTable<T>({
  columns,
  rows,
  rowKey,
  empty,
  testId,
}: {
  columns: Array<{ header: string; cell: (row: T) => ReactNode; width?: string }>
  rows: T[]
  rowKey: (row: T, index: number) => string
  empty: string
  testId?: string
}) {
  return (
    <table className="w-full table-fixed border-collapse text-[13px]" data-testid={testId}>
      <thead>
        <tr className="bg-[var(--pims-header)] text-left text-[var(--pims-header-text)]">
          {columns.map((c) => (
            <th key={c.header} className="h-8 border-l border-white/60 px-2 font-semibold first:border-l-0" style={c.width ? { width: c.width } : undefined}>
              {c.header}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.length === 0 ? (
          <tr>
            <td colSpan={columns.length} className="px-3 py-4 text-[var(--pims-muted)]">
              {empty}
            </td>
          </tr>
        ) : (
          rows.map((row, i) => (
            <tr key={rowKey(row, i)} className="border-b border-[var(--pims-border)] align-top">
              {columns.map((c) => (
                <td key={c.header} className="px-2 py-1.5 break-words">
                  {c.cell(row)}
                </td>
              ))}
            </tr>
          ))
        )}
      </tbody>
    </table>
  )
}
