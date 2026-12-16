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
const system = (id: string) => ({ kind: "system", id }) as SelectionTarget
const document = (id: string) => ({ kind: "document", id }) as SelectionTarget
const activity = (id: string) => ({ kind: "activity", id }) as SelectionTarget
const attribute = (key: string) => key as AttributeKey

/** UC0: the pump whose register discharge pressure is blank. */
export const PUMP_A = "SCS-P-2101A"
export const DATASHEET_A = "JIC-SCS-ME-DS-P2101A"
export const DISCHARGE = "discharge_pressure_barg"
/** UC1: the system the commissioning engineer picks, its pump module behind for RFC, the module's motor and the vendor document its check sheets wait for. */
export const SYSTEM = "21 Liquid Pumping"
export const SUBSYSTEM = "21-01"
export const MOTOR = "SCS-PM-2101A"
export const VENDOR_DOC = "JIC-NKS-VM-2101"
/** UC2: a spool installation inside the derived conflict that What-if S1 resolves. */
export const SPOOL = "4102-I03"
/** UC3: the pump whose register is blank while its datasheet and P&ID disagree. */
export const PUMP_B = "SCS-P-2101B"
/** UC4: the pump package's replacement drive motor, held at its vendor inspection. */
export const MATERIAL = "SCS-PM-2101R"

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
  {
    uc: "uc1",
    rfp: "3.2",
    title: "Systems completion and commissioning",
    outcome: "Shorten the MC-to-RFSU window through synchronized source panels and a traceable 3D status view.",
    persona: "package-engineer",
    steps: [
      {
        rfp: "3.2",
        n: "1",
        quote: "Select the system and fly to it in the 3D viewer to review the completion status of its sub-systems.",
        title: "Pick the system",
        say: `Pick system ${SYSTEM} in the CMS's System picker. The 3D viewer frames it and colours each sub-system by its completion stage.`,
        ask: { verb: "click", text: `Pick ${SYSTEM} in the CMS's System picker` },
        auto: { kind: "select", at: { target: system(SYSTEM) }, says: `selects system ${SYSTEM}` },
        panels: ["cms", "twin"],
        target: { panel: "cms", anchor: "system-picker" },
        done: { kind: "select", target: system(SYSTEM) },
      },
      {
        rfp: "3.2",
        n: "2",
        quote: "Review the model colour-coded by sub-system completion beside the schedule, and identify a pump skid behind for Ready for Commissioning.",
        title: "Find the skid behind",
        say: `The CMS names the sub-systems behind for RFC, ${SUBSYSTEM} among them, each slip in red. Pick ${SUBSYSTEM}: the model shows it at full colour, the others muted.`,
        ask: { verb: "click", text: `Click sub-system ${SUBSYSTEM} in the CMS` },
        auto: { kind: "select", at: { target: system(SUBSYSTEM) }, says: `selects sub-system ${SUBSYSTEM}` },
        panels: ["cms", "twin", "schedule"],
        target: { panel: "cms", anchor: "rfc-behind" },
        at: { target: system(SYSTEM) },
        done: { kind: "select", target: system(SUBSYSTEM) },
      },
      {
        rfp: "3.2",
        n: "3",
        quote: "Right-click the pump skid in the model and open its B check sheets in the live iPIMS CMS panel, keeping skid and tag context.",
        title: "Open its check sheets",
        say: "Right-click the skid's motor in the model. The card's Check sheets row opens them in the CMS, outstanding first.",
        ask: { verb: "right-click", text: "Right-click the skid's motor, then click Check sheets" },
        auto: { kind: "select", at: { target: tag(MOTOR) }, says: `selects the motor ${MOTOR}` },
        panels: ["twin", "cms"],
        target: { panel: "twin", anchor: "model" },
        at: { target: system(SUBSYSTEM) },
        done: { kind: "select", target: tag(MOTOR) },
      },
      {
        rfp: "3.2",
        n: "4",
        quote: "Review the check sheets and identify two outstanding B check sheets blocked pending required vendor information.",
        title: "Two blocked B sheets",
        say: "Two B check sheets wait for vendor information. Open the awaited document from one: it opens in the DMS.",
        ask: { verb: "click", text: "Open the awaited document from a blocked sheet" },
        auto: { kind: "select", at: { target: document(VENDOR_DOC) }, says: `opens ${VENDOR_DOC}` },
        panels: ["cms", "docs"],
        target: { panel: "cms", anchor: "blocked" },
        at: { target: tag(MOTOR) },
        done: { kind: "select", target: document(VENDOR_DOC) },
      },
      {
        rfp: "3.2",
        n: "5",
        quote: "Escalate by sharing a direct link to the outstanding items in iPIMS CMS, naming the vendor information required and the RFC impact.",
        title: "Share the link",
        say: "Share context copies a link to the motor's outstanding check sheets. It carries no sign-in: whoever opens it signs in to each app.",
        ask: { verb: "click", text: "Click Share context in the top bar" },
        auto: { kind: "look", ask: "Look at Share context in the top bar" },
        panels: ["cms"],
        target: { shell: "share" },
        at: { target: tag(MOTOR) },
        done: { kind: "share" },
      },
      {
        rfp: "3.2",
        n: "",
        quote: "Authorized users make permitted updates and submit them through native approval workflows within the source panels.",
        title: "Complete a check sheet",
        say: `In the CMS, complete ${PUMP_A}'s open B check sheet. The CMS's own server holds it pending approval.`,
        ask: { verb: "click", text: "Complete the open B check sheet in the CMS" },
        auto: { kind: "turn" },
        panels: ["cms"],
        target: { panel: "cms", anchor: "complete" },
        at: { target: tag(PUMP_A) },
        done: { kind: "activated" },
      },
      {
        rfp: "3.2",
        n: "",
        quote: "Updates are approved through the source application's native workflow.",
        title: "The approver accepts it",
        say: "As Approver, accept the completion in the CMS's approvals. Its server refuses an approver's own completion.",
        ask: { verb: "click", text: "Accept the completion in the CMS's approvals" },
        auto: { kind: "turn" },
        panels: ["cms"],
        target: { panel: "cms", anchor: "approve" },
        at: { target: tag(PUMP_A) },
        persona: "approver",
        done: { kind: "activated" },
      },
    ],
  },
  {
    uc: "uc2",
    rfp: "3.3",
    title: "Critical path visualisation",
    outcome: "Avoid schedule slippage through early identification of critical path risks, enabling timely mitigation and resequencing.",
    persona: "planner",
    steps: [
      {
        rfp: "3.3",
        n: "1",
        quote: "The planner selects a 1-month look-ahead to review planned work in the 4D viewer.",
        title: "1-month look-ahead",
        say: "Open the 4D schedule in the 3D viewer and choose the 1-month look-ahead. Work planned to start inside it is marked.",
        ask: { verb: "click", text: "Open the 4D schedule, then click 1-month look-ahead" },
        auto: { kind: "perform", says: "open its 1-month look-ahead" },
        panels: ["twin"],
        target: { panel: "twin", anchor: "look-ahead" },
        at: { target: activity(SPOOL) },
        done: { kind: "activated" },
      },
      {
        rfp: "3.3",
        n: "2",
        quote: "Play the simulation: objects appear by their linked activities, distinguishing baseline, current and proposed sequences from Primavera.",
        title: "Play the sequence",
        say: "Play the schedule. Each object takes its installation activity's state at the date: complete, in progress, not started, or late against baseline.",
        ask: { verb: "click", text: "Click Play in the 3D viewer" },
        auto: { kind: "perform", says: "play the schedule", watch: 6000 },
        panels: ["twin", "schedule"],
        target: { panel: "twin", anchor: "play", side: "above" },
        done: { kind: "activated" },
      },
      {
        rfp: "3.3",
        n: "3",
        quote: "Identify a skid installation overlapping structural and piping work; review temporary works and staging blocking access and crane areas.",
        title: "Open the conflict",
        say: "Open the derived conflict. If the list is empty, click its mark on the timeline first. The model frames the clashing work; temporary works are volumes labelled demonstration assumptions.",
        ask: { verb: "click", text: "Click the derived conflict in the 3D viewer" },
        auto: { kind: "perform", says: "open the conflict" },
        panels: ["twin"],
        target: { panel: "twin", anchor: "conflict" },
        done: { kind: "activated" },
      },
      {
        rfp: "3.3",
        n: "4",
        quote: "Select the work in the model to review linked activities, WBS, dates, relationships and work packages in the live Primavera panel.",
        title: "Activity and model",
        say: `Pick activity ${SPOOL} in Primavera: the model selects its work pack, and Primavera shows its WBS, dates and relationships.`,
        ask: { verb: "click", text: `Click activity ${SPOOL} in Primavera` },
        auto: { kind: "select", at: { target: activity(SPOOL) }, says: `selects activity ${SPOOL}` },
        panels: ["schedule", "twin"],
        target: { panel: "schedule", anchor: "activity" },
        done: { kind: "select", target: activity(SPOOL) },
      },
      {
        rfp: "3.3",
        n: "5",
        quote: "Compare the current sequence with an alternative scenario that reschedules the conflicting work.",
        title: "Compare What-if S1",
        say: "Compare the current schedule with What-if S1. The list names each activity whose state differs, marked in the model.",
        ask: { verb: "click", text: "Click Compare and choose What-if S1" },
        auto: { kind: "perform", says: "compare with What-if S1" },
        panels: ["twin"],
        target: { panel: "twin", anchor: "compare" },
        at: { target: activity(SPOOL) },
        done: { kind: "activated" },
      },
      {
        rfp: "3.3",
        n: "6",
        quote: "Review the alternative for resolution of the access conflict and downstream critical-path effects using Primavera relationships and dates.",
        title: "Review the resolution",
        say: "Under What-if S1 the conflict is struck through as resolved. Primavera opens S1 read-only with the activities it moves.",
        ask: { verb: "look", text: "Look at What-if S1 in Primavera" },
        auto: { kind: "look" },
        panels: ["twin", "schedule"],
        target: { panel: "schedule", anchor: "version" },
        at: { target: activity(SPOOL) },
        done: { kind: "next" },
      },
      {
        rfp: "3.3",
        n: "7a",
        quote: "Record the identified risk and proposed mitigation with links to the affected activities and model context for stakeholder review.",
        title: "Record the risk",
        say: "",
        panels: [],
        target: { panel: "schedule" },
        done: { kind: "next" },
        ask: { verb: "look", text: "" },
        auto: { kind: "look" },
        built: false,
      },
      {
        rfp: "3.3",
        n: "7b",
        quote: "Following review and approval, the planner updates the schedule in the live Primavera panel through the native planning workflow.",
        title: "Record progress",
        say: `As Planner, record progress on ${SPOOL} in Primavera's Status tab and save. The schedule's own server keeps it.`,
        ask: { verb: "type", text: "Enter progress in the Status tab, then click Save" },
        auto: { kind: "turn" },
        panels: ["schedule"],
        target: { panel: "schedule", anchor: "save-progress" },
        at: { target: activity(SPOOL) },
        done: { kind: "activated" },
      },
      {
        rfp: "3.3",
        n: "8",
        quote: "Refresh the derived 4D view from the updated source schedule, confirming resolution of the conflict.",
        title: "Refresh the 4D view",
        say: "",
        panels: [],
        target: { panel: "twin" },
        done: { kind: "next" },
        ask: { verb: "look", text: "" },
        auto: { kind: "look" },
        built: false,
      },
    ],
  },
  {
    uc: "uc3",
    rfp: "3.4",
    title: "Engineering data validation",
    outcome: "Reduce late discovery of engineering-data defects by tracing gaps and discrepancies while engineers can still resolve them.",
    persona: "package-engineer",
    steps: [
      {
        rfp: "3.4",
        n: "1",
        quote: "The package engineer selects the equipment to review its consolidated engineering and asset information.",
        title: "Select the equipment",
        say: `Select ${PUMP_B}. The register, P&ID and DMS bring together what each source holds for it; the 3D viewer is one + Panel away.`,
        ask: { verb: "type", text: `Type ${PUMP_B} in the command bar and pick it` },
        auto: { kind: "select", at: { target: tag(PUMP_B) }, says: `selects ${PUMP_B}` },
        panels: ["register", "pid", "docs"],
        target: { shell: "command-bar" },
        at: { target: tag(PUMP_B) },
        done: { kind: "select", target: tag(PUMP_B) },
      },
      {
        rfp: "3.4",
        n: "2",
        quote: "The twin flags a pressure exception: P&ID and datasheet conflict, while the register is blank though the ECL requires it.",
        title: "The exception",
        say: "Validation findings raises it: the register blank, the datasheet and the P&ID disagree. Each finding names its rule, ECL requirement and sources.",
        ask: { verb: "look", text: "Look at the finding in Validation findings" },
        auto: { kind: "look" },
        panels: ["findings"],
        target: { panel: "findings", anchor: "finding" },
        at: { target: tag(PUMP_B) },
        done: { kind: "next" },
      },
      {
        rfp: "3.4",
        n: "3",
        quote: "Select the exception to compare the values and source context side by side in the P&ID, the DMS datasheet and the register.",
        title: "Compare side by side",
        say: "Open the finding. The P&ID marks its value, the DMS the datasheet's, and the register shows the blank, side by side.",
        ask: { verb: "click", text: "Click the finding to open it" },
        auto: { kind: "select", at: { target: tag(PUMP_B), attribute: attribute(DISCHARGE) }, says: "opens the finding" },
        panels: ["findings", "pid", "docs"],
        target: { panel: "findings", anchor: "finding" },
        at: { target: tag(PUMP_B) },
        done: { kind: "select", target: tag(PUMP_B), attribute: attribute(DISCHARGE) },
      },
      {
        rfp: "3.4",
        n: "4",
        quote: "Review the underlying engineering information and determine that the equipment datasheet holds the correct value.",
        title: "Propose the datasheet",
        say: "Propose the datasheet's value, record and revision as validated. The findings server holds it for an approver; no source changes.",
        ask: { verb: "click", text: "Click Propose on the datasheet's value" },
        auto: { kind: "turn" },
        panels: ["findings", "docs"],
        target: { panel: "findings", anchor: "propose" },
        at: { target: tag(PUMP_B), attribute: attribute(DISCHARGE) },
        done: { kind: "activated" },
      },
      {
        rfp: "3.4",
        n: "4",
        quote: "The datasheet is confirmed as the authoritative value.",
        title: "Approve the validation",
        say: "As Approver, approve the proposal in the findings panel. The finding reads Validated and routes the correction to each owner.",
        ask: { verb: "click", text: "Click Approve on the proposal" },
        auto: { kind: "turn" },
        panels: ["findings"],
        target: { panel: "findings", anchor: "approve" },
        at: { target: tag(PUMP_B), attribute: attribute(DISCHARGE) },
        persona: "approver",
        done: { kind: "activated" },
      },
      {
        rfp: "3.4",
        n: "5",
        quote: "Update the attribute in the live iPIMS Asset Register panel with the validated value and follow its normal approval workflow.",
        title: "Submit in the register",
        say: "As Package engineer, enter the validated value for discharge pressure in the register and submit it for approval.",
        ask: { verb: "type", text: "Type the validated value, then click Submit for approval" },
        auto: { kind: "turn" },
        panels: ["register", "findings"],
        target: { panel: "register", anchor: "submit" },
        at: { target: tag(PUMP_B) },
        done: { kind: "activated" },
      },
      {
        rfp: "3.4",
        n: "5",
        quote: "The update follows the register's normal approval workflow.",
        title: "Approve in the register",
        say: "As Approver, approve the change in the register's own approvals queue. The findings panel sees the register's change.",
        ask: { verb: "click", text: "Click Approve in the register's approvals" },
        auto: { kind: "turn" },
        panels: ["register", "findings"],
        target: { panel: "register", anchor: "approve" },
        at: { target: tag(PUMP_B) },
        persona: "approver",
        done: { kind: "activated" },
      },
      {
        rfp: "3.4",
        n: "6",
        quote: "Notify the engineering company of the P&ID discrepancy with tag, validated value and units, datasheet revision, and a correction request.",
        title: "Notify the P&ID owner",
        say: "As Package engineer, Notify on the finding's P&ID route. The notification goes to the drawing's originator and waits for the correction.",
        ask: { verb: "click", text: "Click Notify on the P&ID route" },
        auto: { kind: "turn" },
        panels: ["findings", "pid"],
        target: { panel: "findings", anchor: "notify" },
        at: { target: tag(PUMP_B), attribute: attribute(DISCHARGE) },
        done: { kind: "activated" },
      },
      {
        rfp: "3.4",
        n: "7",
        quote: "After the engineering company's correction is incorporated, refresh the relevant data.",
        title: "Receive the correction",
        say: "The engineering company's correction arrives as P&ID data drop 2. Receive it in the P&ID's Properties; the P&ID stays read-only.",
        ask: { verb: "click", text: "Click Receive on data drop 2 in the P&ID" },
        auto: { kind: "turn" },
        panels: ["pid"],
        target: { panel: "pid", anchor: "receive-drop" },
        at: { target: tag(PUMP_B), attribute: attribute(DISCHARGE) },
        done: { kind: "activated" },
      },
      {
        rfp: "3.4",
        n: "7",
        quote: "Re-run the comparison by the declared refresh approach and confirm register and P&ID agree with the validated datasheet value.",
        title: "Re-run and confirm",
        say: "Re-run the validation. The finding moves to Resolved with each source's value before and after; register, P&ID and datasheet agree.",
        ask: { verb: "click", text: "Click Re-run in Validation findings" },
        auto: { kind: "turn" },
        panels: ["findings", "register", "pid"],
        target: { panel: "findings", anchor: "rerun" },
        at: { target: tag(PUMP_B), attribute: attribute(DISCHARGE) },
        done: { kind: "activated" },
      },
    ],
  },
  {
    uc: "uc4",
    rfp: "3.5",
    title: "Tag and material status tracking",
    outcome: "Shorten reaction time by identifying systems affected by late material, inspection issues or outstanding documents early.",
    persona: "package-engineer",
    steps: [
      {
        rfp: "3.5",
        n: "1",
        quote: "Review material status for an upcoming work period, with the model colour-coded for equipment late or at risk against need dates.",
        title: "Late material in 3D",
        say: "Open Late or at-risk material in the 3D viewer: late tags red, at risk amber, unknown white, with the feed's as-of date.",
        ask: { verb: "click", text: "Click Late or at-risk material in the 3D viewer" },
        auto: { kind: "perform", says: "show late or at-risk material" },
        panels: ["twin", "tracking"],
        target: { panel: "twin", anchor: "late-material" },
        at: { target: tag(MATERIAL) },
        done: { kind: "activated" },
      },
      {
        rfp: "3.5",
        n: "2",
        quote: "Identify the pump package scheduled for installation and select its motor, behind plan, to review procurement, fabrication, delivery and inspection status.",
        title: "Select the motor",
        say: `Pick the replacement pump motor ${MATERIAL} in the tracking panel's watch list; ← List brings the list back. The register, the model and the DMS follow the tag.`,
        ask: { verb: "click", text: `Click ${MATERIAL} in the watch list` },
        auto: { kind: "select", at: { target: tag(MATERIAL) }, says: `selects ${MATERIAL}` },
        panels: ["tracking", "register"],
        target: { panel: "tracking", anchor: "watch-list" },
        done: { kind: "select", target: tag(MATERIAL) },
      },
      {
        rfp: "3.5",
        n: "3",
        quote: "Review the motor's integrated history: fabrication complete, but the planned vendor inspection milestone not cleared, putting shipment and delivery at risk.",
        title: "The motor's history",
        say: "Eight milestones, each with its source and as-of date: fabrication complete, the vendor inspection held, shipment and delivery at risk.",
        ask: { verb: "look", text: "Look at the motor's eight milestones" },
        auto: { kind: "look" },
        panels: ["tracking"],
        target: { panel: "tracking", anchor: "milestones" },
        at: { target: tag(MATERIAL) },
        done: { kind: "next" },
      },
      {
        rfp: "3.5",
        n: "4",
        quote: "Drill into inspection: an outstanding vendor action prevents release; review procurement and the downstream installation activity.",
        title: "The vendor action",
        say: "The inspection names the outstanding vendor action; below it the purchase order and the installation activity at risk.",
        ask: { verb: "look", text: "Look at the held inspection" },
        auto: { kind: "look" },
        panels: ["tracking"],
        target: { panel: "tracking", anchor: "inspection" },
        at: { target: tag(MATERIAL) },
        done: { kind: "next" },
      },
      {
        rfp: "3.5",
        n: "5",
        quote: "Escalate to procurement, expediting and engineering, naming the vendor action, equipment, required-on-site date and installation activity at risk.",
        title: "Escalate",
        say: "Escalate from the tracking panel. Its server records the escalation with the vendor action, required-on-site date and activity at risk.",
        ask: { verb: "click", text: "Click Escalate in the tracking panel" },
        auto: { kind: "turn" },
        panels: ["tracking"],
        target: { panel: "tracking", anchor: "escalate" },
        at: { target: tag(MATERIAL) },
        done: { kind: "activated" },
      },
      {
        rfp: "3.5",
        n: "6",
        quote: "Evaluate mitigation options with the stakeholders, such as accelerating the vendor action or expediting shipment after release.",
        title: "Agree a mitigation",
        say: "As Approver, agree one of the mitigation options on the escalation. The status stays as the source records decide it.",
        ask: { verb: "click", text: "Click Agree on one mitigation option" },
        auto: { kind: "turn" },
        panels: ["tracking"],
        target: { panel: "tracking", anchor: "agree" },
        at: { target: tag(MATERIAL) },
        persona: "approver",
        done: { kind: "activated" },
      },
      {
        rfp: "3.5",
        n: "7",
        quote: "Monitor the motor through inspection release, shipment, site receipt, receiving inspection and installation.",
        title: "Monitor to installation",
        say: "",
        panels: [],
        target: { panel: "tracking" },
        done: { kind: "next" },
        ask: { verb: "look", text: "" },
        auto: { kind: "look" },
        built: false,
      },
      {
        rfp: "3.5",
        n: "8",
        quote: "Confirm the constraint resolved and the motor available to support the planned installation.",
        title: "Confirm resolved",
        say: "",
        panels: [],
        target: { panel: "tracking" },
        done: { kind: "next" },
        ask: { verb: "look", text: "" },
        auto: { kind: "look" },
        built: false,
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
 * The context a use case's story starts from: its first step's. UC0 and UC1 have none: their
 * first step makes the first selection, in Falkor's search and the CMS's picker.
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
