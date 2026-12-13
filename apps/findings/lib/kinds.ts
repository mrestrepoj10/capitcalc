// Each kind of finding: the rule that raises it by default, how a reviewer reads it, and its title.
import type { Kind, RuleId } from "./types.ts"

/** Each kind of finding, the rule that raises it and how a reviewer reads it (RFP 3.4). */
export const KINDS: Record<Kind, { rule: RuleId; classification: string; title: string }> = {
  blank_register_attribute: { rule: "R-01", classification: "attribute_gap_absent_value", title: "Blank in register" },
  blank_no_evidence: { rule: "R-01", classification: "attribute_gap_no_evidence", title: "Blank, no evidence" },
  not_applicable_confirmed: { rule: "R-01", classification: "not_applicable_confirmed", title: "Not applicable, confirmed" },
  not_applicable_unconfirmed: { rule: "R-01", classification: "uncertain", title: "Not applicable, unconfirmed" },
  value_conflict: { rule: "R-02", classification: "confirmed_discrepancy", title: "Value conflict" },
  three_way_conflict: { rule: "R-02", classification: "confirmed_discrepancy", title: "Three-way conflict" },
  unit_mismatch: { rule: "R-02", classification: "no_discrepancy_after_unit_conversion", title: "Equal after unit conversion" },
  extraction_uncertain: { rule: "R-02", classification: "extraction_uncertainty", title: "Extraction uncertain" },
  blank_and_conflict: { rule: "R-04", classification: "confirmed_discrepancy", title: "Blank, and sources conflict" },
  tag_missing_in_register: { rule: "R-05", classification: "tag_gap", title: "Tag missing in register" },
  pid_only_tag: { rule: "R-05", classification: "tag_gap", title: "Tag on P&ID only" },
  unmatched_tag_on_document: { rule: "R-05", classification: "uncertain", title: "Unmatched tag on document" },
  duplicate_tag: { rule: "R-06", classification: "duplicate", title: "Duplicate tag" },
  alias_mismatch: { rule: "R-07", classification: "confirmed_discrepancy", title: "Vendor tag mismatch" },
  alias_collision: { rule: "R-07", classification: "confirmed_discrepancy", title: "Vendor tag on two tags" },
  missing_document_link: { rule: "R-08", classification: "association_missing", title: "Document link missing" },
  unresolved_document: { rule: "R-08", classification: "association_missing", title: "Document not in DMS" },
  conflicting_document_link: { rule: "R-08", classification: "association_conflicting", title: "Conflicting document link" },
  duplicate_document_link: { rule: "R-08", classification: "association_duplicate", title: "Duplicate document" },
  uncertain_document_link: { rule: "R-08", classification: "association_uncertain", title: "Uncertain document link" },
  stale_revision: { rule: "R-08", classification: "confirmed_discrepancy", title: "Stale revision" },
  parent_missing: { rule: "R-09", classification: "relationship_defect", title: "Parent missing" },
  dangling_reference: { rule: "R-09", classification: "relationship_defect", title: "Dangling reference" },
  line_endpoint_missing: { rule: "R-09", classification: "relationship_defect", title: "Line end point missing" },
  system_mismatch: { rule: "R-09", classification: "relationship_defect", title: "Sub-system mismatch" },
  not_assessable: { rule: "R-10", classification: "not_assessable", title: "Not assessable" },
}
