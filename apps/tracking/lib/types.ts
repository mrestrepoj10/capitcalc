// What the tracking build writes (scripts/build-data.ts) and the tracking server serves. Every
// status is the tracking rules' (@capitcalc/seed/materials) over the feeds the seed holds; every
// fact keeps the feed it came from and that feed's as-of date.
import type {
  Feed,
  FeedId,
  MilestoneDef,
  MilestoneKey,
  ProcurementInspection,
  ProcurementNcr,
  ProcurementShipment,
  ReportedDates,
  ScheduleInstallation,
} from "@capitcalc/seed"
import type {
  Clearance,
  Exposure,
  MaterialStatus,
  OrderStage,
  RecordStatus,
  RiskRule,
  RiskStatus,
} from "@capitcalc/seed/materials"

export type {
  Clearance,
  Exposure,
  Feed,
  FeedId,
  MilestoneDef,
  MilestoneKey,
  RecordStatus,
  RiskRule,
  RiskStatus,
}

/** One material in a list: enough to scan a sub-system or the late list. */
export interface MaterialRow {
  materialId: string
  tag: string
  description: string
  po: string
  subsystem: string
  stage: MaterialStatus["stage"]
  risk: MaterialStatus["risk"]
  record: RecordStatus
  clearance: Clearance
  milestones: Record<MilestoneKey, MaterialStatus["milestones"][MilestoneKey]>
  requiredOnSite: string
  forecastOnSite: string | null
  daysLate: number | null
  needDate: string | null
  hasModelObject: boolean
}

/** A milestone as reported, its derived status, and where it came from. */
export interface MilestoneView extends ReportedDates {
  key: MilestoneKey
  status: MaterialStatus["milestones"][MilestoneKey]
  record: string | null
}

/** Everything about one material, for the detail view. */
export interface MaterialDetail extends MaterialRow {
  vendor: string
  vendorTag: string
  poLine: number
  recordIssue: string | null
  chain: MilestoneView[]
  inspection: MaterialStatus["inspection"] & {
    record: ProcurementInspection | null
  }
  requirements: MaterialStatus["clearance"]["requirements"]
  ncrs: ProcurementNcr[]
  shipment: ProcurementShipment | null
  installation: ScheduleInstallation | null
  order: OrderRow
  /** What the asset register holds for the same tag; a disagreement is shown, never repaired. */
  register: { records: number; vendorTags: string[] }
}

export interface OrderRow {
  po: string
  vendor: string
  subsystem: string
  description: string
  stage: OrderStage
  daysLate: number
  forecastOnSite: string | null
  vendorDataBook: string | null
  vendorDataBookStatus: string
  inspection: string
  materials: number
  late: number
  atRisk: number
}

export interface SubsystemRow {
  subsystem: string
  materials: number
  late: number
  atRisk: number
  unknown: number
  /** Materials with outstanding or unknown clearance. */
  notCleared: number
  /** Earliest need date among materials not yet delivered. */
  nextNeed: string | null
}

export interface Summary {
  notice: string
  built: { modelCommit: string; dataDate: string }
  feeds: Feed[]
  milestones: MilestoneDef[]
  rules: readonly RiskRule[]
  threshold: number
  counts: {
    materials: number
    risk: Record<RiskStatus, number>
    clearance: Record<Clearance, number>
    record: Record<RecordStatus, number>
    late: number
    atRisk: number
  }
  /** Late, at risk, and unknown materials, worst first. */
  watch: MaterialRow[]
  subsystems: SubsystemRow[]
  orders: OrderRow[]
}

/** A material as stored: its records by reference, joined by the server into a MaterialDetail. */
export type StoredMaterial = Omit<
  MaterialDetail,
  "milestones" | "inspection" | "ncrs" | "shipment" | "installation" | "order"
> & {
  inspection: MaterialStatus["inspection"]
  ncrs: string[]
  shipment: string | null
  installation: string
}

export interface TrackingData {
  summary: Summary
  materials: StoredMaterial[]
  inspections: Record<string, ProcurementInspection>
  shipments: Record<string, ProcurementShipment>
  installations: Record<string, ScheduleInstallation>
  ncrs: Record<string, ProcurementNcr>
}

export type Mitigation =
  | "accelerate-vendor-action"
  | "prioritise-inspection"
  | "expedite-shipment"
  | "resequence-installation"

/** A constraint escalated to its stakeholders and the mitigation agreed, as the backend returns it. */
export interface Escalation {
  _id: string
  materialId: string
  tag: string
  po: string
  subsystem: string
  riskStatus: string
  constraint: string
  requiredOnSite: string
  forecastOnSite: string | null
  daysLate: number | null
  activity: string
  activityName: string
  stakeholders: string[]
  comment: string | null
  status: "open" | "agreed"
  raisedBy: string
  raisedByName: string
  at: number
  mitigation: Mitigation | null
  decidedBy: string | null
  decidedByName: string | null
  decidedAt: number | null
  decisionComment: string | null
}
