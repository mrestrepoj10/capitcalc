import "server-only"

import { readFileSync } from "node:fs"
import { join } from "node:path"

import type {
  MaterialDetail,
  MaterialRow,
  StoredMaterial,
  Summary,
  TrackingData,
} from "@/lib/types"

// data/tracking.json is what the tracking rules derived from the feeds (scripts/build-data.ts).
// Read on the server only, once.
let data: TrackingData | null = null
const load = () =>
  (data ??= JSON.parse(
    readFileSync(join(process.cwd(), "data", "tracking.json"), "utf8")
  ) as TrackingData)

export function getSummary(): Summary {
  return load().summary
}

function rowOf(m: StoredMaterial): MaterialRow {
  return {
    materialId: m.materialId,
    tag: m.tag,
    description: m.description,
    po: m.po,
    subsystem: m.subsystem,
    stage: m.stage,
    risk: m.risk,
    record: m.record,
    clearance: m.clearance,
    milestones: Object.fromEntries(
      m.chain.map((c) => [c.key, c.status])
    ) as MaterialRow["milestones"],
    requiredOnSite: m.requiredOnSite,
    forecastOnSite: m.forecastOnSite,
    daysLate: m.daysLate,
    needDate: m.needDate,
    hasModelObject: m.hasModelObject,
  }
}

/** Every material of a system (by its code, "21"), a sub-system, a purchase order or an installation activity, in PO line order. */
export function materialsOf(scope: {
  system?: string
  subsystem?: string
  po?: string
  activity?: string
}): MaterialRow[] {
  return load()
    .materials.filter(
      (m) =>
        (scope.system === undefined ||
          m.subsystem.startsWith(`${scope.system}-`)) &&
        (scope.subsystem === undefined || m.subsystem === scope.subsystem) &&
        (scope.po === undefined || m.po === scope.po) &&
        (scope.activity === undefined || m.installation === scope.activity)
    )
    .map(rowOf)
}

/** One material with every record it rests on, by material id or tag; null when no feed holds it. */
export function materialDetail(key: string): MaterialDetail | null {
  const d = load()
  const text = key.trim()
  const m =
    d.materials.find((x) => x.materialId === text || x.tag === text) ??
    d.materials.find((x) => x.tag === text.toUpperCase())
  if (!m) return null
  const { milestones } = rowOf(m)
  return {
    ...m,
    milestones,
    inspection: {
      ...m.inspection,
      record: d.inspections[m.inspection.id] ?? null,
    },
    ncrs: m.ncrs.map((id) => d.ncrs[id]!).filter(Boolean),
    shipment: m.shipment ? (d.shipments[m.shipment] ?? null) : null,
    installation: d.installations[m.installation] ?? null,
    order: d.summary.orders.find((o) => o.po === m.po)!,
  }
}
