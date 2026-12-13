// The seed rows, one type per Convex table. Built by build.ts from the JIC model and
// committed under data/<app>/<table>.jsonl. Convex validates them again on import.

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
  | (LinkBase & { relation: "pid"; target: string; sheet: number | null; grid: string | null; status: "confirmed" })
  | (LinkBase & { relation: "model"; target: string; modelObjects: number; status: "confirmed" })

export interface BackboneUnmatched {
  text: string
  document: string
  method: string
  nearestTag: string
  similarity: number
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
} as const
export type App = keyof typeof TABLES
