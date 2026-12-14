"use client"

import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState, useSyncExternalStore } from "react"
import { createBroker, PanelId, TagId, type BrokerSnapshot, type LogEntry, type MessageId, type PersonaKey, type SelectionTarget, type Shortcut } from "@capitcalc/contract"

import { CommandBar } from "@/app/command-bar"
import { ShareContext, useRestoreContext } from "@/app/context-link"
import { Drawer, type DrawerTab } from "@/app/drawer"
import { Stage, type LayoutMotion } from "@/app/stage"
import { Switcher } from "@/app/switcher"
import { OPEN_LIST, Tray, type PersonaRun, type QuickControls, type ResetRun } from "@/app/tray"
import { contextView } from "@/lib/context"
import { leaves, USE_CASES, type UseCaseId } from "@/lib/layout"
import { advance, drop, miss, NO_PILLS, type Pills } from "@/lib/pills"
import { DEGRADED_DELAY_MS, effectiveState, healthOf, lastHello, type Link, type Presence } from "@/lib/presence"
import { addPanel, presetTrees, removePanel, replacePanel, type Trees } from "@/lib/registry"
import { buildIndex, type Hit, type IndexPayload, type TagIndex } from "@/lib/search"
import { quickPersona, type QuickSignIn, type ShellSettings } from "@/lib/settings"

export interface PanelEntry {
  id: string
  title: string
  origin: string
  /** The narrowest width the app's own layout holds at; a narrower slot scales the frame. */
  minWidth: number
}

/** One panel joining the workspace, timed from the moment it was added to its first synced event. */
export interface Onboarding {
  id: string
  /** The panel it replaced, if it took another's place. */
  replaced?: string
  startedAt: number
}

/** A registry change, kept to show that it touched no other panel. */
export interface RegistryChange {
  kind: "add" | "remove" | "replace"
  id: string
  replaced?: string
  at: number
  /** The other panels in the workspace at that moment. */
  others: string[]
}

const EMPTY: BrokerSnapshot = { panels: [], log: [] }
/** The presenter tray's shortcut, the same one every panel names to the shell. */
export const isTrayShortcut = (e: KeyboardEvent) => (e.ctrlKey || e.metaKey) && e.shiftKey && !e.altKey && e.code === "Period"

export function Workspace({
  allowlist,
  settings,
  onSettings,
  trayOpen,
  onTray,
  resetId,
  onReset,
}: {
  /** Every panel the workspace may frame: its exact origin is on the broker's allowlist. */
  allowlist: PanelEntry[]
  settings: ShellSettings
  onSettings: (next: ShellSettings) => void
  trayOpen: boolean
  onTray: (open: boolean) => void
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

  // ---- the registry: which allowlisted panels are in the workspace, and each one's link ----
  const [inWorkspace, setInWorkspace] = useState<string[]>(() => allowlist.map((p) => p.id))
  const panels = useMemo(() => allowlist.filter((p) => inWorkspace.includes(p.id)), [allowlist, inWorkspace])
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
  const hellos = useMemo(() => lastHello(snapshot.log), [snapshot.log])

  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 5_000)
    return () => clearInterval(t)
  }, [])
  const states = useMemo(() => new Map(panels.map((p) => [p.id, effectiveState(snapshot, hellos, p.id, presence.get(p.id))])), [panels, snapshot, hellos, presence])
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

  const [trees, setTrees] = useState<Trees>(() => presetTrees(new Set(allowlist.map((p) => p.id))))
  const [uc, setUc] = useState<UseCaseId>("uc0")
  const [drawer, setDrawer] = useState<{ open: boolean; tab: DrawerTab }>({ open: false, tab: "log" })
  const [motion, setMotion] = useState<LayoutMotion>({ seq: 0, animate: false })
  /** Asks the stage to animate the next layout change, unless the keyboard made it. */
  const requestMotion = () => setMotion((m) => ({ seq: m.seq + 1, animate: document.documentElement.dataset.input !== "key" }))
  const switchTo = (id: UseCaseId) => {
    if (id === uc) return
    requestMotion()
    setUc(id)
  }
  /** The drawer moves alone: the panels make room once it has landed, and take it back as it leaves. */
  const toggleDrawer = (tab?: DrawerTab) => setDrawer({ open: !drawer.open || (tab !== undefined && tab !== drawer.tab), tab: tab ?? drawer.tab })

  // ---- registry changes: add, remove, replace; the rest of the workspace is not touched ----
  const [onboardings, setOnboardings] = useState<Onboarding[]>([])
  const [changes, setChanges] = useState<RegistryChange[]>([])
  const present = useMemo(() => new Set(inWorkspace), [inWorkspace])
  const record = (kind: RegistryChange["kind"], id: string, replaced?: string) => {
    const at = Date.now()
    setChanges((list) => [...list, { kind, id, replaced, at, others: inWorkspace.filter((p) => p !== id && p !== replaced) }])
    return at
  }
  const join = (id: string, at: number, replaced?: string) => {
    setPresence((m) => new Map(m).set(id, { since: at, link: "live" }))
    setOnboardings((list) => [...list, { id, replaced, startedAt: at }])
  }
  const registry = {
    /** Onto the stage of the use case on screen; a panel not yet in the workspace joins it and is timed. */
    add(id: string) {
      const at = record("add", id)
      requestMotion()
      setTrees((t) => addPanel(t, present, id, uc))
      if (present.has(id)) return
      setInWorkspace((list) => [...list, id])
      join(id, at)
    },
    remove(id: string) {
      if (!present.has(id)) return
      record("remove", id)
      requestMotion()
      setTrees((t) => removePanel(t, id))
      setInWorkspace((list) => list.filter((p) => p !== id))
    },
    replace(outgoing: string, incoming: string) {
      if (!present.has(outgoing) || outgoing === incoming) return
      const at = record("replace", incoming, outgoing)
      requestMotion()
      setTrees((t) => replacePanel(t, present, outgoing, incoming, uc))
      setInWorkspace((list) => [...list.filter((p) => p !== outgoing && p !== incoming), incoming])
      if (!present.has(incoming)) join(incoming, at, outgoing)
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

  useRestoreContext({ snapshot, onUseCase: setUc, onSelect: select })

  // ---- a panel that (re)joins: the held context is delivered to it, and a reset asks it back to its seed ----
  const greeted = useRef(new Set<string>())
  const [resetSent, setResetSent] = useState<Map<string, { request: MessageId }>>(new Map())
  const [resetSkipped, setResetSkipped] = useState<Set<string>>(new Set())
  const reloaded = useRef(new Set<string>())
  const lastShortcut = useRef<string | null>(null)
  /** Runs on every message the broker logs; reads the log fresh, not the last render's. */
  const onLog = useEffectEvent(() => {
    const fresh = broker.getSnapshot()
    const freshHellos = lastHello(fresh.log)
    const current = contextView(fresh.log, redelivered).sync
    for (const panel of panels) {
      const p = presence.get(panel.id)
      const state = effectiveState(fresh, freshHellos, panel.id, p)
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

  // ---- personas: each app signs out through its own server, then signs in through its own popup ----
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
  const switchPersona = (persona: string) => {
    const targets = panels.filter((p) => presence.get(p.id)?.link !== "offline" && states.get(p.id)?.phase === "connected").map((p) => p.id)
    const commandable = targets.filter((id) => {
      const s = states.get(id)
      return s?.phase === "connected" && s.manifest.subscribes.includes("shell.command")
    })
    const signOut = commandable.length ? broker.send("shell.command", { command: "sign-out" }, commandable.map((id) => PanelId.parse(id))) : null
    const blocked = openSignIns(targets, persona)
    setPersonaRun({ persona, startedAt: Date.now(), targets, blocked, signOut: signOut?.id ?? null })
  }
  const continueSignIns = () => {
    if (!personaRun?.blocked.length) return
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
  const quickControls: QuickControls = {
    toggle: (on) => {
      setQuick({ ...settings.quick, on, active: on && settings.quick.active })
      if (!on) setQuickSent(new Map())
    },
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

  // ---- keys: "/" focuses the command bar, 1 to 5 switch use case, the tray shortcut toggles the tray.
  // Pressed in the shell they arrive here; pressed inside a panel, as a shell.shortcut message. ----
  const barRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  function runShortcut(shortcut: Shortcut["shortcut"]) {
    if (shortcut === "presenter-tray") onTray(!trayOpen)
    else if (shortcut === "command-bar") inputRef.current?.focus()
    else switchTo(USE_CASES[Number(shortcut.slice(-1)) - 1]!.id)
  }
  const onKey = useEffectEvent((e: KeyboardEvent) => {
    if (isTrayShortcut(e)) {
      e.preventDefault()
      runShortcut("presenter-tray")
      return
    }
    const t = e.target as HTMLElement | null
    if (e.metaKey || e.ctrlKey || e.altKey || t?.closest("input, textarea, [contenteditable]")) return
    // Escape in an open list (the tray's persona pickers) closes the list, not the tray.
    if (e.key === "Escape" && trayOpen && !t?.closest(OPEN_LIST)) onTray(false)
    else if (e.key === "/") {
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
    let live = true
    fetch("/api/backbone")
      .then((r) => (r.ok ? (r.json() as Promise<IndexPayload>) : Promise.reject(new Error(String(r.status)))))
      .then((payload) => live && setIndex(buildIndex(payload)))
      .catch(() => live && setIndexError(true))
    return () => {
      live = false
    }
  }, [])

  if (allowlist.length === 0) {
    return <p className="p-4 text-sm">No panels registered. Set REGISTER_ORIGIN.</p>
  }

  const tree = trees[uc]
  const visible = new Set(tree ? leaves(tree) : [])
  return (
    <div className="shell">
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
          ref={barRef}
          inputRef={inputRef}
          index={index}
          indexError={indexError}
          pills={pills}
          audience={panels.length}
          onCommit={commit}
          onPick={(pill) => pill.target && select(pill.target, pill.via)}
          onDrop={(pill) => setPills((p) => drop(p, pill))}
        />
        <ShareContext uc={uc} pills={pills} />
      </header>
      <Stage
        panels={panels}
        states={states}
        health={health}
        presence={presence}
        load={load}
        view={view}
        tree={tree}
        useCase={USE_CASES.find((u) => u.id === uc)!}
        motion={motion}
        settings={settings}
        frames={frames}
        barRef={barRef}
        onResize={(next) => setTrees((all) => ({ ...all, [uc]: next }))}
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
        registry={{ ...registry, visible, useCase: USE_CASES.find((u) => u.id === uc)!, onboardings, changes }}
      />
      {trayOpen && (
        <Tray
          onClose={() => onTray(false)}
          panels={panels}
          states={states}
          presence={presence}
          settings={settings}
          onSettings={onSettings}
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
