// Presentation settings. Held above the workspace, so a reset keeps them.
import type { PersonaKey } from "@capitcalc/contract"

import type { Mode } from "@/lib/play"

/**
 * Sign-in. Ready (the default): on first load the shell names a persona to every panel and each
 * app signs itself in inside its frame, through its own server (quick sign-in), so a first-time
 * visitor lands on signed-in panels. Required: each app asks for its own sign-in in its own
 * window, as a real deployment would. Kept in this browser.
 */
export type SignInMode = "ready" | "required"

/**
 * Quick sign-in: the shell names a persona to each panel, and each app signs itself in inside
 * its frame through its own server. `on` follows the sign-in mode (Ready). `persona` is the top
 * bar's, `overrides` a panel's own choice from the tray. `active` until "Sign out all": while it
 * is, a panel that joins or loads again signs in the same way.
 */
export interface QuickSignIn {
  on: boolean
  persona: PersonaKey
  overrides: Partial<Record<string, PersonaKey>>
  active: boolean
}

export interface ShellSettings {
  quick: QuickSignIn
}

export function settingsFor(mode: SignInMode): ShellSettings {
  const ready = mode === "ready"
  return { quick: { on: ready, persona: "package-engineer", overrides: {}, active: ready } }
}

export const DEFAULT_SETTINGS: ShellSettings = settingsFor("ready")

const KEY = "capitcalc.signin"

/** The mode this browser keeps, or null on the server. */
export function readSignInMode(): SignInMode | null {
  if (typeof window === "undefined") return null
  try {
    return localStorage.getItem(KEY) === "required" ? "required" : "ready"
  } catch {
    return "ready"
  }
}

export function storeSignInMode(mode: SignInMode) {
  try {
    localStorage.setItem(KEY, mode)
  } catch {}
}

/** The persona a panel signs in as under quick sign-in. */
export const quickPersona = (quick: QuickSignIn, panel: string): PersonaKey => quick.overrides[panel] ?? quick.persona

const GUIDE_KEY = "capitcalc.guide.mode"

/** How the guide runs, as this browser keeps it: Hands-on unless Autoplay was chosen. */
export function readGuideMode(): Mode {
  try {
    return localStorage.getItem(GUIDE_KEY) === "autoplay" ? "autoplay" : "hands-on"
  } catch {
    return "hands-on"
  }
}

export function storeGuideMode(mode: Mode) {
  try {
    localStorage.setItem(GUIDE_KEY, mode)
  } catch {}
}
