// The stage's tree edits: what a move, a resize and a drop point do, over every use-case preset and
// the trees moves make from them, with the panels' real least widths.
import { describe, expect, it } from "vitest"

import { clampToMins, dropAt, leaves, minSize, normalise, panelMin, place, presetShare, prune, resizeTo, seamLimits, stepSize, USE_CASES, type Drop, type Edge, type LayoutNode, type Mins, type Rect } from "@/lib/layout"
import { addLeaf, insertAtEdge, moveLeaf, presetTrees, removeLeaf, sameTree, storedTrees, swapLeaves } from "@/lib/registry"

const MIN_WIDTHS: Record<string, number> = { register: 840, docs: 720, pid: 560, twin: 480, falkor: 800, ecl: 720, findings: 560, cms: 720, tracking: 820, schedule: 880 }
const ALL = new Set(Object.keys(MIN_WIDTHS))
const mins: Mins = (id) => panelMin(MIN_WIDTHS[id]!)
const box: Rect = { x: 0, y: 0, w: 1440, h: 816 }
const EDGES: Edge[] = ["left", "right", "top", "bottom"]
const PRESETS = USE_CASES.map((uc) => [uc.id, prune(uc.tree, ALL)!] as const)

const dropsFor = (tree: LayoutNode, id: string): Drop[] => [
  ...EDGES.map((edge) => ({ kind: "edge", target: null, edge }) as const),
  ...leaves(tree)
    .filter((t) => t !== id)
    .flatMap((target) => [{ kind: "swap", target } as const, ...EDGES.map((edge) => ({ kind: "edge", target, edge }) as const)]),
]
/** Every move from every preset, and every move from each of those results' own trees, sampled. */
const moves = PRESETS.flatMap(([uc, tree]) => leaves(tree).flatMap((id) => dropsFor(tree, id).map((drop) => ({ uc, tree, id, drop, next: moveLeaf(tree, id, drop, box, mins) }))))
const results = moves.flatMap((m) => (m.next ? [m.next] : []))
const twice = results.filter((_, i) => i % 7 === 0).flatMap((tree) => leaves(tree).flatMap((id) => dropsFor(tree, id).map((drop) => ({ tree, id, drop, next: moveLeaf(tree, id, drop, box, mins) }))))

function wellFormed(node: LayoutNode): boolean {
  if (typeof node === "string") return true
  const sum = node.kids.reduce((s, k) => s + k.size, 0)
  return node.kids.length > 1 && Math.abs(sum - 1) < 1e-9 && node.kids.every((k) => k.size > 0 && (typeof k.node === "string" || k.node.dir !== node.dir) && wellFormed(k.node))
}

describe("moving a panel", () => {
  it("keeps every panel once, in a well-formed tree that tiles the stage", () => {
    expect(results.length).toBeGreaterThan(100)
    for (const { tree, next } of [...moves, ...twice]) {
      if (!next) continue
      expect(leaves(next).sort()).toEqual(leaves(tree).sort())
      expect(wellFormed(next)).toBe(true)
      const { rects, seams } = place(next, box)
      const area = Object.values(rects).reduce((s, r) => s + r.w * r.h, 0) + seams.reduce((s, m) => s + m.length, 0)
      expect(area).toBe(box.w * box.h)
    }
  })

  it("a swap twice is the tree it started from", () => {
    for (const [, tree] of PRESETS) {
      const [a, b] = [leaves(tree)[0]!, leaves(tree).at(-1)!]
      expect(sameTree(swapLeaves(swapLeaves(tree, a, b), a, b), tree)).toBe(true)
    }
  })

  it("leaves a row that holds neither the panel nor its target as it was", () => {
    const uc0 = PRESETS[0]![1] as Exclude<LayoutNode, string>
    const next = insertAtEdge(uc0, "twin", "falkor", "bottom") as Exclude<LayoutNode, string>
    expect(next.kids[1]!.node).toEqual(uc0.kids[1]!.node)
  })

  it("beside a panel in a row already running that way it joins the row, in half that panel's room", () => {
    const uc0 = PRESETS[0]![1]
    const next = insertAtEdge(uc0, "docs", "twin", "left") as Exclude<LayoutNode, string>
    const row = next.kids[0]!.node as Exclude<LayoutNode, string>
    expect(row.kids.map((k) => k.node)).toEqual(["falkor", "docs", "twin", "pid"])
    expect(row.kids[1]!.size).toBeCloseTo(0.16)
    expect(row.kids[2]!.size).toBeCloseTo(0.16)
  })

  it("along the stage it takes an equal share of a stage running that way, else a third", () => {
    const uc0 = PRESETS[0]![1]
    expect((insertAtEdge(uc0, "twin", null, "left") as Exclude<LayoutNode, string>).kids[0]).toEqual({ size: expect.closeTo(1 / 3), node: "twin" })
    const rows = insertAtEdge(uc0, "twin", null, "bottom") as Exclude<LayoutNode, string>
    expect(rows.kids.map((k) => k.size)).toEqual([expect.closeTo(1 / 3), expect.closeTo(1 / 3), expect.closeTo(1 / 3)])
    expect(rows.kids[2]!.node).toBe("twin")
  })

  it("a drop that changes nothing but sizes is no drop", () => {
    const uc0 = PRESETS[0]![1]
    expect(moveLeaf(uc0, "twin", { kind: "edge", target: "pid", edge: "left" }, box, mins)).toBeNull()
    expect(moveLeaf(uc0, "twin", { kind: "edge", target: "falkor", edge: "right" }, box, mins)).toBeNull()
    expect(moveLeaf("twin", "twin", { kind: "edge", target: null, edge: "left" }, box, mins)).toBeNull()
  })

  it("every tree a move makes is read back from storage as it was", () => {
    const presets = presetTrees(ALL)
    for (const { uc, next } of moves) {
      if (next) expect(sameTree(storedTrees(JSON.stringify({ [uc]: next }), presets, ALL)[uc], next)).toBe(true)
    }
  })
})

describe("normalise", () => {
  it("is idempotent, and every preset is already in that form", () => {
    for (const uc of USE_CASES) expect(sameTree(normalise(uc.tree), uc.tree)).toBe(true)
    for (const tree of results) expect(sameTree(normalise(tree), tree)).toBe(true)
  })

  it("a panel added takes room from one panel only, draws the same after a reload, and a drop where it is already is no drop", () => {
    const uc0 = PRESETS[0]![1]
    const added = addLeaf(uc0, "ecl", uc0)
    const stored = storedTrees(JSON.stringify({ uc0: added }), presetTrees(ALL), ALL).uc0!
    for (const w of [1437, 1440, 1920]) {
      const [before, after] = [place(uc0, { ...box, w }).rects, place(added, { ...box, w }).rects]
      expect(Object.keys(before).filter((id) => JSON.stringify(before[id]) !== JSON.stringify(after[id]))).toEqual(["register"])
      expect(place(stored, { ...box, w }).rects).toEqual(after)
    }
    expect(moveLeaf(added, "ecl", { kind: "edge", target: "register", edge: "right" }, box, mins)).toBeNull()
  })

  it("a row left inside a row when a panel goes joins it", () => {
    const nested: LayoutNode = {
      dir: "row",
      kids: [
        { size: 0.34, node: "findings" },
        { size: 0.66, node: { dir: "col", kids: [{ size: 0.5, node: { dir: "row", kids: [{ size: 0.5, node: "pid" }, { size: 0.5, node: "docs" }] } }, { size: 0.5, node: "register" }] } },
      ],
    }
    const next = removeLeaf(nested, "register") as Exclude<LayoutNode, string>
    expect(next.kids.map((k) => [k.node, Number(k.size.toFixed(3))])).toEqual([["findings", 0.34], ["pid", 0.33], ["docs", 0.33]])
  })
})

describe("resizing", () => {
  const trees = [...PRESETS.map(([, t]) => t), ...results]
  const atLeast = (tree: LayoutNode) => {
    const { rects } = place(tree, box)
    // place() rounds to whole px, so a panel at its least may be drawn up to a px under it per seam.
    return Object.entries(rects).every(([id, r]) => r.w >= mins(id).w - 2 && r.h >= mins(id).h - 2)
  }
  const fits = (tree: LayoutNode) => minSize(tree, mins).w <= box.w && minSize(tree, mins).h <= box.h

  it("keeps the pair's room and holds every panel at its least size", () => {
    for (const tree of trees) {
      if (!fits(tree)) continue
      for (const seam of place(tree, box).seams) {
        for (const px of [-500, 0, 300, 700, 5000]) {
          const next = resizeTo(tree, seam, px, box, mins)
          expect(atLeast(next)).toBe(true)
          const [was, is] = [seamLimits(tree, seam, mins), seamLimits(next, seam, mins)]
          expect(is.pair).toBeCloseTo(was.pair, 6)
          expect(is.now).toBeGreaterThanOrEqual(is.min - 1e-6)
          expect(is.now).toBeLessThanOrEqual(is.max + 1e-6)
          expect(sameTree(resizeTo(next, seam, is.now, box, mins), next)).toBe(true)
        }
      }
    }
  })

  it("clampToMins is idempotent and leaves a preset as it is", () => {
    for (const [, tree] of PRESETS) expect(sameTree(clampToMins(tree, box, mins), tree)).toBe(true)
    for (const tree of results) expect(sameTree(clampToMins(tree, box, mins), tree)).toBe(true)
  })

  it("shares what there is when the stage cannot hold both least sizes", () => {
    const tree = PRESETS[0]![1]
    const small = { x: 0, y: 0, w: 500, h: 400 }
    const seam = place(tree, small).seams.find((s) => s.vertical)!
    const { min, max, pair } = seamLimits(tree, seam, mins)
    expect(min / pair).toBeCloseTo(0.18)
    expect(max / pair).toBeCloseTo(0.82)
  })

  it("the preset's split comes back where its two neighbours still meet, else half", () => {
    const uc0 = PRESETS[0]![1]
    const { seams } = place(uc0, box)
    const top = seams.find((s) => s.vertical && s.index === 0)!
    const dragged = resizeTo(uc0, top, 300, box, mins)
    expect(presetShare(dragged, uc0, top)).toBeCloseTo(0.36 / 0.68)
    expect(sameTree(resizeTo(dragged, top, presetShare(dragged, uc0, top) * seamLimits(dragged, top, mins).pair, box, mins), uc0)).toBe(true)
    expect(presetShare(swapLeaves(uc0, "falkor", "docs"), uc0, top)).toBe(0.5)
  })

  it("Wider and Taller step the nearest seam that changes the panel, the last one its seam before", () => {
    const uc0 = PRESETS[0]![1]
    const width = (t: LayoutNode, id: string) => place(t, box).rects[id]!.w
    for (const id of ["falkor", "twin", "pid"]) expect(width(stepSize(uc0, id, "w", 64, box, mins)!, id) - width(uc0, id)).toBeGreaterThanOrEqual(63)
    expect(place(stepSize(uc0, "docs", "h", 64, box, mins)!, box).rects.docs!.h - place(uc0, box).rects.docs!.h).toBe(64)
    let t: LayoutNode | null = uc0
    for (let i = 0; i < 20 && t; i++) t = stepSize(t, "falkor", "w", -64, box, mins)
    expect(t).toBeNull()
    expect(stepSize("twin", "twin", "w", 64, box, mins)).toBeNull()
  })
})

describe("where a drop lands", () => {
  const { rects } = place(PRESETS[0]![1], box)
  const at = (id: string, fx: number, fy: number) => ({ x: rects[id]!.x + rects[id]!.w * fx, y: rects[id]!.y + rects[id]!.h * fy })

  it("none over the dragged panel, even at the stage's edge, or off the stage", () => {
    expect(dropAt(rects, box, { x: 5, y: 5 }, "falkor", null)).toBeNull()
    expect(dropAt(rects, box, { x: 5, y: -3 }, "twin", null)).toBeNull()
  })

  it("the stage's edge only within 24 px of it", () => {
    expect(dropAt(rects, box, { x: 10, y: 600 }, "twin", null)).toEqual({ kind: "edge", target: null, edge: "left" })
    expect(dropAt(rects, box, { x: 25, y: 600 }, "twin", null)).toEqual({ kind: "edge", target: "register", edge: "left" })
  })

  it("the middle swaps, a band along each edge inserts", () => {
    expect(dropAt(rects, box, at("docs", 0.5, 0.5), "twin", null)).toEqual({ kind: "swap", target: "docs" })
    expect(dropAt(rects, box, at("docs", 0.1, 0.5), "twin", null)).toEqual({ kind: "edge", target: "docs", edge: "left" })
    expect(dropAt(rects, box, at("docs", 0.5, 0.1), "twin", null)).toEqual({ kind: "edge", target: "docs", edge: "top" })
  })

  it("the drop held reaches 8 px further than it is drawn", () => {
    const r = rects.docs!
    const band = r.w * 0.25
    const left: Drop = { kind: "edge", target: "docs", edge: "left" }
    const swap: Drop = { kind: "swap", target: "docs" }
    const p = (dx: number) => ({ x: r.x + band + dx, y: r.y + r.h / 2 })
    expect(dropAt(rects, box, p(5), "twin", null)).toEqual(swap)
    expect(dropAt(rects, box, p(5), "twin", left)).toEqual(left)
    expect(dropAt(rects, box, p(9), "twin", left)).toEqual(swap)
    expect(dropAt(rects, box, p(-5), "twin", swap)).toEqual(swap)
    expect(dropAt(rects, box, p(-9), "twin", swap)).toEqual(left)
    // Across the seam into the next panel, the held target stays for 8 px.
    expect(dropAt(rects, box, { x: r.x - 5, y: r.y + 200 }, "twin", left)).toEqual(left)
  })
})
