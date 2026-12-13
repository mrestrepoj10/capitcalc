"use client"

import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState, useSyncExternalStore } from "react"
import { createBroker, PanelId, TagId, type BrokerSnapshot, type SelectionTarget } from "@capitcalc/contract"

import { CommandBar, type Pill } from "@/app/command-bar"
import { ShareContext, useRestoreContext } from "@/app/context-link"
import { Drawer, type DrawerTab } from "@/app/drawer"
import { Stage, type LayoutMotion } from "@/app/stage"
import { Switcher } from "@/app/switcher"
import { contextView } from "@/lib/context"
import { prune, USE_CASES, type LayoutNode, type UseCaseId } from "@/lib/layout"
import { buildIndex, type Hit, type IndexPayload, type TagIndex } from "@/lib/search"
import { DEFAULT_SETTINGS, type ShellSettings } from "@/lib/settings"

export interface PanelEntry {
  id: string
  title: string
  origin: string
  /** The narrowest width the app's own layout holds at; a narrower slot scales the frame. */
  minWidth: number
}

const EMPTY: BrokerSnapshot = { panels: [], log: [] }
const PILLS_KEPT = 3

const sameTarget = (a: SelectionTarget | null, b: SelectionTarget | null) => !!a && !!b && a.kind === b.kind && a.id === b.id

export function Workspace({ panels }: { panels: PanelEntry[] }) {
  const frames = useRef(new Map<string, HTMLIFrameElement>())
  const broker = useMemo(
    () =>
      createBroker(
        panels.map((panel) => ({
          id: PanelId.parse(panel.id),
          origin: panel.origin,
          frame: () => frames.current.get(panel.id)?.contentWindow ?? null,
        }))
      ),
    [panels]
  )
  // Frames load only after the broker listens, so no panel.hello is lost.
  useEffect(() => {
    const stop = broker.listen(window)
    for (const panel of panels) {
      const frame = frames.current.get(panel.id)
      if (frame && !frame.getAttribute("src")) frame.src = panel.origin + "/"
    }
    return stop
  }, [broker, panels])
  const snapshot = useSyncExternalStore(broker.subscribe, broker.getSnapshot, () => EMPTY)
  const view = useMemo(() => contextView(snapshot.log), [snapshot.log])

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

  const present = useMemo(() => new Set(panels.map((p) => p.id)), [panels])
  const [trees, setTrees] = useState(() => Object.fromEntries(USE_CASES.map((uc) => [uc.id, prune(uc.tree, present)])) as Record<UseCaseId, LayoutNode | null>)
  const [uc, setUc] = useState<UseCaseId>("uc0")
  const [drawer, setDrawer] = useState<{ open: boolean; tab: DrawerTab }>({ open: false, tab: "log" })
  const [settings] = useState<ShellSettings>(DEFAULT_SETTINGS)
  const [motion, setMotion] = useState<LayoutMotion>({ seq: 0, animate: false })
  /** Asks the stage to animate the next layout change, unless the keyboard made it. */
  const requestMotion = () => setMotion((m) => ({ seq: m.seq + 1, animate: document.documentElement.dataset.input !== "key" }))
  const switchTo = (id: UseCaseId) => {
    if (id === uc) return
    requestMotion()
    setUc(id)
  }
  const toggleDrawer = (tab?: DrawerTab) => {
    const open = !drawer.open || (tab !== undefined && tab !== drawer.tab)
    if (open !== drawer.open) requestMotion()
    setDrawer({ open, tab: tab ?? drawer.tab })
  }

  // ---- context: pills in the command bar, broadcasts through the broker ----
  const [pills, setPills] = useState<Pill[]>([])
  const nextKey = useRef(0)
  const keep = (list: Pill[]) => {
    const tagged = list.filter((p) => p.target)
    const drop = new Set(tagged.slice(0, Math.max(0, tagged.length - PILLS_KEPT)))
    return list.filter((p) => !drop.has(p)).slice(-PILLS_KEPT - 1)
  }
  const select = useCallback(
    (target: SelectionTarget, via?: string) => {
      setPills((list) => {
        const rest = list.filter((p) => !sameTarget(p.target, target))
        const existing = list.find((p) => sameTarget(p.target, target))
        return keep([...rest, { key: existing?.key ?? nextKey.current++, target, text: target.id, via: via ?? existing?.via }])
      })
      broker.select({ target, ...(via ? { resolvedFrom: via } : {}) })
    },
    [broker]
  )
  const commit = (hit: Hit | null, text: string) => {
    if (!hit) {
      setPills((list) => keep([...list, { key: nextKey.current++, target: null, text: text.trim().toUpperCase() }]))
      return
    }
    select({ kind: "tag", id: TagId.parse(hit.entry.tag) }, hit.alias?.text)
  }
  // A selection made inside a panel becomes a pill too, with the panel's own name for it.
  const sync = view.sync
  useEffect(() => {
    if (!sync) return
    setPills((list) => (list.some((p) => sameTarget(p.target, sync.target)) ? list : keep([...list, { key: nextKey.current++, target: sync.target, text: sync.target.id, via: sync.resolvedFrom }])))
  }, [sync])

  useRestoreContext({ snapshot, onUseCase: setUc, onSelect: select })

  const barRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  // "/" focuses the command bar; 1 to 5 switch use case, with no motion.
  const onKey = useEffectEvent((e: KeyboardEvent) => {
    const t = e.target as HTMLElement | null
    if (e.metaKey || e.ctrlKey || e.altKey || t?.closest("input, textarea, [contenteditable]")) return
    if (e.key === "/") {
      e.preventDefault()
      inputRef.current?.focus()
    } else if (/^[1-5]$/.test(e.key)) {
      switchTo(USE_CASES[Number(e.key) - 1]!.id)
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

  if (panels.length === 0) {
    return <p className="p-4 text-sm">No panels registered. Set REGISTER_ORIGIN.</p>
  }

  const tree = trees[uc]
  return (
    <div className="shell">
      <header className="top">
        <div className="brand">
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
          active={sync?.target ?? null}
          audience={panels.length}
          onCommit={commit}
          onPick={(pill) => pill.target && select(pill.target, pill.via)}
          onDrop={(pill) => setPills((list) => list.filter((p) => p !== pill))}
        />
        <ShareContext uc={uc} target={sync?.target ?? null} />
      </header>
      <Stage
        panels={panels}
        snapshot={snapshot}
        view={view}
        tree={tree}
        useCase={USE_CASES.find((u) => u.id === uc)!}
        motion={motion}
        settings={settings}
        frames={frames}
        barRef={barRef}
        onResize={(next) => setTrees((all) => ({ ...all, [uc]: next }))}
      />
      <Drawer open={drawer.open} tab={drawer.tab} onToggle={toggleDrawer} panels={panels} snapshot={snapshot} view={view} />
    </div>
  )
}
