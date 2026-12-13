// The panel registry's layout operations, pure. A panel joins or leaves the workspace; only the
// trees change. Every other panel keeps its frame, its app state and its session: the stage
// moves it, never reloads it.
import { leaves, place, prune, USE_CASES, type LayoutNode, type UseCaseId } from "@/lib/layout"

export type Trees = Record<UseCaseId, LayoutNode | null>

export function presetTrees(present: ReadonlySet<string>): Trees {
  return Object.fromEntries(USE_CASES.map((uc) => [uc.id, prune(uc.tree, present)])) as Trees
}

const swapLeaf = (node: LayoutNode, from: string, to: string): LayoutNode =>
  typeof node === "string" ? (node === from ? to : node) : { dir: node.dir, kids: node.kids.map((k) => ({ ...k, node: swapLeaf(k.node, from, to) })) }

/** The panel leaves every use case; its neighbours take its room. */
export function removePanel(trees: Trees, id: string): Trees {
  const others = (tree: LayoutNode | null) => new Set(tree ? leaves(tree).filter((l) => l !== id) : [])
  return Object.fromEntries(Object.entries(trees).map(([uc, tree]) => [uc, tree && prune(tree, others(tree))])) as Trees
}

/**
 * The panel joins the workspace. Each use case whose preset has a place for it gets it there
 * (that use case's tree is rebuilt from its preset). In the use case on screen, a panel its
 * preset has no place for takes half of the largest panel, split along that panel's long side.
 */
export function addPanel(trees: Trees, present: ReadonlySet<string>, id: string, active: UseCaseId): Trees {
  const next = new Set([...present, id])
  const out = { ...trees }
  for (const uc of USE_CASES) {
    if (leaves(uc.tree).includes(id)) out[uc.id] = prune(uc.tree, next)
  }
  const tree = out[active]
  if (tree && leaves(tree).includes(id)) return out
  if (!tree) return { ...out, [active]: id }
  const { rects } = place(tree, { x: 0, y: 0, w: 1600, h: 900 })
  const [largest] = Object.entries(rects).sort(([, a], [, b]) => b.w * b.h - a.w * a.h)[0]!
  const r = rects[largest]!
  const split: LayoutNode = { dir: r.w >= r.h ? "row" : "col", kids: [{ size: 0.5, node: largest }, { size: 0.5, node: id }] }
  const graft = (node: LayoutNode): LayoutNode =>
    typeof node === "string" ? (node === largest ? split : node) : { dir: node.dir, kids: node.kids.map((k) => ({ ...k, node: graft(k.node) })) }
  return { ...out, [active]: graft(tree) }
}

/**
 * `incoming` takes `outgoing`'s place in the use case on screen, at its size; `outgoing` leaves
 * the workspace. In the other use cases `incoming` appears where its preset puts it.
 */
export function replacePanel(trees: Trees, present: ReadonlySet<string>, outgoing: string, incoming: string, active: UseCaseId): Trees {
  const out = removePanel(trees, outgoing)
  if (!present.has(incoming)) {
    const next = new Set([...present].filter((p) => p !== outgoing)).add(incoming)
    for (const uc of USE_CASES) if (uc.id !== active && leaves(uc.tree).includes(incoming)) out[uc.id] = prune(uc.tree, next)
  }
  const tree = trees[active]
  if (tree) {
    const here = leaves(tree)
    const without = here.includes(incoming) ? prune(tree, new Set(here.filter((l) => l !== incoming))) : tree
    out[active] = without && swapLeaf(without, outgoing, incoming)
  }
  return out
}
