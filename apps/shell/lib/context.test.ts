import { createBroker, createEnvelope, DocumentId, PanelId, TagId, type MessageId, type Topic } from "@capitcalc/contract"
import { describe, expect, it } from "vitest"

import { chipFor, contextView } from "./context"
import { USE_CASES } from "./layout"
import { linkTarget } from "@/app/context-link"
import { advance, discard, NO_PILLS, type Pill } from "./pills"

const PUMP = { kind: "tag", id: TagId.parse("SCS-P-2101A") } as const
const OTHER = { kind: "tag", id: TagId.parse("SCS-P-2101B") } as const
const [REGISTER, DOCS] = [PanelId.parse("register"), PanelId.parse("docs")]

/** A broker with two connected panels; `docs` is an app deployed before it knew context.clear. */
function workspace() {
  const frames = { register: { postMessage() {} }, docs: { postMessage() {} } }
  const origin = (id: string) => `https://${id}.example`
  const broker = createBroker([REGISTER, DOCS].map((id) => ({ id, origin: origin(id), frame: () => frames[id as unknown as keyof typeof frames] })))
  const from = (id: PanelId, data: unknown) => broker.receive({ origin: origin(id), source: frames[id as unknown as keyof typeof frames], data })
  const hello = (id: PanelId, subscribes: Topic[]) => from(id, createEnvelope(id, "panel.hello", { id, title: id, kind: "live", subscribes, contractVersions: [1] }))
  hello(REGISTER, ["context.select", "context.clear"])
  hello(DOCS, ["context.select"])
  const ack = (id: PanelId, selection: MessageId) => from(id, createEnvelope(id, "context.ack", { selection, panel: id, handled: true }))
  return { broker, ack, view: (redelivered?: ReadonlySet<string>) => contextView(broker.getSnapshot().log, redelivered) }
}

describe("a cleared context, read from the log", () => {
  it("holds none, knows it was cleared, and records each panel's ack of the clear", () => {
    const { broker, ack, view } = workspace()
    expect(view()).toMatchObject({ sync: null, cleared: null })
    broker.select({ target: PUMP })
    const { id } = broker.send("context.clear", {})
    expect(view()).toMatchObject({ sync: null, cleared: { id, to: [REGISTER] } })
    expect(chipFor("register", view(), undefined)).toEqual({ state: "idle", cleared: { ms: null } })
    ack(REGISTER, id)
    expect(chipFor("register", view(), undefined)).toEqual({ state: "idle", cleared: { ms: expect.any(Number) } })
    // Never sent the clear, so it has none to acknowledge.
    expect(chipFor("docs", view(), undefined)).toEqual({ state: "idle" })
  })

  it("is unmoved by a late ack of the selection it cleared, one sent again to a panel that rejoined included", () => {
    const { broker, ack, view } = workspace()
    const selected = broker.select({ target: PUMP })
    const again = broker.send("context.select", { target: PUMP, origin: PanelId.parse("shell") }, [DOCS])
    const { id } = broker.send("context.clear", {})
    ack(REGISTER, selected.id as MessageId)
    ack(DOCS, again.id)
    expect(view(new Set([again.id]))).toMatchObject({ sync: null, cleared: { id } })
    expect(view(new Set([again.id])).acks.size).toBe(0)
  })

  it("ends with the next selection", () => {
    const { broker, view } = workspace()
    broker.select({ target: PUMP })
    broker.send("context.clear", {})
    broker.select({ target: OTHER })
    expect(view()).toMatchObject({ sync: { target: OTHER }, cleared: null })
  })
})

describe("the pills after a clear", () => {
  const pill = (key: number, target: Pill["target"]): Pill => ({ key, target, text: target!.id })
  const [a, b, c] = [pill(0, PUMP), pill(1, OTHER), pill(2, { kind: "document", id: DocumentId.parse("JIC-NKS-VM-2101") })]
  const held = [a, b, c].reduce(advance, NO_PILLS)

  it("puts the discarded pill first under Recent, and picking it there holds it again", () => {
    expect(held).toEqual({ current: c, recent: [b, a] })
    const cleared = discard(held)
    expect(cleared).toEqual({ current: null, recent: [c, b] })
    expect(advance(cleared, pill(9, c.target))).toEqual({ current: c, recent: [b] })
    expect(discard(cleared)).toBe(cleared)
  })

  it("links the use case alone: a recent tag does not stand in for the cleared one", () => {
    for (const uc of USE_CASES) expect(linkTarget(uc, discard(held))).toBeNull()
  })
})
