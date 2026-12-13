import {
  createEnvelope,
  parseEnvelope,
  type Envelope,
  type MessageId,
  type PanelId,
  type PayloadOf,
  type Topic,
} from "./envelope"
import type { MessageTarget } from "./broker"

export interface PanelClientOptions {
  id: PanelId
  /** Exact origin of the shell. Messages go nowhere else and are accepted from nowhere else. */
  shellOrigin: string
  /** The shell's window. Defaults to window.parent. */
  shell?: MessageTarget
  /** The panel's own window. Defaults to window. */
  host?: Pick<Window, "addEventListener" | "removeEventListener">
}

export interface PanelClient {
  send<T extends Topic>(topic: T, payload: PayloadOf<T>): MessageId
  onMessage(handler: (envelope: Envelope) => void): () => void
}

export function createPanelClient(options: PanelClientOptions): PanelClient {
  const shellOrigin = new URL(options.shellOrigin).origin
  const shell = options.shell ?? window.parent
  const host = options.host ?? window

  return {
    send(topic, payload) {
      const envelope = createEnvelope(options.id, topic, payload)
      shell.postMessage(envelope, shellOrigin)
      return envelope.id
    },
    onMessage(handler) {
      const onMessage = (event: MessageEvent) => {
        if (event.origin !== shellOrigin || event.source !== shell) return
        const parsed = parseEnvelope(event.data)
        if (parsed.ok) handler(parsed.envelope)
      }
      host.addEventListener("message", onMessage)
      return () => host.removeEventListener("message", onMessage)
    },
  }
}
