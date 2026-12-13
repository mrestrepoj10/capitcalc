"use client"

import { useEffect, useMemo, useRef, useSyncExternalStore } from "react"
import {
  createBroker,
  PanelId,
  type BrokerSnapshot,
  type LogEntry,
  type PanelState,
} from "@capitcalc/contract"

export interface PanelEntry {
  id: string
  title: string
  origin: string
}

const EMPTY: BrokerSnapshot = { panels: [], log: [] }

export function Workspace({ panels }: { panels: PanelEntry[] }) {
  const frames = useRef(new Map<string, HTMLIFrameElement>())
  const broker = useMemo(
    () =>
      createBroker(
        panels.map((panel) => ({
          id: PanelId.parse(panel.id),
          origin: panel.origin,
          frame: () => frames.current.get(panel.id)?.contentWindow ?? null,
        }))
      ),
    [panels]
  )
  // Frames load only after the broker listens, so no panel.hello is lost.
  useEffect(() => {
    const stop = broker.listen(window)
    for (const panel of panels) {
      const frame = frames.current.get(panel.id)
      if (frame && !frame.getAttribute("src")) frame.src = panel.origin + "/"
    }
    return stop
  }, [broker, panels])

  const snapshot = useSyncExternalStore(
    broker.subscribe,
    broker.getSnapshot,
    () => EMPTY
  )

  if (panels.length === 0) {
    return (
      <p className="p-4 text-sm">No panels registered. Set REGISTER_ORIGIN.</p>
    )
  }

  return (
    <div className="flex min-h-svh flex-col gap-4 p-4 text-sm">
      <h1 className="font-medium">capitcalc</h1>
      <div className="grid gap-4 xl:grid-cols-2">
        {panels.map((panel) => {
          const state = snapshot.panels.find((p) => p.id === panel.id)
            ?.state ?? { phase: "waiting" }
          return (
            <section
              key={panel.id}
              className="flex flex-col overflow-hidden rounded-lg border"
            >
              <header className="flex items-center justify-between gap-2 border-b px-3 py-2">
                <span className="font-medium">{panel.title}</span>
                <span
                  data-testid={`panel-status-${panel.id}`}
                  className="text-muted-foreground"
                >
                  {describe(state)}
                </span>
              </header>
              <iframe
                ref={(node) => {
                  if (node) frames.current.set(panel.id, node)
                  else frames.current.delete(panel.id)
                }}
                title={panel.title}
                className="h-[720px] w-full"
              />
            </section>
          )
        })}
      </div>
      <MessageLog log={snapshot.log} />
    </div>
  )
}

function describe(state: PanelState): string {
  switch (state.phase) {
    case "waiting":
      return "Connecting"
    case "refused":
      return `Refused: ${state.reason}`
    case "connected": {
      const status = state.status
      if (!status) return "Connected"
      const auth =
        status.auth.state === "signed-in"
          ? `Signed in as ${status.auth.persona.displayName}`
          : status.auth.state === "no-access"
            ? "No access"
            : "Signed out"
      return `${auth} · ${status.health}`
    }
  }
}

function MessageLog({ log }: { log: ReadonlyArray<LogEntry> }) {
  return (
    <section className="rounded-lg border">
      <h2 className="border-b px-3 py-2 font-medium">Messages</h2>
      <ol
        data-testid="message-log"
        className="max-h-80 overflow-auto font-mono text-xs"
      >
        {log.map((entry, index) => (
          <li
            key={index}
            className="border-b px-3 py-1.5 last:border-b-0"
            data-kind={entry.kind}
          >
            {entry.kind === "relayed" ? (
              <>
                <span className="text-muted-foreground">{time(entry.at)} </span>
                <span data-field="topic">{entry.envelope.topic}</span> from{" "}
                <span data-field="from">{entry.envelope.from}</span>
                {entry.to.length > 0 && <> to {entry.to.join(", ")}</>}{" "}
                <span data-field="envelope" className="text-muted-foreground">
                  {JSON.stringify(entry.envelope.payload)}
                </span>
              </>
            ) : (
              <>
                <span className="text-muted-foreground">{time(entry.at)} </span>
                refused from {entry.origin}: {entry.reason}
              </>
            )}
          </li>
        ))}
      </ol>
    </section>
  )
}

function time(at: number) {
  return new Date(at).toISOString().slice(11, 23)
}
