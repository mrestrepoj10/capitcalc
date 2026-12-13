// Presentation settings the presenter tray changes. Held above the workspace, so a reset keeps them.

export interface ShellSettings {
  /** The seam travel on sync, first seam to last: 300 ms, or 450 ms to read across a large room. */
  travelMs: 300 | 450
}

export const DEFAULT_SETTINGS: ShellSettings = { travelMs: 300 }
