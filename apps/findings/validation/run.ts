// The validation run: the model's rule set (validation-rules.json, R-01 to R-10) applied to the
// source exports and the backbone. Pure: inputs in, findings and dashboards out. Every finding,
// its values, its wording and its counts come from the rules below and the records they read.
import type {
  CompletenessRow,
  Dashboards,
  Dimension,
  Finding,
  FindingAttribute,
  Group,
  Kind,
  Provenance,
  RuleId,
  Run,
  SourceSystem,
  SourceValue,
  TagValues,
  Value,
} from "../lib/types.ts"
import { KINDS } from "../lib/kinds.ts"
import type { Datasheet, EclClass, Inputs } from "./inputs.ts"

type RegisterObject = Inputs["objects"][number]
type PidItem = Inputs["pidItems"][number]

const GROUP_OF: Record<string, Group> = {
  confirmed_discrepancy: "confirmed",
  association_conflicting: "confirmed",
  association_duplicate: "confirmed",
  duplicate: "confirmed",
  relationship_defect: "confirmed",
  attribute_gap_absent_value: "gap",
  attribute_gap_no_evidence: "gap",
  tag_gap: "gap",
  association_missing: "gap",
  uncertain: "uncertain",
  extraction_uncertainty: "uncertain",
  association_uncertain: "uncertain",
  not_assessable: "not_assessable",
  not_applicable_confirmed: "cleared",
  no_discrepancy_after_unit_conversion: "cleared",
}

export const GROUPS: readonly Group[] = ["confirmed", "gap", "uncertain", "not_assessable", "cleared"]

/** Unit conversions the comparison applies before calling two values different. */
const TO_UNIT: Record<string, Record<string, (x: number) => number>> = {
  barg: { psig: (x) => x * 0.0689476 },
  bar: { psi: (x) => x * 0.0689476 },
  degC: { degF: (x) => ((x - 32) * 5) / 9 },
}

/** Numbers agree to 0.5 % (a unit conversion rounds); text agrees ignoring case and spacing. */
function same(a: Value, b: Value): boolean {
  if (typeof a === "number" && typeof b === "number") return Math.abs(a - b) <= 0.005 * Math.max(Math.abs(a), Math.abs(b), 1e-9)
  if (typeof a === "string" && typeof b === "string") return a.trim().toLowerCase().replace(/\s+/g, " ") === b.trim().toLowerCase().replace(/\s+/g, " ")
  return a === b
}

const DOC_TYPE: Record<string, string> = { GADrawing: "GA drawing", PID: "P&ID", VendorManual: "vendor manual", Datasheet: "datasheet", Isometric: "isometric" }
const docType = (type: string) => DOC_TYPE[type] ?? type
const fmt = (v: Value, unit: string | null = null) => (v === null ? "blank" : `${v}${unit ? ` ${unit}` : ""}`)

const PROVIDED = (source: string): Provenance => ({ kind: "provided", source, method: null, confidence: 1 })
const VENDOR_FEED = "Structured vendor data feed"

/** How a datasheet value was read: a vendor feed gives it; OCR infers it, with the confidence of that value. */
export function extractionOf(ds: Datasheet, key: string | null): Provenance {
  const source = `Datasheet ${ds.document} rev ${ds.revision}`
  if (ds.extraction.method === VENDOR_FEED) return { kind: "provided", source, method: VENDOR_FEED, confidence: 1 }
  const uncertain = key ? ds.extraction.uncertain_values[key] : undefined
  return { kind: "inferred", source, method: ds.extraction.method, confidence: uncertain?.confidence ?? ds.extraction.confidence }
}

function linkProvenance(link: { provenance: "provided" | "inferred"; source: string; method: string | null; confidence: number }): Provenance {
  return { kind: link.provenance, source: link.source, method: link.method, confidence: link.confidence }
}

export function runValidation(inputs: Inputs): { run: Run; tags: Record<string, TagValues> } {
  const objectsByTag = groupBy(inputs.objects, (o) => o.tag)
  const datasheetByTag = new Map(inputs.datasheets.map((d) => [d.tag, d]))
  const pidByTag = new Map(inputs.pidItems.map((p) => [p.tag, p]))
  const drawings = new Map(inputs.pidDrawings.map((d) => [d.number, d]))
  const documents = new Map(inputs.documents.map((d) => [d.number, d]))
  const classes = new Map<string, EclClass>(inputs.ecl.map((c) => [c.equipment_class, c]))
  const linksByTag = groupBy(inputs.links, (l) => l.tag)
  const known = new Set<string>([...objectsByTag.keys(), ...inputs.backboneTags.map((t) => t.tag), ...pidByTag.keys()])
  const vendorTagOwners = new Map<string, Set<string>>()
  for (const o of inputs.objects) vendorTagOwners.set(o.vendorTag, (vendorTagOwners.get(o.vendorTag) ?? new Set()).add(o.tag))

  const findings: Finding[] = []
  const registerExport = inputs.rules.run.source_versions["Asset register"] ?? null

  // ---- context every finding about a tag carries ----------------------------------------------
  const contextOf = (tag: string, o: RegisterObject | null) => {
    const pid = pidByTag.get(tag)
    const subsystemLink = linksByTag.get(tag)?.find((l) => l.relation === "subsystem")
    return {
      tag,
      objectId: o?.objectId ?? null,
      description: o?.description ?? pid?.description ?? null,
      equipmentClass: o?.equipmentClassName ?? pid?.kind ?? null,
      system: o?.system ?? (subsystemLink?.relation === "subsystem" ? subsystemLink.system : null),
      subsystem: o?.subsystem ?? subsystemLink?.target ?? null,
      discipline: o?.discipline ?? null,
      po: inputs.po.get(tag) ?? null,
    }
  }
  const registerValue = (o: RegisterObject | null, value: Value): SourceValue => ({
    system: "register",
    record: o?.objectId ?? null,
    revision: registerExport,
    value,
    unit: null,
    provenance: PROVIDED("iPIMS Asset Register"),
    differs: false,
  })
  const datasheetValue = (ds: Datasheet, key: string | null, value: Value): SourceValue => ({
    system: "datasheet",
    record: ds.document,
    revision: ds.revision,
    value,
    unit: key ? (ds.units[key] ?? null) : null,
    provenance: extractionOf(ds, key),
    differs: false,
  })
  const pidValue = (item: PidItem, value: Value): SourceValue => ({
    system: "pid",
    record: item.drawing,
    revision: drawings.get(item.drawing)?.revision ?? null,
    value,
    unit: null,
    provenance: PROVIDED("SmartPlant P&ID database"),
    differs: false,
  })
  const add = (
    kind: Kind,
    subjectKey: string,
    ctx: ReturnType<typeof contextOf>,
    parts: { rule?: RuleId; attribute?: FindingAttribute | null; sources?: SourceValue[]; subject?: Finding["subject"]; differing?: SourceSystem[]; summary: string }
  ) => {
    const { classification } = KINDS[kind]
    const rule = parts.rule ?? KINDS[kind].rule
    const group = GROUP_OF[classification]!
    const sources = (parts.sources ?? []).map((s) => ({ ...s, differs: parts.differing?.includes(s.system) ?? false }))
    findings.push({
      id: `${rule}/${ctx.tag}/${subjectKey}`,
      rule,
      kind,
      classification,
      group,
      ...ctx,
      attribute: parts.attribute ?? null,
      sources,
      subject: parts.subject ?? null,
      summary: parts.summary[0]!.toUpperCase() + parts.summary.slice(1),
      proposable: Boolean(parts.attribute) && group !== "cleared" && group !== "not_assessable" && sources.some((s) => s.value !== null && s.value !== "N/A"),
    })
  }

  // ---- R-01 to R-04 and R-10: every required attribute of every register record -------------
  let requiredValues = 0
  for (const o of inputs.objects) {
    const ctx = contextOf(o.tag, o)
    const ds = datasheetByTag.get(o.tag) ?? null
    const item = pidByTag.get(o.tag) ?? null
    const cls = classes.get(o.equipmentClass)
    const dsNumber = ds?.document ?? o.documents.find((d) => d.type === "Datasheet")?.number
    const dsDoc = dsNumber ? documents.get(dsNumber) : undefined

    // R-06 reports a tag with several records; which one to compare is not established.
    if (objectsByTag.get(o.tag)!.length > 1) continue
    // R-10: the datasheet the comparison needs is withdrawn in the DMS, so nothing is compared.
    if (dsDoc?.holdReason) {
      add("not_assessable", dsDoc.number, ctx, {
        subject: { label: "Datasheet", value: dsDoc.number, revision: dsDoc.revision, provenance: null },
        summary: `Datasheet ${dsDoc.number} is on hold in the DMS (${dsDoc.holdReason.toLowerCase()}): the register values of ${o.tag} cannot be compared`,
      })
      continue
    }

    for (const a of o.attributes) {
      if (!a.required) continue
      requiredValues++
      const def = cls?.required_attributes.find((r) => r.key === a.key)
      const authority = def?.authoritative_source && def.basis ? { source: def.authoritative_source as SourceSystem, basis: def.basis } : null
      const attribute: FindingAttribute = { key: a.key, property: a.property, label: a.label, unit: a.unit, required: true, critical: a.critical, authority }
      const r = a.value
      const dRaw: Value = ds?.values[a.key] ?? null
      const p: Value = item?.data.find((x) => x.key === a.key)?.value ?? null
      const sources = (d: Value = dRaw) => [registerValue(o, r), ...(ds ? [datasheetValue(ds, a.key, d)] : []), ...(item ? [pidValue(item, p)] : [])]
      const label = a.label === a.property ? a.label : `${a.label} (${a.property})`

      if (r === "N/A") {
        if (a.notApplicable?.confirmed) {
          add("not_applicable_confirmed", a.key, ctx, { attribute, sources: sources(), summary: `${label} is not applicable: ${a.notApplicable.basis ?? "confirmed"}${a.notApplicable.confirmedBy ? `, confirmed by ${a.notApplicable.confirmedBy}` : ""}` })
        } else {
          add("not_applicable_unconfirmed", a.key, ctx, { attribute, sources: sources(), differing: ["register"], summary: `${label} is marked not applicable in the register with no confirmation recorded; ${dRaw === null ? "the datasheet is silent" : `the datasheet gives ${fmt(dRaw, a.unit)}`}` })
        }
        continue
      }
      if (r === null) {
        if (dRaw !== null && p !== null && !same(dRaw, p)) {
          add("blank_and_conflict", a.key, ctx, { attribute, sources: sources(), differing: ["register", "datasheet", "pid"], summary: `${label} is required by the class and blank in the register; the datasheet says ${fmt(dRaw, a.unit)}, the P&ID ${fmt(p, a.unit)}` })
        } else if (dRaw !== null || p !== null) {
          add("blank_register_attribute", a.key, ctx, { attribute, sources: sources(), differing: ["register"], summary: `${label} is blank in the register; ${dRaw !== null ? `the datasheet gives ${fmt(dRaw, a.unit)}` : `the P&ID gives ${fmt(p, a.unit)}`}` })
        } else {
          add("blank_no_evidence", a.key, ctx, { attribute, sources: sources(), differing: ["register"], summary: `${label} is blank in the register and neither the datasheet nor the P&ID carries it` })
        }
        continue
      }
      if (dRaw !== null && ds) {
        const unit = ds.units[a.key]
        const convert = unit && a.unit && unit !== a.unit ? TO_UNIT[a.unit]?.[unit] : undefined
        const d = convert && typeof dRaw === "number" ? convert(dRaw) : dRaw
        if (convert && same(d, r)) {
          add("unit_mismatch", a.key, ctx, { attribute, sources: sources(), summary: `${label}: register ${fmt(r, a.unit)}, datasheet ${fmt(dRaw, unit)}; equal after conversion (${fmt(Math.round(Number(d) * 10) / 10, a.unit)})` })
          continue
        }
        const uncertain = ds.extraction.uncertain_values[a.key]
        if (uncertain && !same(d, r)) {
          add("extraction_uncertain", a.key, ctx, { attribute, sources: sources(), differing: ["datasheet"], summary: `${label}: register ${fmt(r, a.unit)}; the datasheet value was read by OCR as ${fmt(uncertain.read, a.unit)} with confidence ${uncertain.confidence}` })
          continue
        }
        if (!same(d, r)) {
          const pidAgrees = p === null ? null : same(p, r) ? "register" : same(p, d) ? "datasheet" : "neither"
          if (pidAgrees === "neither") {
            add("three_way_conflict", a.key, ctx, { attribute, sources: sources(), differing: ["register", "datasheet", "pid"], summary: `${label}: register ${fmt(r, a.unit)}, datasheet ${fmt(dRaw, a.unit)}, P&ID ${fmt(p, a.unit)}` })
          } else {
            const differing: SourceSystem[] = pidAgrees === "register" ? ["datasheet"] : pidAgrees === "datasheet" ? ["register"] : ["register", "datasheet"]
            add("value_conflict", a.key, ctx, { attribute, sources: sources(), differing, summary: `${label}: register ${fmt(r, a.unit)}, datasheet ${fmt(dRaw, a.unit)}${p !== null ? `, P&ID ${fmt(p, a.unit)}` : ""}` })
          }
          continue
        }
      }
      // R-03: the register agrees with the datasheet (or there is none) but not with the P&ID.
      if (p !== null && !same(p, r)) {
        add("value_conflict", a.key, ctx, { rule: "R-03", attribute, sources: sources(), differing: ["pid"], summary: `${label}: register ${fmt(r, a.unit)}, P&ID ${fmt(p, a.unit)}` })
      }
    }
  }

  // ---- R-05: every tag on a P&ID, a document or in the model has a register record ------------
  for (const t of inputs.backboneTags) {
    if (t.result !== "not_in_register" && t.result !== "pid_only") continue
    const item = pidByTag.get(t.tag)
    const where = [item ? `on ${item.drawing}` : null, t.inModel ? "in the model" : null].filter(Boolean).join(" and ")
    add(t.result === "pid_only" ? "pid_only_tag" : "tag_missing_in_register", "tag", contextOf(t.tag, null), {
      sources: [registerValue(null, null), ...(item ? [pidValue(item, item.pidTag)] : [])],
      differing: ["register"],
      subject: item ? { label: "P&ID", value: item.drawing, revision: drawings.get(item.drawing)?.revision ?? null, provenance: PROVIDED("SmartPlant P&ID tag list") } : null,
      summary: `${t.tag} is ${where} but has no asset register record${t.result === "pid_only" ? " and no model object" : ""}`,
    })
  }
  for (const u of inputs.unmatched) {
    const doc = documents.get(u.document)
    add("unmatched_tag_on_document", `${u.document}/${u.text}`, contextOf(u.nearestTag, objectsByTag.get(u.nearestTag)?.[0] ?? null), {
      subject: { label: "Read on", value: u.document, revision: doc?.revision ?? null, provenance: { kind: "inferred", source: u.document, method: u.method, confidence: u.similarity } },
      summary: `'${u.text}' read on ${u.document} matches no tag; the nearest is ${u.nearestTag} (similarity ${u.similarity})`,
    })
  }

  // ---- R-06: one register record per tag -------------------------------------------------------
  for (const [tag, list] of objectsByTag) {
    if (list.length < 2) continue
    add("duplicate_tag", "records", contextOf(tag, list[0]!), {
      subject: { label: "Records", value: list.map((o) => o.objectId).join(", "), revision: null, provenance: PROVIDED("iPIMS Asset Register") },
      summary: `The asset register holds ${list.length} records for ${tag}: ${list.map((o) => `${o.objectId} (${o.description})`).join(", ")}`,
    })
  }

  // ---- R-07: the register's vendor tag is the datasheet's, and belongs to one tag ---------------
  for (const [tag, list] of objectsByTag) {
    const o = list[0]!
    const ds = datasheetByTag.get(tag)
    if (!ds || same(o.vendorTag, ds.vendor_tag)) continue
    const others = [...(vendorTagOwners.get(o.vendorTag) ?? [])].filter((t) => t !== tag)
    const sources = [registerValue(o, o.vendorTag), datasheetValue(ds, null, ds.vendor_tag)]
    if (others.length) {
      add("alias_collision", "vendor_tag", contextOf(tag, o), { sources, differing: ["register"], summary: `Vendor tag ${o.vendorTag} is recorded for both ${tag} and ${others.join(", ")}; the datasheet of ${tag} says ${ds.vendor_tag}` })
    } else {
      add("alias_mismatch", "vendor_tag", contextOf(tag, o), { sources, differing: ["register", "datasheet"], summary: `Vendor tag in the register (${o.vendorTag}) differs from the datasheet (${ds.vendor_tag})` })
    }
  }

  // ---- R-08: document links resolve, agree, and cite the current revision ----------------------
  for (const [tag, links] of linksByTag) {
    const o = objectsByTag.get(tag)?.[0] ?? null
    const byType = groupBy(
      links.flatMap((l) => (l.relation === "document" ? [l] : [])),
      (l) => l.documentType
    )
    for (const [type, list] of byType) {
      const of = (status: string) => list.filter((l) => l.status === status)
      const subjectOf = (l: (typeof list)[number]) => ({ label: type, value: l.target, revision: documents.get(l.target)?.revision ?? null, provenance: linkProvenance(l) })
      for (const l of of("missing_in_register")) add("missing_document_link", `${type}/${l.target}`, contextOf(tag, o), { subject: subjectOf(l), summary: `No ${docType(type)} linked to ${tag} in the register; the DMS indexes ${l.target} for it` })
      for (const l of of("unresolved")) {
        const candidate = of("candidate")[0]
        add("unresolved_document", `${type}/${l.target}`, contextOf(tag, o), { subject: subjectOf(l), summary: `${docType(type)} number ${l.target} on ${tag} does not exist in the DMS${candidate ? `; the closest document is ${candidate.target}` : ""}` })
      }
      const conflicting = of("conflicting")
      if (conflicting.length) {
        const registerSide = conflicting.find((l) => l.source.includes("register")) ?? conflicting[0]!
        const dmsSide = conflicting.find((l) => l !== registerSide)
        add("conflicting_document_link", type, contextOf(tag, o), {
          subject: subjectOf(registerSide),
          summary: `The register links ${tag} to ${docType(type)} ${registerSide.target}${dmsSide ? `; the DMS indexes ${dmsSide.target} for it` : ""}`,
        })
      }
      const duplicate = of("duplicate")
      if (duplicate.length) add("duplicate_document_link", type, contextOf(tag, o), { subject: subjectOf(duplicate[duplicate.length - 1]!), summary: `The DMS holds ${duplicate.length} ${docType(type)} documents for ${tag}: ${duplicate.map((l) => l.target).join(" and ")}` })
      for (const l of of("uncertain")) add("uncertain_document_link", `${type}/${l.target}`, contextOf(tag, o), { subject: subjectOf(l), summary: `The ${docType(type)} link of ${tag} to ${l.target} is inferred (${l.method}) with confidence ${l.confidence}; it is not shown until confirmed` })
    }
  }
  for (const ds of inputs.datasheets) {
    const doc = documents.get(ds.document)
    if (!doc || doc.holdReason || doc.revision === ds.revision) continue
    const o = objectsByTag.get(ds.tag)?.[0] ?? null
    add("stale_revision", ds.document, contextOf(ds.tag, o), {
      subject: { label: "Datasheet", value: ds.document, revision: doc.revision, provenance: extractionOf(ds, null) },
      summary: `The datasheet values of ${ds.tag} were taken from ${ds.document} rev ${ds.revision}; the DMS current revision is ${doc.revision}`,
    })
  }

  // ---- R-09: relationships point at tags that exist, and the sub-system agrees with the P&ID ----
  for (const [tag, list] of objectsByTag) {
    const o = list[0]!
    for (const rel of o.related) {
      if (known.has(rel.tag) || rel.relation === "Child") continue
      const kind: Kind = rel.relation === "Parent" ? "parent_missing" : "dangling_reference"
      add(kind, `${rel.relation}/${rel.tag}`, contextOf(tag, o), {
        sources: [registerValue(o, rel.tag)],
        differing: ["register"],
        summary: rel.relation === "Parent" ? `The register gives ${rel.tag} as parent of ${tag}; no such tag exists` : `${tag} ${rel.relation.toLowerCase()} ${rel.tag} in the register; no such tag exists`,
      })
    }
    const item = pidByTag.get(tag)
    const drawing = item ? drawings.get(item.drawing) : undefined
    if (drawing && drawing.subsystem && o.subsystem !== drawing.subsystem && drawing.subsystem.slice(0, 2) === o.subsystem.slice(0, 2)) {
      add("system_mismatch", "subsystem", contextOf(tag, o), {
        sources: [registerValue(o, o.subsystem), pidValue(item!, drawing.subsystem)],
        differing: ["register"],
        summary: `The register assigns ${tag} to ${o.subsystem}; the P&ID ${drawing.number} puts it in ${drawing.subsystem}`,
      })
    }
  }
  for (const item of inputs.pidItems) {
    for (const end of ["from", "to"] as const) {
      const at = item[end]
      if (!at || known.has(at)) continue
      add("line_endpoint_missing", end, contextOf(item.tag, objectsByTag.get(item.tag)?.[0] ?? null), {
        sources: [pidValue(item, at)],
        differing: ["pid"],
        summary: `The P&ID line list runs ${item.tag} ${end} ${at}; no such tag exists`,
      })
    }
  }

  findings.sort((a, b) => GROUPS.indexOf(a.group) - GROUPS.indexOf(b.group) || a.rule.localeCompare(b.rule) || a.tag.localeCompare(b.tag) || a.id.localeCompare(b.id))

  const { rules: ruleSet } = inputs
  const run: Run = {
    notice: "Synthetic demo data, not project data",
    run: {
      started: ruleSet.run.started,
      refresh: ruleSet.run.refresh,
      eclVersion: ruleSet.ecl_version,
      sourceVersions: ruleSet.run.source_versions,
      model: inputs.model,
      rules: ruleSet.rules.map((r) => ({ id: r.id, name: r.name, description: r.description, sources: r.sources, findings: findings.filter((f) => f.rule === r.id).length, unchecked: r.finds.filter((k) => !(k in KINDS)) })),
      coverage: { records: inputs.objects.length, tags: objectsByTag.size, requiredValues, datasheets: inputs.datasheets.length, pidItems: inputs.pidItems.length },
    },
    findings,
    dashboards: dashboards(inputs, findings),
  }
  return { run, tags: tagValues(inputs, objectsByTag, datasheetByTag, pidByTag, drawings, linksByTag, documents) }
}

/** Completeness of the class library's required attributes per register record, grouped four ways (RFP 3.4: PO, discipline, equipment type, system). */
function dashboards(inputs: Inputs, findings: Finding[]): Dashboards {
  const keyOf: Record<Dimension, (o: RegisterObject) => string> = {
    class: (o) => o.equipmentClassName,
    system: (o) => o.system,
    discipline: (o) => o.discipline,
    po: (o) => inputs.po.get(o.tag) ?? "No purchase order",
  }
  const completeness = Object.fromEntries(
    (Object.keys(keyOf) as Dimension[]).map((dim) => {
      const rows = new Map<string, CompletenessRow>()
      for (const o of inputs.objects) {
        const key = keyOf[dim](o)
        const row = rows.get(key) ?? { key, records: 0, required: 0, filled: 0, notApplicable: 0, blank: 0 }
        row.records++
        for (const a of o.attributes) {
          if (!a.required) continue
          row.required++
          if (a.value === "N/A" && a.notApplicable?.confirmed) row.notApplicable++
          else if (a.value === null || a.value === "N/A") row.blank++
          else row.filled++
        }
        rows.set(key, row)
      }
      return [dim, [...rows.values()].sort((a, b) => a.key.localeCompare(b.key))]
    })
  ) as Record<Dimension, CompletenessRow[]>
  const byRule = inputs.rules.rules.map((r) => {
    const counts = Object.fromEntries(GROUPS.map((g) => [g, findings.filter((f) => f.rule === r.id && f.group === g).length])) as Record<Group, number>
    return { rule: r.id, name: r.name, ...counts }
  })
  return { completeness, byRule }
}

function tagValues(
  inputs: Inputs,
  objectsByTag: Map<string, RegisterObject[]>,
  datasheetByTag: Map<string, Datasheet>,
  pidByTag: Map<string, PidItem>,
  drawings: Map<string, Inputs["pidDrawings"][number]>,
  linksByTag: Map<string, Inputs["links"]>,
  documents: Map<string, Inputs["documents"][number]>
): Record<string, TagValues> {
  const out: Record<string, TagValues> = {}
  for (const [tag, list] of objectsByTag) {
    const o = list[0]!
    const ds = datasheetByTag.get(tag) ?? null
    const item = pidByTag.get(tag) ?? null
    const links = (linksByTag.get(tag) ?? []).flatMap((l) => (l.relation === "document" ? [l] : []))
    const dsLink = ds ? links.find((l) => l.target === ds.document) : undefined
    out[tag] = {
      tag,
      description: o.description,
      equipmentClass: o.equipmentClassName,
      datasheet: ds ? { document: ds.document, revision: ds.revision, vendorTag: ds.vendor_tag, extraction: extractionOf(ds, null), link: dsLink ? linkProvenance(dsLink) : null } : null,
      pid: item ? { drawing: item.drawing, revision: drawings.get(item.drawing)?.revision ?? null } : null,
      rows: o.attributes
        .filter((a) => a.required)
        .map((a) => {
          const uncertain = ds?.extraction.uncertain_values[a.key]
          const unit = ds?.units[a.key]
          return {
            key: a.key,
            label: a.label,
            unit: a.unit,
            critical: a.critical,
            register: a.value,
            datasheet: ds?.values[a.key] ?? null,
            pid: item?.data.find((x) => x.key === a.key)?.value ?? null,
            ...(unit ? { datasheetUnit: unit } : {}),
            ...(uncertain ? { uncertain: uncertain.confidence } : {}),
          }
        }),
      documents: links.map((l) => ({ type: l.documentType, number: l.target, status: documents.has(l.target) ? l.status : "unresolved", provenance: linkProvenance(l) })),
      aliases: (linksByTag.get(tag) ?? []).flatMap((l) => (l.relation === "alias" ? [{ alias: l.target, type: l.aliasType, status: l.status, provenance: linkProvenance(l) }] : [])),
    }
  }
  return out
}

function groupBy<T>(items: readonly T[], key: (t: T) => string): Map<string, T[]> {
  const map = new Map<string, T[]>()
  for (const item of items) {
    const k = key(item)
    const list = map.get(k)
    if (list) list.push(item)
    else map.set(k, [item])
  }
  return map
}
