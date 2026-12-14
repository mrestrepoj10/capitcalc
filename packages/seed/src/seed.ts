// The seed rows, one type per Convex table. Built by build.ts from the JIC model and
// committed under data/<app>/<table>.jsonl. Convex validates them again on import.

import type { XerActivity } from "./xer.ts"

export type AttributeValue = number | string | null

// ---- register (iPIMS Asset Register) ---------------------------------------

export interface RegisterAttribute {
  key: string
  /** Class-library property name, e.g. DischargePressure_barg. */
  property: string
  label: string
  unit: string | null
  /** Required by the object's equipment class in the class library. */
  required: boolean
  critical: boolean
  value: AttributeValue
  notApplicable: {
    confirmed: boolean
    confirmedBy: string | null
    basis: string | null
    reference: string | null
  } | null
}

export interface RegisterObject {
  /** Register record id. Tags are not unique in the register (planted duplicates). */
  objectId: string
  tag: string
  description: string
  objectType: "Tag/Object"
  area: string
  system: string
  subsystem: string
  discipline: string
  equipmentClass: string
  equipmentClassName: string
  vendor: string
  vendorTag: string
  pidTag: string
  workPackage: string
  modelStatus: "modelled" | "no_model_object"
  ifcClass: string | null
  globalId: string | null
  aliases: Array<{ alias: string; type: string; source: string }>
  attributes: RegisterAttribute[]
  documents: Array<{
    type: string
    number: string
    /** Null when the number does not resolve in the DMS (a planted defect). */
    title: string | null
    revision: string | null
    status: string | null
  }>
  related: Array<{ relation: "Parent" | "Child" | "Serves" | "Served by" | "Fed from" | "Feeds"; tag: string }>
}

export interface RegisterActivity {
  activityId: string
  tag: string
  kind: "Check sheet A" | "Check sheet B"
  form: string
  title: string
  discipline: string
  status: "Complete" | "Blocked" | "Open"
  planned: string
  completed: string | null
  blockedReason: string | null
}

// ---- docs (iPIMS DMS) ------------------------------------------------------

export interface DocsDocument {
  number: string
  title: string
  documentType: string
  discipline: string
  subsystem: string
  area: string
  originator: string
  revision: string
  revisionStatus: string
  docStatus: "Planned" | "Released"
  releaseCode: string | null
  revisionDate: string
  revisions: Array<{ revision: string; status: string; date: string; change: string; releaseCode: string | null }>
  /** The DMS's own tag index for the document. */
  tags: string[]
  holdReason: string | null
}

export interface DocsPreviewField {
  page: number
  /** Attribute key or tag the value belongs to. */
  key: string
  label: string
  text: string
  /** Pixel box on the page image. */
  box: { x: number; y: number; width: number; height: number }
}

export interface DocsPreview {
  document: string
  revision: string
  pages: Array<{ page: number; file: string; width: number; height: number }>
  fields: DocsPreviewField[]
}

// ---- pid (SmartPlant P&ID) -------------------------------------------------

/** One P&ID item: the tag list record, with the values the P&ID database holds. */
export interface PidItem {
  /** Plant tag the tag list keys the item by. */
  tag: string
  /** The item's own tag on the drawing, often the plant tag without its area prefix. */
  pidTag: string
  kind: string
  description: string | null
  drawing: string
  layoutDrawing: string | null
  from: string | null
  to: string | null
  data: Array<{ key: string; label: string; unit: string | null; value: AttributeValue }>
}

export interface PidDrawing {
  number: string
  title: string
  revision: string
  status: string
  discipline: string
  area: string
  subsystem: string
  items: number
  /** The generated sheet, or null when no template draws this drawing yet. */
  sheet: { file: string; width: number; height: number } | null
  hotspots: Array<{ tag: string; pidTag: string; box: { x: number; y: number; width: number; height: number } }>
  connections: Array<[string, string]>
}

/**
 * A data drop from the engineering company that owns the P&ID database. The seed holds the
 * export it was built from as drop 1, and stages drop 2: the correction a UC3 story asks the
 * owner for (RFP 3.4 steps 6 and 7), each value taken from the deliverable of record. The demo
 * applies it to simulate the owner's correction arriving; until then it changes nothing.
 */
export interface PidDrop {
  drop: number
  status: "staged" | "applied"
  appliedAt: number | null
  /** Who issues the P&ID database: the drawing's originator in the document register. */
  originator: string
  changes: Array<{
    tag: string
    drawing: string
    key: string
    label: string
    unit: string | null
    from: AttributeValue
    to: AttributeValue
    /** The deliverable the corrected value comes from. */
    basis: { document: string; revision: string }
  }>
}

// ---- backbone (relationship index) -----------------------------------------

export type BackboneProvenance = "provided" | "inferred"

export interface BackboneTag {
  tag: string
  result: "matched" | "not_in_register" | "no_model_object" | "pid_only"
  registerRecords: number
  inModel: boolean
  onPid: boolean
}

interface LinkBase {
  tag: string
  provenance: BackboneProvenance
  /** Systems that assert a provided link, or the extraction step of an inferred one. */
  source: string
  method: string | null
  confidence: number
}

export type BackboneLink =
  | (LinkBase & {
      relation: "document"
      target: string
      documentType: string
      status:
        | "confirmed"
        | "inferred"
        | "uncertain"
        | "candidate"
        | "missing_in_register"
        | "unresolved"
        | "conflicting"
        | "duplicate"
    })
  | (LinkBase & { relation: "alias"; target: string; aliasType: string; status: "confirmed" | "inferred" | "uncertain" | "ambiguous" })
  | (LinkBase & { relation: "subsystem"; target: string; system: string; status: "confirmed" })
  | (LinkBase & { relation: "pid"; target: string; grid: string | null; status: "confirmed" })
  | (LinkBase & { relation: "model"; target: string; modelObjects: number; status: "confirmed" })

export interface BackboneUnmatched {
  text: string
  document: string
  method: string
  nearestTag: string
  similarity: number
}

// ---- cms (iPIMS CMS, completions) ------------------------------------------

export type CmsStage =
  | "Not installed"
  | "Installed"
  | "MC in progress"
  | "MC complete"
  | "Pre-commissioning"
  | "Commissioning"
  | "Ready for start-up"
  | "Conflicting records"
  | "No completion records"

/** One status of the completions status mapping, with its source and meaning. */
export interface CmsStatus {
  stage: CmsStage
  colour: string
  order: number
  meaning: string
  sourceRule: string
  kind: "stage" | "record status"
}

export interface CmsDates {
  planned: string | null
  forecast: string | null
  actual: string | null
}

export interface CmsCounts {
  itrATotal: number
  itrAComplete: number
  itrBTotal: number
  itrBComplete: number
  itrBlocked: number
  punchAOpen: number
  punchBOpen: number
}

export interface CmsSubsystem {
  subsystem: string
  name: string
  system: string
  stage: CmsStage
  colour: string
  mcStatus: "Not started" | "In progress" | "Complete" | null
  commissioningStatus: "Not started" | "Pre-commissioning" | "Commissioning" | "Ready for start-up"
  mc: CmsDates
  rfc: CmsDates
  rfsu: CmsDates
  rfcSlipDays: number | null
  tags: number
  tagsWithoutModel: string[]
  /** Kept in step with the check sheet and punch rows by every CMS write. */
  counts: CmsCounts
  recordIssues: { conflicting: string[]; incomplete: string[]; noRecords: string[] }
  vendorHold: { reason: string; awaitingDocument: string } | null
}

/** An ITR: an A (construction) or B (pre-commissioning) check sheet on one tag. */
export interface CmsChecksheet {
  itrId: string
  tag: string
  subsystem: string
  type: "A" | "B"
  form: string
  title: string
  discipline: string
  status: "Complete" | "Blocked" | "Open"
  planned: string
  completed: string | null
  /** Set only when the check sheet is completed through the CMS. */
  result: "Pass" | "N/A" | null
  completedBy: string | null
  blockedReason: string | null
  awaitingDocument: string | null
}

export interface CmsPunch {
  punchId: string
  tag: string
  subsystem: string
  category: "A" | "B"
  description: string
  discipline: string
  status: "Open" | "Closed"
  raised: string
  cleared: string | null
  blocks: string
  /** Null for punch items that came with the completions records. */
  raisedBy: string | null
}

export interface CmsCertificate {
  number: string
  type: "Mechanical completion certificate" | "Ready for commissioning certificate" | "Ready for start-up certificate"
  subsystem: string
  status: "Issued" | "Pending"
  date: string | null
  planned: string | null
  forecast: string | null
  signedBy: string[]
  exceptions: string[]
  document: string | null
}

// ---- feeds (data only, no panel: the procurement system, vendor feeds, the schedule) ---------
// What the source systems report, as reported. No status is stored here: the tracking rules
// (materials.ts) derive every status from these facts, for the tracking panel and the 3D overlay.

export type FeedId = "procurement" | "schedule" | "completions"

/** A feed and the date its export is as of: the freshness every derived status carries. */
export interface Feed {
  feed: FeedId
  source: string
  asOf: string
}

export const MILESTONE_KEYS = [
  "po_acknowledged",
  "fabrication_complete",
  "inspection_released",
  "shipped",
  "received",
  "receiving_inspection",
  "installed",
  "verified",
] as const
export type MilestoneKey = (typeof MILESTONE_KEYS)[number]

/** One supply-chain milestone and the system that reports it. */
export interface MilestoneDef {
  key: MilestoneKey
  label: string
  /** The record that reports it, e.g. "Material receiving report". */
  source: string
  feed: FeedId
}

export interface ReportedDates {
  planned: string | null
  forecast: string | null
  actual: string | null
}

export interface ProcurementOrder {
  po: string
  subsystem: string
  vendor: string
  vendorCode: string
  description: string
  valueMusd: number
  lines: number
  milestones: Array<{ name: string; activity: string } & ReportedDates>
  shipment: string | null
  inspection: string
  /** Null when document control expects none yet. */
  vendorDataBook: string | null
  vendorDataBookStatus: "Approved for construction" | "Issued for review" | "Not submitted"
  notes: string
  tags: string[]
}

export interface ProcurementMaterial {
  materialId: string
  tag: string
  po: string
  poLine: number
  vendor: string
  vendorTag: string
  subsystem: string
  description: string
  /** Each milestone's dates as reported, and the record that reports the actual. */
  milestones: Record<MilestoneKey, ReportedDates & { record: string | null }>
  shipment: string | null
  installationActivity: string
  requiredOnSite: string
  /** False when document control holds no clearance record for the tag. */
  clearanceRecord: boolean
  hasModelObject: boolean
}

export interface ProcurementShipment {
  shipment: string
  po: string
  portOfLoading: string
  destination: string
  plannedDeparture: string
  departure: string
  plannedArrival: string
  arrival: string
  status: "Not shipped" | "In transit" | "Delivered"
}

export interface ProcurementInspection {
  inspection: string
  po: string
  type: "Factory acceptance test" | "Final vendor inspection"
  activity: string
  planned: string
  forecast: string
  actual: string | null
  status: "Released" | "Hold" | "In progress" | "Not started"
  outstandingVendorAction: string | null
  /** The one tag the hold is on; the package's other tags wait for its release. */
  heldTag: string | null
  report: string | null
}

export interface ProcurementNcr {
  ncr: string
  tag: string
  po: string
  raisedAt: string
  description: string
  status: "Open" | "Closed"
  raised: string
  closed: string | null
  disposition: string
}

/** A Primavera installation activity a material is needed for. */
export interface ScheduleInstallation {
  activityId: string
  name: string
  wbs: string
  subsystem: string | null
  vessel: string | null
  workArea: string | null
  baselineStart: string | null
  baselineFinish: string | null
  actualStart: string | null
  actualFinish: string | null
  forecastStart: string | null
  forecastFinish: string | null
  totalFloatDays: number | null
  critical: boolean
  status: string
}

export interface Feeds {
  feeds: Feed[]
  milestones: MilestoneDef[]
  orders: ProcurementOrder[]
  materials: ProcurementMaterial[]
  shipments: ProcurementShipment[]
  inspections: ProcurementInspection[]
  ncrs: ProcurementNcr[]
  installations: ScheduleInstallation[]
}

/** data/feeds/<file>.jsonl: read at build time by the panels derived from them, never loaded into Convex. */
export const FEED_FILES = {
  feeds: "feeds",
  milestones: "procurement_milestones",
  orders: "procurement_orders",
  materials: "procurement_materials",
  shipments: "procurement_shipments",
  inspections: "procurement_inspections",
  ncrs: "procurement_ncrs",
  installations: "schedule_installations",
} as const satisfies Record<keyof Feeds, string>

// ---- schedule (Primavera P6 EPPM) -------------------------------------------------------------
// The current schedule is the live source: its activities take native progress updates. The
// baseline and the prepared what-if are read-only projects; only what differs between versions
// (dates, float, the critical flag, a constraint) is kept per version.

export type ScheduleVersion = "current" | "baseline" | "S1"

export interface ScheduleProject {
  version: ScheduleVersion
  /** P6 project id, e.g. JIC-SYN-S1. */
  shortName: string
  name: string
  dataDate: string
  finish: string
  /** What the project is for: the live schedule, its baseline, or the what-if's title. */
  title: string
  basis: string
  readOnly: boolean
}

export interface ScheduleWbs {
  wbsId: string
  code: string
  shortName: string
  name: string
  parent: string | null
  seq: number
}

/** The model objects and tags an activity is about, as the relationship index holds it, with provenance. */
export interface ScheduleActivityLink {
  relation: string
  scope: "work_pack" | "subsystem" | "project"
  subsystem: string | null
  workPack: string | null
  /** The tags of a work pack; empty for a sub-system (all its objects) or the project. */
  tags: string[]
  modelObjects: number
  provenance: "given" | "derived"
  method: string
  confidence: number
  cardinality: "none" | "one-to-many" | "many-to-many"
  status: "confirmed" | "inferred" | "uncertain"
}

export type ScheduleActivity = XerActivity & { link: ScheduleActivityLink }

/** An activity's dates in a read-only project (the baseline or a what-if). */
export interface ScheduleVersionDates {
  version: Exclude<ScheduleVersion, "current">
  activityId: string
  start: string
  finish: string
  totalFloat: number | null
  critical: boolean
  constraint: { type: string; date: string } | null
}

/** Every activity a tag is linked to (the relationship index's activities by tag). */
export interface ScheduleTag {
  tag: string
  activities: string[]
}

export interface SeedMeta {
  model: { commit: string; dirty: boolean; dataDate: string }
  files: Record<string, string>
  tables: Record<string, number>
}

export const TABLES = {
  register: ["register_objects", "register_activities", "register_changes", "register_log"],
  docs: ["docs_documents", "docs_previews"],
  backbone: ["backbone_tags", "backbone_links", "backbone_unmatched"],
  pid: ["pid_items", "pid_drawings", "pid_drops"],
  cms: ["cms_statuses", "cms_subsystems", "cms_checksheets", "cms_punch", "cms_certificates", "cms_changes", "cms_log"],
  findings: ["findings_reviews", "findings_notifications", "findings_runs"],
  tracking: ["tracking_escalations"],
  schedule: ["schedule_projects", "schedule_wbs", "schedule_activities", "schedule_versions", "schedule_tags", "schedule_log"],
} as const
export type App = keyof typeof TABLES
