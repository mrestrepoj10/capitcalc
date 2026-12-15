// What the guide reads from the message log: where a panel says a control is, and what happened
// since the step began. The log is the one source, so the guide sees what the drawer shows.
import type { LogEntry, MessageId, SelectionTarget } from "@capitcalc/contract"

import { sameTarget, type Step } from "@/lib/guide"

/** A request the guide sent one panel: where its control is. */
export interface Locate {
  panel: string
  anchor: string
  request: MessageId
  at: number
}

/** The request the guide sent, read back: the shell's last guide.locate of this control. */
export function latestLocate(log: ReadonlyArray<LogEntry>, panel: string, anchor: string): Locate | null {
  for (let i = log.length - 1; i >= 0; i--) {
    const e = log[i]!
    if (e.kind === "relayed" && e.envelope.topic === "guide.locate" && e.envelope.payload.anchor === anchor && e.to.some((to) => to === panel))
      return { panel, anchor, request: e.envelope.id, at: e.at }
  }
  return null
}

/** The panel's latest answer to a locate: where the control is, or that it is not shown. */
export function latestAnswer(log: ReadonlyArray<LogEntry>, request: MessageId) {
  for (let i = log.length - 1; i >= 0; i--) {
    const e = log[i]!
    if (e.kind !== "relayed" || e.envelope.topic !== "guide.anchor" || e.envelope.payload.request !== request) continue
    const { payload } = e.envelope
    if (payload.state === "shown" || payload.state === "not-shown") return payload
  }
  return null
}

/** A selection someone made that the step did not ask for. */
export interface Stray {
  id: MessageId
  target: SelectionTarget
}

/** What happened since the step began. */
export interface Seen {
  /** The step's selection was made, by the person or by the guide for them. */
  selected: boolean
  /** The person used the step's control. */
  activated: boolean
  /** Its app used it, as the guide asked. */
  performed: boolean
  /** The app did not press the control the guide asked it to. */
  declined: boolean
  /** Every spotlit panel the guide's selection went to has answered it. */
  acked: boolean
  /** The current selection, when someone made one the step did not ask for. */
  stray: Stray | null
  /** The last word from a panel that a person is at work in it: its own report, or a shell key pressed in it. */
  inPanel: MessageId | null
}

export function seenSince(
  log: ReadonlyArray<LogEntry>,
  /** `act` is the message the guide did the step with; `setUp` the selections that only put a step's context in place. */
  q: { since: number; step: Step; locate: MessageId | null; act: string | null; setUp: (id: string) => boolean }
): Seen {
  const { done, at } = q.step
  const seen: Seen = { selected: false, activated: false, performed: false, declined: false, acked: false, stray: null, inPanel: null }
  let asked: Set<string> | null = null
  const answered = new Set<string>()
  let held: SelectionTarget | null = null
  for (const e of log) {
    if (e.kind !== "relayed") continue
    const env = e.envelope
    if (env.topic === "context.select") {
      const { target, attribute } = env.payload
      // The held context sent again to a panel that joined is no new selection.
      const changed = !sameTarget(held, target)
      held = target
      if (e.at < q.since) continue
      if (env.id === q.act) asked = new Set(e.to.filter((to) => q.step.panels.includes(to)))
      if (q.setUp(env.id)) seen.stray = null
      else if (done.kind === "select" && sameTarget(target, done.target) && (!done.attribute || attribute === done.attribute)) {
        seen.selected = true
        seen.stray = null
      } else if (sameTarget(target, at?.target)) seen.stray = null
      else if (changed) seen.stray = { id: env.id, target }
      continue
    }
    if (e.at < q.since) continue
    if (env.topic === "context.ack" && env.payload.selection === q.act) answered.add(env.payload.panel)
    if (env.topic === "shell.shortcut" && env.payload.shortcut !== "escape") seen.inPanel = env.id
    if (env.topic !== "guide.anchor" || (env.payload.request !== q.locate && env.payload.request !== q.act)) continue
    if (env.payload.state === "activated") seen[env.payload.request === q.act ? "performed" : "activated"] = true
    if (env.payload.state === "declined") seen.declined = true
    if (env.payload.state === "engaged") seen.inPanel = env.id
  }
  // Only a selection is answered by acks: a performed control has its own answer.
  seen.acked = !!asked && [...asked].every((p) => answered.has(p))
  return seen
}
