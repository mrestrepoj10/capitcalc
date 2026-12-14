// The panel registry's layout operations, pure, and the layouts a presenter changed, kept in
// this browser. A change touches one use case's tree; every other panel keeps its frame, its
// app state and its session: the stage moves it, never reloads it.
import { leaves, place, prune, USE_CASES, type LayoutNode, type UseCaseId } from "@/lib/layout"

export type Trees = Record<UseCaseId, LayoutNode | null>

export function presetTrees(present: ReadonlySet<string>): Trees {
  return Object.fromEntries(USE_CASES.map((uc) => [uc.id, prune(uc.tree, present)])) as Trees
}

export function sameTree(a: LayoutNode | null, b: LayoutNode | null): boolean {
  if (a === null || b === null || typeof a === "string" || typeof b === "string") return a === b
  return a.dir === b.dir && a.kids.length === b.kids.length && a.kids.every((k, i) => k.size === b.kids[i]!.size && sameTree(k.node, b.kids[i]!.node))
}

/** The tree without `id`; its neighbours take its room. */
export function removeLeaf(tree: LayoutNode, id: string): LayoutNode | null {
  return prune(tree, new Set(leaves(tree).filter((l) => l !== id)))
}

/** `incoming` takes `outgoing`'s place, at its size; nothing else changes. */
export function replaceLeaf(tree: LayoutNode, outgoing: string, incoming: string): LayoutNode {
  if (typeof tree === "string") return tree === outgoing ? incoming : tree
  return { dir: tree.dir, kids: tree.kids.map((k) => ({ ...k, node: replaceLeaf(k.node, outgoing, incoming) })) }
}

/**
 * `id` joins a use case's tree. While the tree is still its preset with panels taken out, and the
 * preset has a place for `id`, it goes back to that place. Otherwise it takes half of the largest
 * panel, split along that panel's long side, so only that panel gives up room.
 */
export function addLeaf(tree: LayoutNode | null, id: string, preset: LayoutNode): LayoutNode {
  if (!tree) return id
  const here = leaves(tree)
  if (leaves(preset).includes(id) && sameTree(tree, prune(preset, new Set(here)))) return prune(preset, new Set([...here, id]))!
  const { rects } = place(tree, { x: 0, y: 0, w: 1600, h: 900 })
  const [largest] = Object.entries(rects).sort(([, a], [, b]) => b.w * b.h - a.w * a.h)[0]!
  const r = rects[largest]!
  const split: LayoutNode = { dir: r.w >= r.h ? "row" : "col", kids: [{ size: 0.5, node: largest }, { size: 0.5, node: id }] }
  const graft = (node: LayoutNode): LayoutNode => (typeof node === "string" ? (node === largest ? split : node) : { dir: node.dir, kids: node.kids.map((k) => ({ ...k, node: graft(k.node) })) })
  return graft(tree)
}

// ---- the layouts a presenter changed, per use case, in this browser ----

const KEY = "capitcalc.layouts.v1"

/** A stored tree, read at the boundary: rows and columns of two or more, each leaf once, sizes positive. */
function parseTree(raw: unknown, seen = new Set<string>()): LayoutNode | undefined {
  if (typeof raw === "string") {
    if (seen.has(raw)) return undefined
    seen.add(raw)
    return raw
  }
  if (!raw || typeof raw !== "object") return undefined
  const { dir, kids } = raw as { dir?: unknown; kids?: unknown }
  if ((dir !== "row" && dir !== "col") || !Array.isArray(kids) || kids.length < 2) return undefined
  const out: Array<{ size: number; node: LayoutNode }> = []
  for (const k of kids as Array<{ size?: unknown; node?: unknown }>) {
    const node = parseTree(k?.node, seen)
    if (node === undefined || typeof k.size !== "number" || !(k.size > 0)) return undefined
    out.push({ size: k.size, node })
  }
  return { dir, kids: out }
}

/** What this browser keeps, as stored: null when nothing is. */
export function readStoredTrees(): string | null {
  try {
    return localStorage.getItem(KEY)
  } catch {
    return null
  }
}

/** The presets, with each use case a presenter changed as they left it. */
export function storedTrees(stored: string | null, presets: Trees, known: ReadonlySet<string>): Trees {
  let raw: Record<string, unknown>
  try {
    raw = JSON.parse(stored ?? "{}")
  } catch {
    return presets
  }
  if (!raw || typeof raw !== "object") return presets
  const out = { ...presets }
  for (const uc of USE_CASES) {
    if (!(uc.id in raw)) continue
    const tree = parseTree(raw[uc.id])
    // A panel this deployment does not frame is left out; the rest keep their places.
    if (tree !== undefined) out[uc.id] = prune(tree, known)
  }
  return out
}

/** Keeps the use cases that differ from their preset; one back at its preset is forgotten. */
export function storeTrees(trees: Trees, presets: Trees) {
  const changed = Object.fromEntries(USE_CASES.filter((uc) => !sameTree(trees[uc.id], presets[uc.id])).map((uc) => [uc.id, trees[uc.id]]))
  try {
    if (Object.keys(changed).length) localStorage.setItem(KEY, JSON.stringify(changed))
    else localStorage.removeItem(KEY)
  } catch {}
}

export function clearStoredTrees() {
  try {
    localStorage.removeItem(KEY)
  } catch {}
}
