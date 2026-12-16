"use client"

import { announce } from "@ui-sdk/core"
import { Switch, SwitchThumb } from "@ui-sdk/react/switch"
import { Lock } from "lucide-react"
import { useId } from "react"

import { Tip } from "@/app/tip"
import type { PanelEntry } from "@/app/workspace"
import { hostParts } from "@/lib/sources"

/**
 * A browser's address field in small, in a panel's header: the host the frame below it is served
 * from, with a lock when that is https. It is a link to that website, opened on its own.
 */
export function Address({ panel }: { panel: PanelEntry }) {
  const { name, rest } = hostParts(panel.origin)
  return (
    <Tip label={`${panel.title} is its own website: ${panel.origin}. Click to open it on its own.`}>
      <a className="addr" href={panel.origin} target="_blank" rel="noopener noreferrer" data-testid={`address-${panel.id}`}>
        {panel.origin.startsWith("https:") && <Lock size={11} strokeWidth={2.25} aria-hidden />}
        <span className="host">
          <b>{name}</b>
          {rest}
        </span>
      </a>
    </Tip>
  )
}

/** The presenter tray's switch. It changes headers only: no frame is resized or loaded again. */
export function SourcesSwitch({ on, onChange }: { on: boolean; onChange: (on: boolean) => void }) {
  const hint = useId()
  return (
    <>
      <label className="tray-sec-head tray-sources">
        Show sources
        <Switch
          className="switch"
          checked={on}
          onCheckedChange={(next) => {
            onChange(next)
            announce(next ? "Show sources on. Each panel's header shows its website's address." : "Show sources off.")
          }}
          aria-describedby={hint}
          data-testid="sources-switch"
        >
          <SwitchThumb className="switch-thumb" />
        </Switch>
      </label>
      <p className="tray-hint" id={hint}>
        Each panel&apos;s header shows the address of the website it frames.
      </p>
    </>
  )
}
