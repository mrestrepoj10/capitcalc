// The feeds seed (UC4): the procurement system's export, the vendor feeds behind it and the
// installation activities from the schedule, as reported. The model's own statuses are left
// out; materials.ts derives them again from these facts. Pure; no IO.
import type { Procurement, Schedule } from "./model.ts"
import type { Feed, FeedId, Feeds, MilestoneDef, MilestoneKey, ProcurementMaterial, ProcurementOrder } from "./seed.ts"
import { MILESTONE_KEYS } from "./seed.ts"

/** Which feed reports each milestone, by the record the model names for it. */
const FEED_OF_SOURCE: Record<string, FeedId> = {
  "Procurement system": "procurement",
  "Vendor data feed": "procurement",
  "Inspection release note": "procurement",
  "Vendor data feed and logistics": "procurement",
  "Material receiving report": "procurement",
  "Receiving inspection report": "procurement",
  Primavera: "schedule",
  "Completions system": "completions",
}

export function buildFeeds(input: {
  procurement: Procurement
  schedule: Schedule
  sources: Record<FeedId, { source: string; asOf: string }>
}): Feeds {
  const p = input.procurement
  const feeds: Feed[] = (Object.entries(input.sources) as Array<[FeedId, { source: string; asOf: string }]>).map(([feed, f]) => ({ feed, ...f }))

  const milestones: MilestoneDef[] = p.states.map((s) => {
    const key = s.key as MilestoneKey
    if (!MILESTONE_KEYS.includes(key)) throw new Error(`procurement.json names an unknown milestone ${s.key}`)
    const feed = FEED_OF_SOURCE[s.source]
    if (!feed) throw new Error(`procurement.json milestone ${s.key} has an unknown source ${s.source}`)
    return { key, label: s.label, source: s.source, feed }
  })
  if (milestones.map((m) => m.key).join() !== MILESTONE_KEYS.join()) throw new Error("procurement.json milestones are not in supply-chain order")

  // A vendor data book not submitted yet has no number in the PO; document control states the one it expects.
  const expectedVdb = new Map<string, string>()
  for (const m of p.materials) for (const r of m.outstanding_requirements) if (r.kind === "document") expectedVdb.set(m.po_number, r.id)

  const orders = p.purchase_orders.map(
    (o): ProcurementOrder => ({
      po: o.po_number,
      subsystem: o.subsystem,
      vendor: o.vendor,
      vendorCode: o.vendor_code,
      description: o.description,
      valueMusd: o.value_musd,
      lines: o.lines,
      milestones: o.milestones.map((m) => ({ name: m.name, activity: m.activity, planned: m.planned, forecast: m.forecast, actual: m.actual })),
      shipment: p.shipments.find((s) => s.po_number === o.po_number)?.id ?? null,
      inspection: o.inspection_release,
      vendorDataBook: o.vendor_data_book ?? expectedVdb.get(o.po_number) ?? null,
      vendorDataBookStatus: o.vendor_data_book_status,
      notes: o.notes,
      tags: o.tags,
    })
  )

  const materials = p.materials.map(
    (m): ProcurementMaterial => ({
      materialId: m.material_id,
      tag: m.tag,
      po: m.po_number,
      poLine: m.po_line,
      vendor: m.vendor,
      vendorTag: m.vendor_tag,
      subsystem: m.subsystem,
      description: m.description,
      milestones: Object.fromEntries(
        MILESTONE_KEYS.map((k) => {
          const s = m.states[k]
          return [k, { planned: s.planned, forecast: s.forecast, actual: s.actual, record: s.record }]
        })
      ) as ProcurementMaterial["milestones"],
      shipment: m.shipment,
      installationActivity: m.installation_activity,
      requiredOnSite: m.required_on_site,
      clearanceRecord: m.document_clearance !== "Unknown",
      hasModelObject: m.has_model_object,
    })
  )

  const needed = new Set(materials.map((m) => m.installationActivity))
  const installations = input.schedule.activities
    .filter((a) => needed.has(a.id))
    .map((a) => ({
      activityId: a.id,
      name: a.name,
      wbs: a.wbs,
      subsystem: a.subsystem,
      vessel: a.vessel,
      workArea: a.work_area,
      baselineStart: a.baseline_start,
      baselineFinish: a.baseline_finish,
      actualStart: a.actual_start,
      actualFinish: a.actual_finish,
      forecastStart: a.forecast_start,
      forecastFinish: a.forecast_finish,
      totalFloatDays: a.total_float_days,
      critical: a.critical,
      status: a.status,
    }))
  if (installations.length !== needed.size) throw new Error("a material names an installation activity the schedule does not hold")

  return {
    feeds,
    milestones,
    orders,
    materials,
    shipments: p.shipments.map((s) => ({
      shipment: s.id,
      po: s.po_number,
      portOfLoading: s.port_of_loading,
      destination: s.destination,
      plannedDeparture: s.planned_departure,
      departure: s.departure,
      plannedArrival: s.planned_arrival,
      arrival: s.arrival,
      status: s.status,
    })),
    inspections: p.inspections.map((i) => ({
      inspection: i.id,
      po: i.po_number,
      type: i.type,
      activity: i.activity,
      planned: i.planned,
      forecast: i.forecast,
      actual: i.actual,
      status: i.status,
      outstandingVendorAction: i.outstanding_vendor_action,
      heldTag: i.held_tag,
      report: i.report,
    })),
    ncrs: p.ncrs.map((n) => ({
      ncr: n.id,
      tag: n.tag,
      po: n.po_number,
      raisedAt: n.raised_at,
      description: n.description,
      status: n.status,
      raised: n.raised,
      closed: n.closed,
      disposition: n.disposition,
    })),
    installations,
  }
}
