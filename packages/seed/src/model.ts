// The boundary with the JIC model's sidecar files. Every object is strict: a field the
// model adds, renames or retypes fails the build with its path, so nothing is dropped
// silently. Open maps (attribute values keyed by class-library attribute) are records,
// which keep every key they are given.
import { z } from "zod"

const Value = z.union([z.number(), z.string(), z.null()])

export const Envelope = z.strictObject({
  notice: z.string(),
  source: z.string(),
  data_date: z.iso.date(),
  records: z.unknown(),
})

const Provenance = z.enum(["given", "derived"])

const DocumentType = z.enum(["GADrawing", "PID", "VendorManual", "Datasheet", "Isometric"])

const AttributeNote = z.strictObject({
  status: z.literal("not_applicable"),
  confirmed: z.boolean(),
  confirmed_by: z.string().nullable(),
  basis: z.string().nullable(),
  reference: z.string().nullable(),
})

export const RegisterRecord = z.strictObject({
  tag: z.string(),
  description: z.string(),
  area: z.string(),
  system: z.string(),
  subsystem: z.string(),
  discipline: z.string(),
  equipment_class: z.string(),
  equipment_class_name: z.string(),
  vendor: z.string(),
  vendor_tag: z.string(),
  pid_tag: z.string(),
  aliases: z.array(
    z.strictObject({
      alias: z.string(),
      type: z.enum(["vendor_tag", "pid_tag", "legacy_tag", "completions_tag"]),
      source: z.string(),
      provenance: Provenance,
      method: z.string().nullable(),
      confidence: z.number().min(0).max(1),
    })
  ),
  parent_tag: z.string().nullable(),
  serves: z.string().nullable(),
  fed_from: z.string().nullable(),
  work_package: z.string(),
  model_status: z.enum(["modelled", "no_model_object"]),
  ifc_class: z.string().nullable(),
  global_id: z.string().nullable(),
  position: z.strictObject({ x: z.number(), y: z.number(), z: z.number() }).nullable(),
  attributes: z.record(z.string(), Value),
  attribute_notes: z.record(z.string(), AttributeNote).optional(),
  documents: z.partialRecord(DocumentType, z.string().nullable()),
})
export type RegisterRecord = z.infer<typeof RegisterRecord>

export const DocumentRecord = z.strictObject({
  number: z.string(),
  title: z.string(),
  type: z.string(),
  discipline: z.string(),
  subsystem: z.string(),
  area: z.string(),
  originator: z.string(),
  revision: z.string(),
  status: z.enum(["Issued for review", "Issued for approval", "Approved for construction", "As built", "On hold"]),
  revision_date: z.iso.date(),
  revisions: z.array(
    z.strictObject({ revision: z.string(), status: z.string(), date: z.iso.date(), change: z.string() })
  ),
  superseded_by: z.string().nullable(),
  url: z.string(),
  tags: z.array(z.string()),
  hold_reason: z.string().optional(),
})
export type DocumentRecord = z.infer<typeof DocumentRecord>

export const DatasheetRecord = z.strictObject({
  tag: z.string(),
  vendor: z.string(),
  vendor_tag: z.string(),
  revision: z.string(),
  equipment_class: z.string(),
  values: z.record(z.string(), Value),
  units: z.record(z.string(), z.string()),
  extraction: z.strictObject({
    method: z.string(),
    confidence: z.number().min(0).max(1),
    uncertain_values: z.record(
      z.string(),
      z.strictObject({ read: Value, confidence: z.number().min(0).max(1) })
    ),
  }),
  document: z.string(),
})
export type DatasheetRecord = z.infer<typeof DatasheetRecord>

export const PidTagRecord = z.strictObject({
  tag: z.string(),
  pid_tag: z.string(),
  kind: z.string(),
  data: z.record(z.string(), Value),
  from: z.string().nullable().optional(),
  to: z.string().nullable().optional(),
  drawing: z.string(),
  // Diagram tags (mooring, umbilical topology) carry no sheet position.
  drawing_revision: z.string().optional(),
  // Placeholders (the model session's word): never shown. pid-drawing.ts gridOf locates a tag.
  sheet: z.number().int().positive().optional(),
  grid: z.string().regex(/^[A-Z]\d{1,2}$/).optional(),
  layout_drawing: z.string().optional(),
})
export type PidTagRecord = z.infer<typeof PidTagRecord>

export const EclClass = z.strictObject({
  equipment_class: z.string(),
  name: z.string(),
  // Classes added for the field layout (mooring, risers) carry only key and property.
  ecl_version: z.string().optional(),
  tag_class_codes: z.array(z.string()),
  discipline: z.string(),
  required_attributes: z.array(
    z.strictObject({
      key: z.string(),
      property: z.string(),
      unit: z.string().nullable().optional(),
      critical: z.boolean().optional(),
      authoritative_source: z.string().optional(),
      basis: z.string().optional(),
    })
  ),
  itr_count: z.number().int(),
})
export type EclClass = z.infer<typeof EclClass>

const LinkStatus = z.enum([
  "confirmed",
  "inferred",
  "uncertain",
  "candidate",
  "missing_in_register",
  "unresolved",
  "conflicting",
  "duplicate",
])

const Unmatched = z.strictObject({
  text: z.string(),
  document: z.string(),
  method: z.string(),
  nearest_tag: z.string(),
  similarity: z.number(),
})

export const TagDocumentLinks = z.strictObject({
  summary: z.unknown(),
  statuses: z.record(LinkStatus, z.string()),
  links: z.array(
    z.strictObject({
      tag: z.string(),
      document: z.string(),
      type: DocumentType,
      provenance: Provenance,
      asserted_by: z.array(z.string()),
      method: z.string().nullable(),
      confidence: z.number().min(0).max(1),
      status: LinkStatus,
    })
  ),
  unmatched: z.array(Unmatched),
})
export type TagDocumentLinks = z.infer<typeof TagDocumentLinks>

export const TagIndex = z.strictObject({
  summary: z.unknown(),
  tags: z.array(
    z.strictObject({
      tag: z.string(),
      result: z.enum(["matched", "not_in_register", "no_model_object", "pid_only"]),
      register_records: z.number().int(),
      in_model: z.boolean(),
      on_pid: z.boolean(),
      global_id: z.string().nullable(),
      model_objects: z.number().int(),
      system: z.string().nullable(),
      subsystem: z.string().nullable(),
      pid_drawing: z.string(),
      documents: z.number().int(),
    })
  ),
  aliases: z.array(
    z.strictObject({
      alias: z.string(),
      type: z.string(),
      tags: z.array(z.string()).min(1),
      provenance: Provenance,
      source: z.string(),
      confidence: z.number().min(0).max(1),
      ambiguous: z.boolean(),
    })
  ),
  unmatched: z.array(Unmatched),
  search_examples: z.unknown(),
  systems: z.unknown(),
})
export type TagIndex = z.infer<typeof TagIndex>

const Dates = z.strictObject({ planned: z.iso.date().nullable(), forecast: z.iso.date().nullable(), actual: z.iso.date().nullable() })
const Stage = z.enum([
  "Not installed",
  "Installed",
  "MC in progress",
  "MC complete",
  "Pre-commissioning",
  "Commissioning",
  "Ready for start-up",
  "Conflicting records",
  "No completion records",
])

/** The completions system (iPIMS CMS): status mapping, sub-systems, ITRs, punch items, certificates. */
export const Completions = z.strictObject({
  legend: z.record(z.string(), z.string()),
  status_mapping: z.array(
    z.strictObject({
      stage: Stage,
      colour: z.string(),
      order: z.number().int(),
      meaning: z.string(),
      source_rule: z.string(),
      kind: z.enum(["stage", "record status"]),
    })
  ),
  aggregation_rules: z.array(z.strictObject({ id: z.string(), rule: z.string() })),
  systems: z.unknown(),
  subsystems: z.array(
    z.strictObject({
      subsystem: z.string(),
      name: z.string(),
      system: z.string(),
      stage: Stage,
      colour: z.string(),
      stages: z.record(z.string(), z.number()),
      mc_status: z.enum(["Not started", "In progress", "Complete"]).nullable(),
      commissioning_status: z.enum(["Not started", "Pre-commissioning", "Commissioning", "Ready for start-up"]),
      mc_certificate: z.string().nullable(),
      rfc_certificate: z.string().nullable(),
      rfsu_certificate: z.string().nullable(),
      mc: Dates,
      rfc: Dates,
      rfsu: Dates,
      mc_date: z.iso.date().nullable(),
      rfc_date: z.iso.date().nullable(),
      rfsu_date: z.iso.date().nullable(),
      rfsu_achieved: z.boolean(),
      rfc_slip_days: z.number().int().nullable(),
      elements: z.number().int(),
      tags: z.number().int(),
      tags_without_model: z.array(z.string()),
      itr_total: z.number().int(),
      itr_complete: z.number().int(),
      itr_a_total: z.number().int(),
      itr_a_complete: z.number().int(),
      itr_b_total: z.number().int(),
      itr_b_complete: z.number().int(),
      itr_blocked: z.number().int(),
      punch_a_open: z.number().int(),
      punch_b_open: z.number().int(),
      record_issues: z.strictObject({ conflicting: z.array(z.string()), incomplete: z.array(z.string()), no_records: z.array(z.string()) }),
      activities: z.record(z.string(), z.string()),
      vendor_hold: z.strictObject({ reason: z.string(), awaiting_document: z.string() }).nullable(),
    })
  ),
  itrs: z.array(
    z.strictObject({
      id: z.string(),
      tag: z.string(),
      subsystem: z.string(),
      type: z.enum(["A", "B"]),
      form: z.string(),
      title: z.string(),
      discipline: z.string(),
      status: z.enum(["Complete", "Blocked", "Open"]),
      planned: z.iso.date(),
      completed: z.iso.date().nullable(),
      blocked_reason: z.string().nullable(),
      awaiting_document: z.string().nullable(),
      source: z.string(),
      url: z.string(),
    })
  ),
  punch_items: z.array(
    z.strictObject({
      id: z.string(),
      tag: z.string(),
      subsystem: z.string(),
      category: z.enum(["A", "B"]),
      description: z.string(),
      discipline: z.string(),
      status: z.enum(["Open", "Closed"]),
      raised: z.iso.date(),
      cleared: z.iso.date().nullable(),
      blocks: z.string(),
      source: z.string(),
      url: z.string(),
    })
  ),
  certificates: z.array(
    z.strictObject({
      number: z.string(),
      type: z.enum(["Mechanical completion certificate", "Ready for commissioning certificate", "Ready for start-up certificate"]),
      subsystem: z.string(),
      status: z.enum(["Issued", "Pending"]),
      date: z.iso.date().nullable(),
      planned: z.iso.date().nullable(),
      forecast: z.iso.date().nullable(),
      signed_by: z.array(z.string()),
      exceptions: z.array(z.string()),
      document: z.string().nullable(),
      source: z.string(),
    })
  ),
})
export type Completions = z.infer<typeof Completions>
export type Itr = z.infer<typeof Completions>["itrs"][number]

/** Only the property sets are consumed: they name attributes no class requires. */
export const DataDictionary = z.looseObject({
  property_sets: z.array(
    z.strictObject({
      name: z.string(),
      on: z.string(),
      use_case: z.string(),
      stands_in_for: z.string(),
      properties: z.array(z.strictObject({ name: z.string(), type: z.string(), meaning: z.string() })),
    })
  ),
})
export type DataDictionary = z.infer<typeof DataDictionary>

const Day = z.iso.date()
const Milestone = z.strictObject({ planned: Day.nullable(), forecast: Day.nullable(), actual: Day.nullable() })
const MaterialState = Milestone.extend({
  status: z.enum(["confirmed", "pending", "missing", "held", "not applicable"]),
  record: z.string().nullable(),
})
const RiskStatus = z.enum(["Delivered", "On track", "Late against plan", "At risk", "Late for required-on-site", "On hold", "Unknown"])

/**
 * The procurement system (SMART GEP stand-in) and the vendor feeds behind it (UC4): purchase
 * orders, one material line per tag with its supply-chain milestones, shipments, vendor
 * inspections and non-conformances. The model also states each material's status; the seed
 * keeps the reported facts and the tracking rules derive the statuses again (materials.ts).
 */
export const Procurement = z.strictObject({
  purchase_orders: z.array(
    z.strictObject({
      po_number: z.string(),
      subsystem: z.string(),
      vendor: z.string(),
      vendor_code: z.string(),
      description: z.string(),
      value_musd: z.number(),
      lines: z.number().int(),
      stage: z.enum(["PO placed", "In fabrication", "FAT complete", "Shipped", "Received"]),
      days_late: z.number().int(),
      required_on_site: Day,
      forecast_on_site: Day,
      days_late_to_required_on_site: z.number().int(),
      milestones: z.array(z.strictObject({ name: z.string(), activity: z.string(), planned: Day, forecast: Day, actual: Day.nullable() })),
      shipments: z.array(z.unknown()),
      inspection_release: z.string(),
      inspection_status: z.string(),
      vendor_data_book: z.string().nullable(),
      vendor_data_book_status: z.enum(["Approved for construction", "Issued for review", "Not submitted"]),
      notes: z.string(),
      tags: z.array(z.string()),
    })
  ),
  materials: z.array(
    z.strictObject({
      material_id: z.string(),
      tag: z.string(),
      po_number: z.string(),
      po_line: z.number().int(),
      vendor: z.string(),
      vendor_tag: z.string(),
      subsystem: z.string(),
      description: z.string(),
      stage: z.enum(["PO placed", "In fabrication", "FAT complete", "Shipped", "Received", "Installed", "Verified"]),
      states: z.strictObject({
        po_acknowledged: MaterialState,
        fabrication_complete: MaterialState,
        inspection_released: MaterialState,
        shipped: MaterialState,
        received: MaterialState,
        receiving_inspection: MaterialState,
        installed: MaterialState,
        verified: MaterialState,
      }),
      shipment: z.string().nullable(),
      installation_activity: z.string(),
      required_on_site: Day,
      need_date_current: Day,
      forecast_on_site: Day,
      days_late_to_required_on_site: z.number().int(),
      risk_status: RiskStatus,
      risk_reason: z.string().nullable(),
      inspection_status: z.string(),
      outstanding_vendor_action: z.string().nullable(),
      document_clearance: z.enum(["Confirmed", "Outstanding", "Unknown"]),
      outstanding_requirements: z.array(z.strictObject({ kind: z.enum(["document", "inspection", "ncr"]), id: z.string(), requirement: z.string() })),
      ncrs: z.array(z.string()),
      record_status: z.enum(["Consistent", "Missing records", "Conflicting reports"]),
      has_model_object: z.boolean(),
    })
  ),
  shipments: z.array(
    z.strictObject({
      id: z.string(),
      po_number: z.string(),
      port_of_loading: z.string(),
      destination: z.string(),
      planned_departure: Day,
      departure: Day,
      planned_arrival: Day,
      arrival: Day,
      status: z.enum(["Not shipped", "In transit", "Delivered"]),
    })
  ),
  inspections: z.array(
    z.strictObject({
      id: z.string(),
      po_number: z.string(),
      type: z.enum(["Factory acceptance test", "Final vendor inspection"]),
      activity: z.string(),
      planned: Day,
      forecast: Day,
      actual: Day.nullable(),
      status: z.enum(["Released", "Hold", "In progress", "Not started"]),
      outstanding_vendor_action: z.string().nullable(),
      held_tag: z.string().nullable(),
      report: z.string().nullable(),
    })
  ),
  ncrs: z.array(
    z.strictObject({
      id: z.string(),
      tag: z.string(),
      po_number: z.string(),
      raised_at: z.string(),
      description: z.string(),
      status: z.enum(["Open", "Closed"]),
      raised: Day,
      closed: Day.nullable(),
      disposition: z.string(),
    })
  ),
  at_risk: z.array(z.looseObject({ tag: z.string(), risk_status: RiskStatus })),
  states: z.array(z.strictObject({ key: z.string(), label: z.string(), source: z.string() })),
  risk_legend: z.record(RiskStatus, z.strictObject({ colour: z.string(), meaning: z.string() })),
  clearance_legend: z.record(z.string(), z.string()),
})
export type Procurement = z.infer<typeof Procurement>

/** The Primavera schedule: only the activities are read here, for the installation a material is needed for. */
export const Schedule = z.looseObject({
  activities: z.array(
    z.looseObject({
      id: z.string(),
      name: z.string(),
      wbs: z.string(),
      subsystem: z.string().nullable(),
      vessel: z.string().nullable(),
      work_area: z.string().nullable(),
      baseline_start: Day.nullable(),
      baseline_finish: Day.nullable(),
      actual_start: Day.nullable(),
      actual_finish: Day.nullable(),
      forecast_start: Day.nullable(),
      forecast_finish: Day.nullable(),
      total_float_days: z.number().nullable(),
      critical: z.boolean(),
      status: z.string(),
    })
  ),
  /** The prepared alternatives; each is a second XER of the whole project. */
  scenarios: z.array(
    z.looseObject({
      id: z.string(),
      title: z.string(),
      basis: z.string(),
      xer: z.string(),
      status: z.string(),
    })
  ),
})
export type Schedule = z.infer<typeof Schedule>

/** Which model objects and tags each Primavera activity is about, with provenance (RFP 3.3). */
export const ActivityLinks = z.strictObject({
  summary: z.looseObject({ links: z.number() }),
  rules: z.array(z.string()),
  links: z.array(
    z.strictObject({
      activity: z.string(),
      stage: z.string(),
      relation: z.string(),
      scope: z.enum(["work_pack", "subsystem", "project"]),
      subsystem: z.string().nullable(),
      work_pack: z.string().nullable(),
      tags: z.array(z.string()),
      model_objects: z.number().int(),
      global_ids: z.array(z.string()),
      ifc_group: z.string().nullable(),
      provenance: Provenance,
      method: z.string(),
      confidence: z.number(),
      cardinality: z.enum(["none", "one-to-many", "many-to-many"]),
      status: z.enum(["confirmed", "inferred", "uncertain"]),
    })
  ),
  activities_by_tag: z.record(z.string(), z.array(z.string())),
})
export type ActivityLinks = z.infer<typeof ActivityLinks>

export const DemoStory = z.looseObject({
  use_case: z.string(),
  thread: z.string(),
  tag: z.string().optional(),
})
export type DemoStory = z.infer<typeof DemoStory>

/**
 * Every file the seed reads. `schema` parses `records`; null means the file is read for
 * its envelope and hash only (its panel is not built yet), so a missing or renamed file
 * still fails the build.
 */
export const MODEL_FILES = {
  "asset-register.json": z.array(RegisterRecord),
  "document-register.json": z.array(DocumentRecord),
  "datasheets.json": z.array(DatasheetRecord),
  "pid-tags.json": z.array(PidTagRecord),
  "ecl.json": z.array(EclClass),
  "tag-document-links.json": TagDocumentLinks,
  "tag-index.json": TagIndex,
  "completions.json": Completions,
  "demo-stories.json": z.array(DemoStory),
  "data-dictionary.json": DataDictionary,
  "planted-defects.json": null,
  "schedule.json": Schedule,
  "procurement.json": Procurement,
  "activity-links.json": ActivityLinks,
} as const

/** The Primavera exports the schedule panel holds: the current schedule, its baseline and the prepared what-if. */
export const XER_FILES = { current: "jic.xer", baseline: "jic-baseline.xer", S1: "jic-scenario-S1.xer" } as const

export type ModelFile = keyof typeof MODEL_FILES
export type ModelRecords = {
  [K in ModelFile]: (typeof MODEL_FILES)[K] extends z.ZodType<infer T> ? T : unknown
}
