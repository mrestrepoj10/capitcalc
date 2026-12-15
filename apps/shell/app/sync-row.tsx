"use client"

import { Tip } from "@/app/tip"
import type { PanelEntry } from "@/app/workspace"
import type { Chip } from "@/lib/context"

/** What one dot says when hovered: the panel and how its acknowledgement went. */
function tipFor(title: string, chip: Chip): string {
  switch (chip.state) {
    case "idle":
      if (!chip.cleared) return `${title}: no shared context yet`
      return chip.cleared.ms === null ? `${title}: waiting for it to let go of the context` : `${title}: let go of the context in ${chip.cleared.ms} ms`
    case "origin":
      return `${title} made the selection`
    case "waiting":
      return `${title}: waiting for its acknowledgement`
    case "acked":
      return `${title}: acknowledged in ${chip.ms} ms`
    case "not-shown":
      return `${title}: acknowledged in ${chip.ms} ms, not shown: ${chip.reason}`
    case "held":
      return `${title} is not signed in or not answering: the workspace holds the context for it`
  }
}

/** What a dot says to a screen reader and a test: the context and the ack, as the header chip did. */
function said(chip: Chip): string {
  if (chip.state === "idle") return chip.cleared ? `no context, ${chip.cleared.ms === null ? "…" : `cleared in ${chip.cleared.ms} ms`}` : "no context"
  const lat = chip.state === "origin" ? "from here" : chip.state === "acked" || chip.state === "not-shown" ? `${chip.ms} ms` : chip.state === "held" ? "held" : "…"
  return `${chip.id} ${lat}`
}

/**
 * One dot per panel on the stage, in the stage's order, beside the context pill. On a broadcast
 * every dot but the origin's goes hollow; each fills yellow when that panel's own context.ack
 * reaches the shell, so the order they fill in is the real ack order. Nothing moves: only the
 * fill's opacity and colour change, in 120 ms. The ms are in each dot's tip, the scorecard and the log.
 */
export function SyncRow({ panels, chips }: { panels: PanelEntry[]; chips: ReadonlyMap<string, Chip> }) {
  if (!panels.length) return null
  return (
    <span className="sync-row" role="group" aria-label="Acknowledgements of the shared context" data-testid="sync-row">
      {panels.map((panel) => {
        const chip = chips.get(panel.id) ?? { state: "idle" }
        return (
          <Tip key={panel.id} label={tipFor(panel.title, chip)}>
            <button
              type="button"
              className="sdot"
              data-testid={`sync-dot-${panel.id}`}
              data-state={chip.state}
              data-ms={chip.state === "acked" || chip.state === "not-shown" ? chip.ms : undefined}
            >
              <i />
              <span className="short">{panel.short}</span>
              <span className="sr-only"> {said(chip)}</span>
            </button>
          </Tip>
        )
      })}
    </span>
  )
}
