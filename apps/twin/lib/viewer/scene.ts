import type { ElementRef, Paint } from "@/lib/overlays"
import type { Viewpoint } from "@/lib/types"
import { loadModel, loadViewerRuntime } from "@/lib/viewer/loader"
import { buildTagMap, type TagMap, type TagRow } from "@/lib/viewer/tag-map"

// The only module that holds the APS viewer. It speaks tags, sub-systems and GlobalIds to
// the page; dbIds never leave lib/viewer. Nothing here sets React state: the camera moves
// through the viewer's own navigation, frame by frame, and callbacks fire once per gesture.

/** --d-camera in the approved mockup. */
const CAMERA_MS = 600
/** What a selection does to the rest of the scene: a light blend toward the background (rgb, amount). */
const DIM = [0.16, 0.17, 0.18, 0.35] as const
/** Camera distance over the distance at which the target's bounding sphere just fills the view. */
const ROOM = { object: 2.5, group: 1.25 } as const
/**
 * How a flight frames its target: an object or a group by its bounding sphere, with ROOM; a field-wide
 * spread (what an overlay flags) by its box, every corner of each object's box in view with FIELD_MARGIN, because a sphere
 * around a few small objects hundreds of metres apart leaves them a few pixels each.
 */
type Room = keyof typeof ROOM | "field"
/** Camera distance over the distance at which every corner of a field-wide spread's objects is just in view. */
const FIELD_MARGIN = 1.1
/** The lowest a group is seen from, in radians above the horizon. */
const GROUP_ELEVATION = (55 * Math.PI) / 180
/** One wheel notch in brings the camera to this share of its distance to the point under the cursor; out, the inverse. */
const WHEEL_STEP = 0.85
/** The closest a wheel zoom brings the camera to the point it zooms about, in metres. */
const WHEEL_NEAREST = 0.5
/** A touchpad's pixel deltas zoom in proportion: this many pixels make one step. */
const WHEEL_PIXELS_PER_STEP = 100
/** A mouse notch scrolls at least this many pixels (100 in Chrome on Windows, 120 on Linux); a touchpad's ticks are a few. */
const NOTCH_MIN_PIXELS = 50
/** Pointer travel below which a right press is a click, not a pan. */
const CLICK_SLOP_PX = 4

/** Elements by sub-system, by work pack and by tag. */
export interface Group {
  subsystems?: readonly string[]
  workPacks?: readonly string[]
  tags?: readonly string[]
}
export interface WorldBox {
  min: [number, number, number]
  max: [number, number, number]
}

export type Target = { kind: "tag"; tag: string } | { kind: "subsystem"; subsystem: string } | { kind: "workPack"; workPack: string }

export interface ShowTiming {
  /** ms from `since` to the first frame drawn with the highlight. */
  highlighted: number
  /** ms from `since` to the first frame drawn with the camera at rest. */
  settled: number
  /** False when a later call took over before this one settled. */
  completed: boolean
  /** Camera positions set on the way: 1 for a cut, one per frame of an eased move. */
  steps: number
}

/** A selection or framing under way: drawn first, then the camera comes to rest. */
export interface Motion {
  highlighted: Promise<void>
  settled: Promise<ShowTiming>
}

export interface PaintTiming {
  /** ms the main thread spent setting the colours. */
  set: number
  /** ms from the call to the first frame drawn with them. */
  drawn: number
  /** Elements given a colour of their own. */
  painted: number
  /** Elements whose colour was set again: all of them on a full paint, the changed ones and their element descendants otherwise. */
  touched: number
  full: boolean
  /** ms of `set` spent hiding and showing (ghosts), and turning the ground shadow off or on; whether it was turned. */
  revealMs: number
  shadowMs: number
  shadowTurned: boolean
}

export type Colouring = ((element: ElementRef) => Paint | undefined) | null

export interface Scene {
  readonly tagCount: number
  /** Every element (IFC product) with its own tag and its sub-system code, in model tree order. */
  readonly elements: readonly ElementRef[]
  has(tag: string): boolean
  /** GlobalIds of a tag's outermost objects, and how many nodes carry it. */
  objectsOf(tag: string): { globalIds: string[]; nodes: number } | null
  subsystemParent(subsystem: string): { kind: "tag"; tag: string } | { kind: "subsystem"; subsystem: string; nodes: number } | null
  tags(): string[]
  /**
   * Selects the target in the viewer's own selection colour, without isolating, and flies to it
   * unless `fly` is false. `highlighted` settles on the first frame drawn with the selection (what a
   * panel acks), `settled` when the camera is at rest.
   */
  show(target: Target, options: { fly: boolean; since: number; reducedMotion: boolean }): Motion
  clear(): void
  /** Stops a flight where the camera is, one a selection asked for and has not started included. */
  halt(): void
  /**
   * Draws elements by `colourOf`: tinted ("#rrggbb"), in their own material, or ghosted (faint,
   * and clicks go through them); an element it gives nothing is dimmed like the rest of a
   * selection's scene. Null takes the overlay off. A selection keeps the viewer's blue on top,
   * a ghosted element included.
   */
  paint(colourOf: Colouring): Promise<PaintTiming>
  /**
   * The same, without waiting for the frame: for a timeline that paints once per animation
   * frame. When an overlay is already on and leaves the same elements uncoloured, only the
   * elements whose paint changed are set again, with their element descendants (theming and
   * hiding are recursive); otherwise every element is set from scratch.
   */
  paintNow(colourOf: Colouring): Omit<PaintTiming, "drawn">
  /** Elements that carry a work pack. */
  workPackNodes(workPack: string): number
  /** Shows the elements of these sub-systems and work packs without selecting them, and flies to them unless `fly` is false. */
  frame(group: Group, options: { fly: boolean; since: number; reducedMotion: boolean }): Motion
  /** Flies to frame a group's elements spread over the field, as close as keeps every one in view left of `covered` pixels on the right (a legend), leaving the selection, and what Ghost others keeps solid, as they are. */
  fit(group: Group, options: { since: number; reducedMotion: boolean; covered: number }): Motion
  /**
   * Ghosts everything but what was last shown (the selection, else the group framed) while on; nothing
   * when nothing is shown. It only adds ghosts: an overlay's stay.
   */
  setGhostOthers(on: boolean): void
  /** The world box (scene coordinates) around a group's elements, or null when it has none. */
  boxOf(group: Group): WorldBox | null
  /**
   * Draws these volumes over the model: translucent boxes with edges, for what the model data does
   * not hold (temporary works, as demonstration assumptions). Replaces any drawn before; [] clears.
   */
  volumes(list: WorldBox[]): void
  /** Where a scene point falls in the viewer's container, and whether it is in front of the camera. */
  project(point: readonly [number, number, number]): { x: number; y: number; visible: boolean }
  /** Calls back on every camera change, until the returned function is called. */
  onCamera(callback: () => void): () => void
  /** The sub-system code of a tag's objects. */
  subsystemOf(tag: string): string | null
  viewpoint(view: Viewpoint, reducedMotion: boolean): void
  /**
   * Points in the viewer's container where a click lands on the tag, the centre first, or none
   * when none of it is visible. For the scripted checks, which click the model like a person
   * at the first point the page in front of the panel leaves uncovered.
   */
  pointsOf(tag: string): Array<{ x: number; y: number }>
  /** Resolves once the viewer has drawn its final frame for what it shows now. For the scripted checks' screenshots. */
  drawn(): Promise<void>
  /**
   * Whether the shell shows this panel. Off the stage the frame is hidden and the browser draws
   * none of its frames, so a change counts as shown once it is applied, and one waiting to be
   * drawn when the panel leaves the stage is let go.
   */
  setOnScreen(on: boolean): void
  /** Where the camera is, looks and orbits, and the model's extent, in scene units. For the scripted checks of navigation. */
  camera(): { position: number[]; target: number[]; pivot: number[]; model: { min: number[]; max: number[] }; metre: number }
  /** Puts the camera at `position` looking at `target` (scene units, the pivot there too), with no flight. For the scripted checks of navigation. */
  setCamera(position: number[], target: number[]): void
  /** The target's bounding box on screen (a tag by its name), clipped to the panel. For the scripted checks of what the selection paints. */
  boundsOf(target: string | Target): { x0: number; y0: number; x1: number; y1: number } | null
  /** The share of the panel (a grid of points) where the first thing a click would reach is the model's sea-surface reference. For the scripted checks of framing. */
  seaSurfaceCover(): number
  destroy(): void
}

export interface SceneEvents {
  /** A left click on the model: the tag of the first tagged node up the tree, or null for none. */
  onPick(tag: string | null): void
  /** A right click (not a pan) on a tagged object, at client coordinates. */
  onContext(tag: string, clientX: number, clientY: number): void
}

/**
 * The zoom steps a wheel event asks for, positive out. A mouse notch is one step whatever its pixels:
 * the browser counts it as 120 of wheelDelta, at 100 px in Chrome on Windows and 120 px on Linux, and a
 * fast spin merges notches into one event. A touchpad's pixel deltas, a few at a time, zoom in
 * proportion, a step per WHEEL_PIXELS_PER_STEP.
 */
function wheelSteps(e: WheelEvent): number {
  const pixels = e.deltaMode === 1 ? e.deltaY * 33 : e.deltaMode === 2 ? e.deltaY * 100 : e.deltaY
  const notches = -((e as WheelEvent & { wheelDeltaY?: number }).wheelDeltaY ?? 0) / 120
  if (Number.isInteger(notches) && notches !== 0 && Math.abs(pixels / notches) >= NOTCH_MIN_PIXELS) return notches
  return pixels / WHEEL_PIXELS_PER_STEP
}

export async function createScene(element: HTMLElement, urn: string, events: SceneEvents): Promise<Scene> {
  await loadViewerRuntime()
  const viewer = new Autodesk.Viewing.Viewer3D(element as HTMLDivElement)
  viewer.start()
  viewer.setBackgroundColor(74, 79, 85, 40, 43, 47)

  const geometry = new Promise<void>((resolve) =>
    viewer.addEventListener(Autodesk.Viewing.GEOMETRY_LOADED_EVENT, () => resolve(), { once: true })
  )
  const model = await loadModel(viewer, urn)
  viewer.setEnvMapBackground(false)
  // A hidden object stays as a ghost: what the 4D overlay draws for work not started yet.
  viewer.setGhosting(true)
  // The default mode widens a selection to the first composite (the module around a pump).
  // LAST_OBJECT keeps the innermost element node; picks are walked up to their tag by the tag map.
  viewer.setSelectionMode(Autodesk.Viewing.SelectionMode.LAST_OBJECT)
  // Orbit works about the pivot, and the pivot is what the camera looks at: every camera move here sets
  // it, a pick sets it to the picked object, a wheel step to the point under the cursor. The viewer had
  // left it at the scene origin, kilometres from the station, so an orbit begun off the
  // model swung the camera around that far point (Viewer3D setUsePivotAlways, Navigation setPivotPoint,
  // Prefs3D.SELECTION_SETS_PIVOT). The wheel is handled below.
  viewer.setUsePivotAlways(true)
  viewer.prefs.set(Autodesk.Viewing.Private.Prefs3D.SELECTION_SETS_PIVOT, true)

  const tree = await new Promise<Autodesk.Viewing.InstanceTree>((resolve, reject) => model.getObjectTree(resolve, reject))
  const all: number[] = []
  tree.enumNodeChildren(tree.getRootId(), (dbId: number) => void all.push(dbId), true)
  const [props, externalIds] = await Promise.all([
    new Promise<Autodesk.Viewing.PropertyResult[]>((resolve, reject) =>
      model.getBulkProperties2(all, { propFilter: ["TagNumber", "SubSystem", "ParentTag", "WorkPackage"], categoryFilter: ["JIC_Tag"] }, resolve, reject)
    ),
    new Promise<Record<string, number>>((resolve, reject) => model.getExternalIdMapping(resolve, reject)),
  ])
  const externalIdOf = new Map(Object.entries(externalIds).map(([externalId, dbId]) => [dbId, externalId]))
  const rows: TagRow[] = []
  const order = new Map(all.map((dbId, i) => [dbId, i]))
  const elementRows: Array<ElementRef & { dbId: number }> = []
  for (const p of props) {
    const value = (name: string) => {
      const v = p.properties.find((q) => q.attributeName === name || q.displayName === name)?.displayValue
      return typeof v === "string" && v.trim() ? v.trim() : null
    }
    const tag = value("TagNumber")
    // "21-01 Liquid Pump Module A": the sub-system code is the first word.
    const subsystem = value("SubSystem")?.split(" ")[0]
    if (subsystem) elementRows.push({ dbId: p.dbId, tag, subsystem, workPack: value("WorkPackage") })
    if (tag) rows.push({ dbId: p.dbId, externalId: externalIdOf.get(p.dbId), tag, subsystem: value("SubSystem"), parentTag: value("ParentTag") })
  }
  const map: TagMap = buildTagMap(rows, (dbId) => tree.getNodeParentId(dbId))
  // Tree order: an element painted after its ancestors keeps its own colour.
  elementRows.sort((a, b) => order.get(a.dbId)! - order.get(b.dbId)!)
  const elements: ElementRef[] = elementRows.map(({ tag, subsystem, workPack }) => ({ tag, subsystem, workPack }))
  const subsystemByTag = new Map(elementRows.filter((e) => e.tag).map((e) => [e.tag!, e.subsystem]))
  const byWorkPack = new Map<string, number[]>()
  for (const e of elementRows) if (e.workPack) byWorkPack.set(e.workPack, [...(byWorkPack.get(e.workPack) ?? []), e.dbId])
  // The element descendants of each element (by index, tree order): what a recursive theming colour on it overwrites.
  const indexOf = new Map(elementRows.map((e, i) => [e.dbId, i]))
  const descendants: number[][] = elementRows.map(() => [])
  for (let i = 0; i < elementRows.length; i++) {
    for (let up = tree.getNodeParentId(elementRows[i]!.dbId); up > 0; up = tree.getNodeParentId(up)) {
      const j = indexOf.get(up)
      if (j !== undefined) descendants[j]!.push(i)
    }
  }
  await geometry
  // Whether the viewer's progressive render has reached its final frame; a change starts a new one.
  let finalFrame = false
  const finalWaiters: Array<() => void> = []
  viewer.addEventListener(Autodesk.Viewing.FINAL_FRAME_RENDERED_CHANGED_EVENT, (e: { value: { finalFrame: boolean } }) => {
    finalFrame = e.value.finalFrame
    if (finalFrame) for (const done of finalWaiters.splice(0)) done()
  })

  // ---- camera ---------------------------------------------------------------------------
  const nav = viewer.navigation
  const offset = (model.getData() as { globalOffset?: { x: number; y: number; z: number } }).globalOffset ?? { x: 0, y: 0, z: 0 }
  const unit = 1 / (model.getUnitScale() || 1)
  const toScene = (p: readonly number[]) => new THREE.Vector3(p[0]! * unit - offset.x, p[1]! * unit - offset.y, p[2]! * unit - offset.z)
  let move = 0 // bumped by every camera move; a frame of an older move stops it
  let halts = 0 // bumped by halt(); a flight asked for before it never starts

  let onScreen = true
  const waiting = new Set<() => void>()
  /**
   * When the viewer has drawn what was just changed: the viewer renders inside its own
   * animation-frame callback, registered a frame ahead of ours, so the end of the next
   * frame bounds its draw. Its render events do not fire for an overlay-only change.
   * Off screen no frame comes, so it is when the change was applied (see setOnScreen).
   */
  const drawn = () =>
    new Promise<number>((resolve) => {
      if (!onScreen) return resolve(performance.now())
      const done = () => {
        waiting.delete(done)
        resolve(performance.now())
      }
      waiting.add(done)
      requestAnimationFrame(() => requestAnimationFrame(done))
    })

  /** Moves the camera to `position` looking at `target`, eased over CAMERA_MS, or cuts; says whether it landed and in how many steps. */
  function moveCamera(position: THREE.Vector3, target: THREE.Vector3, cut: boolean): Promise<{ landed: boolean; steps: number }> {
    const turn = ++move
    nav.setCameraUpVector(new THREE.Vector3(0, 0, 1))
    if (cut) {
      // The pivot first: setting it after the view left the view's change undrawn until something else redrew.
      nav.setPivotPoint(target)
      nav.setView(position, target)
      return Promise.resolve({ landed: true, steps: 1 })
    }
    const fromPosition = nav.getPosition().clone()
    const fromTarget = nav.getTarget().clone()
    const start = performance.now()
    let steps = 0
    return new Promise((resolve) => {
      const frame = (now: number) => {
        if (turn !== move) return resolve({ landed: false, steps })
        const t = Math.min(1, (now - start) / CAMERA_MS)
        const k = ease(t)
        const looking = fromTarget.clone().lerp(target, k)
        nav.setPivotPoint(looking)
        nav.setView(fromPosition.clone().lerp(position, k), looking)
        steps++
        if (t < 1) requestAnimationFrame(frame)
        else resolve({ landed: true, steps })
      }
      requestAnimationFrame(frame)
    })
  }

  function boxOf(dbIds: number[]) {
    const fragments = model.getFragmentList()
    const box = new THREE.Box3()
    const part = new THREE.Box3()
    for (const dbId of dbIds) {
      tree.enumNodeFragments(
        dbId,
        (fragId: number) => {
          fragments.getWorldBounds(fragId, part)
          box.union(part)
        },
        true
      )
    }
    return box
  }

  /**
   * Keeps the direction the camera looks from and frames the box with a margin: room around one
   * object, so the engineer sees what it sits in (ROOM.object), and little around a group, so its
   * members fill the panel (ROOM.group).
   */
  function framing(dbIds: number[], room: Room, covered = 0) {
    const box = boxOf(dbIds)
    if (box.isEmpty()) return null
    const center = box.getCenter(new THREE.Vector3())
    const back = nav.getPosition().clone().sub(nav.getTarget()).normalize()
    // A group lies spread on the seabed or across a deck: seen from at least GROUP_ELEVATION above
    // it, keeping the heading, its members do not hide behind each other.
    if (room !== "object" && back.z < Math.sin(GROUP_ELEVATION)) {
      const flat = Math.hypot(back.x, back.y) || 1
      const k = Math.cos(GROUP_ELEVATION) / flat
      back.set(back.x * k, back.y * k, Math.sin(GROUP_ELEVATION))
    }
    const width = viewer.container.clientWidth || 1
    const height = viewer.container.clientHeight || 1
    const vertical = (nav.getVerticalFov() * Math.PI) / 180
    if (room !== "field") {
      const radius = Math.max(box.getSize(new THREE.Vector3()).length() / 2, 0.5)
      const fov = width < height ? 2 * Math.atan(Math.tan(vertical / 2) * (width / height)) : vertical
      const distance = (radius / Math.sin(fov / 2)) * ROOM[room]
      return { position: center.clone().add(back.multiplyScalar(distance)), target: center, box }
    }
    // Each corner in the part of the view the panel's chrome leaves (`covered` pixels on the right): the
    // camera moves sideways by share a of the half-width at the target, so the target sits mid-way across
    // that part, and a corner at lateral x and depth back.q (from the target) is in it once
    // |x - a tanH back.q| <= (1 - a) tanH (d - back.q); vertically |y| <= tanV (d - back.q).
    const tanV = Math.tan(vertical / 2)
    const tanH = tanV * (width / height)
    const a = Math.min(covered / width, 0.6)
    const right = new THREE.Vector3(0, 0, 1).cross(back).normalize()
    const up = new THREE.Vector3().crossVectors(back, right)
    let distance = 0
    // The corners of each object's own box: the box around them all has corners where nothing is.
    for (const dbId of dbIds) {
      const own = boxOf([dbId])
      if (own.isEmpty()) continue
      for (let i = 0; i < 8; i++) {
        const q = new THREE.Vector3(i & 1 ? own.max.x : own.min.x, i & 2 ? own.max.y : own.min.y, i & 4 ? own.max.z : own.min.z).sub(center)
        const depth = q.dot(back)
        distance = Math.max(distance, depth + Math.abs(q.dot(right) - a * tanH * depth) / ((1 - a) * tanH), depth + Math.abs(q.dot(up)) / tanV)
      }
    }
    distance *= FIELD_MARGIN
    const target = center.clone().add(right.multiplyScalar(a * tanH * distance))
    return { position: target.clone().add(back.multiplyScalar(distance)), target, box }
  }

  // ---- selection and overlay -------------------------------------------------------------
  let applied: number[] = []
  let appliedSet = new Set<number>()
  const dim = new THREE.Vector4(...DIM)
  // The viewer may echo a multi-node selection back as a subset of it (LAST_OBJECT mode).
  const sameAsApplied = (dbIds: number[]) => (dbIds.length ? applied.length > 0 && dbIds.every((d) => appliedSet.has(d)) : !applied.length)
  /** An element as the overlay draws it: a tint, its own material, a ghost, or null for outside its scope (dimmed). */
  type Draw = THREE.Vector4 | "own" | "ghost" | null
  /** The overlay per element (by element index), how many it draws and ghosts, and whether anything is left outside it. */
  let layer: { draws: Draw[]; painted: number; ghosts: number; partial: boolean } | null = null
  const vectors = new Map<string, THREE.Vector4>()
  const drawOf = (paint: Paint | undefined): Draw => {
    if (!paint) return null
    if (paint === "own" || paint === "ghost") return paint
    let v = vectors.get(paint)
    if (!v) vectors.set(paint, (v = vector(paint)))
    return v
  }
  /** The element indices a node covers: itself if it is one, and its element descendants. */
  const elementsUnder = (dbIds: readonly number[]) => {
    const out = new Set<number>()
    const add = (dbId: number) => {
      const j = indexOf.get(dbId)
      if (j !== undefined) out.add(j)
    }
    for (const dbId of dbIds) {
      add(dbId)
      tree.enumNodeChildren(dbId, add, true)
    }
    return out
  }
  /** Elements the selection covers: never ghosted, so the viewer's blue shows on them. */
  let selected = new Set<number>()
  /** Elements last shown, the selection or the group framed: what Ghost others keeps solid. */
  let kept = new Set<number>()
  let ghostOthers = false
  const othersGhosted = () => ghostOthers && kept.size > 0
  /** Elements under the viewpoint's hidden storeys. */
  let viewHidden = new Set<number>()
  /**
   * Set while reveal() hides and shows. The viewer drops a node it hides from its selection, at once
   * (Selector.deselectInvisible on its hide event): that is no pick, and reveal() selects it again.
   */
  let revealing: { dropped: boolean } | null = null
  /** Whether each element is hidden in the viewer now, as the calls below left it. */
  const hiddenNow = new Array<boolean>(elementRows.length).fill(false)
  const wantHidden = (i: number) => viewHidden.has(i) || (!selected.has(i) && (layer?.draws[i] === "ghost" || (othersGhosted() && !kept.has(i))))

  /**
   * Hides or shows the elements at these indices (tree order) where the viewer differs from what
   * they should be. Hiding is recursive, so each call also sets the element descendants, which come
   * later in the order and are set again if they differ; runs of one kind go in one call.
   */
  function reveal(order: Iterable<number>) {
    let run: number[] = []
    let hiding = false
    const flush = () => {
      if (run.length && hiding) viewer.hide(run, model)
      else if (run.length) viewer.show(run, model)
      run = []
    }
    revealing = { dropped: false }
    try {
      for (const i of order) {
        const want = wantHidden(i)
        if (want === hiddenNow[i]) continue
        if (want !== hiding) flush()
        hiding = want
        run.push(elementRows[i]!.dbId)
        hiddenNow[i] = want
        for (const j of descendants[i]!) hiddenNow[j] = want
      }
      flush()
    } finally {
      const { dropped } = revealing
      revealing = null
      // Hiding a ghosted ancestor hid the selection for a moment, and the viewer dropped it from its selection.
      if (dropped && applied.length) viewer.select(applied, model)
    }
  }
  const everyElement = () => elementRows.keys()

  /**
   * The viewer redraws its ground shadow from scratch whenever what is hidden changes, over
   * several frames. Once the overlay ghosts anything it is off, so a timeline that plays does
   * not redraw it every frame; it comes back with the overlay off.
   */
  let shadowOff = false
  /** What the last paint spent revealing and on the shadow: for the frame timing. */
  const spent = { reveal: 0, shadow: 0, turned: false }
  function groundShadow() {
    // Once an overlay ghosts anything the shadow stays off until the overlay comes off: a timeline that
    // crosses the day its last ghost appears would otherwise rebuild it mid-drag (the 231 ms scrub frame).
    // Ghost others turns it off too, while it ghosts anything.
    const off = othersGhosted() || (layer !== null && (layer.ghosts > 0 || shadowOff))
    if (off === shadowOff) return
    const start = performance.now()
    shadowOff = off
    viewer.setGroundShadow(!off)
    spent.shadow += performance.now() - start
    spent.turned = true
  }
  function timedReveal(order: Iterable<number>) {
    const start = performance.now()
    reveal(order)
    spent.reveal += performance.now() - start
  }
  /** Every element hidden or shown as it should be, and the ground shadow with them. */
  function revealAll() {
    timedReveal(everyElement())
    groundShadow()
  }

  /** An element's theming colour as the overlay draws it: a tint, the dim outside its scope, or none. */
  function themeElement(i: number) {
    const draw = layer!.draws[i]
    // The viewer takes undefined as "no theming"; its typings do not say so.
    viewer.setThemingColor(elementRows[i]!.dbId, draw === null ? dim : draw === "own" || draw === "ghost" ? (undefined as unknown as THREE.Vector4) : draw, model, true)
  }

  /** Every theming colour from scratch: the overlay (the rest dimmed), then the selection clear of it; then what is ghosted. */
  function theme() {
    viewer.clearThemingColors(model)
    if (layer?.partial || (!layer && applied.length)) viewer.setThemingColor(tree.getRootId(), dim, model, true)
    if (layer) for (let i = 0; i < elementRows.length; i++) if (layer.draws[i] !== null) themeElement(i)
    unthemeSelection()
    revealAll()
  }
  function unthemeSelection() {
    // The viewer takes undefined as "no theming"; its typings do not say so.
    for (const dbId of applied) viewer.setThemingColor(dbId, undefined as unknown as THREE.Vector4, model, true)
  }

  function paintNow(colourOf: Colouring): Omit<PaintTiming, "drawn"> {
    const start = performance.now()
    spent.reveal = 0
    spent.shadow = 0
    spent.turned = false
    const split = () => ({ revealMs: spent.reveal, shadowMs: spent.shadow, shadowTurned: spent.turned })
    if (!colourOf) {
      layer = null
      theme()
      return { set: performance.now() - start, painted: 0, touched: elementRows.length, full: true, ...split() }
    }
    const draws: Draw[] = new Array(elementRows.length)
    let painted = 0
    let ghosts = 0
    for (let i = 0; i < elementRows.length; i++) {
      draws[i] = drawOf(colourOf(elements[i]!))
      if (draws[i] !== null) painted++
      if (draws[i] === "ghost") ghosts++
    }
    const partial = painted < elementRows.length
    const previous = layer
    layer = { draws, painted, ghosts, partial }
    if (!previous || previous.partial !== partial) {
      theme()
      return { set: performance.now() - start, painted, touched: elementRows.length, full: true, ...split() }
    }
    // Only what changed, in tree order, each followed by the element descendants its recursive colour or hiding overwrote.
    const touched = new Set<number>()
    for (let i = 0; i < elementRows.length; i++) {
      if (draws[i] === previous.draws[i]) continue
      touched.add(i)
      for (const j of descendants[i]!) touched.add(j)
    }
    if (touched.size) {
      const order = [...touched].sort((a, b) => a - b)
      for (const i of order) themeElement(i)
      unthemeSelection()
      timedReveal(order)
      groundShadow()
    }
    return { set: performance.now() - start, painted, touched: touched.size, full: false, ...split() }
  }

  /**
   * The viewer's own selection colour on the target; the rest of the scene a little dimmed, so the
   * selection leads. `shown` is what Ghost others keeps solid: the selection, or a group framed.
   */
  function select(dbIds: number[], shown: number[] = dbIds) {
    const previous = applied
    applied = dbIds
    appliedSet = new Set(dbIds)
    selected = elementsUnder(dbIds)
    kept = shown === dbIds ? selected : elementsUnder(shown)
    if (layer) {
      theme()
      if (dbIds.length) viewer.select(dbIds, model)
      else viewer.clearSelection()
      return
    }
    if (!dbIds.length) {
      viewer.clearSelection()
      viewer.clearThemingColors(model)
    } else {
      if (previous.length) for (const dbId of previous) viewer.setThemingColor(dbId, dim, model, true)
      else viewer.setThemingColor(tree.getRootId(), dim, model, true)
      // The viewer takes undefined as "no theming"; its typings do not say so.
      for (const dbId of dbIds) viewer.setThemingColor(dbId, undefined as unknown as THREE.Vector4, model, true)
    }
    // Without an overlay only Ghost others hides anything a selection changes.
    if (ghostOthers) revealAll()
    if (dbIds.length) viewer.select(dbIds, model)
  }

  viewer.addEventListener(Autodesk.Viewing.SELECTION_CHANGED_EVENT, (event: { dbIdArray: number[] }) => {
    if (revealing) {
      revealing.dropped = true
      return
    }
    if (sameAsApplied(event.dbIdArray)) return
    const tag = event.dbIdArray.length ? map.tagAt(event.dbIdArray[0]!) : undefined
    if (!tag) {
      select([])
      events.onPick(null)
      return
    }
    events.onPick(tag)
  })

  // A click on a ghost of Ghost others picks what it ghosts. The viewer draws a hidden node as a ghost and its
  // picking skips what is hidden, so the click went through the ghost and cleared the selection: picking
  // another object took two clicks. A ghost of the 4D overlay is work not there yet, and a click still goes
  // through it. The first thing under the cursor wins, a ghost or a solid object, as on a model with none.
  /** Each fragment's element: its own node's, else the nearest element above it. */
  let fragmentElement: Map<number, number> | null = null
  const fragmentsOf = () => {
    if (!fragmentElement) {
      fragmentElement = new Map()
      // Tree order: an element's own fragments overwrite what an ancestor element claimed for them.
      for (let i = 0; i < elementRows.length; i++) tree.enumNodeFragments(elementRows[i]!.dbId, (fragId: number) => void fragmentElement!.set(fragId, i), true)
    }
    return fragmentElement
  }
  const ghostOfOthers = (i: number) => othersGhosted() && hiddenNow[i] && !kept.has(i) && !viewHidden.has(i) && layer?.draws[i] !== "ghost"
  /** The nearest ghost of Ghost others under a canvas point, nearer than anything drawn solid, or null. */
  function ghostAt(x: number, y: number): number | null {
    if (!othersGhosted()) return null
    const ray = viewer.impl.viewportToRay(viewer.impl.clientToViewport(x, y))
    const camera = nav.getCamera()
    const raycaster = new THREE.Raycaster(ray.origin, ray.direction, camera.near, camera.far)
    const solid = viewer.impl.hitTest(x, y, false) as { distance?: number } | null
    const fragments = model.getFragmentList() as unknown as PickFragments
    const { VBIntersector } = Autodesk.Viewing.Private as unknown as PickPrivate
    const part = new THREE.Box3()
    let nearest: { distance: number; element: number } | null = null
    for (const [fragId, i] of fragmentsOf()) {
      if (!ghostOfOthers(i) || fragments.isFragOff(fragId)) continue
      fragments.getWorldBounds(fragId, part)
      if (!raycaster.ray.isIntersectionBox(part)) continue
      const hits: Array<{ distance: number }> = []
      VBIntersector.rayCast(fragments.getVizmesh(fragId), raycaster, hits)
      for (const hit of hits) if (!nearest || hit.distance < nearest.distance) nearest = { distance: hit.distance, element: i }
    }
    if (!nearest || (solid?.distance !== undefined && solid.distance < nearest.distance)) return null
    return nearest.element
  }
  const ghostPick = Object.assign(new Autodesk.Viewing.ToolInterface(), { names: [GHOST_PICK], getPriority: () => 10 })
  ghostPick.handleSingleClick = (event: MouseEvent, button: number) => {
    if (button !== 0) return false
    const { canvasX, canvasY } = event as MouseEvent & { canvasX: number; canvasY: number }
    const i = ghostAt(canvasX, canvasY)
    const tag = i === null ? undefined : map.tagAt(elementRows[i]!.dbId)
    if (!tag) return false
    events.onPick(tag)
    return true
  }
  const tools = (viewer as unknown as PickViewer).toolController
  tools.registerTool(ghostPick)
  tools.activateTool(GHOST_PICK)

  // A right click opens the tag's card; a right drag still pans.
  let pressed: { x: number; y: number } | null = null
  const onDown = (e: PointerEvent) => {
    if (e.button === 2) pressed = { x: e.clientX, y: e.clientY }
  }
  const onUp = (e: PointerEvent) => {
    if (e.button !== 2 || !pressed) return
    const moved = Math.hypot(e.clientX - pressed.x, e.clientY - pressed.y)
    pressed = null
    if (moved > CLICK_SLOP_PX) return
    const rect = element.getBoundingClientRect()
    const hit = viewer.clientToWorld(e.clientX - rect.left, e.clientY - rect.top, true) as { dbId?: number } | null
    const tag = hit?.dbId !== undefined ? map.tagAt(hit.dbId) : undefined
    if (tag) events.onContext(tag, e.clientX, e.clientY)
  }
  const onMenu = (e: MouseEvent) => e.preventDefault()

  // The wheel zooms about the point under the cursor, else the pivot: each notch scales the camera's
  // distance to that point by WHEEL_STEP, so the step is relative to what is being looked at, the point
  // stays under the cursor, and zooming in stops WHEEL_NEAREST short of it. A surface the camera is already
  // nearer than that (it backed into it, or orbited up to it) is not what it zooms about, the pivot is:
  // stretching the step to reach WHEEL_NEAREST from 0.2 m sent the point looked at 2.5 times as far each
  // notch, in or out. The viewer's own dolly stepped by the distance to its pivot (kilometres away) and
  // drifted off the object; it never sees the wheel.
  const onWheel = (e: WheelEvent) => {
    e.preventDefault()
    e.stopPropagation()
    if (!e.deltaY) return
    move++ // a wheel step stops a camera flight
    const rect = element.getBoundingClientRect()
    const hit = viewer.clientToWorld(e.clientX - rect.left, e.clientY - rect.top, true) as { point?: THREE.Vector3 } | null
    const position = nav.getPosition().clone()
    const point = hit?.point && new THREE.Vector3(hit.point.x, hit.point.y, hit.point.z)
    // 1% under WHEEL_NEAREST: a zoom that stopped there stays stopped.
    const about = point && position.distanceTo(point) >= 0.99 * WHEEL_NEAREST * unit ? point : nav.getPivotPoint().clone()
    const k = Math.pow(WHEEL_STEP, -wheelSteps(e))
    const distance = position.distanceTo(about)
    // Zooming in slows to a stop WHEEL_NEAREST metres from the point instead of passing it; it never zooms out.
    const scale = k > 1 ? k : Math.min(1, Math.max(k, (WHEEL_NEAREST * unit) / Math.max(distance, 1e-6)))
    const next = about.clone().add(position.clone().sub(about).multiplyScalar(scale))
    const target = about.clone().add(nav.getTarget().clone().sub(about).multiplyScalar(scale))
    nav.setPivotPoint(about)
    nav.setView(next, target)
  }
  element.addEventListener("wheel", onWheel, { capture: true, passive: false })
  element.addEventListener("pointerdown", onDown, true)
  element.addEventListener("pointerup", onUp, true)
  element.addEventListener("contextmenu", onMenu)

  /** After a selection: the frame that draws it, then the flight to frame these objects (none: no flight). */
  function travel(dbIds: number[], since: number, reducedMotion: boolean, room: Room = "group", covered = 0): Motion {
    const turn = dbIds.length ? move + 1 : move
    const asked = halts
    const drawnAt = drawn()
    const settled = drawnAt.then(async (highlighted) => {
      const at = (settledAt: number, completed: boolean, steps: number) => ({ highlighted: highlighted - since, settled: settledAt - since, completed, steps })
      if (asked !== halts) return at(highlighted, false, 0)
      const destination = dbIds.length ? framing(dbIds, room, covered) : null
      if (!destination) return at(highlighted, true, 0)
      if (!nav.getCamera().isPerspective) nav.toPerspective()
      // Off before a flight that ends with the sea surface in front of the work; on again once one lands clear of it.
      const between = surfaceBetween(destination.position, destination.box)
      if (between) setSurfaceOff(true)
      const { landed, steps } = await moveCamera(destination.position, destination.target, reducedMotion)
      if (landed && !between) setSurfaceOff(false)
      return at(landed ? await drawn() : performance.now(), landed && turn === move, steps)
    })
    return { highlighted: drawnAt.then(() => undefined), settled }
  }

  // ---- viewpoints -----------------------------------------------------------------------
  const names = new Map<string, number[]>()
  for (const dbId of all) {
    const name = tree.getNodeName(dbId)
    if (!name) continue
    const key = name.includes("::") ? name.slice(name.indexOf("::") + 2) : name
    names.set(key, [...(names.get(key) ?? []), dbId])
  }
  let hidden: number[] = []

  // ---- sea-surface reference ------------------------------------------------------------
  // The translucent disc at mean sea level and the north arrow on it: navigation aids, not physical items. In
  // the compact layout the water is shallow, so a camera that frames a group from above stands above the sea
  // surface, and the disc and its arrow covered the work (tour shot 34). A flight that ends with them between
  // the camera and what it frames turns them off, not to a ghost; a flight clear of them, or a model
  // viewpoint, which shows the model as authored, turns them on again.
  const surfaceNodes = [...names].filter(([name]) => SEA_SURFACE.test(name)).flatMap(([, dbIds]) => dbIds)
  const surfaceIds = new Set<number>()
  for (const node of surfaceNodes) tree.enumNodeChildren(node, (dbId: number) => void surfaceIds.add(dbId), true)
  const surfaceBox = boxOf(surfaceNodes)
  /** Mean sea level in scene units, or null when the model has no sea-surface reference. */
  const seaLevel = surfaceBox.isEmpty() ? null : surfaceBox.getCenter(new THREE.Vector3()).z
  let surfaceOff = false
  function setSurfaceOff(off: boolean) {
    if (off === surfaceOff || seaLevel === null) return
    surfaceOff = off
    for (const node of surfaceNodes) model.visibilityManager.setNodeOff(node, off)
  }
  /** Whether the sea surface lies between a camera at `position` and any of the work in `box`. */
  const surfaceBetween = (position: THREE.Vector3, box: THREE.Box3) => seaLevel !== null && (position.z > seaLevel ? box.min.z < seaLevel : box.max.z > seaLevel)

  let overlayScene: unknown = null
  const groupDbIds = ({ subsystems = [], workPacks = [], tags = [] }: Group) => {
    const within = new Set(subsystems)
    const packs = new Set(workPacks)
    const tagged = new Set(tags)
    return elementRows.filter((e) => within.has(e.subsystem) || (e.workPack !== null && packs.has(e.workPack)) || (e.tag !== null && tagged.has(e.tag))).map((e) => e.dbId)
  }

  const dbIdsOf = (target: Target) => {
    if (target.kind === "tag") return map.get(target.tag)?.dbIds ?? []
    if (target.kind === "workPack") return byWorkPack.get(target.workPack) ?? []
    const parent = map.subsystemParent(target.subsystem)
    return parent?.kind === "subsystem" ? parent.dbIds : parent ? (map.get(parent.tag)?.dbIds ?? []) : []
  }

  return {
    tagCount: map.size,
    has: (tag) => map.get(tag) !== undefined,
    objectsOf(tag) {
      const objects = map.get(tag)
      return objects ? { globalIds: objects.globalIds, nodes: objects.dbIds.length } : null
    },
    subsystemParent(subsystem) {
      const parent = map.subsystemParent(subsystem)
      if (!parent || parent.kind === "tag") return parent
      return { kind: "subsystem", subsystem, nodes: parent.dbIds.length }
    },
    tags: () => map.tags(),
    show(target, { fly, since, reducedMotion }) {
      const dbIds = dbIdsOf(target)
      select(dbIds)
      return travel(fly ? dbIds : [], since, reducedMotion, target.kind === "tag" ? "object" : "group")
    },
    clear() {
      select([])
    },
    halt() {
      halts++
      move++
    },
    elements,
    async paint(colourOf) {
      const start = performance.now()
      const timing = paintNow(colourOf)
      const drawnAt = await drawn()
      return { ...timing, drawn: drawnAt - start }
    },
    paintNow,
    workPackNodes: (workPack) => byWorkPack.get(workPack)?.length ?? 0,
    frame(group, { fly, since, reducedMotion }) {
      const dbIds = groupDbIds(group)
      select([], dbIds)
      return travel(fly ? dbIds : [], since, reducedMotion)
    },
    fit(group, { since, reducedMotion, covered }) {
      return travel(groupDbIds(group), since, reducedMotion, "field", covered)
    },
    setGhostOthers(on) {
      if (on === ghostOthers) return
      ghostOthers = on
      revealAll()
    },
    boxOf(group) {
      const box = boxOf(groupDbIds(group))
      return box.isEmpty() ? null : { min: [box.min.x, box.min.y, box.min.z], max: [box.max.x, box.max.y, box.max.z] }
    },
    volumes(list) {
      if (!overlayScene) overlayScene = viewer.impl.createOverlayScene(VOLUMES)
      viewer.impl.clearOverlay(VOLUMES)
      for (const v of list) for (const mesh of volumeMeshes(v)) viewer.impl.addOverlay(VOLUMES, mesh)
      viewer.impl.invalidate(false, false, true)
    },
    project([x, y, z]) {
      const p = viewer.worldToClient(new THREE.Vector3(x, y, z))
      return { x: p.x, y: p.y, visible: p.z < 1 }
    },
    onCamera(callback) {
      viewer.addEventListener(Autodesk.Viewing.CAMERA_CHANGE_EVENT, callback)
      return () => viewer.removeEventListener(Autodesk.Viewing.CAMERA_CHANGE_EVENT, callback)
    },
    subsystemOf: (tag) => subsystemByTag.get(tag) ?? null,
    viewpoint(view, reducedMotion) {
      setSurfaceOff(false)
      if (hidden.length) viewer.show(hidden, model)
      for (const i of viewHidden) hiddenNow[i] = false
      hidden = view.hide.flatMap((name) => names.get(name) ?? [])
      if (hidden.length) viewer.hide(hidden, model)
      viewHidden = elementsUnder(hidden)
      for (const i of viewHidden) hiddenNow[i] = true
      // Showing the old storeys showed what the overlay ghosts in them.
      reveal(everyElement())
      nav.toPerspective()
      nav.setVerticalFov(view.fov, true)
      void moveCamera(toScene(view.position), toScene(view.target), reducedMotion).then(({ landed }) => {
        if (landed && view.projection === "orthographic") nav.toOrthographic()
      })
    },
    pointsOf(tag) {
      const dbIds = map.get(tag)?.dbIds
      if (!dbIds) return []
      const box = boxOf(dbIds)
      if (box.isEmpty()) return []
      const corners = [box.min, box.max].map((p) => viewer.worldToClient(p.clone()))
      const center = viewer.worldToClient(box.getCenter(new THREE.Vector3()))
      const [x0, x1] = [Math.min(corners[0]!.x, corners[1]!.x), Math.max(corners[0]!.x, corners[1]!.x)]
      const [y0, y1] = [Math.min(corners[0]!.y, corners[1]!.y), Math.max(corners[0]!.y, corners[1]!.y)]
      const candidates = [{ x: center.x, y: center.y }]
      for (let i = 1; i < 6; i++) for (let j = 1; j < 6; j++) candidates.push({ x: x0 + ((x1 - x0) * i) / 6, y: y0 + ((y1 - y0) * j) / 6 })
      const width = viewer.container.clientWidth
      const height = viewer.container.clientHeight
      return candidates.filter(({ x, y }) => {
        if (x < 0 || y < 0 || x > width || y > height) return false
        const ghost = ghostAt(x, y)
        if (ghost !== null) return map.tagAt(elementRows[ghost]!.dbId) === tag
        const hit = viewer.clientToWorld(x, y, true) as { dbId?: number } | null
        return hit?.dbId !== undefined && map.tagAt(hit.dbId) === tag
      })
    },
    boundsOf(target) {
      const dbIds = dbIdsOf(typeof target === "string" ? { kind: "tag", tag: target } : target)
      const box = dbIds.length ? boxOf(dbIds) : null
      if (!box || box.isEmpty()) return null
      const corners = [0, 1, 2, 3, 4, 5, 6, 7].map((i) =>
        viewer.worldToClient(new THREE.Vector3(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z))
      )
      const clamp = (v: number, max: number) => Math.min(Math.max(v, 0), max)
      const [width, height] = [viewer.container.clientWidth, viewer.container.clientHeight]
      return {
        x0: clamp(Math.min(...corners.map((c) => c.x)), width),
        y0: clamp(Math.min(...corners.map((c) => c.y)), height),
        x1: clamp(Math.max(...corners.map((c) => c.x)), width),
        y1: clamp(Math.max(...corners.map((c) => c.y)), height),
      }
    },
    seaSurfaceCover() {
      const [width, height] = [viewer.container.clientWidth, viewer.container.clientHeight]
      const [columns, rows] = [32, 20]
      let covered = 0
      for (let i = 0; i < columns; i++) {
        for (let j = 0; j < rows; j++) {
          const hit = viewer.clientToWorld(((i + 0.5) * width) / columns, ((j + 0.5) * height) / rows, false) as { dbId?: number } | null
          if (hit?.dbId !== undefined && surfaceIds.has(hit.dbId)) covered++
        }
      }
      return covered / (columns * rows)
    },
    async drawn() {
      // Two frames for the viewer to take in a change, then its final frame.
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
      if (finalFrame) return
      await new Promise<void>((resolve) => finalWaiters.push(resolve))
    },
    setOnScreen(on) {
      onScreen = on
      if (!on) for (const done of [...waiting]) done()
    },
    camera() {
      const v = (p: THREE.Vector3) => [p.x, p.y, p.z]
      const box = model.getBoundingBox()
      return { position: v(nav.getPosition()), target: v(nav.getTarget()), pivot: v(nav.getPivotPoint()), model: { min: v(box.min), max: v(box.max) }, metre: unit }
    },
    setCamera(position, target) {
      move++
      const [p, t] = [position, target].map((x) => new THREE.Vector3(x[0], x[1], x[2]))
      nav.setPivotPoint(t!)
      nav.setView(p!, t!)
    },
    destroy() {
      move++
      tools.deregisterTool(ghostPick)
      element.removeEventListener("pointerdown", onDown, true)
      element.removeEventListener("pointerup", onUp, true)
      element.removeEventListener("contextmenu", onMenu)
      element.removeEventListener("wheel", onWheel, { capture: true })
      viewer.finish()
    },
  }
}

/** The model's storey of the sea-surface reference, "SEA Sea surface reference (hide to see the hull)", as its viewpoints name it. */
const SEA_SURFACE = /^SEA Sea surface reference\b/

/** The viewer tool that picks a ghost of Ghost others. */
const GHOST_PICK = "capitcalc-ghost-pick"
/** What the ghost pick uses of the viewer that its typings leave out. */
interface PickFragments {
  getWorldBounds(fragId: number, box: THREE.Box3): void
  getVizmesh(fragId: number): THREE.Mesh
  isFragOff(fragId: number): boolean
}
interface PickPrivate {
  VBIntersector: { rayCast(mesh: THREE.Mesh, raycaster: THREE.Raycaster, hits: Array<{ distance: number }>): void }
}
interface PickViewer {
  toolController: { registerTool(tool: object): boolean; activateTool(name: string): boolean; deregisterTool(tool: object): boolean }
}

/** The overlay scene the assumption volumes are drawn in. */
const VOLUMES = "capitcalc-volumes"
/** Assumptions read as drawn, not built: a faint fill, edges in the conflict mark's near-white. */
const VOLUME_FILL = { color: 0xf4f4f4, opacity: 0.08 }
const VOLUME_EDGE = 0xf4f4f4

/** A translucent box and its twelve edges. */
function volumeMeshes({ min, max }: WorldBox): THREE.Mesh[] {
  const size = [0, 1, 2].map((i) => Math.max(0.1, max[i]! - min[i]!))
  const centre = [0, 1, 2].map((i) => (min[i]! + max[i]!) / 2)
  const fill = new THREE.Mesh(
    new THREE.BoxGeometry(size[0]!, size[1]!, size[2]!),
    new THREE.MeshBasicMaterial({ color: VOLUME_FILL.color, opacity: VOLUME_FILL.opacity, transparent: true, depthWrite: false })
  )
  fill.position.set(centre[0]!, centre[1]!, centre[2]!)
  const corners = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => new THREE.Vector3(i & 1 ? max[0] : min[0], i & 2 ? max[1] : min[1], i & 4 ? max[2] : min[2]))
  const edges = new THREE.Geometry()
  for (const [a, b] of [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]] as const) edges.vertices.push(corners[a]!, corners[b]!)
  // 1 is three.js's LinePieces: each pair of vertices is one segment. The overlay scene takes any object.
  const line = new THREE.Line(edges, new THREE.LineBasicMaterial({ color: VOLUME_EDGE, opacity: 0.7, transparent: true }), 1)
  return [fill, line as unknown as THREE.Mesh]
}

/** "#rrggbb" as the viewer's theming colour, laid fully over the shaded surface. */
function vector(hex: string): THREE.Vector4 {
  const n = Number.parseInt(hex.slice(1), 16)
  return new THREE.Vector4(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255, 1)
}

/** cubic-bezier(0.77, 0, 0.175, 1), --ease-in-out in the approved mockup. */
function ease(t: number): number {
  const [x1, y1, x2, y2] = [0.77, 0, 0.175, 1]
  const at = (a: number, b: number, s: number) => 3 * a * s * (1 - s) ** 2 + 3 * b * s ** 2 * (1 - s) + s ** 3
  let lo = 0
  let hi = 1
  for (let i = 0; i < 24; i++) {
    const mid = (lo + hi) / 2
    if (at(x1, x2, mid) < t) lo = mid
    else hi = mid
  }
  return at(y1, y2, (lo + hi) / 2)
}
