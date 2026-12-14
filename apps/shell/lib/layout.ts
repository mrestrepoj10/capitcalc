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

/** The tree with only the panels that are present; single children collapse into their parent. */
export function prune(node: LayoutNode, present: ReadonlySet<string>): LayoutNode | null {
  if (typeof node === "string") return present.has(node) ? node : null
  const kids = node.kids.flatMap((k) => {
    const n = prune(k.node, present)
    return n === null ? [] : [{ size: k.size, node: n }]
  })
  if (kids.length === 0) return null
  if (kids.length === 1) return kids[0]!.node
  return { dir: node.dir, kids }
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

/** Moves the seam at `path`/`index` by `delta` pixels, keeping each side at least 18% of the pair. */
export function resize(tree: LayoutNode, seam: Seam, start: LayoutNode, delta: number): LayoutNode {
  const at = (node: LayoutNode, path: number[]): LayoutNode => (path.length === 0 ? node : at((node as Exclude<LayoutNode, string>).kids[path[0]!]!.node, path.slice(1)))
  const from = at(start, seam.path) as Exclude<LayoutNode, string>
  const a0 = from.kids[seam.index]!.size
  const b0 = from.kids[seam.index + 1]!.size
  const sum = from.kids.reduce((s, k) => s + k.size, 0)
  const d = (delta / seam.span) * sum
  const min = (a0 + b0) * 0.18
  const a = Math.max(min, Math.min(a0 + b0 - min, a0 + d))
  const rebuild = (node: LayoutNode, path: number[]): LayoutNode => {
    if (typeof node === "string") return node
    if (path.length === 0) {
      return { dir: node.dir, kids: node.kids.map((k, i) => (i === seam.index ? { ...k, size: a } : i === seam.index + 1 ? { ...k, size: a0 + b0 - a } : k)) }
    }
    return { dir: node.dir, kids: node.kids.map((k, i) => (i === path[0] ? { ...k, node: rebuild(k.node, path.slice(1)) } : k)) }
  }
  return rebuild(tree, seam.path)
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
