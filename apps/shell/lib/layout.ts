// Use-case presets and the seams layout: a tree of rows and columns whose leaves are panel
// ids. Pure; the stage turns rects into positions and seams into splitters.

export type LayoutNode = string | { dir: "row" | "col"; kids: Array<{ size: number; node: LayoutNode }> }

import type { SelectionTarget } from "@capitcalc/contract"

export type UseCaseId = "uc0" | "uc1" | "uc2" | "uc3" | "uc4"

export interface UseCase {
  id: UseCaseId
  n: number
  name: string
  long: string
  tree: LayoutNode
  /** The kinds of context this use case's link may carry; any kind when unset. */
  linkKinds?: readonly SelectionTarget["kind"][]
}

const row = (...kids: Array<[number, LayoutNode]>): LayoutNode => ({ dir: "row", kids: kids.map(([size, node]) => ({ size, node })) })
const col = (...kids: Array<[number, LayoutNode]>): LayoutNode => ({ dir: "col", kids: kids.map(([size, node]) => ({ size, node })) })

/**
 * The approved presets (design/mockups/pass-2), with the built panels' ids. UC0 starts in
 * Falkor Surface (RFP 3.1 step 1) and frames every built panel. Leaves for panels not built
 * yet (cms, schedule, findings, tracking) are pruned away until they register.
 */
export const USE_CASES: readonly UseCase[] = [
  {
    id: "uc0",
    n: 0,
    name: "Core",
    long: "Connected project data",
    tree: col([0.5, row([0.36, "falkor"], [0.32, "twin"], [0.32, "pid"])], [0.5, row([0.5, "register"], [0.5, "docs"])]),
  },
  {
    id: "uc1",
    n: 1,
    name: "Completions",
    long: "Systems completion and commissioning",
    tree: col([0.54, row([0.5, "twin"], [0.5, "cms"])], [0.46, row([0.6, "schedule"], [0.4, "docs"])]),
    // RFP 3.2 step 5: the link goes to the outstanding items in the CMS, which are a tag's or a
    // sub-system's check sheets; a document opened since (the awaited vendor document) is not one.
    linkKinds: ["tag", "system"],
  },
  {
    id: "uc2",
    n: 2,
    name: "4D",
    long: "Critical path visualisation",
    // At 1920 every panel gets at least its floor: register 844 of 840, tracking 825 of 820,
    // Primavera 1075 of 880, so no app wraps or is cut; narrower screens scale the frames.
    tree: col([0.55, row([0.57, "twin"], [0.43, "tracking"])], [0.45, row([0.56, "schedule"], [0.44, "register"])]),
  },
  {
    id: "uc3",
    n: 3,
    name: "Validation",
    long: "Engineering data validation",
    // RFP 3.4 step 3: the finding beside the P&ID record, the datasheet in the DMS and the register.
    // The findings panel states the ECL requirement and version; the ECL and 3D are one click away.
    tree: row([0.34, "findings"], [0.66, col([0.5, row([0.5, "pid"], [0.5, "docs"])], [0.5, "register"])]),
  },
  {
    id: "uc4",
    n: 4,
    name: "Materials",
    long: "Tag and material status tracking",
    // RFP 3.5 steps 1 to 5: the model coloured by late and at-risk material beside the tracking
    // panel; the equipment tag in the register and its outstanding documents in the DMS below.
    // Primavera's installation activity is in the tracking panel until a schedule panel exists.
    tree: col([0.56, row([0.48, "twin"], [0.52, "tracking"])], [0.44, row([0.5, "register"], [0.5, "docs"])]),
  },
]

export function leaves(node: LayoutNode, out: string[] = []): string[] {
  if (typeof node === "string") out.push(node)
  else for (const k of node.kids) leaves(k.node, out)
  return out
}

/**
 * The tree with only the panels that are present, normalised. With all of them present it is the
 * tree as it was, to the pixel: a stored layout draws the same after a reload.
 */
export function prune(node: LayoutNode, present: ReadonlySet<string>): LayoutNode | null {
  if (leaves(node).every((id) => present.has(id))) return node
  const cut = (n: LayoutNode): LayoutNode | null => {
    if (typeof n === "string") return present.has(n) ? n : null
    const kids = n.kids.flatMap((k) => {
      const c = cut(k.node)
      return c === null ? [] : [{ size: k.size, node: c }]
    })
    return kids.length === 0 ? null : { dir: n.dir, kids }
  }
  const out = cut(node)
  return out === null ? null : normalise(out)
}

/**
 * The form a move or a removal leaves a tree in: the sizes in a node add up to 1, a node never sits inside
 * one of its own direction (its children join the outer one), and a lone child is its node.
 */
export function normalise(node: LayoutNode): LayoutNode {
  if (typeof node === "string") return node
  const kids = node.kids.flatMap((k) => {
    const n = normalise(k.node)
    return typeof n === "string" || n.dir !== node.dir ? [{ size: k.size, node: n }] : n.kids.map((g) => ({ size: k.size * g.size, node: g.node }))
  })
  if (kids.length === 1) return kids[0]!.node
  const sum = kids.reduce((s, k) => s + k.size, 0)
  return { dir: node.dir, kids: kids.map((k) => ({ size: k.size / sum, node: k.node })) }
}

export interface Rect {
  x: number
  y: number
  w: number
  h: number
}

/** A splitter between two siblings: `path` addresses the parent node, `index` the first sibling. */
export interface Seam {
  vertical: boolean
  x: number
  y: number
  length: number
  path: number[]
  index: number
  /** Pixels the parent spreads its kids over, for converting a drag into sizes. */
  span: number
}

const GAP = 1

export function place(tree: LayoutNode, box: Rect): { rects: Record<string, Rect>; seams: Seam[] } {
  const rects: Record<string, Rect> = {}
  const seams: Seam[] = []
  const walk = (node: LayoutNode, { x, y, w, h }: Rect, path: number[]) => {
    if (typeof node === "string") {
      rects[node] = { x, y, w, h }
      return
    }
    const across = node.dir === "row"
    const span = (across ? w : h) - GAP * (node.kids.length - 1)
    const sum = node.kids.reduce((s, k) => s + k.size, 0)
    let at = across ? x : y
    node.kids.forEach((k, i) => {
      const last = i === node.kids.length - 1
      const len = last ? (across ? x + w : y + h) - at : Math.round((span * k.size) / sum)
      walk(k.node, across ? { x: at, y, w: len, h } : { x, y: at, w, h: len }, [...path, i])
      at += len
      if (!last) {
        seams.push(across ? { vertical: true, x: at, y, length: h, path, index: i, span } : { vertical: false, x, y: at, length: w, path, index: i, span })
        at += GAP
      }
    })
  }
  walk(tree, box, [])
  return { rects, seams }
}

/** Below this width the stage stacks every panel in one scrolling column. */
export const STACK_BELOW = 760
/** A stacked panel's height. */
const STACKED_HEIGHT = 560

export function stack(ids: readonly string[], width: number): { rects: Record<string, Rect>; seams: Seam[]; height: number } {
  const rects: Record<string, Rect> = {}
  const seams: Seam[] = []
  ids.forEach((id, i) => {
    const y = i * (STACKED_HEIGHT + GAP)
    rects[id] = { x: 0, y, w: width, h: STACKED_HEIGHT }
    if (i > 0) seams.push({ vertical: false, x: 0, y: y - GAP, length: width, path: [], index: i - 1, span: 0 })
  })
  return { rects, seams, height: ids.length * (STACKED_HEIGHT + GAP) - GAP }
}

/**
 * A framed app is laid out at no less than its floor: the width its own layout was built for
 * (from the panel registry) and 400 px of height. A smaller slot shows the app scaled down to
 * fit rather than reflowed below that size.
 */
export const FRAME_MIN_HEIGHT = 400

export function frameScale(w: number, h: number, minWidth: number): number {
  // A slot not measured yet (zero wide or tall) lays the frame out unscaled, never at 0/0.
  if (w <= 0 || h <= 0) return 1
  return Math.min(1, w / minWidth, h / FRAME_MIN_HEIGHT)
}

// ---- resizing: how far a seam may travel, in px ----

type Split = Exclude<LayoutNode, string>

/** A panel header's height. */
export const HEAD = 36
/** A panel is never made so small that its frame shows under this scale. */
const SCALE_FLOOR = 0.4
const MIN_WIDTH = 280
/** Two sides at exactly their least sizes add up to a hair less than the room they fill. */
const ROUNDING = 1e-3

export interface Size {
  w: number
  h: number
}
/** The least size a panel is resized to, by panel id. */
export type Mins = (id: string) => Size

export const panelMin = (minWidth: number): Size => ({ w: Math.max(MIN_WIDTH, Math.round(minWidth * SCALE_FLOOR)), h: HEAD + FRAME_MIN_HEIGHT * SCALE_FLOOR })

/** The least size a whole subtree fits in with every panel at its own least size. */
export function minSize(node: LayoutNode, mins: Mins): Size {
  if (typeof node === "string") return mins(node)
  const kids = node.kids.map((k) => minSize(k.node, mins))
  const gaps = GAP * (kids.length - 1)
  const sum = (axis: "w" | "h") => kids.reduce((s, k) => s + k[axis], gaps)
  const most = (axis: "w" | "h") => Math.max(...kids.map((k) => k[axis]))
  return node.dir === "row" ? { w: sum("w"), h: most("h") } : { w: most("w"), h: sum("h") }
}

const axisOf = (dir: Split["dir"]) => (dir === "row" ? "w" : "h")
const nodeAt = (tree: LayoutNode, path: number[]): Split => path.reduce<LayoutNode>((n, i) => (n as Split).kids[i]!.node, tree) as Split

/** Each child's box when a node's children take `px` along its direction. */
function boxesOf(node: Split, box: Rect, px: number[]): Rect[] {
  let at = node.dir === "row" ? box.x : box.y
  return px.map((len) => {
    const b = node.dir === "row" ? { x: at, y: box.y, w: len, h: box.h } : { x: box.x, y: at, w: box.w, h: len }
    at += len + GAP
    return b
  })
}
const spanOf = (node: Split, box: Rect) => box[axisOf(node.dir)] - GAP * (node.kids.length - 1)
function pxOf(node: Split, box: Rect): number[] {
  const span = spanOf(node, box)
  const sum = node.kids.reduce((s, k) => s + k.size, 0)
  return node.kids.map((k) => (span * k.size) / sum)
}

/**
 * Every child at its least size or more wherever its parent has the room for all of them: a child
 * under it is raised to it and the others give in proportion to what they can spare. A node without
 * that room keeps its sizes.
 */
export function clampToMins(tree: LayoutNode, box: Rect, mins: Mins): LayoutNode {
  if (typeof tree === "string") return tree
  const span = spanOf(tree, box)
  const least = tree.kids.map((k) => minSize(k.node, mins)[axisOf(tree.dir)])
  let px = pxOf(tree, box)
  const need = px.reduce((s, p, i) => s + Math.max(0, least[i]! - p), 0)
  if (need > 0 && least.reduce((s, m) => s + m, 0) <= span + ROUNDING) {
    const spare = px.reduce((s, p, i) => s + Math.max(0, p - least[i]!), 0)
    px = px.map((p, i) => (p <= least[i]! ? least[i]! : p - ((p - least[i]!) / spare) * need))
  }
  const boxes = boxesOf(tree, box, px)
  return { dir: tree.dir, kids: tree.kids.map((k, i) => ({ size: px[i]! / span, node: clampToMins(k.node, boxes[i]!, mins) })) }
}

/** A seam's travel, in px of its first side; `pair` is what its two sides share. */
export function seamLimits(tree: LayoutNode, seam: Seam, mins: Mins): { min: number; max: number; now: number; pair: number } {
  const node = nodeAt(tree, seam.path)
  const a = node.kids[seam.index]!
  const b = node.kids[seam.index + 1]!
  const sum = node.kids.reduce((s, k) => s + k.size, 0)
  const pair = (seam.span * (a.size + b.size)) / sum
  const now = (seam.span * a.size) / sum
  const minA = minSize(a.node, mins)[axisOf(node.dir)]
  const minB = minSize(b.node, mins)[axisOf(node.dir)]
  // Two sides without room for both their least sizes (a small window) share what there is.
  if (minA + minB > pair + ROUNDING) return { min: Math.min(now, pair * 0.18), max: Math.max(now, pair * 0.82), now, pair }
  // A window made smaller can leave a side under its least size already; it never has to jump.
  return { min: Math.min(now, minA), max: Math.max(now, pair - minB), now, pair }
}

/**
 * The seam's first side becomes `px` long, within its travel. The two sides keep their room
 * between them, and a panel nested in either is held at its least size. Nothing else changes.
 */
export function resizeTo(tree: LayoutNode, seam: Seam, px: number, box: Rect, mins: Mins): LayoutNode {
  const { min, max, pair } = seamLimits(tree, seam, mins)
  const share = Math.max(min, Math.min(max, px)) / pair
  const walk = (node: Split, at: Rect, path: number[]): LayoutNode => {
    if (path.length > 0) {
      const boxes = boxesOf(node, at, pxOf(node, at))
      return { dir: node.dir, kids: node.kids.map((k, i) => (i === path[0] ? { ...k, node: walk(k.node as Split, boxes[i]!, path.slice(1)) } : k)) }
    }
    const both = node.kids[seam.index]!.size + node.kids[seam.index + 1]!.size
    const sized: Split = { dir: node.dir, kids: node.kids.map((k, i) => (i === seam.index ? { ...k, size: both * share } : i === seam.index + 1 ? { ...k, size: both * (1 - share) } : k)) }
    const boxes = boxesOf(sized, at, pxOf(sized, at))
    return { dir: sized.dir, kids: sized.kids.map((k, i) => (i === seam.index || i === seam.index + 1 ? { ...k, node: clampToMins(k.node, boxes[i]!, mins) } : k)) }
  }
  return walk(tree as Split, box, seam.path)
}

/** The share of the pair the preset gives a seam's first side, where the preset has the same two neighbours; else half. */
export function presetShare(tree: LayoutNode, preset: LayoutNode | null, seam: Seam): number {
  const node = nodeAt(tree, seam.path)
  const key = (n: LayoutNode) => leaves(n).sort().join(" ")
  const first = key(node.kids[seam.index]!.node)
  const second = key(node.kids[seam.index + 1]!.node)
  const find = (n: LayoutNode | null): number | null => {
    if (n === null || typeof n === "string") return null
    for (const [i, k] of n.kids.entries()) {
      const next = n.kids[i + 1]
      if (next && n.dir === node.dir && key(k.node) === first && key(next.node) === second) return k.size / (k.size + next.size)
      const inside = find(k.node)
      if (inside !== null) return inside
    }
    return null
  }
  return find(preset) ?? 0.5
}

/** A step of `id`'s own width or height by `delta` px, through the nearest seam that changes it; null when there is none or it is at its limit. */
export function stepSize(tree: LayoutNode, id: string, axis: "w" | "h", delta: number, box: Rect, mins: Mins): LayoutNode | null {
  const pathTo = (node: LayoutNode): number[] | null => {
    if (typeof node === "string") return node === id ? [] : null
    for (const [i, k] of node.kids.entries()) {
      const rest = pathTo(k.node)
      if (rest) return [i, ...rest]
    }
    return null
  }
  const path = pathTo(tree) ?? []
  for (let depth = path.length - 1; depth >= 0; depth--) {
    const parent = nodeAt(tree, path.slice(0, depth))
    if (axisOf(parent.dir) !== axis) continue
    // The seam after the panel's branch, or the one before it where it is the last.
    const last = path[depth] === parent.kids.length - 1
    const index = last ? path[depth]! - 1 : path[depth]!
    const seam = place(tree, box).seams.find((s) => s.index === index && s.path.join() === path.slice(0, depth).join())!
    const { min, max, now } = seamLimits(tree, seam, mins)
    const to = Math.max(min, Math.min(max, now + (last ? -delta : delta)))
    return Math.abs(to - now) < 0.5 ? null : resizeTo(tree, seam, to, box, mins)
  }
  return null
}

// ---- moving: which drop a point means ----

export type Edge = "left" | "right" | "top" | "bottom"
/** What letting go does: trade places with a panel, or sit along an edge of one, or of the whole stage (null). */
export type Drop = { kind: "swap"; target: string } | { kind: "edge"; target: string | null; edge: Edge }

const STAGE_EDGE = 24
/** The drop held now reaches this much further than it is drawn, so a hand at a border does not flicker between two. */
const HOLD = 8

const EDGES: readonly Edge[] = ["left", "right", "top", "bottom"]
const distances = (r: Rect, p: { x: number; y: number }): Record<Edge, number> => ({ left: p.x - r.x, right: r.x + r.w - p.x, top: p.y - r.y, bottom: r.y + r.h - p.y })
const within = (r: Rect, p: { x: number; y: number }, grow = 0) => Object.values(distances(r, p)).every((d) => d >= -grow)

/** The stage's outer 24 px, else the edge band or the middle of the panel under the point. Over the dragged panel itself: none. */
export function dropAt(rects: Record<string, Rect>, box: Rect, point: { x: number; y: number }, dragged: string, held: Drop | null): Drop | null {
  if (!within(box, point) || within(rects[dragged]!, point)) return null
  /** The edge the point is nearest to, in shares of that edge's depth, if it is inside any. */
  const edgeOf = (r: Rect, depth: (e: Edge) => number, slack: (e: Edge) => number): Edge | null => {
    const d = distances(r, point)
    const [share, edge] = EDGES.map((e) => [(d[e] - slack(e)) / depth(e), e] as const).sort((a, b) => a[0] - b[0])[0]!
    return share < 1 ? edge : null
  }
  const heldEdge = held?.kind === "edge" ? held : null
  const outer = edgeOf(box, () => STAGE_EDGE, (e) => (heldEdge?.target === null && heldEdge.edge === e ? HOLD : 0))
  if (outer) return { kind: "edge", target: null, edge: outer }
  const keeps = held?.target != null && held.target in rects && within(rects[held.target]!, point, HOLD)
  const target = keeps ? held.target! : Object.keys(rects).find((id) => within(rects[id]!, point))
  if (target === undefined) return null
  const r = rects[target]!
  const across = Math.max(56, Math.min(200, r.w * 0.25))
  const down = Math.max(56, Math.min(160, r.h * 0.25))
  const slack = (e: Edge) => (held?.target !== target ? 0 : held.kind === "swap" ? -HOLD : held.edge === e ? HOLD : 0)
  const edge = edgeOf(r, (e) => (e === "left" || e === "right" ? across : down), slack)
  return edge ? { kind: "edge", target, edge } : { kind: "swap", target }
}

export const sameDrop = (a: Drop | null, b: Drop | null) => a === b || (!!a && !!b && a.target === b.target && (a.kind === "edge" ? b.kind === "edge" && a.edge === b.edge : b.kind === "swap"))
