// The guided demo: each use case as the RFP demonstrates it, step by step. Pure data and pure
// rules; app/guide.tsx draws it and runs it against the workspace.
//
// The story values below (tags, a system, a document, an activity) are the demo stories' own,
// from the seed (`lib/guide.test.ts` checks each against `packages/seed/data`). A step's text
// never states an engineering value: the panels show those.
import type { AttributeKey, PersonaKey, SelectionTarget } from "@capitcalc/contract"

import type { UseCaseId } from "@/lib/layout"

/** Controls of the shell the guide can point at, each marked `data-guide` in the shell. */
export type ShellAnchor = "command-bar" | "share" | "persona" | "add-panel"

/** Where the beacon points: a control a panel marks (its header if none, or none is shown), or a shell control. */
export type Target = { panel: string; anchor?: string; /** Where the callout goes first, when its usual side would cover what the control drives. */ side?: "above" | "right" } | { shell: ShellAnchor }

/** The shared context a step starts from: Back and jumps set it again, so every step lands consistent. */
export interface At {
  target: SelectionTarget
  attribute?: AttributeKey
}

/** What a step asks the person to do, as the app labels it: an imperative of 9 words or fewer. "look" asks for no click. */
export interface Ask {
  verb: "click" | "type" | "right-click" | "look"
  text: string
}

/**
 * Who does a step when the guide does it: in Autoplay, or with "Do it for me".
 * - look: nobody; there is something to look at (`ask` when Autoplay asks for a look where Hands-on asks for a click).
 * - select: the shell sends this shared context. "The guide {says} from the shell".
 * - perform: the app presses its own control, asked through guide.perform. "The guide asks the app to {says}".
 * - turn: the person alone. Every write in a source app is one: its server decides, and the shell never causes it.
 */
export type Auto = { kind: "look"; ask?: string } | { kind: "select"; at: At; says: string } | { kind: "perform"; says: string; watch?: number } | { kind: "turn" }

/**
 * The event that completes a step, as the shell sees it: a context.select of this target (about
 * this attribute, if named), the step's control reporting it was used, Share context opened, or
 * nothing (Next only). Next always works.
 */
export type Done =
  | { kind: "select"; target: SelectionTarget; attribute?: AttributeKey }
  | { kind: "activated" }
  | { kind: "share" }
  | { kind: "next" }

export interface Step {
  /** The RFP section and its step number as the RFP numbers it ("7a" for half a step; "" for a capability with no number). */
  rfp: string
  n: string
  /** The RFP step's text, condensed to 30 words or fewer. */
  quote: string
  /** A few words for the step bar's tooltip and the drawer. */
  title: string
  /** What to do or look at and why, 30 words or fewer: the line under the ask. */
  say: string
  ask: Ask
  auto: Auto
  /** The 1 to 3 panels the step is about: spotlit, the rest dimmed. */
  panels: string[]
  target: Target
  at?: At
  /** Who does it, when not the use case's persona. */
  persona?: PersonaKey
  done: Done
  /** False for an RFP step nothing in the apps does yet: listed, never run. */
  built?: false
}

export interface GuideUseCase {
  uc: UseCaseId
  rfp: string
  title: string
  /** The RFP's target outcome, in one line. */
  outcome: string
  persona: PersonaKey
  steps: Step[]
}

// ---- the demo stories ---------------------------------------------------------------------------
const tag = (id: string) => ({ kind: "tag", id }) as SelectionTarget
const document = (id: string) => ({ kind: "document", id }) as SelectionTarget
const attribute = (key: string) => key as AttributeKey

/** UC0: the pump whose register discharge pressure is blank. */
export const PUMP_A = "SCS-P-2101A"
export const DATASHEET_A = "JIC-SCS-ME-DS-P2101A"
export const DISCHARGE = "discharge_pressure_barg"

export const GUIDE: readonly GuideUseCase[] = [
  {
    uc: "uc0",
    rfp: "3.1",
    title: "Connected project data",
    outcome: "Reduce time spent searching disconnected systems, and act within the source application from one interface.",
    persona: "package-engineer",
    steps: [
      {
        rfp: "3.1",
        n: "1",
        quote: "Search for and select the pump tag in a participating panel, such as Falkor Surface, and initiate fly-to navigation.",
        title: "Select the pump",
        say: `Search ${PUMP_A} in Falkor Surface and pick it. Every panel follows, and the sync row fills in the order the panels answer.`,
        ask: { verb: "type", text: `Type ${PUMP_A} in Falkor's search and pick it` },
        auto: { kind: "select", at: { target: tag(PUMP_A) }, says: `selects ${PUMP_A}` },
        panels: ["falkor"],
        // Its matches open under the search field.
        target: { panel: "falkor", anchor: "search", side: "right" },
        done: { kind: "select", target: tag(PUMP_A) },
      },
      {
        rfp: "3.1",
        n: "2",
        quote: "The 3D viewer locates and highlights the pump so the engineer can confirm the selected equipment.",
        title: "Confirm it in 3D",
        say: "The 3D viewer flew to the pump and highlights it in the selection blue. Its chip names the tag and its model identity.",
        ask: { verb: "look", text: "Look at the pump in the 3D viewer" },
        auto: { kind: "look" },
        panels: ["twin"],
        target: { panel: "twin", anchor: "focus" },
        at: { target: tag(PUMP_A) },
        done: { kind: "next" },
      },
      {
        rfp: "3.1",
        n: "3",
        quote: "Review the discharge pressure attribute in the live iPIMS Asset Register panel and find it blank.",
        title: "Find the blank attribute",
        say: "In the register, discharge pressure reads No value: a required attribute, blank in the source.",
        ask: { verb: "look", text: "Look at discharge pressure in the register" },
        auto: { kind: "look" },
        panels: ["register"],
        target: { panel: "register", anchor: "blank-attribute" },
        at: { target: tag(PUMP_A) },
        done: { kind: "next" },
      },
      {
        rfp: "3.1",
        n: "4",
        quote: "Right-click the pump in the model, view its documents by type, and open the datasheet in the iPIMS DMS panel.",
        title: "Open the datasheet",
        say: "Right-click the pump in the 3D viewer. The card lists its documents by type: pick the datasheet, and it opens in the DMS.",
        ask: { verb: "right-click", text: "Right-click the pump, then pick its datasheet" },
        auto: { kind: "select", at: { target: document(DATASHEET_A), attribute: attribute(DISCHARGE) }, says: "opens the pump's datasheet" },
        panels: ["twin", "docs"],
        target: { panel: "twin", anchor: "model" },
        at: { target: tag(PUMP_A) },
        done: { kind: "select", target: document(DATASHEET_A) },
      },
      {
        rfp: "3.1",
        n: "5",
        quote: "Read the illustrative discharge pressure value from the sample datasheet.",
        title: "Read the datasheet value",
        say: "The DMS marks the datasheet's discharge pressure, the value the register lacks.",
        ask: { verb: "look", text: "Look at the marked value in the DMS" },
        auto: { kind: "look" },
        panels: ["docs"],
        target: { panel: "docs", anchor: "value" },
        at: { target: document(DATASHEET_A), attribute: attribute(DISCHARGE) },
        done: { kind: "next" },
      },
      {
        rfp: "3.1",
        n: "6",
        quote: "With write access, enter the value in the Asset Register and submit it for approval through its normal workflow, without leaving the interface.",
        title: "Submit for approval",
        say: "As Package engineer, edit discharge pressure in the register, enter the datasheet's value and submit it. The register's own server holds it for approval.",
        ask: { verb: "type", text: "Type the datasheet's value, then click Submit for approval" },
        auto: { kind: "turn" },
        panels: ["register", "docs"],
        target: { panel: "register", anchor: "submit" },
        at: { target: tag(PUMP_A) },
        done: { kind: "activated" },
      },
      {
        rfp: "3.1",
        n: "7",
        quote: "Demonstrate that a user without write permission keeps read-only access and cannot submit the same update.",
        title: "Read-only for the reviewer",
        say: "As Project reviewer, edit an attribute in the register and submit it. The register's own server refuses it: read-only access.",
        ask: { verb: "type", text: "Edit any attribute and submit it. Expect a refusal" },
        auto: { kind: "turn" },
        panels: ["register"],
        target: { panel: "register", anchor: "edit" },
        at: { target: tag(PUMP_A) },
        persona: "project-reviewer",
        done: { kind: "activated" },
      },
    ],
  },
]

export const guideFor = (uc: UseCaseId) => GUIDE.find((g) => g.uc === uc)!
/** The steps a guide runs: every built one, in order. */
export const runnable = (g: GuideUseCase) => g.steps.filter((s) => s.built !== false)
export const personaOf = (g: GuideUseCase, s: Step): PersonaKey => s.persona ?? g.persona
/** "RFP 3.1 · step 3", or "RFP 3.2" for a capability the RFP does not number. */
export const rfpLabel = (s: Step) => `RFP ${s.rfp}${s.n ? ` · step ${s.n}` : ""}`

/** A system arrives as "21", "21 Liquid Pumping" or "21-01 Liquid Pump Module A": the code before the name decides. */
const code = (t: SelectionTarget) => (t.kind === "system" ? t.id.split(" ")[0]! : t.id)
export const sameTarget = (a: SelectionTarget | null | undefined, b: SelectionTarget | null | undefined) => !!a && !!b && a.kind === b.kind && code(a) === code(b)

/** The context a step starts from is already the shared one. */
export function atHolds(at: At | undefined, current: { target: SelectionTarget; attribute?: string } | null): boolean {
  if (!at) return true
  return !!current && sameTarget(at.target, current.target) && (!at.attribute || at.attribute === current.attribute)
}

// ---- the run: where the guide is, and how it moves ----------------------------------------------

/** Steps by their index in the use case's runnable list. */
export interface Run {
  /** A new number for every arrival, so arriving at the same step again is a new arrival. */
  n: number
  uc: UseCaseId
  step: number
  /** The steps actually visited, newest last: Back returns along it. */
  visited: number[]
  /** How it arrived ("switch": the person picked the use case in the switcher): a forward move keeps the persona the presenter has; the others set it. */
  via: "start" | "next" | "done" | "back" | "jump" | "switch"
  /** Past its last step. */
  finished: boolean
  /** The steps done in this run: by the person, or played. A step moved past without its event is skipped, not done. */
  done: readonly number[]
}

export type Move = { kind: "next" } | { kind: "done" } | { kind: "back" } | { kind: "jump"; step: number }

let arrivals = 0

export function start(uc: UseCaseId, step = 0, via: Run["via"] = step ? "jump" : "start"): Run {
  return { n: ++arrivals, uc, step, visited: [step], via, finished: false, done: [] }
}

/** The step is done in this run. A look's event is moving on from it, so Next does one. */
export const tick = (run: Run, step: number): Run => (run.done.includes(step) ? run : { ...run, done: [...run.done, step] })

/** The steps this run passed over: visited, never done. */
export const skipped = (run: Run): number => new Set(run.visited.filter((i) => !run.done.includes(i))).size

/** Where a move takes the run. Next past the last step finishes it; Back with nowhere to go stays. */
export function move(from: Run, m: Move): Run {
  const run = { ...from, n: ++arrivals }
  const last = runnable(guideFor(run.uc)).length - 1
  if (m.kind === "next" || m.kind === "done") {
    if (run.step >= last) return { ...run, finished: true, via: m.kind }
    const step = run.step + 1
    return { ...run, step, visited: [...run.visited, step], via: m.kind, finished: false }
  }
  if (m.kind === "back") {
    if (run.finished) return { ...run, finished: false, via: "back" }
    if (run.visited.length < 2) return from
    const visited = run.visited.slice(0, -1)
    return { ...run, step: visited.at(-1)!, visited, via: "back", finished: false }
  }
  const step = Math.max(0, Math.min(last, m.step))
  return { ...run, step, visited: [...run.visited, step], via: "jump", finished: false }
}

/**
 * The context a use case's story starts from: its first step's. UC0 has none: its first step
 * makes the first selection, in Falkor's search.
 */
export const storyStart = (uc: UseCaseId): At | undefined => runnable(guideFor(uc))[0]!.at

/**
 * The context a use case opens on from the switcher: the one it last had on screen, else its
 * story's start. Null when it was left with its context cleared: it opens on none. Undefined keeps
 * the shared context as it is.
 */
export const openingContext = (uc: UseCaseId, last: Partial<Record<UseCaseId, At | null>>): At | null | undefined => (last[uc] === undefined ? storyStart(uc) : last[uc])

/** A step's key in the ticks kept for the session. */
export const tickKey = (uc: UseCaseId, step: number) => `${uc}:${step}`
