// The tracking view: the tracking rules over the feeds, joined with the facts each status rests
// on, and checked against the source panels' own tables. Pure; no IO.
import {
  AT_RISK_FLOAT_DAYS,
  deriveMaterials,
  orderStatus,
  RISK_RULES,
  type MaterialStatus,
} from "@capitcalc/seed/materials"
import { MILESTONE_KEYS } from "@capitcalc/seed"

import type {
  Clearance,
  MaterialRow,
  OrderRow,
  RecordStatus,
  RiskStatus,
  StoredMaterial,
  SubsystemRow,
  TrackingData,
} from "../lib/types.ts"
import type { Inputs } from "./inputs.ts"

/** Worst first: late and at risk by how late, then what cannot be confirmed. */
const SEVERITY: Record<RiskStatus, number> = {
  "On hold": 0,
  "Late for required-on-site": 1,
  "At risk": 2,
  Unknown: 3,
  "Late against plan": 4,
  "On track": 5,
  Delivered: 6,
}

export function buildTracking(input: Inputs): TrackingData {
  const { feeds } = input
  const statuses = deriveMaterials(feeds)
  checkAgainstSources(input, statuses)

  const facts = new Map(feeds.materials.map((m) => [m.materialId, m]))
  const register = Map.groupBy(input.register, (o) => o.tag)
  const byPo = Map.groupBy(statuses, (s) => s.po)

  const orders = new Map(
    feeds.orders.map((o): [string, OrderRow] => {
      const status = orderStatus(o)
      const mine = byPo.get(o.po) ?? []
      return [
        o.po,
        {
          po: o.po,
          vendor: o.vendor,
          subsystem: o.subsystem,
          description: o.description,
          stage: status.stage,
          daysLate: status.daysLate,
          forecastOnSite: status.forecastOnSite,
          vendorDataBook: o.vendorDataBook,
          vendorDataBookStatus: o.vendorDataBookStatus,
          inspection: o.inspection,
          materials: mine.length,
          late: mine.filter((s) => s.risk.exposure === "late").length,
          atRisk: mine.filter((s) => s.risk.exposure === "at-risk").length,
        },
      ]
    })
  )

  const base = (s: MaterialStatus): Omit<MaterialRow, "milestones"> => {
    const m = facts.get(s.materialId)!
    return {
      materialId: s.materialId,
      tag: s.tag,
      description: m.description,
      po: s.po,
      subsystem: s.subsystem,
      stage: s.stage,
      risk: s.risk,
      record: s.record.status,
      clearance: s.clearance.status,
      requiredOnSite: s.requiredOnSite,
      forecastOnSite: s.forecastOnSite,
      daysLate: s.daysLateToRequiredOnSite,
      needDate: s.needDate,
      hasModelObject: m.hasModelObject,
    }
  }
  const row = (s: MaterialStatus): MaterialRow => ({
    ...base(s),
    milestones: s.milestones,
  })

  const materials = statuses.map((s): StoredMaterial => {
    const m = facts.get(s.materialId)!
    const records = register.get(s.tag) ?? []
    return {
      ...base(s),
      vendor: m.vendor,
      vendorTag: m.vendorTag,
      poLine: m.poLine,
      recordIssue: s.record.issue,
      chain: MILESTONE_KEYS.map((key) => ({
        key,
        status: s.milestones[key],
        ...m.milestones[key],
      })),
      inspection: s.inspection,
      requirements: s.clearance.requirements,
      ncrs: s.ncrs,
      shipment: m.shipment,
      installation: m.installationActivity,
      register: {
        records: records.length,
        vendorTags: [...new Set(records.map((o) => o.vendorTag))],
      },
    }
  })

  const count = <K extends string>(
    keys: readonly K[],
    of: (s: MaterialStatus) => K
  ) =>
    Object.fromEntries(
      keys.map((k) => [k, statuses.filter((s) => of(s) === k).length])
    ) as Record<K, number>

  const watch = statuses
    .filter((s) => s.risk.exposure || s.risk.status === "Unknown")
    .sort(
      (a, b) =>
        SEVERITY[a.risk.status] - SEVERITY[b.risk.status] ||
        (b.daysLateToRequiredOnSite ?? 0) - (a.daysLateToRequiredOnSite ?? 0) ||
        a.tag.localeCompare(b.tag)
    )
    .map(row)

  const subsystems = [...Map.groupBy(statuses, (s) => s.subsystem)]
    .map(([subsystem, list]): SubsystemRow => {
      const open = list
        .filter((s) => s.risk.status !== "Delivered" && s.needDate)
        .map((s) => s.needDate!)
      return {
        subsystem,
        materials: list.length,
        late: list.filter((s) => s.risk.exposure === "late").length,
        atRisk: list.filter((s) => s.risk.exposure === "at-risk").length,
        unknown: list.filter((s) => s.risk.status === "Unknown").length,
        notCleared: list.filter((s) => s.clearance.status !== "Confirmed")
          .length,
        nextNeed: open.length ? open.sort()[0]! : null,
      }
    })
    .sort((a, b) => a.subsystem.localeCompare(b.subsystem))

  return {
    summary: {
      notice: "Synthetic demo data, not project data",
      built: {
        modelCommit: input.meta.model.commit,
        dataDate: input.meta.model.dataDate,
      },
      feeds: feeds.feeds,
      milestones: feeds.milestones,
      rules: RISK_RULES,
      threshold: AT_RISK_FLOAT_DAYS,
      counts: {
        materials: statuses.length,
        risk: count(
          RISK_RULES.map((r) => r.status),
          (s) => s.risk.status
        ),
        clearance: count<Clearance>(
          ["Confirmed", "Outstanding", "Unknown"],
          (s) => s.clearance.status
        ),
        record: count<RecordStatus>(
          ["Consistent", "Missing records", "Conflicting reports"],
          (s) => s.record.status
        ),
        late: statuses.filter((s) => s.risk.exposure === "late").length,
        atRisk: statuses.filter((s) => s.risk.exposure === "at-risk").length,
      },
      watch,
      subsystems,
      orders: [...orders.values()],
    },
    materials,
    inspections: Object.fromEntries(
      feeds.inspections.map((i) => [i.inspection, i])
    ),
    shipments: Object.fromEntries(feeds.shipments.map((x) => [x.shipment, x])),
    installations: Object.fromEntries(
      feeds.installations.map((a) => [a.activityId, a])
    ),
    ncrs: Object.fromEntries(feeds.ncrs.map((n) => [n.ncr, n])),
  }
}

/**
 * The feeds against the source panels' own records (AGENTS.md rule 3): the schedule and the
 * procurement system agree on each need date, a verification names a certificate the CMS issued,
 * and a material with a model object is one the backbone finds in the model.
 */
function checkAgainstSources(input: Inputs, statuses: MaterialStatus[]) {
  const errors: string[] = []
  const installations = new Map(
    input.feeds.installations.map((a) => [a.activityId, a])
  )
  const certificates = new Map(input.certificates.map((c) => [c.number, c]))
  const backbone = new Map(input.backbone.map((b) => [b.tag, b]))
  for (const m of input.feeds.materials) {
    const a = installations.get(m.installationActivity)
    if (a?.baselineStart !== m.requiredOnSite)
      errors.push(
        `${m.tag}: required on site ${m.requiredOnSite}, schedule baseline start ${a?.baselineStart}`
      )
    const v = m.milestones.verified
    if (v.actual && certificates.get(v.record ?? "")?.status !== "Issued")
      errors.push(
        `${m.tag}: verified by ${v.record}, which the CMS has not issued`
      )
    if (m.hasModelObject !== Boolean(backbone.get(m.tag)?.inModel))
      errors.push(
        `${m.tag}: the feed and the backbone disagree on its model object`
      )
  }
  if (statuses.length !== input.feeds.materials.length)
    errors.push("a material has no status")
  if (errors.length)
    throw new Error(
      `the feeds disagree with the source panels:\n${errors.slice(0, 20).join("\n")}`
    )
}
