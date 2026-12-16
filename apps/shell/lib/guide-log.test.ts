import { createEnvelope, MessageId, PanelId, type Envelope, type LogEntry, type PayloadOf, type Topic } from "@capitcalc/contract"
import { describe, expect, it } from "vitest"

import { GUIDE, PUMP_A, runnable, type Step } from "./guide"
import { seenSince } from "./guide-log"

const PUMP_B = "SCS-P-2101B"
const MATERIAL = "SCS-PM-2101R"
const SHELL = PanelId.parse("shell")
const TWIN = PanelId.parse("twin")
const TRACKING = PanelId.parse("tracking")
const REGISTER = PanelId.parse("register")
const FALKOR = PanelId.parse("falkor")

/** A log the broker would keep, one message a millisecond from 1000. */
function session() {
  const log: LogEntry[] = []
  const add = <T extends Topic>(from: PanelId, topic: T, payload: PayloadOf<T>, to: PanelId[] = []) => {
    const envelope = createEnvelope(from, topic, payload) as Envelope
    log.push({ kind: "relayed", at: 1000 + log.length, envelope, to })
    return envelope.id as MessageId
  }
  const select = (from: PanelId, id: string, to: PanelId[] = []) => add(from, "context.select", { target: { kind: "tag", id } as never, origin: from }, to)
  return { log, add, select }
}
const SELECT_PUMP = runnable(GUIDE[0]!)[0]!
const motor = { kind: "tag", id: MATERIAL } as never
/** An app's own control the guide may press, and a selection two panels are spotlit for: kinds of step UC0 has none of. */
const LATE: Step = { ...SELECT_PUMP, at: { target: motor }, panels: ["twin", "tracking"], target: { panel: "twin", anchor: "late-material" }, auto: { kind: "perform", says: "show late material" }, done: { kind: "activated" } }
const PICK_MOTOR: Step = { ...SELECT_PUMP, panels: ["tracking", "register"], auto: { kind: "select", at: { target: motor }, says: "selects it" }, done: { kind: "select", target: motor } }
const LOOK = runnable(GUIDE[0]!)[1]!
const read = (log: LogEntry[], step: typeof LATE, q: { act?: string; locate?: MessageId; since?: number; setUp?: string[] } = {}) =>
  seenSince(log, { since: q.since ?? 1000, step, act: q.act ?? null, locate: q.locate ?? null, setUp: (id) => !!q.setUp?.includes(id) })

describe("what the guide reads from the log", () => {
  it("takes a performed control as done only once its app says so", () => {
    const { log, add } = session()
    const act = add(SHELL, "guide.perform", { anchor: "late-material" as never }, [TWIN])
    expect(read(log, LATE, { act })).toMatchObject({ performed: false, acked: false, declined: false })
    add(TWIN, "guide.anchor", { request: act, anchor: "late-material" as never, state: "declined", reason: "not-allowed" })
    expect(read(log, LATE, { act })).toMatchObject({ performed: false, acked: false, declined: true })
    add(TWIN, "guide.anchor", { request: act, anchor: "late-material" as never, state: "activated" })
    expect(read(log, LATE, { act })).toMatchObject({ activated: false, performed: true })
  })

  it("tells the person's click on the control from the app's own press", () => {
    const { log, add } = session()
    const locate = add(SHELL, "guide.locate", { anchor: "late-material" as never }, [TWIN])
    add(TWIN, "guide.anchor", { request: locate, anchor: "late-material" as never, state: "activated" })
    expect(read(log, LATE, { locate })).toMatchObject({ activated: true, performed: false })
  })

  it("waits for the spotlit panels' acks of the guide's selection, and only theirs", () => {
    const { log, add, select } = session()
    const act = select(SHELL, MATERIAL, [TWIN, TRACKING, REGISTER])
    expect(read(log, PICK_MOTOR, { act })).toMatchObject({ selected: true, acked: false, stray: null })
    add(TRACKING, "context.ack", { selection: act, panel: TRACKING, handled: true })
    expect(read(log, PICK_MOTOR, { act }).acked).toBe(false)
    add(REGISTER, "context.ack", { selection: act, panel: REGISTER, handled: false, reason: "not signed in" })
    expect(read(log, PICK_MOTOR, { act }).acked).toBe(true)
  })

  it("names a selection the step is not about, until the context is back", () => {
    const { log, select } = session()
    const setUp = [select(SHELL, PUMP_A)]
    expect(read(log, LOOK, { setUp }).stray).toBeNull()
    select(FALKOR, PUMP_B)
    expect(read(log, LOOK, { setUp }).stray?.target.id).toBe(PUMP_B)
    // The same context sent again to a panel that joined is no one's selection.
    const same = select(SHELL, PUMP_B, [TWIN])
    expect(read(log, LOOK, { setUp }).stray?.id).not.toBe(same)
    setUp.push(select(SHELL, PUMP_A))
    expect(read(log, LOOK, { setUp }).stray).toBeNull()
  })

  it("never takes the guide's setting of the context, or anything before the step, for the step's event", () => {
    const { log, select } = session()
    select(FALKOR, PUMP_A)
    expect(read(log, SELECT_PUMP, { since: 1001 }).selected).toBe(false)
    const own = select(SHELL, PUMP_A)
    expect(read(log, SELECT_PUMP, { since: 1001, setUp: [own] }).selected).toBe(false)
    select(FALKOR, PUMP_A)
    expect(read(log, SELECT_PUMP, { since: 1001, setUp: [own] }).selected).toBe(true)
  })

  it("hears a person at work from the panel it asks, and from a shell key pressed in any", () => {
    const { log, add } = session()
    const locate = add(SHELL, "guide.locate", { anchor: "late-material" as never }, [TWIN])
    const engaged = add(TWIN, "guide.anchor", { request: locate, anchor: "late-material" as never, state: "engaged" })
    expect(read(log, LATE, { locate }).inPanel).toBe(engaged)
    expect(read(log, LATE).inPanel).toBeNull()
    const key = add(REGISTER, "shell.shortcut", { shortcut: "command-bar" })
    expect(read(log, LATE, { locate }).inPanel).toBe(key)
  })
})
