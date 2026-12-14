// Presentation settings the presenter tray changes. Held above the workspace, so a reset keeps them.
import type { PersonaKey } from "@capitcalc/contract"

/**
 * Quick sign-in, for once the native sign-in has been shown: the shell names a persona to each
 * panel, and each app signs itself in inside its frame through its own server. `persona` is
 * what "Sign in all" uses, `overrides` a panel's own choice. `active` from "Sign in all" until
 * "Sign out all": while it is, a panel that joins or loads again signs in the same way.
 */
export interface QuickSignIn {
  on: boolean
  persona: PersonaKey
  overrides: Partial<Record<string, PersonaKey>>
  active: boolean
}

export interface ShellSettings {
  /** The seam travel on sync, first seam to last: 300 ms, or 450 ms to read across a large room. */
  travelMs: 300 | 450
  quick: QuickSignIn
}

export const DEFAULT_SETTINGS: ShellSettings = {
  travelMs: 300,
  quick: { on: false, persona: "package-engineer", overrides: {}, active: false },
}

/** The persona a panel signs in as under quick sign-in. */
export const quickPersona = (quick: QuickSignIn, panel: string): PersonaKey => quick.overrides[panel] ?? quick.persona
