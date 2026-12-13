"use client"

import {
  createPanelClient,
  PanelId,
  type MessageId,
  type PanelClient,
  type PanelStatus,
  type SelectionTarget,
} from "@capitcalc/contract"
import { useCallback, useEffect, useRef } from "react"

export type SelectResult = { handled: true } | { handled: false; reason: string }

/**
 * Speaks the context contract from inside a framed source app: hello on load, status on
 * every auth change, an ack for every selection it receives. Outside a frame it is inert.
 */
export function usePanel({
  id,
  title,
  shellOrigin,
  status,
  onSelect,
}: {
  id: string
  title: string
  shellOrigin: string | null
  status: PanelStatus
  onSelect: (target: SelectionTarget) => SelectResult
}) {
  const client = useRef<PanelClient | null>(null)
  const panelId = PanelId.parse(id)
  const handler = useRef(onSelect)
  useEffect(() => {
    handler.current = onSelect
  })

  useEffect(() => {
    if (!shellOrigin || window.parent === window) return
    const c = createPanelClient({ id: panelId, shellOrigin })
    c.send("panel.hello", { id: panelId, title, kind: "live", subscribes: ["context.select"], contractVersions: [1] })
    client.current = c
    const stop = c.onMessage((envelope) => {
      if (envelope.topic !== "context.select") return
      const result = handler.current(envelope.payload.target)
      c.send("context.ack", { selection: envelope.id as MessageId, panel: panelId, ...result })
    })
    return () => {
      stop()
      client.current = null
    }
  }, [shellOrigin, panelId, title])

  const statusJson = JSON.stringify(status)
  useEffect(() => {
    client.current?.send("panel.status", JSON.parse(statusJson) as PanelStatus)
  }, [statusJson])

  /**
   * Tell the other panels what the user selected here. `resolvedFrom` is the app's own
   * name for it when that differs from the shared id (a P&ID tag for a plant tag).
   */
  const broadcast = useCallback(
    (target: SelectionTarget, resolvedFrom?: string) => {
      client.current?.send("context.select", { target, origin: panelId, ...(resolvedFrom ? { resolvedFrom } : {}) })
    },
    [panelId]
  )
  return { broadcast }
}
