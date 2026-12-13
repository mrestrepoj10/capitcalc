import type { Mitigation } from "@/lib/types"

/** The mitigation options of RFP 3.5 step 6, in the order the coordinator weighs them. */
export const MITIGATIONS: ReadonlyArray<{ key: Mitigation; label: string }> = [
  { key: "accelerate-vendor-action", label: "Accelerate the vendor action" },
  { key: "prioritise-inspection", label: "Prioritise inspection and release" },
  { key: "expedite-shipment", label: "Expedite shipment after release" },
  { key: "resequence-installation", label: "Resequence the installation" },
]

/** Who an escalation goes to (RFP 3.5 step 5). */
export const STAKEHOLDERS = [
  "Procurement",
  "Expediting",
  "Engineering",
] as const
