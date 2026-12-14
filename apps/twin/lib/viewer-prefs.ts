import { useSyncExternalStore } from "react"

/** How the 3D viewer answers a selection, as the presenter set it in this browser. */
export interface ViewerPrefs {
  /** Everything but the selection is see-through. */
  ghostOthers: boolean
  /** The camera flies to a selection from another panel; off, it stays and the focus chip offers Go to. */
  zoomToSelection: boolean
}

const DEFAULTS: ViewerPrefs = { ghostOthers: false, zoomToSelection: true }
const KEY = "capitcalc.twin.viewer"

// The browser may refuse storage to a cross-site frame; the choice then lasts as long as the page.
let memory: string | null = null
let cached: { raw: string | null; prefs: ViewerPrefs } = { raw: null, prefs: DEFAULTS }
const listeners = new Set<() => void>()

function raw(): string | null {
  try {
    return window.localStorage.getItem(KEY)
  } catch {
    return memory
  }
}

/** Stored text as prefs: a field missing or not a boolean keeps its default. */
function parse(text: string | null): ViewerPrefs {
  let value: Partial<Record<keyof ViewerPrefs, unknown>> = {}
  try {
    value = (text && JSON.parse(text)) || {}
  } catch {}
  const bool = (k: keyof ViewerPrefs) => {
    const v = value[k]
    return typeof v === "boolean" ? v : DEFAULTS[k]
  }
  return { ghostOthers: bool("ghostOthers"), zoomToSelection: bool("zoomToSelection") }
}

/** The prefs now: for callbacks that run outside render. */
export function readViewerPrefs(): ViewerPrefs {
  const text = raw()
  if (text !== cached.raw) cached = { raw: text, prefs: parse(text) }
  return cached.prefs
}

export function setViewerPrefs(change: Partial<ViewerPrefs>) {
  const text = JSON.stringify({ ...readViewerPrefs(), ...change })
  memory = text
  try {
    window.localStorage.setItem(KEY, text)
  } catch {}
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  // Another tab of the shell changed them.
  const onStorage = (e: StorageEvent) => e.key === KEY && listener()
  window.addEventListener("storage", onStorage)
  return () => {
    listeners.delete(listener)
    window.removeEventListener("storage", onStorage)
  }
}

export function useViewerPrefs(): ViewerPrefs {
  return useSyncExternalStore(subscribe, readViewerPrefs, () => DEFAULTS)
}
