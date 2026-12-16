"use client"

import type { PanelState } from "@capitcalc/contract"
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuSub, MenuSubContent, MenuSubTrigger, MenuTrigger } from "@ui-sdk/react/menu"
import { ChevronRight, Ellipsis, Plus } from "lucide-react"
import type { ReactNode } from "react"

import { Tip } from "@/app/tip"
import type { PanelEntry } from "@/app/workspace"
import type { Drop, Edge, UseCase } from "@/lib/layout"

const RESET = "\0reset"

function PanelName({ panel, state }: { panel: PanelEntry; state: PanelState | undefined }) {
  return (
    <>
      <span className="kind" data-kind={state?.phase === "connected" ? state.manifest.kind : "unknown"} aria-hidden />
      <span className="row-title">{panel.title}</span>
    </>
  )
}

/** A panel the presenter can put on the stage: its kind (from its manifest, once it has sent one), its title, and the site it comes from. */
function PanelRow({ panel, state }: { panel: PanelEntry; state: PanelState | undefined }) {
  return (
    <>
      <PanelName panel={panel} state={state} />
      <span className="row-origin mono">{panel.origin.replace(/^https?:\/\//, "")}</span>
    </>
  )
}

export interface PanelActions {
  useCase: UseCase
  /** Allowlisted panels not on this stage. */
  offStage: PanelEntry[]
  lastOnStage: boolean
  onRemove: () => void
  onReplace: (incoming: string) => void
  /** Null while the stage is its preset. */
  onReset: (() => void) | null
  /** The other panels on this stage: what this one can trade places with or sit beside. */
  others: PanelEntry[]
  /** The panels in one scrolling column (a narrow window): a panel moves up or down it and has no size of its own. */
  stacked: { up: Drop | null; down: Drop | null } | null
  /** Does what a drag to `drop` does; null when that would change nothing. */
  move: (drop: Drop) => (() => void) | null
  /** Draws a move over the stage before it is made. */
  preview: (drop: Drop | null) => void
  /** Steps this panel's width or height; null at its limit, or with no seam to step. */
  size: (axis: "w" | "h", direction: 1 | -1) => (() => void) | null
}

const SIZES = [
  { label: "Wider", axis: "w", direction: 1 },
  { label: "Narrower", axis: "w", direction: -1 },
  { label: "Taller", axis: "h", direction: 1 },
  { label: "Shorter", axis: "h", direction: -1 },
] as const
const SIDES: ReadonlyArray<{ label: string; edge: Edge }> = [
  { label: "Left of", edge: "left" },
  { label: "Right of", edge: "right" },
  { label: "Above", edge: "top" },
  { label: "Below", edge: "bottom" },
]

function SubTrigger({ label, disabled, testid }: { label: string; disabled?: boolean; testid: string }) {
  return (
    <MenuSubTrigger className="menu-item" disabled={disabled} data-testid={testid}>
      {label}
      <ChevronRight size={12} aria-hidden className="menu-chev" />
    </MenuSubTrigger>
  )
}

/** Every place a drag can put this panel, one item each, so no move needs a drag (WCAG 2.5.7). */
function MoveItems({ panel, actions, states }: { panel: PanelEntry; actions: PanelActions; states: ReadonlyMap<string, PanelState | undefined> }) {
  const { others, stacked, move, preview } = actions
  const item = (drop: Drop | null, label: string, testid: string, body: ReactNode = label) => {
    const run = drop && move(drop)
    return (
      <MenuItem key={testid} label={label} className="menu-item panel-row" disabled={!run} onSelect={() => run?.()} onFocus={() => preview(run ? drop : null)} data-testid={`move-${panel.id}-${testid}`}>
        {body}
      </MenuItem>
    )
  }
  if (stacked) return [item(stacked.up, "Up", "up"), item(stacked.down, "Down", "down")]
  /** A list that closes takes its preview with it. */
  const unpreview = (open: boolean) => !open && preview(null)
  const list = (drop: (target: string) => Drop, testid: string) => others.map((p) => item(drop(p.id), p.title, `${testid}-${p.id}`, <PanelName panel={p} state={states.get(p.id)} />))
  return (
    <>
      <MenuSub onOpenChange={unpreview}>
        <SubTrigger label="Swap with" testid={`move-${panel.id}-swap`} />
        <MenuSubContent className="menu">{list((target) => ({ kind: "swap", target }), "swap")}</MenuSubContent>
      </MenuSub>
      {SIDES.map(({ label, edge }) => (
        <MenuSub key={edge} onOpenChange={unpreview}>
          <SubTrigger label={label} testid={`move-${panel.id}-${edge}`} />
          <MenuSubContent className="menu">
            {item({ kind: "edge", target: null, edge }, "Everything", `${edge}-stage`)}
            <MenuSeparator className="menu-sep" />
            {list((target) => ({ kind: "edge", target, edge }), edge)}
          </MenuSubContent>
        </MenuSub>
      ))}
    </>
  )
}

/** 64 px a step; the menu stays open, so a step can be clicked again. */
function SizeItems({ panel, actions }: { panel: PanelEntry; actions: PanelActions }) {
  return SIZES.map(({ label, axis, direction }) => {
    const run = actions.size(axis, direction)
    return (
      <MenuItem key={label} label={label} className="menu-item" closeOnSelect={false} disabled={!run} onSelect={() => run?.()} data-testid={`size-${panel.id}-${label.toLowerCase()}`}>
        {label}
      </MenuItem>
    )
  })
}

/** The "⋯" at the end of a panel header: move or size this panel, replace it, take it off this use case's stage, or put the stage back to its preset. */
export function PanelMenu({ panel, actions, states }: { panel: PanelEntry; actions: PanelActions; states: ReadonlyMap<string, PanelState | undefined> }) {
  const { useCase, offStage } = actions
  return (
    <Menu
      onAction={(value) => (value === "remove" ? actions.onRemove() : value === RESET ? actions.onReset?.() : actions.onReplace(value))}
      onOpenChange={(open) => !open && actions.preview(null)}
    >
      <MenuTrigger className="pmenu pressable" aria-label={`Panel actions, ${panel.title}`} data-testid={`panel-menu-${panel.id}`}>
        <Ellipsis size={14} aria-hidden />
      </MenuTrigger>
      <MenuContent className="menu" side="bottom" align="end" sideOffset={4}>
        <MenuSub onOpenChange={(open) => !open && actions.preview(null)}>
          <SubTrigger label="Move" disabled={actions.lastOnStage} testid={`move-${panel.id}`} />
          <MenuSubContent className="menu">
            <MoveItems panel={panel} actions={actions} states={states} />
          </MenuSubContent>
        </MenuSub>
        <MenuSub>
          <SubTrigger label="Size" disabled={actions.lastOnStage || !!actions.stacked} testid={`size-${panel.id}`} />
          <MenuSubContent className="menu">
            <SizeItems panel={panel} actions={actions} />
          </MenuSubContent>
        </MenuSub>
        <MenuSub>
          <SubTrigger label="Replace with" disabled={offStage.length === 0} testid={`replace-${panel.id}`} />
          <MenuSubContent className="menu panels">
            {offStage.map((c) => (
              <MenuItem key={c.id} value={c.id} label={c.title} className="menu-item panel-row" data-testid={`replace-${panel.id}-with-${c.id}`}>
                <PanelRow panel={c} state={states.get(c.id)} />
              </MenuItem>
            ))}
          </MenuSubContent>
        </MenuSub>
        <MenuItem value="remove" label={`Remove from UC${useCase.n}`} className="menu-item" disabled={actions.lastOnStage} data-testid={`remove-${panel.id}`}>
          <span>
            Remove from <span className="mono">UC{useCase.n}</span>
          </span>
        </MenuItem>
        <MenuSeparator className="menu-sep" />
        <MenuItem value={RESET} label={`Reset UC${useCase.n} to preset`} className="menu-item" disabled={!actions.onReset} data-testid={`reset-${panel.id}`}>
          <span>
            Reset <span className="mono">UC{useCase.n}</span> to preset
          </span>
        </MenuItem>
      </MenuContent>
    </Menu>
  )
}

/** "+ Panel" in the top bar: put an allowlisted panel on the stage on screen, or reset the stage to its preset. */
export function AddPanel({
  candidates,
  states,
  useCase,
  onAdd,
  onReset,
}: {
  candidates: PanelEntry[]
  states: ReadonlyMap<string, PanelState | undefined>
  useCase: UseCase
  onAdd: (id: string) => void
  /** Null while the stage is its preset. */
  onReset: (() => void) | null
}) {
  const none = candidates.length === 0 && !onReset
  const trigger = (
    <MenuTrigger className="btn-top pressable" disabled={none} focusableWhenDisabled data-testid="add-panel" data-guide="add-panel">
      <Plus size={14} aria-hidden />
      Panel
    </MenuTrigger>
  )
  return (
    <Menu onAction={(value) => (value === RESET ? onReset?.() : onAdd(value))}>
      {none ? <Tip label="Every allowlisted panel is on stage">{trigger}</Tip> : trigger}
      <MenuContent className="menu panels" side="bottom" align="end" sideOffset={6}>
        {candidates.map((c) => (
          <MenuItem key={c.id} value={c.id} label={c.title} className="menu-item panel-row" data-testid={`add-${c.id}`}>
            <PanelRow panel={c} state={states.get(c.id)} />
          </MenuItem>
        ))}
        {candidates.length === 0 && <div className="menu-note">Every allowlisted panel is on stage</div>}
        {onReset && (
          <>
            <MenuSeparator className="menu-sep" />
            <MenuItem value={RESET} label={`Reset UC${useCase.n} to preset`} className="menu-item" data-testid="reset-layout">
              <span>
                Reset <span className="mono">UC{useCase.n}</span> to preset
              </span>
            </MenuItem>
          </>
        )}
      </MenuContent>
    </Menu>
  )
}
