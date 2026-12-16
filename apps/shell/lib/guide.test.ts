import { readFileSync } from "node:fs"
import { join } from "node:path"

import { describe, expect, it } from "vitest"

import { atHolds, GUIDE, move, openingContext, rfpLabel, runnable, sameTarget, skipped, start, storyStart, tick, type Step } from "./guide"
import { USE_CASES } from "./layout"

const seed = join(__dirname, "../../../packages/seed/data")
const rows = (file: string) =>
  readFileSync(join(seed, file), "utf8")
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l) as Record<string, unknown>)
const words = (s: string) => s.split(/\s+/).filter(Boolean).length
const PANELS = ["register", "docs", "pid", "twin", "falkor"]
const all: Array<[string, Step]> = GUIDE.flatMap((g) => g.steps.map((s) => [g.uc, s] as [string, Step]))

describe("the guide's steps", () => {
  it("covers every use case the workspace has", () => {
    expect(GUIDE.map((g) => g.uc)).toEqual(USE_CASES.map((u) => u.id))
  })

  it("quotes each RFP step and says what to do in 30 words or fewer, and never names the client", () => {
    for (const [uc, s] of all) {
      expect(words(s.quote), `${uc} ${rfpLabel(s)} quote`).toBeLessThanOrEqual(30)
      expect(words(s.say), `${uc} ${rfpLabel(s)} text`).toBeLessThanOrEqual(30)
      expect(`${s.quote} ${s.say} ${s.title}`).not.toMatch(/chevron/i)
    }
    for (const g of GUIDE) expect(g.outcome).not.toMatch(/chevron/i)
  })

  it("asks for each step in 9 words or fewer, and never has the guide perform a write", () => {
    const writes = ["submit", "edit", "complete", "approve", "save-progress", "propose", "notify", "receive-drop", "rerun", "escalate", "agree"]
    for (const g of GUIDE)
      for (const s of runnable(g)) {
        const where = `${g.uc} ${rfpLabel(s)} ${s.title}`
        expect(words(s.ask.text), where).toBeGreaterThan(0)
        expect(words(s.ask.text), where).toBeLessThanOrEqual(9)
        const anchor = "panel" in s.target ? s.target.anchor : undefined
        if (anchor && writes.includes(anchor)) expect(s.auto.kind, where).toBe("turn")
        else expect(s.auto.kind, where).not.toBe("turn")
        // What the shell selects for a step is what completes it.
        if (s.auto.kind === "select") expect(s.done.kind === "select" && sameTarget(s.done.target, s.auto.at.target), where).toBe(true)
        if (s.auto.kind === "perform") expect(s.done.kind, where).toBe("activated")
      }
    expect(GUIDE.map((g) => runnable(g).filter((s) => s.auto.kind === "turn").length)).toEqual([2])
  })

  it("runs every step, each with its text", () => {
    expect(all.every(([, s]) => s.built !== false && s.say.length > 0)).toBe(true)
  })

  it("spotlights 1 to 3 allowlisted panels per step and points at a panel it spotlights or at the shell", () => {
    for (const g of GUIDE)
      for (const s of runnable(g)) {
        expect(s.panels.length, `${g.uc} ${rfpLabel(s)}`).toBeGreaterThanOrEqual(1)
        expect(s.panels.length).toBeLessThanOrEqual(3)
        for (const p of s.panels) expect(PANELS).toContain(p)
        if ("panel" in s.target) expect(s.panels, `${g.uc} ${rfpLabel(s)} target`).toContain(s.target.panel)
        if (s.done.kind === "activated") expect("panel" in s.target && s.target.anchor, `${g.uc} ${rfpLabel(s)}`).toBeTruthy()
      }
  })

  it("names only tags, systems, documents and activities the seed holds", () => {
    const tags = new Set(rows("backbone/backbone_tags.jsonl").map((r) => r.tag))
    const documents = new Set(rows("docs/docs_documents.jsonl").map((r) => r.number))
    const systems = new Set(rows("cms/cms_subsystems.jsonl").flatMap((r) => [r.system, r.subsystem]))
    const activities = new Set(rows("schedule/schedule_activities.jsonl").map((r) => r.activityId))
    const held = { tag: tags, document: documents, system: systems, activity: activities, order: new Set() } as Record<string, Set<unknown>>
    for (const [uc, s] of all) {
      const targets = [s.at?.target, s.auto.kind === "select" ? s.auto.at.target : undefined, s.done.kind === "select" ? s.done.target : undefined]
      for (const t of targets) if (t) expect(held[t.kind]!.has(t.id), `${uc} ${rfpLabel(s)}: ${t.kind} ${t.id}`).toBe(true)
    }
  })
})

describe("the context a use case opens on", () => {
  const tag = (id: string) => ({ target: { kind: "tag", id } }) as never

  it("opens UC0 on the context it last had, else on none of its own: its first step makes the first selection", () => {
    expect(storyStart("uc0")).toBeUndefined()
    expect(openingContext("uc0", {})).toBeUndefined()
    expect(openingContext("uc0", { uc0: tag("SCS-P-2101B") })?.target).toEqual({ kind: "tag", id: "SCS-P-2101B" })
    // Left with its context cleared, it opens on none.
    expect(openingContext("uc0", { uc0: null })).toBeNull()
  })
})

describe("the run", () => {
  it("moves forward, returns along the steps actually visited, and finishes after the last", () => {
    let run = start("uc0")
    run = move(run, { kind: "next" })
    run = move(run, { kind: "jump", step: 5 })
    expect(run).toMatchObject({ step: 5, visited: [0, 1, 5], via: "jump" })
    run = move(run, { kind: "back" })
    expect(run).toMatchObject({ step: 1, visited: [0, 1], via: "back" })
    run = move(run, { kind: "back" })
    run = move(run, { kind: "back" })
    expect(run).toMatchObject({ step: 0, visited: [0] })
    run = move(run, { kind: "jump", step: 99 })
    expect(run.step).toBe(runnable(GUIDE[0]!).length - 1)
    run = move(run, { kind: "done" })
    expect(run.finished).toBe(true)
    run = move(run, { kind: "back" })
    expect(run).toMatchObject({ finished: false, step: runnable(GUIDE[0]!).length - 1 })
  })

  it("counts a step moved past without its event as skipped, never as done", () => {
    let run = start("uc0")
    run = move(tick(run, 0), { kind: "done" })
    run = move(run, { kind: "next" })
    expect(run.done).toEqual([0])
    expect(skipped(run)).toBe(2)
    expect(skipped(tick(tick(run, 1), 2))).toBe(0)
    expect(start("uc0").done).toEqual([])
  })

  it("reads a system by its code, as the panels send it", () => {
    expect(sameTarget({ kind: "system", id: "21 Liquid Pumping" } as never, { kind: "system", id: "21" } as never)).toBe(true)
    expect(sameTarget({ kind: "system", id: "21-01 Liquid Pump Module A" } as never, { kind: "system", id: "21-01" } as never)).toBe(true)
    expect(sameTarget({ kind: "system", id: "21-01" } as never, { kind: "system", id: "21" } as never)).toBe(false)
    expect(sameTarget({ kind: "tag", id: "21" } as never, { kind: "system", id: "21" } as never)).toBe(false)
    expect(atHolds({ target: { kind: "tag", id: "A" } as never, attribute: "p" as never }, { target: { kind: "tag", id: "A" } as never })).toBe(false)
    expect(atHolds(undefined, null)).toBe(true)
  })
})
