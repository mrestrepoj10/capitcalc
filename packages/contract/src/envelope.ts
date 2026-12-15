import { z } from "zod"

export const PROTOCOL = "capitcalc.context"
export const CONTRACT_VERSION = 1

const slug = /^[a-z][a-z0-9-]{0,47}$/

export const PanelId = z.string().regex(slug).brand<"PanelId">()
export type PanelId = z.infer<typeof PanelId>

export const MessageId = z.string().min(8).max(64).brand<"MessageId">()
export type MessageId = z.infer<typeof MessageId>

const entityId = z.string().trim().min(1).max(128)
export const TagId = entityId.brand<"TagId">()
export type TagId = z.infer<typeof TagId>
export const SystemId = entityId.brand<"SystemId">()
export type SystemId = z.infer<typeof SystemId>
export const DocumentId = entityId.brand<"DocumentId">()
export type DocumentId = z.infer<typeof DocumentId>
export const ActivityId = entityId.brand<"ActivityId">()
export type ActivityId = z.infer<typeof ActivityId>
/** A purchase order number: the shared context extended to material records (RFP 3.5). */
export const OrderId = entityId.brand<"OrderId">()
export type OrderId = z.infer<typeof OrderId>

export const Topic = z.enum([
  "panel.hello",
  "panel.status",
  "context.select",
  "context.clear",
  "context.ack",
  "shell.command",
  "command.result",
  "shell.shortcut",
  "shell.view",
  "guide.locate",
  "guide.anchor",
  "guide.perform",
])
export type Topic = z.infer<typeof Topic>

const ContractVersion = z.number().int().positive()

export const PanelManifest = z.strictObject({
  id: PanelId,
  title: z.string().min(1).max(80),
  kind: z.enum(["live", "derived"]),
  subscribes: z.array(Topic).max(16),
  contractVersions: z.array(ContractVersion).min(1).max(8),
})
export type PanelManifest = z.infer<typeof PanelManifest>

export const Auth = z.discriminatedUnion("state", [
  z.strictObject({ state: z.literal("signed-out") }),
  z.strictObject({
    state: z.literal("signed-in"),
    persona: z.strictObject({ displayName: z.string().min(1).max(80) }),
  }),
  z.strictObject({ state: z.literal("no-access") }),
])
export type Auth = z.infer<typeof Auth>

export const PanelStatus = z.strictObject({
  auth: Auth,
  health: z.enum(["ok", "degraded", "offline"]),
  freshness: z
    .strictObject({
      syncedAt: z.number().int().nonnegative(),
      sourceVersion: z.string().min(1).max(80).optional(),
    })
    .optional(),
})
export type PanelStatus = z.infer<typeof PanelStatus>

export const SelectionTarget = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("tag"), id: TagId }),
  z.strictObject({ kind: z.literal("system"), id: SystemId }),
  z.strictObject({ kind: z.literal("document"), id: DocumentId }),
  z.strictObject({ kind: z.literal("activity"), id: ActivityId }),
  z.strictObject({ kind: z.literal("order"), id: OrderId }),
])
export type SelectionTarget = z.infer<typeof SelectionTarget>

/** An attribute key as the class library names it (`discharge_pressure_barg`). */
export const AttributeKey = z
  .string()
  .regex(/^[a-z][a-z0-9_]{0,63}$/)
  .brand<"AttributeKey">()
export type AttributeKey = z.infer<typeof AttributeKey>

export const Selection = z.strictObject({
  target: SelectionTarget,
  resolvedFrom: z.string().trim().min(1).max(128).optional(),
  /** RFP 3.4: the tag context supplemented by the attribute it is about, where one applies. */
  attribute: AttributeKey.optional(),
  origin: PanelId,
})
export type Selection = z.infer<typeof Selection>

/**
 * The workspace holds no shared context any more: the panel lets go of the one it shows or keeps
 * for a later sign-in. There is nothing to carry. Answered with a context.ack of this message's id.
 */
export const Clear = z.strictObject({})
export type Clear = z.infer<typeof Clear>

/** A panel's answer to a context.select or a context.clear: `selection` is that message's id. */
export const Ack = z.discriminatedUnion("handled", [
  z.strictObject({ selection: MessageId, panel: PanelId, handled: z.literal(true) }),
  z.strictObject({
    selection: MessageId,
    panel: PanelId,
    handled: z.literal(false),
    reason: z.string().min(1).max(200),
  }),
])
export type Ack = z.infer<typeof Ack>

/**
 * A demo persona, by the key each app's own sign-in takes as a login hint (as OIDC's
 * login_hint). It names who to sign in as and proves nothing: which rights it carries is each
 * app's decision, and only the app's own server issues a session for it.
 */
export const PersonaKey = z.enum(["package-engineer", "project-reviewer", "approver", "planner"])
export type PersonaKey = z.infer<typeof PersonaKey>

/**
 * Something only the shell asks of a panel. The panel does it through its own server, with its
 * own session, and answers with a command.result. Nothing in a command is a credential.
 */
export const Command = z.discriminatedUnion("command", [
  /** End this panel's session with its own server; the app then shows its own sign-in. */
  z.strictObject({ command: z.literal("sign-out") }),
  /**
   * Quick sign-in: sign in as this persona inside the frame, through the app's own server,
   * with the same one-time code exchange its sign-in window runs. The app's server mints and
   * redeems the code and sets its own partitioned session cookie; the shell sees neither.
   */
  z.strictObject({ command: z.literal("sign-in"), persona: PersonaKey }),
  /** Return the app to its seeded state through its own server. Running it twice changes nothing more. */
  z.strictObject({ command: z.literal("reset") }),
  /**
   * Send panel.status again as it is. Chrome drops a framed panel's messages to the shell while
   * the shell opens a window, so once the persona switch has opened its sign-in windows the shell
   * asks each panel for its session again.
   */
  z.strictObject({ command: z.literal("report-status") }),
])
export type Command = z.infer<typeof Command>

export const CommandResult = z.discriminatedUnion("ok", [
  z.strictObject({
    request: MessageId,
    panel: PanelId,
    ok: z.literal(true),
    /** False when the app was already in the asked-for state. */
    changed: z.boolean(),
    detail: z.string().min(1).max(200),
  }),
  z.strictObject({ request: MessageId, panel: PanelId, ok: z.literal(false), reason: z.string().min(1).max(200) }),
])
export type CommandResult = z.infer<typeof CommandResult>

/**
 * A shortcut pressed inside a panel that belongs to the shell. Key events in a cross-site frame
 * never reach the shell, so the panel names the shortcut, never the keys typed: the presenter
 * tray, the command bar, or the Nth use case in the switcher (`use-case-1` is the first, UC0).
 */
export const Shortcut = z.strictObject({
  /** `escape` is Escape pressed in a panel that did not use it: it hides the guide's callout. */
  shortcut: z.enum(["presenter-tray", "command-bar", "use-case-1", "use-case-2", "use-case-3", "use-case-4", "use-case-5", "escape"]),
})
export type Shortcut = z.infer<typeof Shortcut>

/**
 * What the shell shows a panel: the use case on screen and whether the panel is on its stage.
 * Sent to a panel that subscribes when it joins and whenever either changes. A panel off the
 * stage is framed but hidden, so the browser draws none of its frames until it is back.
 */
export const View = z.strictObject({
  useCase: z.enum(["uc0", "uc1", "uc2", "uc3", "uc4"]),
  onStage: z.boolean(),
})
export type View = z.infer<typeof View>

/**
 * A control a panel marks for the guide with `data-guide="<id>"`, such as the register's
 * `submit-for-approval`. The id is the panel's own; the shell names it only to that panel.
 */
export const GuideAnchorId = z.string().regex(slug).brand<"GuideAnchorId">()
export type GuideAnchorId = z.infer<typeof GuideAnchorId>

const px = z.number().finite().min(-100_000).max(100_000)
/** A box in the panel's own viewport, in its CSS pixels. */
export const GuideRect = z.strictObject({ x: px, y: px, w: px.nonnegative(), h: px.nonnegative() })
export type GuideRect = z.infer<typeof GuideRect>

/**
 * The guide asks one panel where a control is. The panel answers with guide.anchor while it
 * looks (where it is, or that it is not shown, each time that changes) and when it is used.
 * `anchor: null` stops it looking. A panel that does not subscribe is never asked.
 */
export const GuideLocate = z.strictObject({ anchor: GuideAnchorId.nullable() })
export type GuideLocate = z.infer<typeof GuideLocate>

/**
 * The guide asks one panel to use one of its own controls. The panel decides: it presses only a
 * control it marked as allowed itself, and never one that writes. A panel that does not subscribe
 * is never asked.
 */
export const GuidePerform = z.strictObject({ anchor: GuideAnchorId })
export type GuidePerform = z.infer<typeof GuidePerform>

/**
 * A panel's answer to the guide, to the shell alone. `request` is the id of the message it answers.
 * To guide.locate: where the control is, each time a person used it, and `engaged`, that a person pressed
 * a pointer or a key somewhere in the panel (never where or which; at most once a second), because
 * the shell sees nothing of a second click in a frame that already has the focus. To guide.perform:
 * `activated` once the control was used, or `declined` and why.
 */
export const GuideAnchor = z.discriminatedUnion("state", [
  z.strictObject({ request: MessageId, anchor: GuideAnchorId, state: z.literal("shown"), rect: GuideRect }),
  z.strictObject({ request: MessageId, anchor: GuideAnchorId, state: z.literal("not-shown") }),
  z.strictObject({ request: MessageId, anchor: GuideAnchorId, state: z.literal("activated") }),
  z.strictObject({ request: MessageId, anchor: GuideAnchorId, state: z.literal("engaged") }),
  z.strictObject({ request: MessageId, anchor: GuideAnchorId, state: z.literal("declined"), reason: z.enum(["not-allowed", "not-shown", "busy"]) }),
])
export type GuideAnchor = z.infer<typeof GuideAnchor>

const header = {
  protocol: z.literal(PROTOCOL),
  v: z.literal(CONTRACT_VERSION),
  id: MessageId,
  ts: z.number().int().nonnegative(),
  from: PanelId,
}

export const Envelope = z.discriminatedUnion("topic", [
  z.strictObject({ ...header, topic: z.literal("panel.hello"), payload: PanelManifest }),
  z.strictObject({ ...header, topic: z.literal("panel.status"), payload: PanelStatus }),
  z.strictObject({ ...header, topic: z.literal("context.select"), payload: Selection }),
  z.strictObject({ ...header, topic: z.literal("context.clear"), payload: Clear }),
  z.strictObject({ ...header, topic: z.literal("context.ack"), payload: Ack }),
  z.strictObject({ ...header, topic: z.literal("shell.command"), payload: Command }),
  z.strictObject({ ...header, topic: z.literal("command.result"), payload: CommandResult }),
  z.strictObject({ ...header, topic: z.literal("shell.shortcut"), payload: Shortcut }),
  z.strictObject({ ...header, topic: z.literal("shell.view"), payload: View }),
  z.strictObject({ ...header, topic: z.literal("guide.locate"), payload: GuideLocate }),
  z.strictObject({ ...header, topic: z.literal("guide.anchor"), payload: GuideAnchor }),
  z.strictObject({ ...header, topic: z.literal("guide.perform"), payload: GuidePerform }),
])
export type Envelope = z.infer<typeof Envelope>
export type PayloadOf<T extends Topic> = Extract<Envelope, { topic: T }>["payload"]

export type Refusal =
  | { code: "not-contract"; reason: string }
  | { code: "unsupported-version"; version: number; reason: string }
  | { code: "invalid"; reason: string }

export type ParseResult =
  | { ok: true; envelope: Envelope }
  | { ok: false; refusal: Refusal }

const Probe = z.looseObject({ protocol: z.literal(PROTOCOL), v: z.unknown() })

/** Parse anything that arrived over postMessage. The only way to get an Envelope. */
export function parseEnvelope(data: unknown): ParseResult {
  const probe = Probe.safeParse(data)
  if (!probe.success) {
    return { ok: false, refusal: { code: "not-contract", reason: "not a capitcalc.context message" } }
  }
  const v = probe.data.v
  if (v !== CONTRACT_VERSION) {
    const version = typeof v === "number" ? v : Number.NaN
    return {
      ok: false,
      refusal: {
        code: "unsupported-version",
        version,
        reason: `message uses contract v${String(v)}; expected v${CONTRACT_VERSION}`,
      },
    }
  }
  const parsed = Envelope.safeParse(data)
  if (!parsed.success) {
    return { ok: false, refusal: { code: "invalid", reason: z.prettifyError(parsed.error) } }
  }
  const envelope = parsed.data
  if (envelope.topic === "panel.hello" && envelope.payload.id !== envelope.from) {
    return { ok: false, refusal: { code: "invalid", reason: "hello manifest id differs from sender" } }
  }
  if (envelope.topic === "command.result" && envelope.payload.panel !== envelope.from) {
    return { ok: false, refusal: { code: "invalid", reason: "command result names another panel than its sender" } }
  }
  return { ok: true, envelope }
}

export function newMessageId(): MessageId {
  return MessageId.parse(crypto.randomUUID())
}

export function createEnvelope<T extends Topic>(
  from: PanelId,
  topic: T,
  payload: PayloadOf<T>
): Extract<Envelope, { topic: T }> {
  return {
    protocol: PROTOCOL,
    v: CONTRACT_VERSION,
    id: newMessageId(),
    ts: Date.now(),
    from,
    topic,
    payload,
  } as Extract<Envelope, { topic: T }>
}
