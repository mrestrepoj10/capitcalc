"use client"

import type { PersonaKey } from "@capitcalc/contract"
import { Popover, PopoverContent, PopoverDescription, PopoverTitle, PopoverTrigger } from "@ui-sdk/react/popover"
import { SegmentedControl, SegmentedControlItem } from "@ui-sdk/react/segmented-control"
import { Select, SelectContent, SelectItem, SelectTrigger } from "@ui-sdk/react/select"
import { ChevronDown, Settings } from "lucide-react"

import { PERSONAS, initials } from "@/app/tray"
import type { SignInMode } from "@/lib/settings"

const ITEMS = PERSONAS.map((p) => ({ value: p.key, label: p.label }))

/**
 * The one persona switcher: who every panel is signed in as under Ready sign-in. Changing it
 * signs every panel in again, each through its own server inside its frame. "demo sign-in" says
 * what it is: a login hint to each app, never a credential.
 */
export function PersonaSwitcher({ persona, onChange }: { persona: PersonaKey; onChange: (persona: PersonaKey) => void }) {
  const label = PERSONAS.find((p) => p.key === persona)!.label
  return (
    <Select items={ITEMS} value={persona} onValueChange={(next) => next && next !== persona && onChange(next as PersonaKey)}>
      <SelectTrigger className="persona-switch pressable" aria-label={`Every panel signed in as ${label}, demo sign-in`} data-testid="persona-switcher" data-guide="persona">
        <span className="av" aria-hidden>
          {initials(label)}
        </span>
        <span className="who-text">
          <span className="name">{label}</span>
          <span className="note" aria-hidden>
            demo sign-in
          </span>
        </span>
        <ChevronDown size={12} aria-hidden />
      </SelectTrigger>
      <SelectContent className="menu" side="bottom" align="end" sideOffset={4}>
        {PERSONAS.map((p) => (
          <SelectItem key={p.key} value={p.key} className="menu-item" data-testid={`persona-switcher-${p.key}`}>
            {p.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

/** ⚙ beside Share context: one setting, how the panels sign in. */
export function SettingsButton({ mode, onMode }: { mode: SignInMode; onMode: (mode: SignInMode) => void }) {
  return (
    <Popover>
      <PopoverTrigger className="icon-btn settings-btn pressable" aria-label="Settings" data-testid="settings-button">
        <Settings size={15} aria-hidden />
      </PopoverTrigger>
      <PopoverContent className="kit-pop settings-pop" side="bottom" align="end" sideOffset={6} data-testid="settings">
        <PopoverTitle className="settings-title">Sign-in</PopoverTitle>
        <SegmentedControl className="seg two" aria-label="Sign-in" value={mode} onValueChange={(next) => next && onMode(next as SignInMode)}>
          <SegmentedControlItem value="ready" className="pressable" data-testid="signin-ready">
            Ready
          </SegmentedControlItem>
          <SegmentedControlItem value="required" className="pressable" data-testid="signin-required">
            Required
          </SegmentedControlItem>
        </SegmentedControl>
        <PopoverDescription className="settings-note">
          {mode === "ready"
            ? "Every panel is signed in on load. Each app signs itself in, inside its own frame, through its own server; the workspace names only the persona."
            : "Each app asks for its own sign-in in its own window, as it would in a real deployment."}{" "}
          Kept in this browser.
        </PopoverDescription>
      </PopoverContent>
    </Popover>
  )
}
