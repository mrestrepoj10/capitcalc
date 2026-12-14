"use client"

import { useState } from "react"

import { Workspace, type PanelEntry } from "@/app/workspace"
import { clearStoredTrees } from "@/lib/registry"
import { DEFAULT_SETTINGS, type ShellSettings } from "@/lib/settings"

/**
 * Holds what outlives a reset: the presenter's settings and whether the tray is open. A reset
 * starts a fresh workspace (a new broker, every use case at its preset, every frame loaded again,
 * no context) that asks each app to return to its seed through its own server.
 */
export function Shell({ allowlist }: { allowlist: PanelEntry[] }) {
  const [settings, setSettings] = useState<ShellSettings>(DEFAULT_SETTINGS)
  const [trayOpen, setTrayOpen] = useState(false)
  const [resetId, setResetId] = useState(0)
  return (
    <Workspace
      key={resetId}
      allowlist={allowlist}
      settings={settings}
      onSettings={setSettings}
      trayOpen={trayOpen}
      onTray={setTrayOpen}
      resetId={resetId}
      onReset={() => {
        clearStoredTrees()
        setResetId((n) => n + 1)
      }}
    />
  )
}
