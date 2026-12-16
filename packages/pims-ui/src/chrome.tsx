"use client"

import { Bell, CircleHelp, Columns2, Download, Filter, FolderTree, Home, LayoutList, Lightbulb, Menu, PanelLeft } from "lucide-react"
import type { ReactNode } from "react"

import { useHydrated } from "./signin"

/** The coloured module bar: menu, home, breadcrumb, context selector, persona. */
export function TopBar({
  context,
  module,
  crumb,
  persona,
  onSignIn,
  onSignOut,
}: {
  context: string
  module: string
  crumb?: string | undefined
  persona: string | null
  onSignIn: () => void
  onSignOut: () => void
}) {
  const hydrated = useHydrated()
  return (
    <header className="flex h-11 shrink-0 items-center gap-3 bg-[var(--pims-bar)] px-3 text-[15px] text-[var(--pims-bar-text)]">
      <Menu className="size-4 shrink-0" aria-hidden />
      <PanelLeft className="size-4 shrink-0" aria-hidden />
      <Home className="size-4 shrink-0" aria-hidden />
      <nav aria-label="Breadcrumb" className="min-w-0 truncate" data-testid="breadcrumb">
        {context} : {module}
        {crumb ? <span className="opacity-90"> &rsaquo; {crumb}</span> : null}
      </nav>
      <div className="ml-auto flex shrink-0 items-center gap-4 whitespace-nowrap">
        <Lightbulb className="size-4" aria-hidden />
        <span className="flex items-center gap-1" title="Context">
          Context <span aria-hidden>&#9662;</span>
        </span>
        {persona ? (
          <span className="flex items-center gap-2 text-[13px]">
            <span className="grid size-7 place-items-center rounded-full bg-white/90 text-[11px] font-semibold text-[var(--pims-bar)]" aria-hidden>
              {initials(persona)}
            </span>
            <span data-testid="auth-state">Signed in as {persona}</span>
            <button type="button" onClick={onSignOut} data-guide="sign-in" className="rounded px-1.5 py-0.5 underline-offset-2 hover:bg-white/15 hover:underline">
              Sign out
            </button>
          </span>
        ) : (
          <span className="flex items-center gap-2 text-[13px]">
            <span data-testid="auth-state">Signed out</span>
            <button type="button" onClick={onSignIn} disabled={!hydrated} data-guide="sign-in" className="rounded border border-white/70 px-2.5 py-0.5 hover:bg-white/15">
              Sign in
            </button>
          </span>
        )}
        <CircleHelp className="size-4" aria-hidden />
        <Bell className="size-4" aria-hidden />
      </div>
    </header>
  )
}

function initials(name: string) {
  return name
    .split(" ")
    .map((w) => w[0])
    .join("")
    .slice(0, 2)
    .toUpperCase()
}

/** The thin rail between the register grid and the detail pane, with rotated labels. */
export function SideRail() {
  const items: Array<[string, ReactNode]> = [
    ["Details", <LayoutList key="d" className="size-3.5" />],
    ["Filters", <Filter key="f" className="size-3.5" />],
    ["Column Layout", <Columns2 key="c" className="size-3.5" />],
    ["Export / Import", <Download key="e" className="size-3.5" />],
    ["Group By Folders", <FolderTree key="g" className="size-3.5" />],
  ]
  return (
    <div className="flex w-7 shrink-0 flex-col items-center gap-5 overflow-clip border-x border-[var(--pims-border)] bg-[var(--pims-rail)] py-3 text-[12px] text-[var(--pims-accent)]" aria-hidden>
      <span className="text-[13px]">&laquo;</span>
      {items.map(([label, icon]) => (
        <span key={label} className="flex flex-col items-center gap-1">
          {icon}
          <span className="pims-vertical whitespace-nowrap">{label}</span>
        </span>
      ))}
    </div>
  )
}

export function ToolButton({
  children,
  onClick,
  active,
  testId,
  guide,
  guideLead,
}: {
  children: ReactNode
  onClick?: () => void
  active?: boolean
  testId?: string
  /** The guide's id for this control (`data-guide`); `guideLead` when it only leads to it. */
  guide?: string
  guideLead?: boolean
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      data-testid={testId}
      data-guide={guide}
      data-guide-lead={guideLead || undefined}
      aria-pressed={active}
      className={`h-7 shrink-0 rounded-[3px] border px-2.5 text-[13px] whitespace-nowrap transition-colors ${
        active
          ? "border-[var(--pims-accent)] bg-[var(--pims-accent)] text-white"
          : "border-[var(--pims-accent)] bg-white text-[var(--pims-accent)] hover:bg-[var(--pims-hover)]"
      }`}
    >
      {children}
    </button>
  )
}

/** A page-level notice inside a module, such as "sign in" or a refusal from the server. */
export function Notice({ tone = "info", children, testId, guide }: { tone?: "info" | "error" | "ok"; children: ReactNode; testId?: string; /** The guide's id for it: "answer" where this app's server answers a write. */ guide?: string }) {
  const tones = {
    info: "border-[var(--pims-border)] bg-[var(--pims-band)] text-[var(--pims-text)]",
    error: "border-[#e3b4ae] bg-[#fdf0ee] text-[var(--pims-danger)]",
    ok: "border-[#b7dfc0] bg-[#eef8f0] text-[#1f6b31]",
  }
  return (
    <div role={tone === "error" ? "alert" : "status"} data-testid={testId} data-guide={guide} className={`rounded-[3px] border px-3 py-2 text-[13px] ${tones[tone]}`}>
      {children}
    </div>
  )
}

export function Badge({ tone, children, testId }: { tone: "pending" | "ok" | "muted" | "danger"; children: ReactNode; testId?: string }) {
  const tones = {
    pending: "bg-[var(--pims-pending-bg)] text-[var(--pims-pending)] border-[#f2cf9e]",
    ok: "bg-[var(--pims-ok)] text-white border-[var(--pims-ok)]",
    muted: "bg-[#eef1f4] text-[var(--pims-muted)] border-[var(--pims-border)]",
    danger: "bg-[#fdf0ee] text-[var(--pims-danger)] border-[#e3b4ae]",
  }
  return (
    <span data-testid={testId} className={`inline-flex items-center rounded-[3px] border px-1.5 py-px text-[11.5px] font-medium whitespace-nowrap ${tones[tone]}`}>
      {children}
    </span>
  )
}
