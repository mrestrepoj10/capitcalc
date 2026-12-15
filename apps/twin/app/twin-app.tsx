"use client"

import { ActivityId, AttributeKey, DocumentId, TagId, type PanelStatus, type SelectionTarget, type View } from "@capitcalc/contract"
import { usePanel, usePopupSignIn, type SelectResult, type SessionView } from "@capitcalc/pims-ui"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"

import { Banner, ContextCard, FocusChip, MarkRows, ModelBrowser, OverlayLegend, Picker, SceneLabels, SearchBox, SignedOut, Toolbar, writeMarks, writeTally, type Focus, type SceneLabel, type ShownOverlay } from "@/app/overlays"
import { ScheduleReview, Scrubber, type FramePaint } from "@/app/scrubber"
import { getJson } from "@/lib/fetch"
import {
  colourer,
  framedSubsystems,
  OVERLAYS,
  overlayIds,
  resolveScope,
  scopeSubsystems,
  statusFunction,
  tally,
  unmodelledRefs,
  withinSystem,
  type OverlayData,
  type OverlayId,
  type Scope,
} from "@/lib/overlays"
import {
  differences,
  MARK_KINDS,
  markOf,
  MARKS,
  marksAt,
  paintSignature,
  statusAt,
  type MarkKind,
  type Marks,
  type Review,
  type ScheduleVersion,
  type Timeline,
  type VersionKey,
  type When,
} from "@/lib/schedule"
import { SIGNIN_MESSAGE } from "@/lib/signin"
import type { Lookup, ModelInfo, TagRecord, Viewpoint } from "@/lib/types"
import { readViewerPrefs, setViewerPrefs, useViewerPrefs } from "@/lib/viewer-prefs"
import { createScene, type Group, type Motion, type PaintTiming, type Scene, type WorldBox } from "@/lib/viewer/scene"

/** The view the model opens on and Home returns to: the station, where the UC0 pumps are. */
const HOME_VIEW = "station"

type Load = { state: "idle" } | { state: "loading" } | { state: "ready"; tags: number } | { state: "error"; message: string }
type Card = { tag: string; x: number; y: number; record: TagRecord | null; error: string | null }
/** What the model can show for the shared context. */
type Shown = { kind: "tag" | "system" | "activity"; id: string }

const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches
const tagId = (tag: string) => TagId.parse(tag)

/** The scenario the guide's story compares with (RFP 3.3 steps 3 to 6). */
const GUIDE_SCENARIO: VersionKey = "S1"

export function TwinApp({
  shellOrigin,
  initialSession,
  initialModel,
  initialTag,
}: {
  shellOrigin: string | null
  initialSession: SessionView
  initialModel: ModelInfo | null
  initialTag: string | null
}) {
  const [session, setSession] = useState(initialSession)
  const [model, setModel] = useState(initialModel)
  const [load, setLoad] = useState<Load>({ state: "idle" })
  const [focus, setFocus] = useState<Focus | null>(null)
  const [banner, setBanner] = useState<string | null>(null)
  const [picker, setPicker] = useState<{ alias: string; tags: { tag: string; description: string }[] } | null>(null)
  const [card, setCard] = useState<Card | null>(null)
  const [open, setOpen] = useState<"browser" | "search" | null>(null)
  const [view, setView] = useState<string>(HOME_VIEW)
  const prefs = useViewerPrefs()
  const signedIn = session.state === "signed-in"

  const slot = useRef<HTMLDivElement>(null)
  const scene = useRef<Promise<Scene | null> | null>(null)
  const turn = useRef(0)
  const pending = useRef<Shown | null>(initialTag ? { kind: "tag", id: initialTag } : null)
  /** The context the model last showed, shown again when a new session signs in. */
  const last = useRef<Shown | null>(initialTag ? { kind: "tag", id: initialTag } : null)
  /** Takes off an overlay a system context opened once the context moves outside that system (set below). */
  const follow = useRef<(subsystem: string | null) => void>(() => {})
  const [overlay, setOverlay] = useState<ShownOverlay | null>(null)
  const overlayTurn = useRef(0)
  /** The scope of the overlay last asked for, painted yet or not; null once it is taken off. */
  const overlayAsked = useRef<Scope | null>(null)
  const overlayData = useRef(new Map<OverlayId, Promise<OverlayData | null>>())
  /** What the shell shows: the use case on screen, and whether this panel is on its stage. */
  const shellView = useRef<View | null>(null)
  /** The loaded scene, for reads during render (the chip's status). */
  const [ready, setReady] = useState<Scene | null>(null)
  /** The overlay as last painted, for the timeline's frames, which run outside React. */
  const shown = useRef<ShownOverlay | null>(null)
  /** The fingerprint of the timeline's last paint: a frame with the same one paints nothing. */
  const painted = useRef<string | null>(null)
  const legend = useRef<HTMLElement>(null)
  const [compare, setCompare] = useState<VersionKey | null>(null)
  /** The conflict picked in the 4D review, and the look-ahead window while it shows. */
  const [conflictPick, setConflictPick] = useState<string | null>(null)
  const [lookAhead, setLookAhead] = useState<Review["window"]>(null)
  /** The review as last rendered, for the timeline's frames, which run outside React. */
  const review = useRef<Review>({ compare: null, conflict: null, window: null })

  const loadOverlay = useCallback((id: OverlayId): Promise<OverlayData | null> => {
    let data = overlayData.current.get(id)
    if (!data) {
      data = getJson<OverlayData>(`/api/overlays/${id}`).then((res) => (res.ok ? res.body : null))
      overlayData.current.set(id, data)
      void data.then((body) => {
        if (!body) overlayData.current.delete(id)
      })
    }
    return data
  }, [])

  const commitOverlay = useCallback((next: ShownOverlay | null) => {
    shown.current = next
    setOverlay(next)
  }, [])

  const status: PanelStatus = {
    auth: signedIn ? { state: "signed-in", persona: { displayName: session.displayName } } : { state: "signed-out" },
    health: load.state === "error" ? "degraded" : "ok",
    ...(model ? { freshness: { syncedAt: model.translatedAt, sourceVersion: model.version } } : {}),
  }

  /**
   * Shows a tag (or what stands for it) in the model and says whether it could. Every
   * entry point comes here: a received selection, a click, the search, the deep link.
   */
  const showTag = useCallback(async (text: string, options: { fly: boolean; since?: number }): Promise<SelectResult> => {
    const since = options.since ?? performance.now()
    const mine = ++turn.current
    const current = () => mine === turn.current
    setPicker(null)
    const loaded = await scene.current
    if (!loaded) return { handled: false, reason: "the 3D model is not loaded" }

    const show = (target: Parameters<Scene["show"]>[0], record: string) =>
      shownBy(loaded.show(target, { fly: options.fly, since, reducedMotion: reducedMotion() }), since, { tag: record }, options.fly)

    // An alias with one tag stands for that tag; the register says the rest.
    let tag = text
    let found: Lookup | null = null
    if (!loaded.has(tag)) {
      const res = await getJson<Lookup>(`/api/tags/${encodeURIComponent(tag)}`)
      if (!res.ok) return { handled: false, reason: res.error }
      found = res.body
      if (found.kind === "alias" && found.tags.length === 1) {
        tag = found.tags[0]!.tag
        const again = loaded.has(tag) ? null : await getJson<Lookup>(`/api/tags/${encodeURIComponent(tag)}`)
        if (again && !again.ok) return { handled: false, reason: again.error }
        found = again?.body ?? null
      }
    }

    if (!found) {
      if (!current()) return { handled: true }
      follow.current(loaded.subsystemOf(tag))
      const objects = loaded.objectsOf(tag)!
      setBanner(null)
      setFocus({ kind: "tag", tag, globalIds: objects.globalIds, nodes: objects.nodes })
      await show({ kind: "tag", tag }, tag)
      return { handled: true }
    }
    if (found.kind === "alias") {
      if (current()) setPicker({ alias: found.alias, tags: found.tags })
      return { handled: false, reason: `alias ${found.alias} matches ${found.tags.length} tags (${found.tags.map((t) => t.tag).join(", ")}); pick one` }
    }
    if (!current()) return { handled: false, reason: "a later selection replaced this one" }
    loaded.clear()
    setFocus(null)
    follow.current(null)
    if (found.kind === "unknown") {
      setBanner(`No tag ${found.text} in the model or the register.`)
      return { handled: false, reason: `no tag ${found.text} in the model or the register` }
    }
    if (found.kind === "outside") {
      const where = found.pidDrawing ? ` on P&ID ${found.pidDrawing}` : ""
      setBanner(`${found.tag} is tagged only${where}: it has no register record and no model object.`)
      return { handled: false, reason: `${found.tag} has no model object; it is tagged only${where}` }
    }
    const record = found.record
    follow.current(record.subsystem.split(" ")[0]!)
    const parent =
      record.parentTag && loaded.has(record.parentTag)
        ? ({ kind: "tag", tag: record.parentTag, via: "parent" } as const)
        : (() => {
            const p = loaded.subsystemParent(record.subsystem)
            return p?.kind === "tag" ? ({ kind: "tag", tag: p.tag, via: "sub-system module" } as const) : p
          })()
    if (!parent) {
      setBanner(`${record.tag} has no model object, and nothing of sub-system ${record.subsystem} is in the model.`)
      return { handled: false, reason: `${record.tag} has no 3D object and its sub-system has none either` }
    }
    if (parent.kind === "tag") {
      const objects = loaded.objectsOf(parent.tag)!
      setBanner(`${record.tag} has no model object. Showing its ${parent.via} ${parent.tag}.`)
      setFocus({ kind: "tag", tag: parent.tag, globalIds: objects.globalIds, nodes: objects.nodes, shownFor: record.tag })
      await show({ kind: "tag", tag: parent.tag }, record.tag)
      return { handled: false, reason: `${record.tag} has no 3D object; showing its ${parent.via} ${parent.tag}` }
    }
    setBanner(`${record.tag} has no model object. Showing sub-system ${record.subsystem}.`)
    setFocus({ kind: "subsystem", subsystem: record.subsystem, nodes: parent.nodes, shownFor: record.tag })
    await show({ kind: "subsystem", subsystem: record.subsystem }, record.tag)
    return { handled: false, reason: `${record.tag} has no 3D object; showing sub-system ${record.subsystem}` }
  }, [])

  /**
   * Paints an overlay over the scope, or takes the overlay off (null). An overlay over time opens
   * on the current schedule at its data date. Says why it could not.
   */
  const showOverlay = useCallback(
    async (id: OverlayId | null, scope: Scope): Promise<string | null> => {
      const mine = ++overlayTurn.current
      overlayAsked.current = id ? scope : null
      const loaded = await scene.current
      if (!loaded) return "the 3D model is not loaded"
      if (!id) {
        const timing = await loaded.paint(null)
        measurePaint(timing, null)
        painted.current = null
        if (mine === overlayTurn.current) commitOverlay(null)
        return null
      }
      const body = await loadOverlay(id)
      if (!body) return `the ${OVERLAYS[id].title.toLowerCase()} could not be loaded`
      if (mine !== overlayTurn.current) return null
      const when: When | null = body.timeline ? { version: "current", day: body.timeline.dataDate } : null
      const status = statusFunction(body, when)
      const marks = body.timeline && when ? marksAt(body.timeline, when, review.current) : null
      const timing = await loaded.paint(marked(colourer(body, status, scope), marks))
      measurePaint(timing, id)
      painted.current = body.timeline && when && marks ? `${paintSignature(body.timeline, when)}|${marks.key}` : null
      if (mine === overlayTurn.current) commitOverlay({ id, data: body, scope, tally: tally(status, scope, loaded.elements, unmodelledRefs(body)), ...(when ? { when } : {}) })
      return null
    },
    [commitOverlay, loadOverlay]
  )

  /**
   * The timeline at a date, painted now: from an animation frame while the scrubber is dragged or
   * playing. Paints and counts only when an installation activity changed state; the legend's
   * counts are written straight into its rows. Null when nothing changed state, so nothing painted.
   */
  const paintWhen = useCallback(
    (when: When): FramePaint | null => {
      const o = shown.current
      const loaded = ready
      if (!o?.data.timeline || !loaded) return null
      const marks = marksAt(o.data.timeline, when, review.current)
      const signature = `${paintSignature(o.data.timeline, when)}|${marks.key}`
      if (signature === painted.current) return null
      painted.current = signature
      const status = statusFunction(o.data, when)
      const timing = loaded.paintNow(marked(colourer(o.data, status, o.scope), marks))
      const counted = performance.now()
      writeTally(legend.current, tally(status, o.scope, loaded.elements, unmodelledRefs(o.data)))
      writeMarks(legend.current, markTally(marks, loaded.elements))
      return { paintMs: timing.set, tallyMs: performance.now() - counted, touched: timing.touched, revealMs: timing.revealMs, shadowMs: timing.shadowMs, shadowTurned: timing.shadowTurned }
    },
    [ready]
  )

  /** A date or version the timeline settles on: painted if it is not yet, then held in React state once. */
  const commitWhen = useCallback(
    (when: When) => {
      const o = shown.current
      if (!o?.data.timeline || !ready) return
      paintWhen(when)
      commitOverlay({ ...o, when, tally: tally(statusFunction(o.data, when), o.scope, ready.elements, unmodelledRefs(o.data)) })
    },
    [paintWhen, commitOverlay, ready]
  )

  /**
   * A system or sub-system from another panel: the overlay that answers a system selection
   * (the one shown, else the first in the table) colours it, and the camera frames it.
   */
  const showSystem = useCallback(
    async (id: string, since: number, fly: boolean): Promise<SelectResult> => {
      const mine = ++turn.current
      setPicker(null)
      const loaded = await scene.current
      if (!loaded || !model) return { handled: false, reason: "the 3D model is not loaded" }
      const scope = resolveScope(id, model.systems)
      if (mine !== turn.current) return { handled: false, reason: "a later selection replaced this one" }
      if (!scope) {
        setBanner(`No system or sub-system ${id} in the completions system.`)
        return { handled: false, reason: `no system or sub-system ${id} in the completions system` }
      }
      const shown = overlay && OVERLAYS[overlay.id].scopedBySystem ? overlay.id : overlayIds.find((o) => OVERLAYS[o].scopedBySystem)
      // RFP 3.2 steps 1 and 2: a sub-system is coloured among its system's, so the one behind stands out against the rest.
      const painted = withinSystem(scope, model.systems)
      setBanner(null)
      setFocus({ kind: "group", scope: painted })
      if (shown) {
        const failed = await showOverlay(shown, painted)
        if (mine !== turn.current) return { handled: false, reason: "a later selection replaced this one" }
        if (failed) return { handled: false, reason: failed }
      }
      await shownBy(loaded.frame({ subsystems: framedSubsystems(painted) }, { fly, since, reducedMotion: reducedMotion() }), since, { system: id }, fly)
      return { handled: true }
    },
    [model, overlay, showOverlay]
  )

  /**
   * A schedule activity from another panel or from the 4D review: the elements of the work pack it
   * installs are selected and flown to; a sub-system activity frames its sub-system; a project-level
   * activity has no model object.
   */
  const showActivity = useCallback(
    async (id: string, since: number, fly: boolean): Promise<SelectResult> => {
      const mine = ++turn.current
      setPicker(null)
      const loaded = await scene.current
      if (!loaded) return { handled: false, reason: "the 3D model is not loaded" }
      const data = await loadOverlay("schedule")
      if (!data?.timeline) return { handled: false, reason: "the schedule could not be loaded" }
      if (mine !== turn.current) return { handled: false, reason: "a later selection replaced this one" }
      const activity = data.timeline.activities[id]
      follow.current(activity?.subsystem ?? null)
      if (!activity) {
        loaded.clear()
        setFocus(null)
        setBanner(`No activity ${id} in the schedule.`)
        return { handled: false, reason: `no activity ${id} in the schedule` }
      }
      if (activity.scope === "project") {
        loaded.clear()
        setFocus(null)
        setBanner(`${id} ${activity.name} is a project-level activity: no model object is linked to it.`)
        return { handled: false, reason: `${id} is a project-level activity; no model object is linked to it` }
      }
      if (activity.scope === "work_pack") {
        const nodes = loaded.workPackNodes(activity.workPack!)
        if (!nodes) {
          loaded.clear()
          setFocus(null)
          setBanner(`${id} installs work pack ${activity.workPack}, which has no model object.`)
          return { handled: false, reason: `${id} installs work pack ${activity.workPack}, which has no model object` }
        }
        setBanner(null)
        setFocus({ kind: "activity", activity: id, name: activity.name, scope: "work_pack", nodes })
        await shownBy(loaded.show({ kind: "workPack", workPack: activity.workPack! }, { fly, since, reducedMotion: reducedMotion() }), since, { activity: id }, fly)
        return { handled: true }
      }
      const nodes = loaded.elements.filter((e) => e.subsystem === activity.subsystem).length
      if (!nodes) {
        loaded.clear()
        setFocus(null)
        setBanner(`${id} is an activity of sub-system ${activity.subsystem}, which has no model object.`)
        return { handled: false, reason: `${id} is an activity of sub-system ${activity.subsystem}, which has no model object` }
      }
      setBanner(null)
      setFocus({ kind: "activity", activity: id, name: activity.name, scope: "subsystem", nodes })
      await shownBy(loaded.frame({ subsystems: [activity.subsystem!] }, { fly, since, reducedMotion: reducedMotion() }), since, { activity: id }, fly)
      return { handled: true }
    },
    [loadOverlay]
  )

  const { broadcast } = usePanel({
    id: "twin",
    title: "3D Model",
    kind: "derived",
    shellOrigin,
    status,
    onSelect: (target: SelectionTarget) => {
      const since = performance.now()
      if (target.kind !== "tag" && target.kind !== "system" && target.kind !== "activity") return { handled: false, reason: `the 3D model does not select by ${target.kind}` }
      last.current = { kind: target.kind, id: target.id }
      if (!signedIn) {
        pending.current = { kind: target.kind, id: target.id }
        return { handled: false, reason: "not signed in to the 3D viewer; selection kept for after sign-in" }
      }
      setCard(null)
      // Zoom to selection off: the selection is shown where the camera is, and the chip offers Go to.
      const fly = readViewerPrefs().zoomToSelection
      if (target.kind === "activity") return showActivity(target.id, since, fly)
      return target.kind === "system" ? showSystem(target.id, since, fly) : showTag(target.id, { fly, since })
    },
    // The camera stays where it is, and so do an overlay opened here and the 4D timeline.
    onClear: () => {
      turn.current++
      pending.current = last.current = null
      setFocus(null)
      setBanner(null)
      setPicker(null)
      setCard(null)
      void scene.current?.then((loaded) => {
        loaded?.halt()
        loaded?.clear()
      })
      if (overlayAsked.current && overlayAsked.current.kind !== "model") void showOverlay(null, { kind: "model" })
    },
    onView: (next) => {
      const was = shellView.current
      shellView.current = next
      void scene.current?.then((s) => s?.setOnScreen(next.onStage))
      // An overlay answers the use case it was opened in: another use case opens on the plain model.
      if (was && was.useCase !== next.useCase && shown.current) {
        if (focus?.kind === "group") setFocus(null)
        void showOverlay(null, { kind: "model" })
      }
    },
    perform: { conflict: performConflict, compare: performCompare },
  })

  const select = useCallback(
    (tag: string, fly: boolean) => {
      setCard(null)
      setOpen(null)
      last.current = { kind: "tag", id: tag }
      void showTag(tag, { fly })
      broadcast({ kind: "tag", id: tagId(tag) })
    },
    [showTag, broadcast]
  )

  const { signIn, signOut, error: signInError } = usePopupSignIn(SIGNIN_MESSAGE, async (next) => {
    setSession(next)
    if (next.state === "signed-out") {
      setModel(null)
      setFocus(null)
      commitOverlay(null)
      setBanner(null)
      setCard(null)
      return
    }
    // A new session shows the context the last one showed, as the register and the DMS do.
    pending.current ??= last.current
    const res = await getJson<ModelInfo>("/api/model")
    if (res.ok) setModel(res.body)
  })

  // One viewer for as long as the session and the model last. Its events reach React once
  // per gesture; the camera never goes through state.
  const pick = useRef<(tag: string | null) => void>(() => {})
  const context = useRef<(tag: string, x: number, y: number) => void>(() => {})
  useEffect(() => {
    pick.current = (tag) => {
      setCard(null)
      if (!tag) {
        turn.current++
        setFocus(null)
        setBanner(null)
        return
      }
      select(tag, false)
    }
    context.current = (tag, x, y) => {
      setOpen(null)
      setCard({ tag, x, y, record: null, error: null })
      void getJson<Lookup>(`/api/tags/${encodeURIComponent(tag)}`).then((res) =>
        setCard((c) =>
          c?.tag !== tag
            ? c
            : res.ok && res.body.kind === "register"
              ? { ...c, record: res.body.record }
              : { ...c, error: res.ok ? `${tag} has no register record.` : res.error }
        )
      )
    }
  })

  useEffect(() => {
    const element = slot.current
    if (!element || !model) return
    let live = true
    setLoad({ state: "loading" })
    const entry = acquireScene(element, model, {
      onPick: (tag) => pick.current(tag),
      onContext: (tag, x, y) => context.current(tag, x, y),
    })
    scene.current = entry.loading
    void entry.loading.then((s) => {
      if (!live) return
      s?.setOnScreen(shellView.current?.onStage ?? true)
      setReady(s)
      setLoad(s ? { state: "ready", tags: s.tagCount } : { state: "error", message: "The 3D model could not be loaded." })
    })
    return () => {
      live = false
      scene.current = null
      setReady(null)
      releaseScene(entry)
    }
  }, [model])

  // A deep-linked tag, or a selection received before sign-in, once the model is in.
  useEffect(() => {
    if (load.state !== "ready" || !pending.current) return
    const target = pending.current
    pending.current = null
    const fly = readViewerPrefs().zoomToSelection
    if (target.kind === "system") void showSystem(target.id, performance.now(), fly)
    else if (target.kind === "activity") void showActivity(target.id, performance.now(), fly)
    else void showTag(target.id, { fly })
  }, [load.state, showTag, showSystem, showActivity])

  useEffect(() => {
    follow.current = (subsystem) => {
      const o = shown.current
      if (o && o.scope.kind !== "model" && !(subsystem && scopeSubsystems(o.scope)!.has(subsystem))) void showOverlay(null, { kind: "model" })
    }
  })

  function toggleOverlay(id: OverlayId) {
    if (overlay?.id === id) {
      if (focus?.kind === "group") setFocus(null)
      void showOverlay(null, { kind: "model" })
      return
    }
    const since = performance.now()
    void showOverlay(id, { kind: "model" }).then(async (failed) => {
      if (failed || !OVERLAYS[id].framesFlagged) return
      // What it flags, as a system selection frames its scope; the selection stays.
      const data = await loadOverlay(id)
      // A frame for the legend to be laid out: the framing keeps clear of it.
      await new Promise((resolve) => requestAnimationFrame(resolve))
      const covered = slot.current && legend.current ? slot.current.clientWidth - legend.current.offsetLeft : 0
      if (data && ready && shown.current?.id === id) void ready.fit({ tags: Object.keys(data.byTag), subsystems: Object.keys(data.bySubsystem) }, { since, reducedMotion: reducedMotion(), covered })
    })
  }

  // The chip names the focused tag's or activity's status while an overlay is shown: the colour is never alone.
  const focusStatus = (() => {
    if (!overlay || !ready) return null
    let key: string | null = null
    if (focus?.kind === "tag") {
      const element = ready.elements.find((e) => e.tag === focus.tag)
      key = element ? statusFunction(overlay.data, overlay.when ?? null)(element) : null
    } else if (focus?.kind === "activity" && overlay.data.timeline && overlay.when) {
      key = statusAt(overlay.data.timeline.activities[focus.activity]!, overlay.when)
    }
    return overlay.data.statuses.find((s) => s.key === key) ?? null
  })()

  const selectActivity = useCallback(
    (id: string) => {
      setCard(null)
      last.current = { kind: "activity", id }
      void showActivity(id, performance.now(), true)
      broadcast({ kind: "activity", id: ActivityId.parse(id) })
    },
    [showActivity, broadcast]
  )
  const timeline = overlay?.data.timeline && overlay.when ? { data: overlay.data.timeline, when: overlay.when } : null

  // The review's choices repaint the timeline at the date it shows, and its frames read them from here.
  useEffect(() => {
    review.current = { compare, conflict: conflictPick, window: lookAhead }
    const o = shown.current
    if (!o?.when || !o.data.timeline) return
    painted.current = null
    commitWhen(o.when)
  }, [compare, conflictPick, lookAhead, commitWhen])

  // The conflict reviewed at the date, where it happens: its objects marked (above), its label, and its
  // temporary works drawn as volumes around the work they serve, labelled demonstration assumptions.
  const marks = timeline && ready ? marksAt(timeline.data, timeline.when, { compare, conflict: conflictPick, window: lookAhead }) : null
  const drawn = marks?.conflict ? `${marks.conflict.id}${marks.resolved ? "r" : ""}` : null
  const data = timeline?.data ?? null
  const version = timeline?.when.version ?? "current"
  const labels = [
    ...(ready && data && drawn ? conflictDrawing(ready, data, drawn, version).labels : []),
    ...(ready && timeline && compare && compare !== timeline.when.version ? differenceLabels(ready, timeline.data, timeline.when, compare) : []),
  ]
  useEffect(() => {
    if (ready) ready.volumes(data && drawn ? conflictDrawing(ready, data, drawn, version).volumes : [])
  }, [ready, data, drawn, version])

  // RFP 3.5 step 1: over the whole model, what the overlay flags is labelled where it is, so the
  // whole-field view says what each flagged cluster is, not only where; the context's is marked.
  const contextTag = focus?.kind === "tag" ? (focus.shownFor ?? focus.tag) : focus?.kind === "subsystem" ? focus.shownFor : null
  const flagged = overlay?.scope.kind === "model" && overlay.data.groups ? overlay.data : null
  const flaggedLabels = useMemo(() => (ready && flagged ? materialLabels(ready, flagged, contextTag) : []), [ready, flagged, contextTag])
  const sceneLabels = flaggedLabels.length ? [...labels, ...flaggedLabels] : labels

  /** A conflict opened in the review: drawn in the model, and the camera frames its work. */
  function reviewConflict(id: string, since: number) {
    setConflictPick(id)
    const t = shown.current?.data.timeline
    const conflict = t?.conflicts.find((c) => c.id === id)
    if (!conflict || !t || !ready) return
    void ready.frame(groupOf(t, conflict.activities), { fly: true, since, reducedMotion: reducedMotion() }).settled.then((t) => {
      if (t.completed) performance.measure("twin:conflict-to-settled", { start: since, duration: t.settled, detail: { conflict: id, steps: t.steps } })
    })
  }

  /** The 4D schedule for what the guide asks of it: shown, standing still, on the current version; with the conflict What-if S1 resolves. */
  async function guideReview() {
    if (shown.current?.id !== "schedule") await showOverlay("schedule", { kind: "model" })
    const playing = document.querySelector<HTMLElement>('[data-guide="play"][aria-pressed="true"]')
    if (playing) {
      playing.click()
      // Its last day is committed on the next render; what the guide asks for comes after it.
      await new Promise((r) => setTimeout(r, 100))
    }
    const now = shown.current
    const t = now?.data.timeline
    const conflict = t?.conflicts.find((c) => c.resolvedBy === GUIDE_SCENARIO)
    if (!now?.when || !t || !conflict) throw new Error("the 4D schedule is not shown")
    return { t, when: { ...now.when, version: "current" as const }, conflict }
  }

  /** The conflict is listed only while the timeline stands inside it, so the guide's press moves there first. */
  async function performConflict() {
    const { when, conflict } = await guideReview()
    const inside = conflict.from <= when.day && when.day <= conflict.to
    commitWhen(inside ? when : { ...when, day: conflict.from })
    reviewConflict(conflict.id, performance.now())
  }

  /** Compare is a list to choose from: the guide asks for the scenario that resolves the conflict, at a date where the two differ. */
  async function performCompare() {
    const { t, when, conflict } = await guideReview()
    commitWhen(differences(t, when, GUIDE_SCENARIO).length ? when : { ...when, day: conflict.from })
    setCompare(GUIDE_SCENARIO)
  }

  // Ghost others holds for every selection while on, whatever shows it.
  useEffect(() => {
    ready?.setGhostOthers(prefs.ghostOthers)
  }, [ready, prefs.ghostOthers])

  /** Fit and the chip's Go to: the camera flies to what the context shows, which stays as it is. */
  function flyToFocus() {
    if (focus?.kind === "tag") void showTag(focus.shownFor ?? focus.tag, { fly: true })
    if (focus?.kind === "subsystem") void showTag(focus.shownFor, { fly: true })
    if (focus?.kind === "activity") void showActivity(focus.activity, performance.now(), true)
    if (focus?.kind === "group") {
      const since = performance.now()
      void ready?.frame({ subsystems: framedSubsystems(focus.scope) }, { fly: true, since, reducedMotion: reducedMotion() }).settled.then((t) => {
        if (t.completed) performance.measure("twin:fit-to-settled", { start: since, duration: t.settled, detail: { steps: t.steps } })
      })
    }
  }

  function goTo(v: Viewpoint) {
    setView(v.id)
    void scene.current?.then((s) => s?.viewpoint(v, reducedMotion()))
  }

  // Escape closes the top-most overlay; the context-menu key opens the focused tag's card.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (card) setCard(null)
        else if (picker) setPicker(null)
        else setOpen(null)
      }
      if ((e.key === "ContextMenu" || (e.shiftKey && e.key === "F10")) && focus?.kind === "tag" && !card) {
        e.preventDefault()
        context.current(focus.shownFor ?? focus.tag, 16, window.innerHeight - 96)
      }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [card, picker, focus])

  return (
    <div className="relative h-full overflow-clip bg-[#2c2f33]" data-testid="twin" data-model-state={load.state} data-tags={load.state === "ready" ? load.tags : undefined}>
      <div
        ref={slot}
        className="absolute inset-0 z-0"
        tabIndex={0}
        aria-label="3D model. Click an object to select its tag; right-click or press Shift+F10 for its details."
        data-testid="viewer"
        data-guide="model"
      />
      <span className="sr-only" data-testid="auth-state">
        {signedIn ? `Signed in as ${session.displayName}` : "Signed out"}
      </span>
      {!signedIn ? (
        <SignedOut onSignIn={signIn} error={signInError} />
      ) : (
        <>
          {/* The banner sits beside the model browser button, over the canvas: neither moves the other (shot 13). */}
          <div className="pointer-events-none absolute inset-x-2 top-2 flex flex-row-reverse items-start gap-2">
            {banner && <Banner text={banner} onDismiss={() => setBanner(null)} />}
            <div className="mr-auto flex min-w-0 items-center gap-2">
              <button
                type="button"
                onClick={() => setOpen(open === "browser" ? null : "browser")}
                aria-expanded={open === "browser"}
                className="pointer-events-auto flex h-7 shrink-0 items-center gap-1.5 rounded-md bg-[var(--scene-chrome)] px-2.5 text-[12px] text-white/90 backdrop-blur transition-colors hover:text-white active:scale-[0.97]"
                data-testid="model-browser-button"
                data-scene-avoid
              >
                <svg viewBox="0 0 16 16" className="size-3.5" aria-hidden>
                  <path d="M2 4h12M2 8h12M2 12h12" stroke="currentColor" strokeWidth="1.5" fill="none" />
                </svg>
                Model browser
              </button>
              {/* The layout is not to scale between structures; the viewer says so wherever it is open. */}
              {model && (
                <p className="min-w-0 rounded-md bg-[var(--scene-chrome)] px-2 py-1 text-[11px] leading-tight text-white/70 backdrop-blur" data-testid="model-layout" data-scene-avoid>
                  <span className="text-white/85">{model.layout.name}</span> · {model.layout.note}
                </p>
              )}
            </div>
          </div>
          {open === "browser" && model && <ModelBrowser model={model} active={view} onPick={goTo} onClose={() => setOpen(null)} />}
          {load.state === "loading" && <p className="absolute inset-0 grid place-items-center text-[12px] text-white/70">Loading the model…</p>}
          {load.state === "error" && <p className="absolute inset-0 grid place-items-center text-[12px] text-white/80">{load.message}</p>}
          {/* Under the viewer's chrome: a label keeps clear of it, and a leader passes beneath it. */}
          {ready && sceneLabels.length > 0 && <SceneLabels scene={ready} labels={sceneLabels} onPick={(tag) => select(tag, readViewerPrefs().zoomToSelection)} />}
          {focus && <FocusChip focus={focus} status={focusStatus} raised={Boolean(timeline)} onGoTo={prefs.zoomToSelection ? null : flyToFocus} />}
          {timeline && (
            <Scrubber
              timeline={timeline.data}
              when={timeline.when}
              onVersion={(version) => {
                if (compare === version) setCompare(null)
                commitWhen({ ...timeline.when, version })
              }}
              live={paintWhen}
              onWindow={setLookAhead}
              onCommit={(day) => commitWhen({ version: shown.current?.when?.version ?? timeline.when.version, day })}
            />
          )}
          {overlay && (
            <OverlayLegend
              overlay={overlay}
              onClose={() => toggleOverlay(overlay.id)}
              legendRef={legend}
              subtitle={
                timeline ? (
                  <VersionLine version={timeline.data.versions.find((v) => v.key === timeline.when.version)!} />
                ) : undefined
              }
            >
              {timeline && (
                <>
                  <MarkRows tally={marks && ready ? markTally(marks, ready.elements) : null} compare={compare && compare !== timeline.when.version ? timeline.data.versions.find((v) => v.key === compare)!.label : null} />
                  <ScheduleReview
                    timeline={timeline.data}
                    statuses={overlay.data.statuses}
                    when={timeline.when}
                    compare={compare}
                    onCompare={setCompare}
                    onActivity={selectActivity}
                    conflict={conflictPick}
                    onConflict={(id) => reviewConflict(id, performance.now())}
                  />
                </>
              )}
            </OverlayLegend>
          )}
          {picker && <Picker alias={picker.alias} tags={picker.tags} onPick={(tag) => select(tag, true)} onClose={() => setPicker(null)} />}
          {open === "search" && <SearchBox onPick={(tag) => select(tag, true)} onClose={() => setOpen(null)} />}
          <Toolbar
            persona={session.displayName}
            searching={open === "search"}
            browsing={open === "browser"}
            onHome={() => {
              const home = model?.viewpoints.find((v) => v.id === HOME_VIEW)
              if (home) goTo(home)
            }}
            onSearch={() => setOpen(open === "search" ? null : "search")}
            onBrowse={() => setOpen(open === "browser" ? null : "browser")}
            onFit={flyToFocus}
            prefs={prefs}
            onPrefs={setViewerPrefs}
            overlay={overlay?.id ?? null}
            onOverlay={toggleOverlay}
            onSignOut={signOut}
          />
          {card && (
            <ContextCard
              card={card}
              onClose={() => setCard(null)}
              onSelectEverywhere={() => select(card.tag, false)}
              onFly={() => {
                setCard(null)
                void showTag(card.tag, { fly: true })
              }}
              onOpenDocument={(number, attribute) => {
                setCard(null)
                // RFP 3.1 step 5: the attribute picked in the card travels with the datasheet, so the DMS marks its value.
                broadcast({ kind: "document", id: DocumentId.parse(number) }, undefined, attribute ? AttributeKey.parse(attribute) : undefined)
              }}
            />
          )}
        </>
      )}
    </div>
  )
}

/** The shown version under the 4D legend's title; a scenario by its label, its full title and basis on hover. */
function VersionLine({ version }: { version: ScheduleVersion }) {
  return (
    <span data-testid="legend-version" title={`${version.title}. ${version.basis}`}>
      {version.key === "S1" ? `Scenario ${version.label}, proposed` : version.title}, {version.source}
    </span>
  )
}

// One viewer per frame. A remount that follows an unmount at once (React's development
// double mount, a hidden and shown subtree) takes the same viewer back instead of loading
// the model again; a release that nobody takes back disposes it on the next task.
type Held = { urn: string; element: HTMLElement; loading: Promise<Scene | null>; release?: ReturnType<typeof setTimeout> }
let held: Held | null = null

function acquireScene(element: HTMLElement, model: ModelInfo, events: Parameters<typeof createScene>[2]): Held {
  if (held && held.urn === model.urn && held.element === element) {
    clearTimeout(held.release)
    held.release = undefined
    return held
  }
  if (held) dispose(held)
  const home = model.viewpoints.find((v) => v.id === HOME_VIEW)
  const loading = createScene(element, model.urn, events)
    .then((s) => {
      // Before any selection that waited for the model moves the camera.
      if (home) s.viewpoint(home, true)
      // For the scripted checks: where a click lands on a tag, and the tag's box on screen, in page coordinates.
      ;(window as { capitcalcTwin?: unknown }).capitcalcTwin = {
        pointsOf: (tag: string) => {
          const rect = element.getBoundingClientRect()
          return s.pointsOf(tag).map((p) => ({ x: rect.left + p.x, y: rect.top + p.y }))
        },
        camera: () => s.camera(),
        setCamera: (position: number[], target: number[]) => s.setCamera(position, target),
        drawn: () => s.drawn(),
        boundsOf: (target: Parameters<Scene["boundsOf"]>[0]) => {
          const box = s.boundsOf(target)
          const rect = element.getBoundingClientRect()
          return box && { x0: rect.left + box.x0, y0: rect.top + box.y0, x1: rect.left + box.x1, y1: rect.top + box.y1 }
        },
        seaSurfaceCover: () => s.seaSurfaceCover(),
      }
      return s
    })
    .catch((error: Error) => {
      console.error(`The 3D model failed to load: ${error.message}`)
      return null
    })
  held = { urn: model.urn, element, loading }
  return held
}

function releaseScene(entry: Held) {
  entry.release = setTimeout(() => {
    if (held === entry) held = null
    dispose(entry)
  }, 0)
}

function dispose(entry: Held) {
  void entry.loading.then((s) => s?.destroy())
}

/**
 * Resolves once the selection is drawn, which is what the panel acks: the camera may still be on its
 * way. Both times are measured from `since`, the settled one when the flight lands.
 */
function shownBy(motion: Motion, since: number, detail: Record<string, string>, flies = true): Promise<void> {
  void motion.settled.then((timing) => {
    performance.measure("twin:select-to-highlight", { start: since, duration: timing.highlighted, detail })
    if (flies && timing.completed) performance.measure("twin:select-to-settled", { start: since, duration: timing.settled, detail: { ...detail, steps: timing.steps } })
  })
  return motion.highlighted
}

/** A paint's main-thread time and its time to the first frame drawn, for the scripted checks. */
function measurePaint(timing: PaintTiming, overlay: OverlayId | null) {
  const start = performance.now() - timing.drawn
  const detail = { overlay, painted: timing.painted }
  performance.measure("twin:overlay-paint", { start, duration: timing.set, detail })
  performance.measure("twin:overlay-drawn", { start, duration: timing.drawn, detail })
}

/** A colouring with the 4D review's marks drawn over it. */
function marked(base: (el: Scene["elements"][number]) => ReturnType<ReturnType<typeof colourer>>, marks: Marks | null) {
  if (!marks || (!marks.byWorkPack.size && !marks.bySubsystem.size)) return base
  return (el: Scene["elements"][number]) => {
    const kind = markOf(marks, el)
    return kind ? MARKS[kind].colour : base(el)
  }
}

/** Objects per mark: what the legend's rows over the states count. */
function markTally(marks: Marks, elements: Scene["elements"]): Record<MarkKind, number> {
  const out = Object.fromEntries(MARK_KINDS.map((k) => [k, 0])) as Record<MarkKind, number>
  if (!marks.byWorkPack.size && !marks.bySubsystem.size) return out
  for (const el of elements) {
    const kind = markOf(marks, el)
    if (kind) out[kind]++
  }
  return out
}

/**
 * What the model draws for the conflict reviewed (`drawn` is its id, with "r" when the shown version
 * resolves it): a label where its work is, and each temporary work as a volume around the work it
 * serves, labelled a demonstration assumption.
 */
function conflictDrawing(scene: Scene, t: Timeline, drawn: string, version: VersionKey): { volumes: WorldBox[]; labels: SceneLabel[] } {
  const conflict = t.conflicts.find((c) => drawn.startsWith(c.id))
  if (!conflict) return { volumes: [], labels: [] }
  const resolved = drawn.endsWith("r")
  const works = conflict.temporaryWorks.flatMap((id) => {
    const w = t.temporaryWorks[id]
    const box = w && scene.boxOf(groupOf(t, w.activities))
    return w && box ? [{ work: w, box: padded(box) }] : []
  })
  const here = scene.boxOf(groupOf(t, conflict.activities))
  return {
    volumes: works.map((w) => w.box),
    labels: [
      ...(here ? [{ id: conflict.id, at: top(here), title: conflict.id, note: resolved ? `resolved in ${version}` : "derived conflict", tone: "conflict" as const, struck: resolved }] : []),
      ...works.map(({ work, box }) => ({ id: work.id, at: top(box), title: work.name, note: "demonstration assumption", tone: "assumption" as const, struck: false })),
    ],
  }
}

/**
 * One label per group the overlay flags, at the top of its objects: the group's name (its tag when it
 * is the only one), its tags per status word in the overlay's colours, worst first. A click selects
 * its first tag, the worst. Counted from the overlay's own data, as the legend is.
 */
function materialLabels(scene: Scene, data: OverlayData, context: string | null): SceneLabel[] {
  const colour = new Map(data.statuses.map((s) => [s.key, s.colour ?? "#ffffff"]))
  return (data.groups ?? []).flatMap((g) => {
    const box = scene.boxOf({ tags: g.tags.map((t) => t.tag) })
    if (!box) return []
    const counts: Extract<SceneLabel, { tone: "material" }>["counts"] = []
    for (const t of g.tags) {
      const row = counts.find((c) => c.word === t.word)
      if (row) row.tags++
      else counts.push({ status: t.status, word: t.word, tags: 1, colour: colour.get(t.status)! })
    }
    return [
      {
        id: `material-${g.id}`,
        at: top(box),
        tone: "material" as const,
        title: g.tags.length === 1 ? g.tags[0]!.tag : g.name,
        counts,
        tag: g.tags[0]!.tag,
        lead: g.tags.some((t) => t.tag === context),
        hint: [`${g.id.includes("-") ? "Sub-system" : "System"} ${g.id} ${g.name}`, ...g.tags.map((t) => `${t.tag}, ${t.word}: ${t.description}`)].join("\n"),
      },
    ]
  })
}

/** At most this many differing activities are labelled at their work; the review lists them all. */
const DIFFERENCE_LABELS = 4

/** Each activity whose state differs from the compared version, labelled at its work with both states. */
function differenceLabels(scene: Scene, t: Timeline, when: When, compare: VersionKey): SceneLabel[] {
  const word = { "not-started": "not started", "in-progress": "in progress", complete: "complete" } as const
  const label = (k: VersionKey) => t.versions.find((v) => v.key === k)!.label
  return differences(t, when, compare)
    .slice(0, DIFFERENCE_LABELS)
    .flatMap((d) => {
      const box = scene.boxOf(groupOf(t, [d.id]))
      return box ? [{ id: `diff-${d.id}`, at: top(box), title: d.id, note: `${word[d.shown]} in ${label(when.version)}, ${word[d.other]} in ${label(compare)}`, tone: "differs" as const, struck: false }] : []
    })
}

/** The elements a set of activities installs or completes: their work packs and whole sub-systems. */
function groupOf(t: Timeline, activities: readonly string[]): Group {
  const workPacks: string[] = []
  const subsystems: string[] = []
  for (const id of activities) {
    const a = t.activities[id]
    if (a?.scope === "work_pack" && a.workPack) workPacks.push(a.workPack)
    if (a?.scope === "subsystem" && a.subsystem) subsystems.push(a.subsystem)
  }
  return { workPacks, subsystems }
}

/** A temporary work's volume: the box of the work it serves, a little wider and taller, in whatever units the scene uses. */
function padded({ min, max }: WorldBox): WorldBox {
  const pad = 0.06 * Math.hypot(max[0] - min[0], max[1] - min[1])
  return { min: [min[0] - pad, min[1] - pad, min[2]], max: [max[0] + pad, max[1] + pad, max[2] + pad] }
}
const top = ({ min, max }: WorldBox): [number, number, number] => [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, max[2]]
