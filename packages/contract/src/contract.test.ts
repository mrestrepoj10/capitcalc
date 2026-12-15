import { describe, expect, it } from "vitest"
import {
  createBroker,
  createEnvelope,
  createPanelClient,
  GuideAnchorId,
  OrderId,
  PanelId,
  parseEnvelope,
  SHELL_ID,
  TagId,
  type MessageTarget,
  type PanelManifest,
} from "./index"

const REGISTER = PanelId.parse("register")
const DOCS = PanelId.parse("docs")
const REGISTER_ORIGIN = "http://127.0.0.1:3101"
const DOCS_ORIGIN = "http://127.0.0.2:3102"
const SHELL_ORIGIN = "http://localhost:3000"

function manifest(id: PanelId, overrides: Partial<PanelManifest> = {}): PanelManifest {
  return {
    id,
    title: id,
    kind: "live",
    subscribes: ["context.select"],
    contractVersions: [1],
    ...overrides,
  }
}

class FakeFrame implements MessageTarget {
  received: Array<{ message: unknown; targetOrigin: string }> = []
  postMessage(message: unknown, targetOrigin: string) {
    this.received.push({ message, targetOrigin })
  }
}

function setup() {
  const register = new FakeFrame()
  const docs = new FakeFrame()
  const broker = createBroker([
    { id: REGISTER, origin: REGISTER_ORIGIN, frame: () => register },
    { id: DOCS, origin: DOCS_ORIGIN, frame: () => docs },
  ])
  const fromRegister = (data: unknown) => broker.receive({ origin: REGISTER_ORIGIN, source: register, data })
  const fromDocs = (data: unknown) => broker.receive({ origin: DOCS_ORIGIN, source: docs, data })
  const state = (id: PanelId) => broker.getSnapshot().panels.find((p) => p.id === id)!.state
  const lastLog = () => broker.getSnapshot().log.at(-1)
  return { broker, register, docs, fromRegister, fromDocs, state, lastLog }
}

const select = (from: PanelId) =>
  createEnvelope(from, "context.select", {
    target: { kind: "tag", id: TagId.parse("SCS-P-2101A") },
    origin: from,
  })

describe("parseEnvelope", () => {
  it("accepts a well-formed envelope for every topic", () => {
    const envelopes = [
      createEnvelope(REGISTER, "panel.hello", manifest(REGISTER)),
      createEnvelope(REGISTER, "panel.status", {
        auth: { state: "signed-in", persona: { displayName: "Package engineer" } },
        health: "ok",
      }),
      select(REGISTER),
      createEnvelope(REGISTER, "context.ack", {
        selection: select(DOCS).id,
        panel: REGISTER,
        handled: false,
        reason: "tag has no model object",
      }),
    ]
    for (const envelope of envelopes) {
      expect(parseEnvelope(JSON.parse(JSON.stringify(envelope)))).toEqual({ ok: true, envelope })
    }
  })

  it("accepts a purchase order as a selection target", () => {
    const envelope = createEnvelope(REGISTER, "context.select", { target: { kind: "order", id: OrderId.parse("PO-4500013") }, origin: REGISTER })
    expect(parseEnvelope(JSON.parse(JSON.stringify(envelope)))).toEqual({ ok: true, envelope })
  })

  it("ignores data that is not a contract message", () => {
    for (const data of [null, "hi", { type: "webpackOk" }, { protocol: "other", v: 1 }]) {
      const result = parseEnvelope(data)
      expect(result.ok).toBe(false)
      if (!result.ok) expect(result.refusal.code).toBe("not-contract")
    }
  })

  it("refuses an unsupported contract version with the version it saw", () => {
    const result = parseEnvelope({ ...select(REGISTER), v: 2 })
    expect(result).toMatchObject({ ok: false, refusal: { code: "unsupported-version", version: 2 } })
  })

  it("refuses unknown topics, extra fields and illegal combinations", () => {
    const bad = [
      { ...select(REGISTER), topic: "context.reset" },
      { ...select(REGISTER), topic: "context.clear" },
      { ...select(REGISTER), token: "abc" },
      { ...select(REGISTER), payload: { ...select(REGISTER).payload, sessionToken: "abc" } },
      { ...select(REGISTER), from: "Not A Panel" },
      { ...select(REGISTER), payload: { target: { kind: "pump", id: "P-1" }, origin: REGISTER } },
      { ...select(REGISTER), payload: { target: { kind: "tag", id: "  " }, origin: REGISTER } },
      {
        ...createEnvelope(REGISTER, "panel.status", { auth: { state: "signed-out" }, health: "ok" }),
        payload: { auth: { state: "signed-in" }, health: "ok" },
      },
      {
        ...createEnvelope(REGISTER, "context.ack", {
          selection: select(DOCS).id,
          panel: REGISTER,
          handled: true,
        }),
        payload: { selection: select(DOCS).id, panel: REGISTER, handled: false },
      },
      createEnvelope(REGISTER, "panel.hello", manifest(DOCS)),
    ]
    for (const data of bad) {
      expect(parseEnvelope(data)).toMatchObject({ ok: false, refusal: { code: "invalid" } })
    }
  })
})

describe("broker", () => {
  it("relays to subscribed panels with their exact origin, never to the sender", () => {
    const { fromRegister, fromDocs, register, docs } = setup()
    fromRegister(createEnvelope(REGISTER, "panel.hello", manifest(REGISTER)))
    fromDocs(createEnvelope(DOCS, "panel.hello", manifest(DOCS)))

    const envelope = select(REGISTER)
    fromRegister(envelope)

    expect(docs.received).toEqual([{ message: envelope, targetOrigin: DOCS_ORIGIN }])
    expect(register.received).toEqual([])
  })

  it("relays and logs the shell's own selection to every subscribed panel", () => {
    const { broker, fromRegister, fromDocs, register, docs, lastLog } = setup()
    fromRegister(createEnvelope(REGISTER, "panel.hello", manifest(REGISTER)))
    fromDocs(createEnvelope(DOCS, "panel.hello", manifest(DOCS)))

    const envelope = broker.select({ target: { kind: "tag", id: TagId.parse("SCS-P-2101B") }, resolvedFrom: "NKS-P-69838" })

    expect(envelope).toMatchObject({ from: SHELL_ID, topic: "context.select", payload: { origin: SHELL_ID, resolvedFrom: "NKS-P-69838" } })
    expect(parseEnvelope(envelope)).toEqual({ ok: true, envelope })
    expect(register.received).toEqual([{ message: envelope, targetOrigin: REGISTER_ORIGIN }])
    expect(docs.received).toEqual([{ message: envelope, targetOrigin: DOCS_ORIGIN }])
    expect(lastLog()).toEqual({ kind: "relayed", at: expect.any(Number), envelope, to: [REGISTER, DOCS] })
  })

  it("does not relay a topic the panel did not subscribe to", () => {
    const { fromRegister, fromDocs, docs } = setup()
    fromRegister(createEnvelope(REGISTER, "panel.hello", manifest(REGISTER)))
    fromDocs(createEnvelope(DOCS, "panel.hello", manifest(DOCS)))
    fromRegister(createEnvelope(REGISTER, "panel.status", { auth: { state: "signed-out" }, health: "ok" }))
    expect(docs.received).toEqual([])
  })

  it("records each panel's latest status and logs the envelope", () => {
    const { fromRegister, state, lastLog } = setup()
    fromRegister(createEnvelope(REGISTER, "panel.hello", manifest(REGISTER)))
    const status = createEnvelope(REGISTER, "panel.status", {
      auth: { state: "signed-in", persona: { displayName: "Project reviewer" } },
      health: "ok",
    })
    fromRegister(status)
    expect(state(REGISTER)).toMatchObject({ phase: "connected", status: status.payload })
    expect(lastLog()).toMatchObject({ kind: "relayed", envelope: status })
  })

  it("refuses an origin that is not on the allowlist", () => {
    const { broker, docs, lastLog } = setup()
    broker.receive({ origin: "http://evil.test", source: docs, data: select(DOCS) })
    expect(lastLog()).toMatchObject({ kind: "refused", origin: "http://evil.test", panel: null })
  })

  it("refuses a message whose source is not the registered frame", () => {
    const { broker, state, lastLog } = setup()
    const hello = createEnvelope(REGISTER, "panel.hello", manifest(REGISTER))
    broker.receive({ origin: REGISTER_ORIGIN, source: new FakeFrame(), data: hello })
    expect(lastLog()).toMatchObject({ kind: "refused", panel: REGISTER })
    expect(state(REGISTER)).toEqual({ phase: "waiting" })
  })

  it("refuses a panel that claims to be another panel", () => {
    const { fromRegister, docs, lastLog } = setup()
    fromRegister(createEnvelope(DOCS, "panel.hello", manifest(DOCS)))
    expect(lastLog()).toMatchObject({ kind: "refused", panel: REGISTER })
    expect(docs.received).toEqual([])
  })

  it("refuses messages before an accepted hello", () => {
    const { fromRegister, state, lastLog } = setup()
    fromRegister(select(REGISTER))
    expect(lastLog()).toMatchObject({ kind: "refused", panel: REGISTER })
    expect(state(REGISTER)).toEqual({ phase: "waiting" })
  })

  it("refuses an incompatible panel with a visible reason and stops relaying to it", () => {
    const { fromRegister, fromDocs, docs, state } = setup()
    fromRegister(createEnvelope(REGISTER, "panel.hello", manifest(REGISTER)))
    fromDocs(createEnvelope(DOCS, "panel.hello", manifest(DOCS, { contractVersions: [2, 3] })))

    expect(state(DOCS)).toEqual({ phase: "refused", reason: expect.stringContaining("v2, v3") })
    fromRegister(select(REGISTER))
    expect(docs.received).toEqual([])
  })

  it("refuses a panel that speaks a newer envelope version", () => {
    const { fromDocs, state } = setup()
    fromDocs({ ...createEnvelope(DOCS, "panel.hello", manifest(DOCS)), v: 2 })
    expect(state(DOCS)).toEqual({ phase: "refused", reason: expect.stringContaining("v2") })
  })

  it("ignores window messages that are not contract messages", () => {
    const { broker } = setup()
    broker.receive({ origin: "http://localhost:3000", source: null, data: { type: "webpackOk" } })
    expect(broker.getSnapshot().log).toEqual([])
  })

  it("rejects a registry with inexact or duplicate origins", () => {
    const frame = () => null
    expect(() => createBroker([{ id: REGISTER, origin: `${REGISTER_ORIGIN}/`, frame }])).toThrow()
    expect(() =>
      createBroker([
        { id: REGISTER, origin: REGISTER_ORIGIN, frame },
        { id: DOCS, origin: REGISTER_ORIGIN, frame },
      ])
    ).toThrow()
  })
})

describe("context.clear", () => {
  const clearing = { subscribes: ["context.select", "context.clear"] } satisfies Partial<PanelManifest>

  it("carries nothing: an empty payload parses; a target, a reason or a credential in it is refused", () => {
    const envelope = createEnvelope(SHELL_ID, "context.clear", {})
    expect(parseEnvelope(JSON.parse(JSON.stringify(envelope)))).toEqual({ ok: true, envelope })
    for (const payload of [{ target: { kind: "tag", id: "SCS-P-2101A" } }, { reason: "done" }, { token: "abc" }]) {
      expect(parseEnvelope({ ...envelope, payload }).ok).toBe(false)
    }
  })

  it("reaches only the panels that subscribed, so one that does not know it yet is sent nothing", () => {
    const { broker, register, docs, fromRegister, fromDocs, lastLog } = setup()
    fromRegister(createEnvelope(REGISTER, "panel.hello", manifest(REGISTER, clearing)))
    fromDocs(createEnvelope(DOCS, "panel.hello", manifest(DOCS)))
    const envelope = broker.send("context.clear", {})
    expect(register.received).toEqual([{ message: envelope, targetOrigin: REGISTER_ORIGIN }])
    expect(docs.received).toEqual([])
    expect(lastLog()).toMatchObject({ kind: "relayed", to: [REGISTER] })
  })

  it("is acknowledged like a selection, by the message's id", () => {
    const { broker, fromRegister, lastLog } = setup()
    fromRegister(createEnvelope(REGISTER, "panel.hello", manifest(REGISTER, clearing)))
    const { id } = broker.send("context.clear", {})
    fromRegister(createEnvelope(REGISTER, "context.ack", { selection: id, panel: REGISTER, handled: true }))
    expect(lastLog()).toMatchObject({ kind: "relayed", envelope: { topic: "context.ack", payload: { selection: id, handled: true } } })
  })

  it("is the shell's alone: a panel that sends one is refused, so no panel clears another", () => {
    const { docs, fromRegister, fromDocs, lastLog } = setup()
    fromRegister(createEnvelope(REGISTER, "panel.hello", manifest(REGISTER, clearing)))
    fromDocs(createEnvelope(DOCS, "panel.hello", manifest(DOCS, clearing)))
    fromRegister(createEnvelope(REGISTER, "context.clear", {}))
    expect(lastLog()).toMatchObject({ kind: "refused", panel: REGISTER, reason: '"context.clear" is sent only by the shell' })
    expect(docs.received).toEqual([])
  })
})

describe("shell view", () => {
  it("parses the use case and stage a panel is shown, refuses any other field, and reaches only subscribers", () => {
    const view = createEnvelope(SHELL_ID, "shell.view", { useCase: "uc2", onStage: false })
    expect(parseEnvelope(JSON.parse(JSON.stringify(view)))).toEqual({ ok: true, envelope: view })
    for (const payload of [{ useCase: "uc5", onStage: true }, { useCase: "uc0" }, { useCase: "uc0", onStage: true, layout: "x" }])
      expect(parseEnvelope({ ...view, payload })).toMatchObject({ ok: false, refusal: { code: "invalid" } })

    const { broker, fromRegister, fromDocs, register, docs, lastLog } = setup()
    fromRegister(createEnvelope(REGISTER, "panel.hello", manifest(REGISTER, { subscribes: ["context.select", "shell.view"] })))
    fromDocs(createEnvelope(DOCS, "panel.hello", manifest(DOCS)))
    const sent = broker.send("shell.view", { useCase: "uc1", onStage: true })
    expect(register.received).toEqual([{ message: sent, targetOrigin: REGISTER_ORIGIN }])
    expect(docs.received).toEqual([])
    fromRegister(createEnvelope(REGISTER, "shell.view", { useCase: "uc0", onStage: true }))
    expect(lastLog()).toMatchObject({ kind: "refused", panel: REGISTER, reason: expect.stringContaining("only by the shell") })
  })
})

describe("a long session", () => {
  it("keeps a panel connected, with the time of its hello, after the hello has left the log", () => {
    const { broker, fromRegister } = setup()
    const before = Date.now()
    fromRegister(createEnvelope(REGISTER, "panel.hello", manifest(REGISTER)))
    for (let i = 0; i < 600; i++) fromRegister(createEnvelope(REGISTER, "shell.shortcut", { shortcut: "escape" }))
    const { log, panels } = broker.getSnapshot()
    expect(log.some((e) => e.kind === "relayed" && e.envelope.topic === "panel.hello")).toBe(false)
    const state = panels.find((p) => p.id === REGISTER)!.state
    expect(state).toMatchObject({ phase: "connected" })
    expect(state.phase === "connected" && state.since >= before).toBe(true)
  })
})

describe("guide anchors", () => {
  const SUBMIT = GuideAnchorId.parse("submit-for-approval")
  const withGuide = (id: PanelId) => manifest(id, { subscribes: ["context.select", "guide.locate"] })

  it("parses a locate, each kind of answer and Escape, and refuses a selector, a script or a bad box", () => {
    const locate = createEnvelope(SHELL_ID, "guide.locate", { anchor: SUBMIT })
    const stop = createEnvelope(SHELL_ID, "guide.locate", { anchor: null })
    const shown = createEnvelope(REGISTER, "guide.anchor", { request: locate.id, anchor: SUBMIT, state: "shown", rect: { x: 12, y: 340.5, w: 96, h: 24 } })
    const hidden = createEnvelope(REGISTER, "guide.anchor", { request: locate.id, anchor: SUBMIT, state: "not-shown" })
    const used = createEnvelope(REGISTER, "guide.anchor", { request: locate.id, anchor: SUBMIT, state: "activated" })
    const escape = createEnvelope(REGISTER, "shell.shortcut", { shortcut: "escape" })
    for (const envelope of [locate, stop, shown, hidden, used, escape]) expect(parseEnvelope(JSON.parse(JSON.stringify(envelope)))).toEqual({ ok: true, envelope })
    const bad = [
      { ...locate, payload: { anchor: "#submit" } },
      { ...locate, payload: { anchor: "submit", selector: "button" } },
      { ...locate, payload: {} },
      { ...shown, payload: { ...shown.payload, rect: { x: 0, y: 0, w: -1, h: 4 } } },
      { ...shown, payload: { ...shown.payload, rect: { x: 0, y: 0, w: 4 } } },
      { ...shown, payload: { ...shown.payload, rect: { x: Number.NaN, y: 0, w: 4, h: 4 } } },
      { ...hidden, payload: { ...hidden.payload, rect: { x: 0, y: 0, w: 4, h: 4 } } },
      { ...used, payload: { ...used.payload, value: "125" } },
      { ...escape, payload: { shortcut: "escape", key: "Escape" } },
    ]
    for (const data of bad) expect(parseEnvelope(data)).toMatchObject({ ok: false, refusal: { code: "invalid" } })
  })

  it("parses a perform, its two answers and engaged, and refuses a value, a place or a reason of the panel's own", () => {
    const perform = createEnvelope(SHELL_ID, "guide.perform", { anchor: SUBMIT })
    const pressed = createEnvelope(REGISTER, "guide.anchor", { request: perform.id, anchor: SUBMIT, state: "activated" })
    const declined = (["not-allowed", "not-shown", "busy"] as const).map((reason) => createEnvelope(REGISTER, "guide.anchor", { request: perform.id, anchor: SUBMIT, state: "declined", reason }))
    const engaged = createEnvelope(REGISTER, "guide.anchor", { request: perform.id, anchor: SUBMIT, state: "engaged" })
    for (const envelope of [perform, pressed, ...declined, engaged]) expect(parseEnvelope(JSON.parse(JSON.stringify(envelope)))).toEqual({ ok: true, envelope })
    const bad = [
      { ...perform, payload: { anchor: null } },
      { ...perform, payload: { anchor: SUBMIT, value: "125" } },
      { ...declined[0], payload: { ...declined[0]!.payload, reason: "the button is red" } },
      { ...declined[0], payload: { request: perform.id, anchor: SUBMIT, state: "declined" } },
      { ...engaged, payload: { ...engaged.payload, key: "a" } },
    ]
    for (const data of bad) expect(parseEnvelope(data)).toMatchObject({ ok: false, refusal: { code: "invalid" } })
  })

  it("asks only a panel that subscribed to perform, takes its answer for the shell alone, and refuses a perform from a panel", () => {
    const { broker, fromRegister, fromDocs, register, docs, lastLog } = setup()
    fromRegister(createEnvelope(REGISTER, "panel.hello", manifest(REGISTER, { subscribes: ["guide.locate", "guide.perform"] })))
    fromDocs(createEnvelope(DOCS, "panel.hello", withGuide(DOCS)))
    const perform = broker.send("guide.perform", { anchor: SUBMIT }, [REGISTER, DOCS])
    expect(register.received).toEqual([{ message: perform, targetOrigin: REGISTER_ORIGIN }])
    expect(docs.received).toEqual([])
    fromRegister(createEnvelope(REGISTER, "guide.anchor", { request: perform.id, anchor: SUBMIT, state: "declined", reason: "not-allowed" }))
    expect(lastLog()).toMatchObject({ kind: "relayed", to: [], envelope: { topic: "guide.anchor", payload: { state: "declined" } } })
    fromDocs(createEnvelope(DOCS, "guide.perform", { anchor: SUBMIT }))
    expect(lastLog()).toMatchObject({ kind: "refused", panel: DOCS, reason: expect.stringContaining("only by the shell") })
    expect(register.received).toHaveLength(1)
  })

  it("asks only a panel that subscribed, takes its answers for the shell alone, and refuses a locate from a panel", () => {
    const { broker, fromRegister, fromDocs, register, docs, lastLog } = setup()
    fromRegister(createEnvelope(REGISTER, "panel.hello", withGuide(REGISTER)))
    fromDocs(createEnvelope(DOCS, "panel.hello", manifest(DOCS)))
    const locate = broker.send("guide.locate", { anchor: SUBMIT }, [REGISTER, DOCS])
    expect(register.received).toEqual([{ message: locate, targetOrigin: REGISTER_ORIGIN }])
    expect(docs.received).toEqual([])
    fromRegister(createEnvelope(REGISTER, "guide.anchor", { request: locate.id, anchor: SUBMIT, state: "activated" }))
    expect(lastLog()).toMatchObject({ kind: "relayed", to: [], envelope: { topic: "guide.anchor", payload: { state: "activated" } } })
    expect(docs.received).toEqual([])
    fromDocs(createEnvelope(DOCS, "guide.locate", { anchor: SUBMIT }))
    expect(lastLog()).toMatchObject({ kind: "refused", panel: DOCS, reason: expect.stringContaining("only by the shell") })
    expect(register.received).toHaveLength(1)
  })
})

describe("shell commands", () => {
  const withCommands = (id: PanelId) => manifest(id, { subscribes: ["context.select", "shell.command"] })

  it("parses a command, its result and a shortcut, and refuses a credential smuggled into them", () => {
    const command = createEnvelope(SHELL_ID, "shell.command", { command: "sign-out" })
    const signIn = createEnvelope(SHELL_ID, "shell.command", { command: "sign-in", persona: "approver" })
    const result = createEnvelope(REGISTER, "command.result", { request: command.id, panel: REGISTER, ok: true, changed: true, detail: "signed out" })
    const shortcut = createEnvelope(REGISTER, "shell.shortcut", { shortcut: "presenter-tray" })
    const useCase = createEnvelope(REGISTER, "shell.shortcut", { shortcut: "use-case-3" })
    const bar = createEnvelope(REGISTER, "shell.shortcut", { shortcut: "command-bar" })
    const report = createEnvelope(SHELL_ID, "shell.command", { command: "report-status" })
    for (const envelope of [command, signIn, result, shortcut, useCase, bar, report]) expect(parseEnvelope(JSON.parse(JSON.stringify(envelope)))).toEqual({ ok: true, envelope })
    const bad = [
      { ...command, payload: { command: "sign-in" } },
      { ...command, payload: { command: "sign-in", persona: "admin" } },
      { ...command, payload: { command: "sign-in", persona: "approver", code: "abc" } },
      { ...command, payload: { command: "sign-in", persona: "approver", token: "abc" } },
      { ...command, payload: { command: "sign-out", token: "abc" } },
      { ...command, payload: { command: "report-status", status: "signed-in" } },
      { ...result, payload: { ...result.payload, panel: DOCS } },
      { ...shortcut, payload: { shortcut: "presenter-tray", keys: "ctrl+shift+." } },
      { ...useCase, payload: { shortcut: "use-case-6" } },
      { ...useCase, payload: { shortcut: "use-case-1", key: "1" } },
    ]
    for (const data of bad) expect(parseEnvelope(data)).toMatchObject({ ok: false, refusal: { code: "invalid" } })
  })

  it("sends a command only to panels that subscribed, or only to the ones named", () => {
    const { broker, fromRegister, fromDocs, register, docs, lastLog } = setup()
    fromRegister(createEnvelope(REGISTER, "panel.hello", withCommands(REGISTER)))
    fromDocs(createEnvelope(DOCS, "panel.hello", manifest(DOCS)))

    const all = broker.send("shell.command", { command: "reset" })
    expect(all).toMatchObject({ from: SHELL_ID, topic: "shell.command", payload: { command: "reset" } })
    expect(register.received).toEqual([{ message: all, targetOrigin: REGISTER_ORIGIN }])
    expect(docs.received).toEqual([])
    expect(lastLog()).toEqual({ kind: "relayed", at: expect.any(Number), envelope: all, to: [REGISTER] })

    fromDocs(createEnvelope(DOCS, "panel.hello", withCommands(DOCS)))
    const one = broker.send("shell.command", { command: "sign-out" }, [DOCS])
    expect(docs.received).toEqual([{ message: one, targetOrigin: DOCS_ORIGIN }])
    expect(register.received).toHaveLength(1)
  })

  it("redelivers a selection to one panel without sending it to the rest", () => {
    const { broker, fromRegister, fromDocs, register, docs } = setup()
    fromRegister(createEnvelope(REGISTER, "panel.hello", manifest(REGISTER)))
    fromDocs(createEnvelope(DOCS, "panel.hello", manifest(DOCS)))
    const again = broker.send("context.select", { target: { kind: "tag", id: TagId.parse("SCS-P-2101A") }, origin: SHELL_ID }, [DOCS])
    expect(docs.received).toEqual([{ message: again, targetOrigin: DOCS_ORIGIN }])
    expect(register.received).toEqual([])
  })

  it("refuses a command sent by a panel, so no panel can sign another out", () => {
    const { fromRegister, fromDocs, docs, lastLog } = setup()
    fromRegister(createEnvelope(REGISTER, "panel.hello", withCommands(REGISTER)))
    fromDocs(createEnvelope(DOCS, "panel.hello", withCommands(DOCS)))
    fromRegister(createEnvelope(REGISTER, "shell.command", { command: "sign-out" }))
    expect(lastLog()).toMatchObject({ kind: "refused", panel: REGISTER, reason: expect.stringContaining("only by the shell") })
    expect(docs.received).toEqual([])
  })

  it("logs results and shortcuts for the shell and relays them to no panel", () => {
    const { broker, fromRegister, fromDocs, docs, lastLog } = setup()
    fromRegister(createEnvelope(REGISTER, "panel.hello", withCommands(REGISTER)))
    fromDocs(createEnvelope(DOCS, "panel.hello", manifest(DOCS, { subscribes: ["command.result", "shell.shortcut"] })))
    const command = broker.send("shell.command", { command: "reset" })
    const result = createEnvelope(REGISTER, "command.result", { request: command.id, panel: REGISTER, ok: true, changed: false, detail: "already at seed" })
    fromRegister(result)
    expect(lastLog()).toEqual({ kind: "relayed", at: expect.any(Number), envelope: result, to: [] })
    fromRegister(createEnvelope(REGISTER, "shell.shortcut", { shortcut: "presenter-tray" }))
    expect(lastLog()).toMatchObject({ kind: "relayed", to: [] })
    expect(docs.received).toEqual([])
  })
})

describe("panel client", () => {
  function fakeHost() {
    const handlers = new Set<(event: MessageEvent) => void>()
    return {
      addEventListener: (_: string, h: (event: MessageEvent) => void) => handlers.add(h),
      removeEventListener: (_: string, h: (event: MessageEvent) => void) => handlers.delete(h),
      dispatch: (event: Partial<MessageEvent>) => handlers.forEach((h) => h(event as MessageEvent)),
    }
  }

  it("posts envelopes to the shell with the exact shell origin", () => {
    const shell = new FakeFrame()
    const client = createPanelClient({ id: REGISTER, shellOrigin: SHELL_ORIGIN, shell, host: fakeHost() as never })
    const id = client.send("panel.hello", manifest(REGISTER))
    expect(shell.received).toHaveLength(1)
    expect(shell.received[0]!.targetOrigin).toBe(SHELL_ORIGIN)
    expect(parseEnvelope(shell.received[0]!.message)).toMatchObject({ ok: true, envelope: { id, from: REGISTER } })
  })

  it("delivers only parsed envelopes from the shell window and origin", () => {
    const shell = new FakeFrame()
    const host = fakeHost()
    const client = createPanelClient({ id: REGISTER, shellOrigin: SHELL_ORIGIN, shell, host: host as never })
    const seen: unknown[] = []
    client.onMessage((envelope) => seen.push(envelope))

    const envelope = select(DOCS)
    host.dispatch({ origin: "http://evil.test", source: shell as never, data: envelope })
    host.dispatch({ origin: SHELL_ORIGIN, source: new FakeFrame() as never, data: envelope })
    host.dispatch({ origin: SHELL_ORIGIN, source: shell as never, data: { ...envelope, v: 9 } })
    host.dispatch({ origin: SHELL_ORIGIN, source: shell as never, data: envelope })

    expect(seen).toEqual([envelope])
  })
})
