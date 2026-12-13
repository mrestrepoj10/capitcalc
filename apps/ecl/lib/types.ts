// What the ECL server says about equipment classes and the tags they apply to.
// Built by scripts/build-data.mjs from the JIC model's class library and the committed seed.

/** The deliverable an attribute's value of record comes from, per the class library. */
export type AuthoritativeSource = "datasheet" | "register" | "pid"

export interface EclAttribute {
  /** Class-library key, e.g. discharge_pressure_barg; the asset register uses the same key. */
  key: string
  /** Class-library property name, e.g. DischargePressure_barg. */
  property: string
  label: string
  unit: string | null
  /** From the data dictionary; null when the dictionary does not list the property. */
  dataType: string | null
  critical: boolean
  source: AuthoritativeSource | null
  basis: string | null
}

export interface EclClass {
  id: string
  name: string
  discipline: string
  /** Tag class codes, e.g. P for pumps. */
  codes: string[]
  /** Inspection and test records the class calls for. */
  itrs: number
  /** Register tags the class applies to. */
  tags: number
  /** Every attribute the class lists is required. */
  attributes: EclAttribute[]
}

export interface Library {
  /** The class library version, e.g. ECL-SYN 3.2 (2026-09-01). */
  version: string
  source: { model: string; dataDate: string }
  classes: EclClass[]
}

export interface ApplicableTag {
  tag: string
  description: string
}

/** A tag the library knows, with the class that applies to it, or nothing. */
export type TagLookup =
  | { kind: "tag"; tag: string; description: string; classId: string }
  | { kind: "unknown"; text: string }
