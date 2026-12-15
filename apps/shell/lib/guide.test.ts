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
const PANELS = ["register", "docs", "pid", "twin", "falkor", "ecl", "findings", "cms", "tracking", "schedule"]
const all: Array<[string, Step]> = GUIDE.flatMap((g) => g.steps.map((s) => [g.uc, s] as [string, Step]))

describe("the guide's steps", () => {
  it("covers UC0 to UC4 in the switcher's order", () => {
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
    expect(GUIDE.map((g) => runnable(g).filter((s) => s.auto.kind === "turn").length)).toEqual([2, 2, 1, 7, 2])
  })

  it("lists the steps not in this build, as docs/tour/README.md does, and runs every other one", () => {
    const notBuilt = all.filter(([, s]) => s.built === false).map(([, s]) => `${s.rfp} ${s.n}`)
    expect(notBuilt).toEqual(["3.3 7a", "3.3 8", "3.5 7", "3.5 8"])
    for (const g of GUIDE) for (const s of runnable(g)) expect(s.say.length, `${g.uc} ${rfpLabel(s)}`).toBeGreaterThan(0)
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

  it("starts each story on its own context, never the use case before's: UC2 the spool, UC3 pump B, UC4 the motor", () => {
    expect(GUIDE.map((g) => storyStart(g.uc)?.target)).toEqual([
      undefined,
      undefined,
      { kind: "activity", id: "4102-I03" },
      { kind: "tag", id: "SCS-P-2101B" },
      { kind: "tag", id: "SCS-PM-2101R" },
    ])
  })

  it("opens a use case on the context it last had, else on its story's start, else on none", () => {
    expect(openingContext("uc4", {})?.target).toEqual({ kind: "tag", id: "SCS-PM-2101R" })
    expect(openingContext("uc4", { uc4: tag("SCS-P-2101A"), uc3: tag("SCS-P-2101B") })?.target).toEqual({ kind: "tag", id: "SCS-P-2101A" })
    expect(openingContext("uc1", { uc3: tag("SCS-P-2101B") })).toBeUndefined()
    // Left with its context cleared, it opens on none, not on its story's start again.
    expect(openingContext("uc4", { uc4: null })).toBeNull()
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
