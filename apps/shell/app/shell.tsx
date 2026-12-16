"use client"

import { useState, useSyncExternalStore } from "react"

import { Workspace, type PanelEntry } from "@/app/workspace"
import { clearStoredTrees } from "@/lib/registry"
import { DEFAULT_SETTINGS, readSignInMode, settingsFor, type ShellSettings } from "@/lib/settings"

const noSubscription = () => () => {}

/**
 * Holds what outlives a reset: the presenter's settings, whether the tray is open, and whether the
 * headers show their sources (kept for the session only: a reload starts with it off). A reset
 * starts a fresh workspace (a new broker, every use case at its preset, every frame loaded again,
 * no context) that asks each app to return to its seed through its own server.
 */
export function Shell({ allowlist }: { allowlist: PanelEntry[] }) {
  const [settings, setSettings] = useState<ShellSettings>(DEFAULT_SETTINGS)
  // The sign-in mode this browser keeps, read before any frame loads (frames load after mount).
  const kept = useSyncExternalStore(noSubscription, readSignInMode, () => null)
  const [read, setRead] = useState(false)
  if (!read && kept !== null) {
    setRead(true)
    setSettings(settingsFor(kept))
  }
  const [trayOpen, setTrayOpen] = useState(false)
  const [sources, setSources] = useState(false)
  const [resetId, setResetId] = useState(0)
  return (
    <Workspace
      key={resetId}
      allowlist={allowlist}
      settings={settings}
      onSettings={setSettings}
      trayOpen={trayOpen}
      onTray={setTrayOpen}
      sources={sources}
      onSources={setSources}
      resetId={resetId}
      onReset={() => {
        clearStoredTrees()
        setResetId((n) => n + 1)
      }}
    />
  )
}
