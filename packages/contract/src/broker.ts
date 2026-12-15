import {
  CONTRACT_VERSION,
  createEnvelope,
  PanelId,
  parseEnvelope,
  type Envelope,
  type PanelManifest,
  type PanelStatus,
  type PayloadOf,
  type Selection,
  type Topic,
} from "./envelope"

/** The slice of a Window the broker needs. A frame's contentWindow satisfies it. */
export interface MessageTarget {
  postMessage(message: unknown, targetOrigin: string): void
}

export interface PanelRegistration {
  id: PanelId
  /** Exact origin the panel is served from, e.g. "https://capitcalc-register.vercel.app". */
  origin: string
  /** The panel's frame window, or null while the frame is not mounted. */
  frame: () => MessageTarget | null
}

export type PanelState =
  | { phase: "waiting" }
  /** `since` is when its last hello was accepted. Kept here because the log forgets: it holds the last 500 messages. */
  | { phase: "connected"; since: number; manifest: PanelManifest; status: PanelStatus | null }
  | { phase: "refused"; reason: string }

export type LogEntry =
  | { kind: "relayed"; at: number; envelope: Envelope; to: PanelId[] }
  | { kind: "refused"; at: number; origin: string; panel: PanelId | null; reason: string }

export interface BrokerSnapshot {
  panels: ReadonlyArray<{ id: PanelId; origin: string; state: PanelState }>
  log: ReadonlyArray<LogEntry>
}

export interface InboundMessage {
  origin: string
  source: unknown
  data: unknown
}

/** The id the shell sends under when it selects for every panel (the tag command bar). */
export const SHELL_ID = PanelId.parse("shell")

/** Topics only the shell sends. A panel that sends one is refused. */
export const SHELL_TOPICS = ["context.clear", "shell.command", "shell.view", "guide.locate", "guide.perform"] as const satisfies readonly Topic[]
export type ShellTopic = (typeof SHELL_TOPICS)[number] | "context.select"
/** Topics a panel addresses to the shell alone: logged, never relayed to another panel. */
const TO_SHELL: readonly Topic[] = ["command.result", "shell.shortcut", "guide.anchor"]

export interface Broker {
  /** Handle one inbound message. `listen` calls this for every window message event. */
  receive(message: InboundMessage): void
  /** The shell's own selection: relayed to every subscribed panel and logged like any other. */
  select(selection: Omit<Selection, "origin">): Envelope
  /**
   * Send from the shell under its own id, to every subscribed panel or only to `to`. Logged
   * like any other message. A panel that has not subscribed to the topic is never sent it.
   */
  send<T extends ShellTopic>(topic: T, payload: PayloadOf<T>, to?: readonly PanelId[]): Extract<Envelope, { topic: T }>
  listen(host: Pick<Window, "addEventListener" | "removeEventListener">): () => void
  subscribe(onChange: () => void): () => void
  getSnapshot(): BrokerSnapshot
}

const LOG_LIMIT = 500

export function createBroker(registrations: PanelRegistration[]): Broker {
  const byOrigin = new Map<string, PanelRegistration>()
  for (const registration of registrations) {
    const origin = new URL(registration.origin).origin
    if (origin !== registration.origin) {
      throw new Error(`panel ${registration.id}: origin must be exact, got ${registration.origin}`)
    }
    if (byOrigin.has(origin)) throw new Error(`two panels registered on ${origin}`)
    if (registration.id === SHELL_ID) throw new Error(`"${SHELL_ID}" is the shell's own id`)
    byOrigin.set(origin, registration)
  }

  const states = new Map<PanelId, PanelState>(registrations.map((r) => [r.id, { phase: "waiting" }]))
  let log: LogEntry[] = []
  let snapshot = buildSnapshot()
  const listeners = new Set<() => void>()

  function buildSnapshot(): BrokerSnapshot {
    return {
      panels: registrations.map((r) => ({ id: r.id, origin: r.origin, state: states.get(r.id)! })),
      log,
    }
  }

  function commit(entry: LogEntry) {
    log = [...log, entry].slice(-LOG_LIMIT)
    snapshot = buildSnapshot()
    for (const listener of listeners) listener()
  }

  function refuse(origin: string, panel: PanelId | null, reason: string) {
    commit({ kind: "refused", at: Date.now(), origin, panel, reason })
  }

  function receive({ origin, source, data }: InboundMessage) {
    const parsed = parseEnvelope(data)
    if (!parsed.ok && parsed.refusal.code === "not-contract") return

    const registration = byOrigin.get(origin)
    if (!registration) return refuse(origin, null, `origin ${origin} is not on the panel allowlist`)
    const { id } = registration
    if (source === null || source !== registration.frame()) {
      return refuse(origin, id, "message did not come from the registered panel frame")
    }

    if (!parsed.ok) {
      if (parsed.refusal.code === "unsupported-version") {
        states.set(id, { phase: "refused", reason: parsed.refusal.reason })
      }
      return refuse(origin, id, parsed.refusal.reason)
    }

    const envelope = parsed.envelope
    if (envelope.from !== id) {
      return refuse(origin, id, `sender claims "${envelope.from}" but ${origin} belongs to "${id}"`)
    }
    if ((SHELL_TOPICS as readonly Topic[]).includes(envelope.topic)) {
      return refuse(origin, id, `"${envelope.topic}" is sent only by the shell`)
    }

    if (envelope.topic === "panel.hello") {
      const versions = envelope.payload.contractVersions
      if (!versions.includes(CONTRACT_VERSION)) {
        const reason = `panel supports contract v${versions.join(", v")}; shell speaks v${CONTRACT_VERSION}`
        states.set(id, { phase: "refused", reason })
        return refuse(origin, id, reason)
      }
      states.set(id, { phase: "connected", since: Date.now(), manifest: envelope.payload, status: null })
    } else {
      const state = states.get(id)!
      if (state.phase !== "connected") {
        return refuse(origin, id, `"${envelope.topic}" before an accepted panel.hello`)
      }
      if (envelope.topic === "panel.status") {
        states.set(id, { ...state, status: envelope.payload })
      }
    }

    commit({ kind: "relayed", at: Date.now(), envelope, to: TO_SHELL.includes(envelope.topic) ? [] : relay(envelope) })
  }

  function relay(envelope: Envelope, only?: readonly PanelId[]): PanelId[] {
    const delivered: PanelId[] = []
    for (const registration of registrations) {
      if (registration.id === envelope.from) continue
      if (only && !only.includes(registration.id)) continue
      const state = states.get(registration.id)!
      if (state.phase !== "connected" || !state.manifest.subscribes.includes(envelope.topic)) continue
      const frame = registration.frame()
      if (!frame) continue
      frame.postMessage(envelope, registration.origin)
      delivered.push(registration.id)
    }
    return delivered
  }

  return {
    receive,
    select(selection) {
      const envelope = createEnvelope(SHELL_ID, "context.select", { ...selection, origin: SHELL_ID })
      commit({ kind: "relayed", at: Date.now(), envelope, to: relay(envelope) })
      return envelope
    },
    send(topic, payload, to) {
      const envelope = createEnvelope(SHELL_ID, topic, payload)
      commit({ kind: "relayed", at: Date.now(), envelope, to: relay(envelope, to) })
      return envelope
    },
    listen(host) {
      const onMessage = (event: MessageEvent) =>
        receive({ origin: event.origin, source: event.source, data: event.data })
      host.addEventListener("message", onMessage)
      return () => host.removeEventListener("message", onMessage)
    },
    subscribe(onChange) {
      listeners.add(onChange)
      return () => listeners.delete(onChange)
    },
    getSnapshot: () => snapshot,
  }
}
