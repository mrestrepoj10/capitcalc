"use client"

import {
  createPanelClient,
  PanelId,
  type GuideAnchor,
  type GuideAnchorId,
  type Command,
  type CommandResult,
  type MessageId,
  type PanelClient,
  type AttributeKey,
  type PanelStatus,
  type Selection,
  type SelectionTarget,
  type Shortcut,
  type View,
} from "@capitcalc/contract"
import { useCallback, useEffect, useRef } from "react"

import { sessionControl } from "./signin"

export type SelectResult = { handled: true } | { handled: false; reason: string }

type Outcome = { ok: true; changed: boolean; detail: string } | { ok: false; reason: string }

/** The presenter tray's shortcut. Pressed inside this frame, it is named to the shell, nothing more. */
const isTrayShortcut = (e: KeyboardEvent) => (e.ctrlKey || e.metaKey) && e.shiftKey && !e.altKey && e.code === "Period"

/**
 * The shell's own keys pressed inside this frame: "/" for the command bar and 1 to 5 for the
 * use cases. Never while the user types in a field, and never a key this app used itself.
 */
function shellKey(e: KeyboardEvent): Shortcut["shortcut"] | null {
  if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return null
  const t = e.target
  if (t instanceof HTMLElement && (t.isContentEditable || t.closest("input, textarea, select"))) return null
  if (e.key === "/") return "command-bar"
  // Escape the app did not use hides the guide's callout; the guide's arrows stay in the shell.
  if (e.key === "Escape") return "escape"
  if (/^[1-5]$/.test(e.key)) return `use-case-${e.key}` as Shortcut["shortcut"]
  return null
}

/** The command bar's other shortcut, Cmd+K or Ctrl+K: it types nothing, so it counts from a field too. */
const isSearchChord = (e: KeyboardEvent) => (e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "k"

/** How often the guide's control is looked for while the shell asks: cheap, and quick enough to follow a scroll. */
const GUIDE_POLL_MS = 200

/** One answer to the guide, without the request it answers and the control it is about. */
type GuideAnswer = GuideAnchor extends infer A ? (A extends GuideAnchor ? Omit<A, "request" | "anchor"> : never) : never

/** How long a press may take to show: a control its lead opens to come up, a toggle to read as on. */
const PRESS_CAP_MS = 5000
/** A person at work in the panel is reported at most this often. */
const ENGAGED_EVERY_MS = 1000

/** The control the guide names, else the one that leads to it. */
const guideControl = (selector: string) => document.querySelector<HTMLElement>(`${selector}:not([data-guide-lead])`) ?? document.querySelector<HTMLElement>(selector)

/**
 * The guide asked where one of this app's controls is (`data-guide` lists its ids, space separated). Until asked
 * again, says where it is each time that changes (or that it is not shown), that it was used
 * each time a person clicks it, and that a person is at work in this panel (a pointer or a key, never which). A control that leads to it (`data-guide-lead`, such as the pencil that
 * opens the field whose submit is the anchor) stands in while the control itself is not there,
 * and a click on it is not the control used. Returns the stop.
 */
function watchAnchor(anchor: GuideAnchorId, report: (answer: GuideAnswer) => void) {
  const selector = `[data-guide~="${anchor}"]`
  let on: HTMLElement | null = null
  let several = false
  // Where several controls would do ("edit" is every pencil), the one nearest to what is in view, and the same one from then on: no scroll takes away what the person reads.
  const pick = () => {
    const all = [...document.querySelectorAll<HTMLElement>(selector)]
    const own = all.filter((el) => !el.hasAttribute("data-guide-lead"))
    const pool = own.length ? own : all
    if (!on || !pool.includes(on) || !on.getClientRects().length) {
      several = pool.length > 1
      on = pool.length ? pool.reduce((a, b) => (outOfView(b) < outOfView(a) ? b : a)) : null
    }
    return on
  }
  let last = ""
  let revealed: Element | null = null
  const look = () => {
    const el = pick()
    // A control scrolled out of its pane is brought into view once, by the pane alone (never the shell's page).
    if (el && el !== revealed) {
      revealed = el
      reveal(el, several)
    }
    const r = el?.getBoundingClientRect()
    const shown = r && r.width > 0 && r.height > 0 && r.bottom > 0 && r.right > 0 && r.top < innerHeight && r.left < innerWidth && getComputedStyle(el!).visibility !== "hidden"
    const answer = shown ? { state: "shown" as const, rect: { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) } } : { state: "not-shown" as const }
    const key = JSON.stringify(answer)
    if (key !== last) {
      last = key
      report(answer)
    }
  }
  const onClick = (e: Event) => {
    // A press the app made for the guide is answered under that request.
    if (!e.isTrusted) return
    const hit = e.target instanceof Element ? e.target.closest(selector) : null
    if (hit && !hit.hasAttribute("data-guide-lead")) report({ state: "activated" })
  }
  let engagedAt = -Infinity
  const onInput = (e: Event) => {
    // Escape has its own word to the shell.
    if (!e.isTrusted || (e instanceof KeyboardEvent && e.key === "Escape") || e.timeStamp - engagedAt < ENGAGED_EVERY_MS) return
    engagedAt = e.timeStamp
    report({ state: "engaged" })
  }
  look()
  const timer = setInterval(look, GUIDE_POLL_MS)
  addEventListener("click", onClick, true)
  addEventListener("pointerdown", onInput, true)
  addEventListener("keydown", onInput, true)
  return () => {
    clearInterval(timer)
    removeEventListener("click", onClick, true)
    removeEventListener("pointerdown", onInput, true)
    removeEventListener("keydown", onInput, true)
  }
}

/**
 * The guide asked this app to use one of its own controls. Only a control the app marked
 * `data-guide-auto` is pressed, or one it gave a handler for because using it takes more than a
 * press; a control that writes carries neither. A toggle counts once it reads as on, and one that is
 * already on stays on, so asking twice changes nothing more. A control not there yet is opened through its lead.
 */
async function performAnchor(anchor: GuideAnchorId, handler: (() => void | Promise<void>) | undefined): Promise<GuideAnswer> {
  if (handler) {
    await handler()
    return { state: "activated" }
  }
  const selector = `[data-guide~="${anchor}"][data-guide-auto]`
  const marked = guideControl(selector)
  if (!marked) return { state: "declined", reason: "not-allowed" }
  const within = async (shown: () => boolean) => {
    for (const until = performance.now() + PRESS_CAP_MS; !shown() && performance.now() < until; ) await new Promise((r) => setTimeout(r, 50))
    return shown()
  }
  const control = () => document.querySelector<HTMLElement>(`${selector}:not([data-guide-lead])`)
  if (!control()) {
    marked.click()
    await within(() => !!control())
  }
  const el = control()
  if (!el) return { state: "declined", reason: "not-shown" }
  if (el.matches(":disabled, [aria-disabled='true']")) return { state: "declined", reason: "busy" }
  const pressed = el.getAttribute("aria-pressed")
  if (pressed !== "true") el.click()
  // A toggle that never reads as on was not switched on, whatever the click did.
  if (pressed === "false" && !(await within(() => control()?.getAttribute("aria-pressed") === "true"))) return { state: "declined", reason: "busy" }
  return { state: "activated" }
}

/** The nearest pane around the element that scrolls. */
function paneOf(el: Element) {
  for (let pane = el.parentElement; pane && pane !== document.body; pane = pane.parentElement)
    if (pane.scrollHeight > pane.clientHeight && /(auto|scroll)/.test(getComputedStyle(pane).overflowY)) return pane
  return null
}

/** How far the element is from being whole inside its scrolling pane: 0 when it is, and last of all when it has no box. */
function outOfView(el: Element) {
  const r = el.getBoundingClientRect()
  if (!r.width || !r.height) return Infinity
  const box = paneOf(el)?.getBoundingClientRect()
  return Math.max(0, (box?.top ?? 0) - r.top, r.bottom - (box?.bottom ?? innerHeight))
}

/** Scrolls the nearest scrolling pane so the element sits in its middle, or only `justInside` it; the frame's own document never scrolls. */
function reveal(el: Element, justInside: boolean) {
  const pane = paneOf(el)
  if (!pane) return
  const [r, box] = [el.getBoundingClientRect(), pane.getBoundingClientRect()]
  const [above, below] = [r.top - box.top, r.bottom - box.bottom]
  if (above < 0 || below > 0) pane.scrollTop += justInside ? (above < 0 ? above : below) : above - (box.height - r.height) / 2
}

/**
 * A shell command, done by this app through its own server and its own session cookie.
 * `signedIn` is what the app last reported, so a sign-out of a signed-out app changes nothing.
 */
async function run(command: Command, signedIn: boolean): Promise<Outcome> {
  if (command.command === "sign-out") {
    if (!sessionControl.signOut) return { ok: false, reason: "this app has no sign-in to end" }
    if (!signedIn) return { ok: true, changed: false, detail: "already signed out" }
    await sessionControl.signOut()
    return { ok: true, changed: true, detail: "session ended by the app's own server" }
  }
  if (command.command === "sign-in") {
    if (!sessionControl.signIn) return { ok: false, reason: "this app has no sign-in" }
    const { changed, displayName } = await sessionControl.signIn(command.persona)
    return changed
      ? { ok: true, changed, detail: `signed in as ${displayName}: session issued by the app's own server` }
      : { ok: true, changed, detail: `already signed in as ${displayName} with the app's own server` }
  }
  const res = await fetch("/api/reset", { method: "POST", credentials: "include" })
  if (res.status === 404) return { ok: true, changed: false, detail: "nothing kept on this app's server" }
  const body = (await res.json().catch(() => null)) as { changed?: unknown; detail?: unknown; error?: unknown } | null
  if (!res.ok) return { ok: false, reason: String(body?.error ?? `reset refused (${res.status})`).slice(0, 200) }
  return { ok: true, changed: body?.changed === true, detail: String(body?.detail || "at seed").slice(0, 200) }
}

/**
 * Speaks the context contract from inside a framed source app: hello on load, status on
 * every auth change, an ack for every selection it receives (once `onSelect` settles) and for
 * every clear, a result for every shell command, and the shell's shortcuts when they are pressed in here.
 * Outside a frame it is inert.
 */
export function usePanel({
  id,
  title,
  kind = "live",
  shellOrigin,
  status,
  onSelect,
  onClear,
  onView,
  perform,
}: {
  id: string
  title: string
  kind?: "live" | "derived"
  shellOrigin: string | null
  status: PanelStatus
  /** `selection` carries what the target came with, such as the attribute it is about. */
  onSelect: (target: SelectionTarget, selection: Selection) => SelectResult | Promise<SelectResult>
  /**
   * The workspace holds no shared context any more: show what the app shows with nothing selected,
   * and forget a selection kept for a later sign-in or still being looked up.
   */
  onClear: () => void
  /** Given, the panel subscribes to shell.view: the use case on screen and whether it is on the stage. */
  onView?: (view: View) => void
  /** What the guide may ask for that takes more than a press of its control, by the control's id. */
  perform?: Record<string, () => void | Promise<void>>
}) {
  const client = useRef<PanelClient | null>(null)
  const panelId = PanelId.parse(id)
  const handler = useRef(onSelect)
  const clearHandler = useRef(onClear)
  const viewHandler = useRef(onView)
  const performHandlers = useRef(perform)
  const hearsView = Boolean(onView)
  const signedIn = useRef(status.auth.state === "signed-in")
  const latestStatus = useRef(status)
  useEffect(() => {
    handler.current = onSelect
    clearHandler.current = onClear
    viewHandler.current = onView
    performHandlers.current = perform
    signedIn.current = status.auth.state === "signed-in"
    latestStatus.current = status
  })

  useEffect(() => {
    if (!shellOrigin || window.parent === window) return
    const c = createPanelClient({ id: panelId, shellOrigin })
    c.send("panel.hello", { id: panelId, title, kind, subscribes: ["context.select", "context.clear", "shell.command", "guide.locate", "guide.perform", ...(hearsView ? (["shell.view"] as const) : [])], contractVersions: [1] })
    client.current = c
    let stopGuide = () => {}
    const stop = c.onMessage((envelope) => {
      if (envelope.topic === "guide.locate") {
        stopGuide()
        stopGuide = () => {}
        const { anchor } = envelope.payload
        const request = envelope.id as MessageId
        if (anchor) stopGuide = watchAnchor(anchor, (answer) => c.send("guide.anchor", { request, anchor, ...answer }))
      } else if (envelope.topic === "guide.perform") {
        const { anchor } = envelope.payload
        void performAnchor(anchor, performHandlers.current?.[anchor])
          .catch((): GuideAnswer => ({ state: "declined", reason: "not-shown" }))
          .then((answer) => c.send("guide.anchor", { request: envelope.id as MessageId, anchor, ...answer }))
      } else if (envelope.topic === "context.select") {
        void Promise.resolve(handler.current(envelope.payload.target, envelope.payload)).then((result) =>
          c.send("context.ack", { selection: envelope.id as MessageId, panel: panelId, ...result })
        )
      } else if (envelope.topic === "context.clear") {
        clearHandler.current()
        c.send("context.ack", { selection: envelope.id as MessageId, panel: panelId, handled: true })
      } else if (envelope.topic === "shell.view") {
        viewHandler.current?.(envelope.payload)
      } else if (envelope.topic === "shell.command" && envelope.payload.command === "report-status") {
        c.send("panel.status", latestStatus.current)
        c.send("command.result", { request: envelope.id as MessageId, panel: panelId, ok: true, changed: false, detail: "status sent again" })
      } else if (envelope.topic === "shell.command") {
        void run(envelope.payload, signedIn.current)
          .catch((error: unknown): Outcome => ({ ok: false, reason: String(error).slice(0, 200) }))
          .then((outcome) => c.send("command.result", { request: envelope.id as MessageId, panel: panelId, ...outcome } as CommandResult))
      }
    })
    const onKey = (e: KeyboardEvent) => {
      if (isTrayShortcut(e)) {
        e.preventDefault()
        c.send("shell.shortcut", { shortcut: "presenter-tray" })
        return
      }
      if (isSearchChord(e)) {
        // Added now, so it runs after every handler the app has: one that used the key (Falkor's own
        // search) keeps it, and the browser's own use of it is stopped while it still can be.
        const last = (late: KeyboardEvent) => {
          if (late !== e || late.defaultPrevented) return
          late.preventDefault()
          if (!late.repeat) c.send("shell.shortcut", { shortcut: "command-bar" })
        }
        addEventListener("keydown", last)
        setTimeout(() => removeEventListener("keydown", last))
        return
      }
      const shortcut = shellKey(e)
      // Once every handler in the app has had the key: one that used it (Falkor's own "/") keeps it.
      if (shortcut) setTimeout(() => e.defaultPrevented || c.send("shell.shortcut", { shortcut }))
    }
    addEventListener("keydown", onKey, true)
    return () => {
      stopGuide()
      stop()
      removeEventListener("keydown", onKey, true)
      client.current = null
    }
  }, [shellOrigin, panelId, title, kind, hearsView])

  const statusJson = JSON.stringify(status)
  useEffect(() => {
    client.current?.send("panel.status", JSON.parse(statusJson) as PanelStatus)
  }, [statusJson])

  /**
   * Tell the other panels what the user selected here. `resolvedFrom` is the app's own
   * name for it when that differs from the shared id (a P&ID tag for a plant tag);
   * `attribute` is the attribute of the target the selection is about.
   */
  const broadcast = useCallback(
    (target: SelectionTarget, resolvedFrom?: string, attribute?: AttributeKey) => {
      client.current?.send("context.select", { target, origin: panelId, ...(resolvedFrom ? { resolvedFrom } : {}), ...(attribute ? { attribute } : {}) })
    },
    [panelId]
  )
  return { broadcast }
}
