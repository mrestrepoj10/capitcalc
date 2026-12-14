// What the validation run writes and the findings server serves. The run (validation/run.ts)
// applies the model's validation rules to the committed source exports (the seed) and the
// backbone; scripts/build-data.ts writes its result to data/run.json.

export type Value = number | string | null

export type RuleId = "R-01" | "R-02" | "R-03" | "R-04" | "R-05" | "R-06" | "R-07" | "R-08" | "R-09" | "R-10"

/** What a finding is, in the words of the model's validation rules (`finds`). */
export type Kind =
  | "blank_register_attribute"
  | "blank_no_evidence"
  | "not_applicable_confirmed"
  | "not_applicable_unconfirmed"
  | "value_conflict"
  | "three_way_conflict"
  | "unit_mismatch"
  | "extraction_uncertain"
  | "blank_and_conflict"
  | "tag_missing_in_register"
  | "pid_only_tag"
  | "unmatched_tag_on_document"
  | "duplicate_tag"
  | "alias_mismatch"
  | "alias_collision"
  | "missing_document_link"
  | "unresolved_document"
  | "conflicting_document_link"
  | "duplicate_document_link"
  | "uncertain_document_link"
  | "stale_revision"
  | "parent_missing"
  | "dangling_reference"
  | "line_endpoint_missing"
  | "system_mismatch"
  | "not_assessable"

/** How a reviewer should read a finding (RFP 3.4: confirmed discrepancies apart from extraction uncertainty and records that could not be assessed). */
export type Group = "confirmed" | "gap" | "uncertain" | "not_assessable" | "cleared"

/** Where a value or a link came from, in the backbone's vocabulary: as the source gave it, or derived by a method with a confidence. */
export interface Provenance {
  kind: "provided" | "inferred"
  /** The system or deliverable that holds it. */
  source: string
  /** How it was read or matched; null when the source gave it as is. */
  method: string | null
  confidence: number
}

export type SourceSystem = "register" | "datasheet" | "pid"

/** One source's value for the finding's attribute or relationship, with where it came from. */
export interface SourceValue {
  system: SourceSystem
  /** Register object id, datasheet number or P&ID drawing number; null when the source holds no record. */
  record: string | null
  revision: string | null
  value: Value
  /** The unit the source states, when it differs from the class library's. */
  unit: string | null
  provenance: Provenance
  /** True for the source that disagrees with the others. */
  differs: boolean
}

export interface FindingAttribute {
  key: string
  property: string
  label: string
  unit: string | null
  required: boolean
  critical: boolean
  /** The deliverable of record the class library names, and why. */
  authority: { source: SourceSystem; basis: string } | null
}

export interface Finding {
  /** Stable across runs over the same sources: rule, tag and subject. */
  id: string
  rule: RuleId
  kind: Kind
  classification: string
  group: Group
  tag: string
  objectId: string | null
  description: string | null
  equipmentClass: string | null
  system: string | null
  subsystem: string | null
  discipline: string | null
  po: string | null
  attribute: FindingAttribute | null
  sources: SourceValue[]
  /** The document or record a relationship finding is about. */
  subject: { label: string; value: string; revision: string | null; provenance: Provenance | null } | null
  summary: string
  /** A reviewer may propose one of the source values as the validated value. */
  proposable: boolean
}

export interface RuleRun {
  id: RuleId
  name: string
  description: string
  sources: string[]
  findings: number
  /** Kinds the rule set lists that this run cannot check, because none of its inputs holds the evidence. */
  unchecked: string[]
}

export interface RunInfo {
  started: string
  refresh: string
  eclVersion: string
  sourceVersions: Record<string, string>
  model: { commit: string; dataDate: string }
  rules: RuleRun[]
  /** Register records the attribute rules compared, and the attribute values they read. */
  coverage: { records: number; tags: number; requiredValues: number; datasheets: number; pidItems: number }
}

/** Completeness of required attributes over register records, grouped one way. */
export interface CompletenessRow {
  key: string
  records: number
  required: number
  filled: number
  /** "N/A" with a recorded confirmation. */
  notApplicable: number
  blank: number
}

export type Dimension = "class" | "system" | "discipline" | "po"

export interface Dashboards {
  completeness: Record<Dimension, CompletenessRow[]>
  byRule: Array<{ rule: RuleId; name: string } & Record<Group, number>>
}

export interface Run {
  notice: string
  run: RunInfo
  findings: Finding[]
  dashboards: Dashboards
}

/** Every value the run read for one tag, for the provenance review. */
export interface TagValues {
  tag: string
  description: string
  equipmentClass: string
  datasheet: {
    document: string
    revision: string
    vendorTag: string
    /** How the sheet's values were read; a value read with less confidence carries its own. */
    extraction: Provenance
    /** The backbone's link from the tag to this datasheet. */
    link: Provenance | null
  } | null
  pid: { drawing: string; revision: string | null } | null
  rows: Array<{
    key: string
    label: string
    unit: string | null
    critical: boolean
    register: Value
    datasheet: Value
    pid: Value
    /** The unit the datasheet states, when it is not the class library's. */
    datasheetUnit?: string
    /** The confidence of this one value, when the extraction flagged it. */
    uncertain?: number
  }>
  documents: Array<{ type: string; number: string; status: string; provenance: Provenance }>
  /** Other names the backbone resolves to this tag, as the shell's command bar resolves them. */
  aliases: Array<{ alias: string; type: string; status: string; provenance: Provenance }>
}

/** What a finding is about, whatever rule raised it: its tag and subject ("R-04/SCS-P-2101B/discharge_pressure_barg" is about "SCS-P-2101B/discharge_pressure_barg"). */
export function subjectOf(findingId: string): string {
  return findingId.slice(findingId.indexOf("/") + 1)
}

/** Where one datasheet value came from: the sheet's extraction, at the value's own confidence when flagged. */
export function valueProvenance(datasheet: NonNullable<TagValues["datasheet"]>, row: TagValues["rows"][number]): Provenance {
  return row.uncertain === undefined ? datasheet.extraction : { ...datasheet.extraction, confidence: row.uncertain }
}

/**
 * What an on-demand run read from each source's export beyond the seed: the source version, and the
 * current value of every attribute changed since. With the seed's inputs it reproduces the run.
 */
export interface SourceChanges {
  register: { version: string; values: Array<{ objectId: string; key: string; value: Value }> }
  pid: { version: string; values: Array<{ tag: string; key: string; value: Value }> }
}

export interface SourceSnapshot {
  system: string
  record: string | null
  revision: string | null
  value: Value
}

/** A finding of the run before that this run no longer raises, with its values before and after. */
export interface ResolvedFinding {
  findingId: string
  tag: string
  title: string
  label: string | null
  unit: string | null
  before: SourceSnapshot[]
  after: SourceSnapshot[]
  /** The source versions, new in this run, that changed the finding's record. */
  by: Array<{ system: string; version: string }>
}

/** One run in the log: the seed's nightly run is 1, on-demand runs follow. */
export interface RunLogEntry {
  number: number
  /** As Run's `started`: the nightly run's nominal start, an on-demand run's ISO time. */
  started: string
  trigger: "nightly" | "on demand"
  byName: string | null
  sourceVersions: Record<string, string>
  findings: number
  resolved: ResolvedFinding[]
  raised: string[]
}

/** What the findings server serves: the latest run, and the log of every run up to it. */
export interface RunView extends Run {
  number: number
  log: RunLogEntry[]
}

/** A discrepancy reported to the owner of the P&ID database (RFP 3.4 step 6), with whether a later run found it corrected. */
export interface Notification {
  _id: string
  findingId: string
  tag: string
  attribute: string
  label: string
  unit: string | null
  value: Value
  basis: { document: string; revision: string }
  pid: { drawing: string; revision: string | null; value: Value }
  to: string
  request: string
  sentBy: string
  sentByName: string
  at: number
  /** The first run after the notification that resolved its finding with a new P&ID version. */
  corrected: { run: number; version: string } | null
}

/** A proposed validated value for a finding and the decision on it, as the backend returns it. */
export interface Review {
  _id: string
  findingId: string
  run: string
  tag: string
  attribute: string
  label: string
  unit: string | null
  value: Value
  source: SourceSystem
  record: string | null
  revision: string | null
  comment: string | null
  status: "proposed" | "approved" | "rejected"
  proposedBy: string
  proposedByName: string
  at: number
  decidedBy: string | null
  decidedByName: string | null
  decidedAt: number | null
  decisionComment: string | null
}
