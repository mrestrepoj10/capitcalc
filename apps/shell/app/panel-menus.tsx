"use client"

import type { PanelState } from "@capitcalc/contract"
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuSub, MenuSubContent, MenuSubTrigger, MenuTrigger } from "@ui-sdk/react/menu"
import { ChevronRight, Ellipsis, Plus } from "lucide-react"

import { Tip } from "@/app/tip"
import type { PanelEntry } from "@/app/workspace"
import type { UseCase } from "@/lib/layout"

/** A panel the presenter can put on the stage: its kind (from its manifest, once it has sent one), its title, and the site it comes from. */
function PanelRow({ panel, state }: { panel: PanelEntry; state: PanelState | undefined }) {
  return (
    <>
      <span className="kind" data-kind={state?.phase === "connected" ? state.manifest.kind : "unknown"} aria-hidden />
      <span className="row-title">{panel.title}</span>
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
}

/** The "⋯" at the end of a panel header: replace this panel with another allowlisted one, or take it off this use case's stage. */
export function PanelMenu({ panel, actions, states }: { panel: PanelEntry; actions: PanelActions; states: ReadonlyMap<string, PanelState | undefined> }) {
  const { useCase, offStage } = actions
  return (
    <Menu onAction={(value) => (value === "remove" ? actions.onRemove() : actions.onReplace(value))}>
      <MenuTrigger className="pmenu pressable" aria-label={`Panel actions, ${panel.title}`} data-testid={`panel-menu-${panel.id}`}>
        <Ellipsis size={14} aria-hidden />
      </MenuTrigger>
      <MenuContent className="menu" side="bottom" align="end" sideOffset={4}>
        <MenuSub>
          <MenuSubTrigger className="menu-item" disabled={offStage.length === 0} data-testid={`replace-${panel.id}`}>
            Replace with
            <ChevronRight size={12} aria-hidden className="menu-chev" />
          </MenuSubTrigger>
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
      </MenuContent>
    </Menu>
  )
}

const RESET = "\0reset"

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
