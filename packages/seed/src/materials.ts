// The tracking rules (UC4, RFP 3.5): every material status, derived from what the feeds report.
// One ordered table of risk rules with stated thresholds; the first that matches decides. The
// tracking panel and the 3D model's late / at-risk overlay both read these, so the two agree.
// Pure; no IO.
import type { Feeds, MilestoneKey, ProcurementInspection, ProcurementMaterial, ProcurementOrder } from "./seed.ts"
import { MILESTONE_KEYS } from "./seed.ts"

/** Fewer days than this between forecast arrival and the required-on-site date is "At risk". */
export const AT_RISK_FLOAT_DAYS = 14

export type RiskStatus = "Unknown" | "Delivered" | "On hold" | "Late for required-on-site" | "At risk" | "Late against plan" | "On track"
export type RiskRuleId = "M-01" | "M-02" | "M-03" | "M-04" | "M-05" | "M-06" | "M-07"

/** What the 3D overlay paints: late for the need date, or at risk of it. Everything else is unpainted. */
export type Exposure = "late" | "at-risk" | null

export interface RiskRule {
  id: RiskRuleId
  status: RiskStatus
  /** The rule as stated to the user, threshold included. */
  when: string
  exposure: Exposure
}

/** First match wins, in this order. */
export const RISK_RULES: readonly RiskRule[] = [
  { id: "M-01", status: "Unknown", when: "Receipt records are missing or contradict each other; never counted as delivered", exposure: null },
  { id: "M-02", status: "Delivered", when: "A material receiving report records receipt at site", exposure: null },
  { id: "M-03", status: "On hold", when: "Fabrication is complete and the vendor inspection release is held by an outstanding vendor action", exposure: "at-risk" },
  { id: "M-04", status: "Late for required-on-site", when: "Forecast arrival is after the required-on-site date", exposure: "late" },
  { id: "M-05", status: "At risk", when: `Forecast arrival is fewer than ${AT_RISK_FLOAT_DAYS} days before the required-on-site date`, exposure: "at-risk" },
  { id: "M-06", status: "Late against plan", when: `Forecast arrival is after the planned arrival, ${AT_RISK_FLOAT_DAYS} days or more before the required-on-site date`, exposure: null },
  { id: "M-07", status: "On track", when: `Forecast arrival is on plan and ${AT_RISK_FLOAT_DAYS} days or more before the required-on-site date`, exposure: null },
]
const RULE = Object.fromEntries(RISK_RULES.map((r) => [r.status, r])) as Record<RiskStatus, RiskRule>

export type MilestoneStatus = "confirmed" | "pending" | "missing" | "held"
export type RecordStatus = "Consistent" | "Missing records" | "Conflicting reports"
export type Clearance = "Confirmed" | "Outstanding" | "Unknown"
export type OrderStage = "PO placed" | "In fabrication" | "FAT complete" | "Shipped" | "Received"
export type MaterialStage = OrderStage | "Installed" | "Verified"
export type InspectionStatus = ProcurementInspection["status"] | "Waiting for package release"

export interface Requirement {
  kind: "document" | "inspection" | "ncr"
  id: string
  requirement: string
}

export interface MaterialStatus {
  materialId: string
  tag: string
  po: string
  subsystem: string
  stage: MaterialStage
  milestones: Record<MilestoneKey, MilestoneStatus>
  record: { status: RecordStatus; issue: string | null }
  risk: { status: RiskStatus; rule: RiskRuleId; reason: string | null; exposure: Exposure }
  requiredOnSite: string
  forecastOnSite: string | null
  /** Forecast arrival minus the required-on-site date; positive is late. */
  daysLateToRequiredOnSite: number | null
  /** When the installation now needs it: the activity's actual or forecast start. */
  needDate: string | null
  inspection: { id: string; status: InspectionStatus; outstandingVendorAction: string | null }
  clearance: { status: Clearance; requirements: Requirement[] }
  ncrs: string[]
}

export interface OrderStatus {
  po: string
  stage: OrderStage
  /** Forecast receipt against planned receipt, never negative. */
  daysLate: number
  forecastOnSite: string | null
}

const DAY = 86_400_000
const days = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / DAY)

/** A purchase order's stage, from its own milestones as the procurement system reports them. */
export function orderStatus(o: ProcurementOrder): OrderStatus {
  const done = (name: string) => o.milestones.some((m) => m.name === name && m.actual !== null)
  const last = o.milestones.at(-1)
  const stage: OrderStage = last?.actual
    ? "Received"
    : done("Load-out")
      ? "Shipped"
      : done("FAT complete")
        ? "FAT complete"
        : done("Fabrication start") || done("PO placed")
          ? "In fabrication"
          : "PO placed"
  const forecast = last?.forecast ?? null
  return { po: o.po, stage, daysLate: last?.planned && forecast ? Math.max(0, days(last.planned, forecast)) : 0, forecastOnSite: forecast }
}

/** Every material's status, in feed order. Throws when the feeds do not hold a record a material names. */
export function deriveMaterials(feeds: Feeds): MaterialStatus[] {
  const orders = new Map(feeds.orders.map((o) => [o.po, { order: o, status: orderStatus(o) }]))
  const inspections = new Map(feeds.inspections.map((i) => [i.po, i]))
  const installations = new Map(feeds.installations.map((a) => [a.activityId, a]))
  const ncrsOf = Map.groupBy(feeds.ncrs, (n) => n.tag)
  const def = Object.fromEntries(feeds.milestones.map((m) => [m.key, m]))
  const feedName = { procurement: "the procurement system", schedule: "the schedule", completions: "the completions system" } as const

  return feeds.materials.map((m): MaterialStatus => {
    const po = orders.get(m.po) ?? missing(m, `purchase order ${m.po}`)
    const inspection = inspections.get(m.po) ?? missing(m, `the inspection release of ${m.po}`)
    const installation = installations.get(m.installationActivity) ?? missing(m, `installation activity ${m.installationActivity}`)
    const ms = m.milestones

    // A milestone with no actual while a later one has one is missing, not pending.
    const milestones = Object.fromEntries(
      MILESTONE_KEYS.map((k, i) => {
        const s = ms[k]
        const status: MilestoneStatus =
          s.actual && s.record
            ? "confirmed"
            : k === "inspection_released" && inspection.heldTag === m.tag
              ? "held"
              : MILESTONE_KEYS.slice(i + 1).some((later) => ms[later].actual)
                ? "missing"
                : "pending"
        return [k, status]
      })
    ) as Record<MilestoneKey, MilestoneStatus>

    const firstMissing = MILESTONE_KEYS.find((k) => milestones[k] === "missing")
    const reportedLater = firstMissing && MILESTONE_KEYS.slice(MILESTONE_KEYS.indexOf(firstMissing) + 1).find((k) => milestones[k] === "confirmed")
    const record: MaterialStatus["record"] =
      ms.shipped.actual && ms.received.actual && ms.shipped.actual > ms.received.actual
        ? { status: "Conflicting reports", issue: `The vendor feed reports shipment after the site reports receipt` }
        : firstMissing
          ? {
              status: "Missing records",
              issue: `${reportedLater ? `${def[reportedLater]!.label} according to ${feedName[def[reportedLater]!.feed]}` : "Later milestones are reported"}, but there is no ${def[firstMissing]!.source.toLowerCase()}`,
            }
          : { status: "Consistent", issue: null }

    const forecastOnSite = ms.received.forecast
    const late = forecastOnSite ? days(m.requiredOnSite, forecastOnSite) : null
    const behindPlan = ms.received.planned && forecastOnSite ? Math.max(0, days(ms.received.planned, forecastOnSite)) : 0
    const held = milestones.inspection_released === "held" && milestones.fabrication_complete === "confirmed"
    const [status, reason]: [RiskStatus, string | null] =
      record.status !== "Consistent"
        ? ["Unknown", record.issue]
        : milestones.received === "confirmed"
          ? ["Delivered", null]
          : held
            ? ["On hold", `Inspection release held: ${inspection.outstandingVendorAction ?? "no vendor action stated"}`]
            : late === null
              ? ["Unknown", "No forecast arrival is reported"]
              : late > 0
                ? ["Late for required-on-site", `Forecast arrival ${forecastOnSite} is ${late} days after the required-on-site date ${m.requiredOnSite}`]
                : -late < AT_RISK_FLOAT_DAYS
                  ? ["At risk", `Only ${-late} days between forecast arrival ${forecastOnSite} and the required-on-site date ${m.requiredOnSite}`]
                  : behindPlan > 0
                    ? ["Late against plan", `${behindPlan} days later than planned delivery, ${-late} days ahead of the required-on-site date`]
                    : ["On track", null]

    const inspectionStatus: InspectionStatus = inspection.heldTag && inspection.heldTag !== m.tag ? "Waiting for package release" : inspection.status
    const mine = ncrsOf.get(m.tag) ?? []
    const openNcrs: Requirement[] = mine.filter((n) => n.status === "Open").map((n) => ({ kind: "ncr", id: n.ncr, requirement: n.description }))
    const order = po.order
    // Document control's clearance: the vendor data book accepted, inspection released, no open
    // non-conformance. With no clearance record only the quality records are known.
    const requirements: Requirement[] = m.clearanceRecord
      ? [
          ...(order.vendorDataBookStatus !== "Approved for construction"
            ? [{ kind: "document" as const, id: order.vendorDataBook ?? `${order.po} vendor data book`, requirement: `Vendor data book ${order.vendorDataBookStatus.toLowerCase()}` }]
            : []),
          ...(inspection.status !== "Released" ? [{ kind: "inspection" as const, id: inspection.inspection, requirement: `Inspection release note: ${inspection.status.toLowerCase()}` }] : []),
          ...openNcrs,
        ]
      : openNcrs
    const clearance: Clearance = requirements.length ? "Outstanding" : m.clearanceRecord ? "Confirmed" : "Unknown"

    return {
      materialId: m.materialId,
      tag: m.tag,
      po: m.po,
      subsystem: m.subsystem,
      stage: milestones.verified === "confirmed" ? "Verified" : milestones.installed === "confirmed" ? "Installed" : po.status.stage,
      milestones,
      record,
      risk: { status, rule: RULE[status].id, reason, exposure: RULE[status].exposure },
      requiredOnSite: m.requiredOnSite,
      forecastOnSite,
      daysLateToRequiredOnSite: late,
      needDate: installation.actualStart ?? installation.forecastStart,
      inspection: { id: inspection.inspection, status: inspectionStatus, outstandingVendorAction: inspection.heldTag === m.tag ? inspection.outstandingVendorAction : null },
      clearance: { status: clearance, requirements },
      ncrs: mine.map((n) => n.ncr),
    }
  })
}

function missing(m: ProcurementMaterial, what: string): never {
  throw new Error(`${m.materialId} (${m.tag}) names ${what}, which the feeds do not hold`)
}

/** Late and at-risk counts, the numbers the panel's tiles and the overlay legend show. */
export function exposureCounts(statuses: readonly MaterialStatus[]) {
  return { late: statuses.filter((s) => s.risk.exposure === "late").length, atRisk: statuses.filter((s) => s.risk.exposure === "at-risk").length }
}
