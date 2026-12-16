"use client"

import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties } from "react"
import { announce } from "@ui-sdk/core"
import { createBroker, PanelId, TagId, type BrokerSnapshot, type LogEntry, type MessageId, type PanelState, type PersonaKey, type SelectionTarget, type Shortcut } from "@capitcalc/contract"

import { CommandBar } from "@/app/command-bar"
import { ShareContext, useRestoreContext } from "@/app/context-link"
import { Drawer, type DrawerTab } from "@/app/drawer"
import { GuideButton, GuideDrawer, GuideLayer, IntroCard, StepBar, useGuide, type GuideHost } from "@/app/guide"
import { movedText } from "@/app/move"
import { AddPanel } from "@/app/panel-menus"
import { PersonaSwitcher, SettingsButton } from "@/app/sign-in-controls"
import { Stage, type LayoutMotion } from "@/app/stage"
import { SyncRow } from "@/app/sync-row"
import { Switcher } from "@/app/switcher"
import { OPEN_LIST, PERSONAS, Tray, type PersonaRun, type QuickControls, type ResetRun } from "@/app/tray"
import { toast, Toasts } from "@/components/ui/toast"
import { chipFor, contextView, type Chip } from "@/lib/context"
import { atHolds, openingContext, type At } from "@/lib/guide"
import { leaves, USE_CASES, type Drop, type LayoutNode, type UseCaseId } from "@/lib/layout"
import { advance, discard, drop, miss, NO_PILLS, type Pills } from "@/lib/pills"
import { DEGRADED_DELAY_MS, effectiveState, healthOf, type Link, type Presence } from "@/lib/presence"
import { addLeaf, presetTrees, readStoredTrees, removeLeaf, replaceLeaf, sameTree, storedTrees, storeTrees, type Trees } from "@/lib/registry"
import { buildIndex, type Hit, type IndexPayload, type TagIndex } from "@/lib/search"
import { quickPersona, storeSignInMode, type QuickSignIn, type ShellSettings, type SignInMode } from "@/lib/settings"

export interface PanelEntry {
  id: string
  title: string
  /** A few letters for the panel's dot in the sync row ("REG", "3D"). */
  short: string
  origin: string
  /** The narrowest width the app's own layout holds at; a narrower slot scales the frame. */
  minWidth: number
}

/** One panel whose frame a stage change loaded, timed from that moment to its first synced event. */
export interface Onboarding {
  id: string
  /** The panel it replaced, if it took another's place. */
  replaced?: string
  startedAt: number
}

/** A stage change, kept to show that it touched no other panel. Undo is a change too. */
export interface RegistryChange {
  kind: "add" | "remove" | "replace" | "restore" | "reset" | "move" | "undo-move"
  uc: UseCaseId
  /** The panel added, removed, restored or moved, or the one that took another's place; none for a reset. */
  id?: string
  replaced?: string
  at: number
  /** The panels on that use case's stage before and after: the ones the change must not touch. */
  others: string[]
  /** The panels whose frame loaded for it. */
  joined: string[]
}

const EMPTY: BrokerSnapshot = { panels: [], log: [] }
const noSubscription = () => () => {}
/** The command bar's shortcut beside "/": Cmd+K or Ctrl+K, from a field too. */
const isSearchChord = (e: KeyboardEvent) => (e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "k"
/** The presenter tray's shortcut, the same one every panel names to the shell. */
export const isTrayShortcut = (e: KeyboardEvent) => (e.ctrlKey || e.metaKey) && e.shiftKey && !e.altKey && e.code === "Period"

export function Workspace({
  allowlist,
  settings,
  onSettings,
  trayOpen,
  onTray,
  sources,
  onSources,
  resetId,
  onReset,
}: {
  /** Every panel the workspace may frame: its exact origin is on the broker's allowlist. */
  allowlist: PanelEntry[]
  settings: ShellSettings
  onSettings: (next: ShellSettings) => void
  trayOpen: boolean
  onTray: (open: boolean) => void
  /** Show sources: each panel header shows the address of the website it frames. */
  sources: boolean
  onSources: (on: boolean) => void
  /** Non-zero when this workspace was started by the tray's reset: every app is then asked to return to its seed. */
  resetId: number
  onReset: () => void
}) {
  const frames = useRef(new Map<string, HTMLIFrameElement>())
  const broker = useMemo(
    () =>
      createBroker(
        allowlist.map((panel) => ({
          id: PanelId.parse(panel.id),
          origin: panel.origin,
          frame: () => frames.current.get(panel.id)?.contentWindow ?? null,
        }))
      ),
    [allowlist]
  )

  // ---- the stage: each use case's layout, and which panels have a frame loaded ----
  const known = useMemo(() => new Set(allowlist.map((p) => p.id)), [allowlist])
  const presets = useMemo(() => presetTrees(known), [known])
  const [trees, setTrees] = useState<Trees>(presets)
  const [uc, setUc] = useState<UseCaseId>("uc0")
  // Every panel some use case places has its frame loaded from the start, so a switch is instant;
  // it stays loaded until the presenter takes it off a stage. None until the layouts this browser
  // keeps are read, so the server renders no frame.
  const [mounted, setMounted] = useState<ReadonlySet<string>>(() => new Set())
  const kept = useSyncExternalStore(noSubscription, readStoredTrees, () => undefined)
  const [restored, setRestored] = useState(false)
  if (!restored && kept !== undefined) {
    const start = storedTrees(kept, presets, known)
    setRestored(true)
    setTrees(start)
    setMounted(new Set(USE_CASES.flatMap((u) => (start[u.id] ? leaves(start[u.id]!) : []))))
  }
  useEffect(() => {
    if (restored) storeTrees(trees, presets)
  }, [restored, trees, presets])
  const panels = useMemo(() => allowlist.filter((p) => mounted.has(p.id)), [allowlist, mounted])
  // A frame loads after its first render, so its hello always comes after `since`.
  const [presence, setPresence] = useState<Map<string, Presence>>(() => {
    const since = Date.now()
    return new Map(allowlist.map((p) => [p.id, { since, link: "live" }]))
  })
  const presenceRef = useRef(presence)
  useEffect(() => {
    presenceRef.current = presence
  })

  // Frames load only after the broker listens, so no panel.hello is lost. A degraded panel's
  // replies wait at the shell before the broker sees them: its ack times carry the delay.
  const listening = useRef(false)
  const load = useCallback((id: string, frame: HTMLIFrameElement) => {
    const panel = allowlist.find((p) => p.id === id)
    if (listening.current && panel && !frame.getAttribute("src")) frame.src = `${panel.origin}/`
  }, [allowlist])
  useEffect(() => {
    const idByOrigin = new Map(allowlist.map((p) => [p.origin, p.id]))
    const onMessage = (event: MessageEvent) => {
      const message = { origin: event.origin, source: event.source, data: event.data }
      const id = idByOrigin.get(event.origin)
      if (id && presenceRef.current.get(id)?.link === "degraded") setTimeout(() => broker.receive(message), DEGRADED_DELAY_MS)
      else broker.receive(message)
    }
    addEventListener("message", onMessage)
    listening.current = true
    for (const [id, frame] of frames.current) load(id, frame)
    return () => {
      listening.current = false
      removeEventListener("message", onMessage)
    }
  }, [broker, allowlist, load])
  const snapshot = useSyncExternalStore(broker.subscribe, broker.getSnapshot, () => EMPTY)
  const [redelivered, setRedelivered] = useState<ReadonlySet<string>>(new Set())
  const view = useMemo(() => contextView(snapshot.log, redelivered), [snapshot.log, redelivered])

  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 5_000)
    return () => clearInterval(t)
  }, [])
  const states = useMemo(() => new Map(panels.map((p) => [p.id, effectiveState(snapshot, p.id, presence.get(p.id))])), [panels, snapshot, presence])
  const health = useMemo(() => new Map(panels.map((p) => [p.id, healthOf(states.get(p.id), presence.get(p.id), now)])), [panels, states, presence, now])

  // The last input decides whether a change animates: keyboard changes never do.
  useEffect(() => {
    const root = document.documentElement
    const key = () => (root.dataset.input = "key")
    const pointer = () => (root.dataset.input = "pointer")
    addEventListener("keydown", key, true)
    addEventListener("pointerdown", pointer, true)
    return () => {
      removeEventListener("keydown", key, true)
      removeEventListener("pointerdown", pointer, true)
    }
  }, [])

  const [drawer, setDrawer] = useState<{ open: boolean; tab: DrawerTab }>({ open: false, tab: "log" })
  const [motion, setMotion] = useState<LayoutMotion>({ seq: 0, animate: false, kind: "switch", at: 0 })
  /** Asks the stage to animate the next layout change, unless the keyboard made it. */
  const requestMotion = (kind: LayoutMotion["kind"], panel: Pick<LayoutMotion, "incoming" | "moved"> = {}) =>
    setMotion((m) => ({ seq: m.seq + 1, animate: document.documentElement.dataset.input !== "key", kind, ...panel, at: Date.now() }))
  /** Frames that (re)load now: each one's hello is awaited from `at`. */
  const arrive = (ids: string[], at: number) => {
    if (!ids.length) return
    setMounted((m) => new Set([...m, ...ids]))
    setPresence((m) => {
      const next = new Map(m)
      for (const id of ids) next.set(id, { since: at, link: m.get(id)?.link ?? "live" })
      return next
    })
  }
  /** The use case on screen; a panel of its layout that was taken off another stage loads again. */
  const show = (id: UseCaseId) => {
    setUc(id)
    const tree = trees[id]
    arrive((tree ? leaves(tree) : []).filter((p) => !mounted.has(p)), Date.now())
  }
  // Each use case opens on its own context: the one it last had on screen, null if it was cleared there, else its story's start.
  const lastContext = useRef<Partial<Record<UseCaseId, At | null>>>({})
  const shared: At | null = view.sync ? { target: view.sync.target, ...(view.sync.selection.attribute ? { attribute: view.sync.selection.attribute } : {}) } : null
  /** The context.selects the switches sent: the guide never counts one as the presenter's. */
  const openings = useRef(new Set<string>())
  /** No shared context any more, in every panel: the log's context.clear is what empties the bar, the sync row and the link. */
  const clearContext = () => void broker.send("context.clear", {})
  /** Shows a use case and sends the context it opens on (`at`, else its own) as an ordinary context.select from the shell. */
  const switchTo = (id: UseCaseId, at?: At) => {
    if (id === uc) return
    if (shared || view.cleared) lastContext.current[uc] = shared
    requestMotion("switch")
    show(id)
    const want = at ?? openingContext(id, lastContext.current)
    if (want === null) {
      if (shared) clearContext()
    } else if (want && !atHolds(want, shared)) openings.current.add(broker.select({ target: want.target, ...(want.attribute ? { attribute: want.attribute } : {}) }).id)
  }
  /** The drawer moves alone: the panels make room once it has landed, and take it back as it leaves. */
  const toggleDrawer = (tab?: DrawerTab) => setDrawer({ open: !drawer.open || (tab !== undefined && tab !== drawer.tab), tab: tab ?? drawer.tab })

  // ---- stage changes: add, remove, replace, undo, reset; one use case, no other panel touched ----
  const [onboardings, setOnboardings] = useState<Onboarding[]>([])
  const [changes, setChanges] = useState<RegistryChange[]>([])
  /**
   * A use case's layout becomes `next`. A panel new to it whose frame is not loaded loads and is
   * timed; one it lost that no stage on screen shows leaves the DOM. Returns the tree it replaced.
   */
  function applyLayout(target: UseCaseId, next: LayoutNode | null, made: Pick<RegistryChange, "kind" | "id" | "replaced">) {
    const prev = trees[target]
    const before = prev ? leaves(prev) : []
    const after = next ? leaves(next) : []
    const onScreen = target === uc ? after : trees[uc] ? leaves(trees[uc]!) : []
    const at = Date.now()
    const joined = after.filter((id) => !mounted.has(id))
    const unloaded = before.filter((id) => !after.includes(id) && !onScreen.includes(id))
    setTrees((t) => ({ ...t, [target]: next }))
    setMounted((m) => new Set([...m].filter((id) => !unloaded.includes(id))))
    arrive(joined, at)
    setOnboardings((list) => [...list, ...joined.map((id) => ({ id, replaced: made.replaced, startedAt: at }))])
    setChanges((list) => [...list, { ...made, uc: target, at, others: after.filter((id) => before.includes(id)), joined }])
    if (target === uc) requestMotion("registry", made.kind === "replace" ? { incoming: made.id } : made.kind === "move" || made.kind === "undo-move" ? { moved: made.id } : {})
    return prev
  }
  // The toast's Undo runs after later renders: it commits with the trees as they are then.
  const latestApply = useRef(applyLayout)
  useLayoutEffect(() => {
    latestApply.current = applyLayout
  })
  useEffect(() => () => toast.dismiss(), [])
  const titleOf = (id: string) => allowlist.find((p) => p.id === id)?.title ?? id
  const useCase = USE_CASES.find((u) => u.id === uc)!
  const offerUndo = (title: string, target: UseCaseId, prev: LayoutNode | null, undo: Pick<RegistryChange, "kind" | "id" | "replaced">) => {
    toast.dismiss()
    const onAction = () => {
      latestApply.current(target, prev, undo)
      if (undo.kind === "undo-move") announce("Layout restored")
    }
    toast({ title, duration: 6000, action: { label: "Undo", onAction } })
  }
  const stageActions = {
    add(id: string) {
      toast.dismiss()
      applyLayout(uc, addLeaf(trees[uc], id, useCase.tree), { kind: "add", id })
    },
    remove(id: string) {
      const tree = trees[uc]
      if (!tree || leaves(tree).length < 2) return
      const prev = applyLayout(uc, removeLeaf(tree, id), { kind: "remove", id })
      offerUndo(`Removed ${titleOf(id)} from UC${useCase.n}`, uc, prev, { kind: "restore", id })
    },
    replace(outgoing: string, incoming: string) {
      const tree = trees[uc]
      if (!tree) return
      const prev = applyLayout(uc, replaceLeaf(tree, outgoing, incoming), { kind: "replace", id: incoming, replaced: outgoing })
      offerUndo(`Replaced ${titleOf(outgoing)} with ${titleOf(incoming)}`, uc, prev, { kind: "replace", id: outgoing, replaced: incoming })
    },
    move(id: string, drop: Drop, next: LayoutNode) {
      const prev = applyLayout(uc, next, { kind: "move", id })
      offerUndo(movedText(id, drop, titleOf), uc, prev, { kind: "undo-move", id })
    },
    /** A resize is undone where it was made (drag back, double-click): no toast, no entry in the registry. */
    resize(next: LayoutNode, animate = false) {
      if (animate) requestMotion("registry")
      setTrees((all) => ({ ...all, [uc]: next }))
    },
    reset() {
      toast.dismiss()
      applyLayout(uc, presets[uc], { kind: "reset" })
    },
  }

  // ---- chaos: the presenter cuts or slows one panel's link ----
  const setLink = (id: string, link: Link) =>
    setPresence((m) => {
      const was = m.get(id)
      if (!was || was.link === link) return m
      // A cut link that comes back loads the frame again, as a real outage would.
      return new Map(m).set(id, { since: was.link === "offline" ? Date.now() : was.since, link })
    })

  // ---- context: pills in the command bar, broadcasts through the broker ----
  const [pills, setPills] = useState<Pills>(NO_PILLS)
  const nextKey = useRef(0)
  const select = useCallback(
    (target: SelectionTarget, via?: string) => {
      broker.select({ target, ...(via ? { resolvedFrom: via } : {}) })
    },
    [broker]
  )
  const commit = (hit: Hit | null, text: string) => {
    if (!hit) {
      setPills((p) => miss(p, { key: nextKey.current++, target: null, text: text.trim().toUpperCase() }))
      return
    }
    select({ kind: "tag", id: TagId.parse(hit.entry.tag) }, hit.alias?.text)
  }
  // Every context, from the bar or made inside a panel, moves the pills: the log is the one source.
  const sync = view.sync
  useEffect(() => {
    if (!sync) return
    setPills((p) => advance(p, { key: nextKey.current++, target: sync.target, text: sync.target.id, via: sync.selection.resolvedFrom }))
  }, [sync])
  const [seenClear, setSeenClear] = useState<MessageId | null>(null)
  if (view.cleared && view.cleared.id !== seenClear) {
    setSeenClear(view.cleared.id)
    setPills(discard)
  }

  useRestoreContext({ snapshot, onUseCase: show, onSelect: select })

  // ---- the view: a panel that subscribes hears the use case on screen and whether it is on the stage ----
  const viewSent = useRef(new Map<string, string>())
  const onStage = trees[uc] ? leaves(trees[uc]!) : []
  /** Once per load of the panel and once per change of what it is shown. */
  const sendView = (id: string, since: number, state: PanelState | undefined) => {
    if (state?.phase !== "connected" || !state.manifest.subscribes.includes("shell.view")) return
    const shown = { useCase: uc, onStage: onStage.includes(id) }
    const key = `${since}:${shown.useCase}:${shown.onStage}`
    if (viewSent.current.get(id) === key) return
    viewSent.current.set(id, key)
    broker.send("shell.view", shown, [PanelId.parse(id)])
  }
  useEffect(() => {
    for (const panel of panels) {
      const p = presence.get(panel.id)
      if (p) sendView(panel.id, p.since, states.get(panel.id))
    }
  })

  // ---- a panel that (re)joins: the held context is delivered to it, and a reset asks it back to its seed ----
  const greeted = useRef(new Set<string>())
  const [resetSent, setResetSent] = useState<Map<string, { request: MessageId }>>(new Map())
  const [resetSkipped, setResetSkipped] = useState<Set<string>>(new Set())
  const reloaded = useRef(new Set<string>())
  const lastShortcut = useRef<string | null>(null)
  /** Runs on every message the broker logs; reads the log fresh, not the last render's. */
  const onLog = useEffectEvent(() => {
    const fresh = broker.getSnapshot()
    const current = contextView(fresh.log, redelivered).sync
    for (const panel of panels) {
      const p = presence.get(panel.id)
      const state = effectiveState(fresh, panel.id, p)
      if (!p || state?.phase !== "connected") continue
      const key = `${panel.id}@${p.since}`
      if (greeted.current.has(key)) continue
      greeted.current.add(key)
      const id = PanelId.parse(panel.id)
      if (resetId && !resetSent.has(panel.id) && !resetSkipped.has(panel.id)) {
        if (state.manifest.subscribes.includes("shell.command")) {
          const envelope = broker.send("shell.command", { command: "reset" }, [id])
          setResetSent((m) => new Map(m).set(panel.id, { request: envelope.id }))
        } else setResetSkipped((s) => new Set(s).add(panel.id))
      }
      // Quick sign-in is on and signed in: a panel that joins or loads again signs itself in the same way.
      if (settings.quick.on && settings.quick.active && state.manifest.subscribes.includes("shell.command")) quickSignIn([panel.id], settings.quick)
      // What it is shown before the context, so a panel off the stage knows before it applies it.
      sendView(panel.id, p.since, state)
      if (current && current.origin !== panel.id && state.manifest.subscribes.includes("context.select")) {
        const envelope = broker.send("context.select", current.selection, [id])
        setRedelivered((s) => new Set(s).add(envelope.id))
      }
    }
    // A reset that changed an app's server state reloads that app's frame, so it shows its seed.
    const outcomes = commandResults(fresh.log)
    for (const [id, sent] of resetSent) {
      const result = outcomes.get(sent.request)
      if (!result?.ok || !result.changed || reloaded.current.has(id)) continue
      reloaded.current.add(id)
      setPresence((m) => new Map(m).set(id, { since: Date.now(), link: m.get(id)?.link ?? "live" }))
    }
    // A shell key pressed inside a panel arrives as a shell.shortcut message that names it.
    const shortcut = fresh.log.at(-1)
    if (shortcut?.kind === "relayed" && shortcut.envelope.topic === "shell.shortcut" && shortcut.envelope.id !== lastShortcut.current) {
      lastShortcut.current = shortcut.envelope.id
      // It was a key, even though the shell never saw it: what it changes does not animate.
      document.documentElement.dataset.input = "key"
      runShortcut(shortcut.envelope.payload.shortcut)
    }
  })
  useEffect(() => broker.subscribe(() => onLog()), [broker])

  /** The result each panel sent for a command, by request id. */
  const results = useMemo(() => commandResults(snapshot.log), [snapshot.log])
  const reset: ResetRun | null = resetId
    ? {
        panels: panels.map((panel) => {
          const sent = resetSent.get(panel.id)
          const result = sent && results.get(sent.request)
          return { id: panel.id, title: panel.title, skipped: resetSkipped.has(panel.id), result: result ?? null }
        }),
      }
    : null

  // ---- personas: each app's own popup signs it in; the app ends the session it replaces in the same step ----
  const [personaRun, setPersonaRun] = useState<PersonaRun | null>(null)
  /** Opens each app's own sign-in window with the persona as a login hint. Returns the ones the browser blocked. */
  const openSignIns = (ids: string[], persona: string) => {
    for (let i = 0; i < ids.length; i++) {
      const panel = allowlist.find((p) => p.id === ids[i])!
      const at = `left=${Math.round(screenX + 96 + i * 40)},top=${Math.round(screenY + 96 + i * 40)}`
      const popup = window.open(`${panel.origin}/signin?persona=${encodeURIComponent(persona)}`, `capitcalc-signin-${panel.id}`, `popup,width=440,height=560,${at}`)
      if (!popup) return ids.slice(i)
    }
    return []
  }
  /**
   * Chrome drops a framed panel's messages to the shell while the shell opens a window, so a panel
   * that signed in meanwhile may never have reported it. Once the windows are open, each reports again.
   */
  const reportAgain = (ids: string[]) =>
    setTimeout(() => {
      const to = ids.filter(takesCommands)
      if (to.length) broker.send("shell.command", { command: "report-status" }, to.map((id) => PanelId.parse(id)))
    })
  /**
   * No sign-out command goes with the windows: Chrome forwards a cross-site postMessage only once
   * this click's task ends, after every window.open, so a sign-out reached most frames after their
   * window had signed them in. Each frame ends its old session itself when its code arrives.
   */
  const switchPersona = (persona: string) => {
    const targets = panels.filter((p) => presence.get(p.id)?.link !== "offline" && states.get(p.id)?.phase === "connected").map((p) => p.id)
    const blocked = openSignIns(targets, persona)
    reportAgain(targets)
    setPersonaRun({ persona, startedAt: Date.now(), targets, blocked })
  }
  const continueSignIns = () => {
    if (!personaRun?.blocked.length) return
    reportAgain(personaRun.blocked)
    setPersonaRun({ ...personaRun, blocked: openSignIns(personaRun.blocked, personaRun.persona) })
  }
  const signEveryoneOut = () => {
    const ids = panels.filter((p) => {
      const s = states.get(p.id)
      return s?.phase === "connected" && s.manifest.subscribes.includes("shell.command")
    })
    if (ids.length) broker.send("shell.command", { command: "sign-out" }, ids.map((p) => PanelId.parse(p.id)))
    setPersonaRun(null)
    setQuickSent(new Map())
    if (settings.quick.active) setQuick({ ...settings.quick, active: false })
  }

  // ---- quick sign-in: the shell names a persona; each app signs itself in, in its frame, through its own server ----
  /** The request each panel was last sent, so the tray shows the app's own answer. */
  const [quickSent, setQuickSent] = useState<Map<string, MessageId>>(new Map())
  const setQuick = (quick: QuickSignIn) => onSettings({ ...settings, quick })
  const takesCommands = (id: string) => {
    const s = states.get(id)
    return presence.get(id)?.link !== "offline" && s?.phase === "connected" && s.manifest.subscribes.includes("shell.command")
  }
  function quickSignIn(ids: string[], quick: QuickSignIn) {
    const sent = ids.map((id) => [id, broker.send("shell.command", { command: "sign-in", persona: quickPersona(quick, id) }, [PanelId.parse(id)]).id] as const)
    setQuickSent((m) => new Map([...m, ...sent]))
  }
  /**
   * Ready signs every panel in as the top bar's persona, each through its own server in its frame;
   * Required ends every session through each app's own server, so each app shows its own sign-in.
   */
  const setSignInMode = (mode: SignInMode) => {
    storeSignInMode(mode)
    if (mode === "ready") {
      const next = { ...settings.quick, on: true, active: true }
      setQuick(next)
      quickSignIn(panels.map((p) => p.id).filter(takesCommands), next)
      return
    }
    const ids = panels.map((p) => p.id).filter(takesCommands)
    if (ids.length) broker.send("shell.command", { command: "sign-out" }, ids.map((id) => PanelId.parse(id)))
    setPersonaRun(null)
    setQuickSent(new Map())
    setQuick({ ...settings.quick, on: false, active: false })
  }
  /** The top bar's switcher: every panel signs in again as this persona; a per-app override gives way. */
  const switchEveryone = (persona: PersonaKey) => {
    const next = { ...settings.quick, persona, overrides: {}, active: true }
    setQuick(next)
    quickSignIn(panels.map((p) => p.id).filter(takesCommands), next)
  }
  const quickControls: QuickControls = {
    toggle: (on) => setSignInMode(on ? "ready" : "required"),
    persona: (persona) => setQuick({ ...settings.quick, persona }),
    signInAll: () => {
      const next = { ...settings.quick, active: true }
      setQuick(next)
      quickSignIn(panels.map((p) => p.id).filter(takesCommands), next)
    },
    override: (id: string, persona: PersonaKey) => {
      const overrides = { ...settings.quick.overrides, [id]: persona }
      if (persona === settings.quick.persona) delete overrides[id]
      const next = { ...settings.quick, overrides }
      setQuick(next)
      if (takesCommands(id)) quickSignIn([id], next)
    },
  }
  const quickResults = new Map([...quickSent].map(([id, request]) => [id, results.get(request) ?? null]))
  /** The persona the top bar names, while every panel is signed in as it by default. */
  const topPersona = settings.quick.on && settings.quick.active ? PERSONAS.find((p) => p.key === settings.quick.persona)!.label : null
  const signInFailures = new Map([...quickResults].flatMap(([id, r]) => (r && !r.ok ? [[id, r.reason] as const] : [])))

  // ---- the guided demo: it acts only through the shell's own actions ----
  const [shareOpened, setShareOpened] = useState(0)
  const guideHost: GuideHost = {
    uc,
    showUseCase: switchTo,
    opening: (id) => openings.current.has(id),
    context: shared,
    select: (at) => broker.select({ target: at.target, ...(at.attribute ? { attribute: at.attribute } : {}) }).id,
    topPersona: settings.quick.on && settings.quick.active ? settings.quick.persona : null,
    switchPersona: switchEveryone,
    sessionOf: (id) => {
      const s = states.get(id)
      return s?.phase === "connected" && s.status?.auth.state === "signed-in" ? s.status.auth.persona.displayName : null
    },
    broker,
    log: snapshot.log,
    states,
    frames,
    allowlist,
    shareOpened,
  }
  const guide = useGuide(guideHost)
  const guideOn = !!guide.run && !guide.run.finished
  /** Escape: the intro card, then the guide's list, then the callout. */
  const guideEscape = () => {
    if (guide.intro) guide.closeIntro()
    else if (guide.drawer) guide.setDrawer(false)
    else if (guideOn) guide.hideCallout()
  }

  // ---- keys: "/" and Cmd+K or Ctrl+K focus the command bar, 1 to 5 switch use case, the tray shortcut toggles the tray.
  // Pressed in the shell they arrive here; pressed inside a panel, as a shell.shortcut message. ----
  const inputRef = useRef<HTMLInputElement>(null)
  function runShortcut(shortcut: Shortcut["shortcut"]) {
    if (shortcut === "presenter-tray") onTray(!trayOpen)
    else if (shortcut === "command-bar") {
      inputRef.current?.focus()
      inputRef.current?.select()
    } else if (shortcut === "escape") {
      // A drag's Escape pressed inside a panel is the drag's, as it is in the shell: bindDrag hears it on the document.
      if (document.querySelector(".stage[data-dragging]")) document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }))
      else guideEscape()
    } else switchTo(USE_CASES[Number(shortcut.slice(-1)) - 1]!.id)
  }
  const onKey = useEffectEvent((e: KeyboardEvent) => {
    if (isTrayShortcut(e)) {
      e.preventDefault()
      runShortcut("presenter-tray")
      return
    }
    if (isSearchChord(e)) {
      e.preventDefault()
      if (!e.repeat) runShortcut("command-bar")
      return
    }
    const t = e.target as HTMLElement | null
    if (e.metaKey || e.ctrlKey || e.altKey || t?.closest("input, textarea, [contenteditable]")) return
    // Escape in an open list (the tray's persona pickers) closes the list, not the tray.
    if (e.key === "Escape" && trayOpen && !t?.closest(OPEN_LIST)) onTray(false)
    else if (e.key === "Escape" && !t?.closest(OPEN_LIST)) guideEscape()
    // The guide's arrows, while focus is in the shell and not in a control that uses them.
    else if (guideOn && (e.key === "ArrowRight" || e.key === "ArrowLeft") && !t?.closest(`.tray, .gdrawer, ${OPEN_LIST}, [role="tablist"], [role="radiogroup"], [role="slider"], [role="separator"]`)) {
      e.preventDefault()
      guide.go({ kind: e.key === "ArrowRight" ? "next" : "back" })
    } else if (e.key === "/") {
      e.preventDefault()
      runShortcut("command-bar")
    } else if (/^[1-5]$/.test(e.key) && !t?.closest(".tray")) {
      runShortcut(`use-case-${e.key}` as Shortcut["shortcut"])
    }
  })
  useEffect(() => {
    const listener = (e: KeyboardEvent) => onKey(e)
    addEventListener("keydown", listener)
    return () => removeEventListener("keydown", listener)
  }, [])

  // ---- the backbone index for the command bar ----
  const [index, setIndex] = useState<TagIndex | null>(null)
  const [indexError, setIndexError] = useState(false)
  useEffect(() => {
    const gone = new AbortController()
    let timer = 0
    // One failed answer is no outage: asked again after 1, 2, 4 and then every 8 seconds, and said to be unavailable from the second failure until it answers.
    const ask = async (failures: number) => {
      try {
        const r = await fetch("/api/backbone", { signal: gone.signal })
        if (!r.ok) throw new Error(String(r.status))
        setIndex(buildIndex((await r.json()) as IndexPayload))
        setIndexError(false)
      } catch {
        if (gone.signal.aborted) return
        if (failures) setIndexError(true)
        timer = window.setTimeout(() => void ask(failures + 1), Math.min(8000, 1000 * 2 ** failures))
      }
    }
    void ask(0)
    return () => {
      gone.abort()
      clearTimeout(timer)
    }
  }, [])

  if (allowlist.length === 0) {
    return <p className="p-4 text-sm">No panels registered. Set REGISTER_ORIGIN.</p>
  }

  const tree = trees[uc]
  const visible = new Set(tree ? leaves(tree) : [])
  const offStage = allowlist.filter((p) => !visible.has(p.id))
  const chips = new Map<string, Chip>(
    panels.map((p) => {
      const here = presence.get(p.id)
      return [p.id, chipFor(p.id, view, states.get(p.id), here?.since, here?.link === "offline")]
    })
  )
  const toPreset = sameTree(tree, presets[uc]) ? null : stageActions.reset
  const stageOrder = (tree ? leaves(tree) : []).flatMap((id) => allowlist.filter((p) => p.id === id))
  return (
    <div className="shell" style={{ "--h-steps": guide.run ? "33px" : "0px" } as CSSProperties}>
      <header className="top">
        {/* Three clicks on the mark open the presenter tray: the pointer's hidden way in. */}
        <div className="brand" onClick={(e) => e.detail === 3 && onTray(!trayOpen)}>
          <span className="brand-mark" aria-hidden>
            <i />
            <i />
            <i />
            <i />
          </span>
          <span className="brand-name">capitcalc</span>
        </div>
        <Switcher active={uc} trees={trees} onSwitch={switchTo} />
        <CommandBar
          inputRef={inputRef}
          index={index}
          indexError={indexError}
          pills={pills}
          audience={panels.length}
          onCommit={commit}
          onPick={(pill) => pill.target && select(pill.target, pill.via)}
          onClear={clearContext}
          onDrop={(pill) => setPills((p) => drop(p, pill))}
          syncRow={<SyncRow panels={stageOrder} chips={chips} />}
        />
        <GuideButton guide={guide} />
        {settings.quick.on && <PersonaSwitcher persona={settings.quick.persona} onChange={switchEveryone} />}
        <AddPanel candidates={offStage} states={states} useCase={useCase} onAdd={stageActions.add} onReset={toPreset} />
        <ShareContext uc={uc} pills={pills} onOpen={() => setShareOpened((n) => n + 1)} />
        <SettingsButton mode={settings.quick.on ? "ready" : "required"} onMode={setSignInMode} />
      </header>
      <div className="stepbar-slot">
        <StepBar guide={guide} />
      </div>
      <Stage
        allowlist={allowlist}
        mounted={mounted}
        states={states}
        health={health}
        presence={presence}
        load={load}
        view={view}
        chips={chips}
        spot={guide.view.spot}
        persona={topPersona}
        signInFailures={signInFailures}
        sources={sources}
        tree={tree}
        useCase={useCase}
        motion={motion}
        frames={frames}
        offStage={offStage}
        onRemove={stageActions.remove}
        onReplace={stageActions.replace}
        onResize={stageActions.resize}
        onMove={stageActions.move}
        onReset={toPreset}
        preset={presets[uc]}
      />
      <Drawer
        open={drawer.open}
        tab={drawer.tab}
        onToggle={toggleDrawer}
        allowlist={allowlist}
        panels={panels}
        states={states}
        health={health}
        snapshot={snapshot}
        view={view}
        registry={{ visible, useCase, onboardings, changes }}
      />
      <Toasts />
      <GuideLayer guide={guide} frames={frames} />
      <GuideDrawer guide={guide} />
      <IntroCard guide={guide} panelsOf={(id) => (trees[id] ? leaves(trees[id]!).length : 0)} />
      {trayOpen && (
        <Tray
          onClose={() => onTray(false)}
          panels={panels}
          states={states}
          presence={presence}
          personaRun={personaRun}
          onPersona={switchPersona}
          onContinue={continueSignIns}
          onSignOut={signEveryoneOut}
          quick={settings.quick}
          quickResults={quickResults}
          onQuick={quickControls}
          reset={reset}
          onReset={onReset}
          onLink={setLink}
          sources={sources}
          onSources={onSources}
        />
      )}
    </div>
  )
}

export type CommandOutcome = Extract<Extract<LogEntry, { kind: "relayed" }>["envelope"], { topic: "command.result" }>["payload"]

function commandResults(log: ReadonlyArray<LogEntry>): Map<string, CommandOutcome> {
  const out = new Map<string, CommandOutcome>()
  for (const e of log) if (e.kind === "relayed" && e.envelope.topic === "command.result") out.set(e.envelope.payload.request, e.envelope.payload)
  return out
}
