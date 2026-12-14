// Pure transforms from parsed model records to seed rows. No IO here.
import type {
  DataDictionary,
  DatasheetRecord,
  DocumentRecord,
  EclClass,
  Itr,
  PidTagRecord,
  RegisterRecord,
  TagDocumentLinks,
  TagIndex,
} from "./model.ts"
import { z } from "zod"

import { TEMPLATES } from "./pid-drawing.ts"
import type {
  BackboneLink,
  BackboneTag,
  BackboneUnmatched,
  DocsDocument,
  PidDrawing,
  PidDrop,
  PidItem,
  RegisterActivity,
  RegisterAttribute,
  RegisterObject,
} from "./seed.ts"

// ---- class library ---------------------------------------------------------

export interface AttributeDef {
  property: string
  label: string
  unit: string | null
}

/**
 * One definition per attribute key across all classes; a key defined two ways fails. Keys
 * no class requires (the model's field-layout attributes) come from the data dictionary's
 * engineering property set.
 */
export function attributeDefs(ecl: EclClass[], dictionary: DataDictionary): Map<string, AttributeDef> {
  const defs = new Map<string, AttributeDef>()
  for (const cls of ecl) {
    for (const attr of cls.required_attributes) {
      const def = { property: attr.property, label: labelOf(attr.property), unit: attr.unit ?? null }
      const seen = defs.get(attr.key)
      if (!seen) defs.set(attr.key, def)
      else if (seen.property !== def.property || (def.unit !== null && seen.unit !== null && seen.unit !== def.unit)) {
        throw new Error(`class library defines ${attr.key} two ways: ${seen.property} ${seen.unit} vs ${def.property} ${def.unit}`)
      } else if (seen.unit === null && def.unit !== null) defs.set(attr.key, def)
    }
  }
  const engineering = dictionary.property_sets.find((s) => s.name === "JIC_Engineering")
  if (!engineering) throw new Error("data dictionary has no JIC_Engineering property set")
  for (const p of engineering.properties) {
    const match = /class-library attribute '(\w+)'(?:, in ([^;]+))?;/.exec(p.meaning)
    if (!match) throw new Error(`data dictionary property ${p.name} does not name its class-library attribute`)
    const key = match[1]!
    if (!defs.has(key)) defs.set(key, { property: p.name, label: labelOf(p.name), unit: match[2] ?? null })
  }
  return defs
}

/** "DischargePressure_barg" -> "Discharge pressure", "InstrumentRange" -> "Instrument range". */
export function labelOf(property: string): string {
  const name = property.split("_")[0]!
  const words = name.replace(/([a-z])([A-Z])/g, "$1 $2").split(" ")
  return words.map((w, i) => (i === 0 ? w : w.toLowerCase())).join(" ")
}

function defOf(defs: Map<string, AttributeDef>, key: string, where: string): AttributeDef {
  const def = defs.get(key)
  if (!def) throw new Error(`${where}: attribute "${key}" is not in the class library`)
  return def
}

// ---- register --------------------------------------------------------------

export function buildRegister(input: {
  register: RegisterRecord[]
  documents: DocumentRecord[]
  ecl: EclClass[]
  dictionary: DataDictionary
  itrs: Itr[]
}): { objects: RegisterObject[]; activities: RegisterActivity[] } {
  const defs = attributeDefs(input.ecl, input.dictionary)
  const classes = new Map(input.ecl.map((c) => [c.equipment_class, c]))
  const dms = new Map(input.documents.map((d) => [d.number, d]))

  const children = new Map<string, string[]>()
  const servedBy = new Map<string, string[]>()
  const feeds = new Map<string, string[]>()
  const push = (map: Map<string, string[]>, key: string | null, tag: string) => {
    if (key) map.set(key, [...(map.get(key) ?? []), tag])
  }
  for (const r of input.register) {
    push(children, r.parent_tag, r.tag)
    push(servedBy, r.serves, r.tag)
    push(feeds, r.fed_from, r.tag)
  }

  const objects = input.register.map((r, index): RegisterObject => {
    const cls = classes.get(r.equipment_class)
    if (!cls) throw new Error(`${r.tag}: equipment class "${r.equipment_class}" is not in the class library`)
    const required = new Map(cls.required_attributes.map((a) => [a.key, a]))
    const keys = [...cls.required_attributes.map((a) => a.key), ...Object.keys(r.attributes).filter((k) => !required.has(k))]
    const attributes = keys.map((key): RegisterAttribute => {
      const def = defOf(defs, key, r.tag)
      const note = r.attribute_notes?.[key]
      return {
        key,
        property: def.property,
        label: def.label,
        unit: def.unit,
        required: required.has(key),
        critical: required.get(key)?.critical === true,
        value: r.attributes[key] ?? null,
        notApplicable: note
          ? { confirmed: note.confirmed, confirmedBy: note.confirmed_by, basis: note.basis, reference: note.reference }
          : null,
      }
    })

    const documents = Object.entries(r.documents).flatMap(([type, number]) => {
      if (!number) return []
      const doc = dms.get(number)
      return [{ type, number, title: doc?.title ?? null, revision: doc?.revision ?? null, status: doc?.status ?? null }]
    })

    const related: RegisterObject["related"] = [
      ...(r.parent_tag ? [{ relation: "Parent" as const, tag: r.parent_tag }] : []),
      ...(children.get(r.tag) ?? []).map((tag) => ({ relation: "Child" as const, tag })),
      ...(r.serves ? [{ relation: "Serves" as const, tag: r.serves }] : []),
      ...(servedBy.get(r.tag) ?? []).map((tag) => ({ relation: "Served by" as const, tag })),
      ...(r.fed_from ? [{ relation: "Fed from" as const, tag: r.fed_from }] : []),
      ...(feeds.get(r.tag) ?? []).map((tag) => ({ relation: "Feeds" as const, tag })),
    ]

    return {
      objectId: `OBJ-${100001 + index}`,
      tag: r.tag,
      description: r.description,
      objectType: "Tag/Object",
      area: r.area,
      system: r.system,
      subsystem: r.subsystem,
      discipline: r.discipline,
      equipmentClass: r.equipment_class,
      equipmentClassName: r.equipment_class_name,
      vendor: r.vendor,
      vendorTag: r.vendor_tag,
      pidTag: r.pid_tag,
      workPackage: r.work_package,
      modelStatus: r.model_status,
      ifcClass: r.ifc_class,
      globalId: r.global_id,
      aliases: r.aliases.map((a) => ({ alias: a.alias, type: a.type, source: a.source })),
      attributes,
      documents,
      related,
    }
  })

  const inRegister = new Set(input.register.map((r) => r.tag))
  const activities = input.itrs
    .filter((i) => inRegister.has(i.tag))
    .map(
      (i): RegisterActivity => ({
        activityId: i.id,
        tag: i.tag,
        kind: i.type === "A" ? "Check sheet A" : "Check sheet B",
        form: i.form,
        title: i.title,
        discipline: i.discipline,
        status: i.status,
        planned: i.planned,
        completed: i.completed,
        blockedReason: i.blocked_reason,
      })
    )

  return { objects, activities }
}

// ---- docs ------------------------------------------------------------------

const RELEASE_CODES: Record<string, string | null> = {
  "Issued for review": "IFR",
  "Issued for approval": "IFA",
  "Approved for construction": "AFC",
  "As built": "ASB",
  "On hold": null,
}

function releaseCode(status: string): string | null {
  if (!(status in RELEASE_CODES)) throw new Error(`no release code for revision status "${status}"`)
  return RELEASE_CODES[status]!
}

export function buildDocs(documents: DocumentRecord[]): DocsDocument[] {
  return documents.map((d) => {
    // A document on hold has its current file withdrawn: nothing is released.
    const code = releaseCode(d.status)
    return {
      number: d.number,
      title: d.title,
      documentType: d.type,
      discipline: d.discipline,
      subsystem: d.subsystem,
      area: d.area,
      originator: d.originator,
      revision: d.revision,
      revisionStatus: d.status,
      docStatus: code ? "Released" : "Planned",
      releaseCode: code,
      revisionDate: d.revision_date,
      revisions: d.revisions.map((r) => ({ ...r, releaseCode: releaseCode(r.status) })),
      tags: d.tags,
      holdReason: d.hold_reason ?? null,
    }
  })
}

// ---- datasheet values for rendering ----------------------------------------

export interface DatasheetRow {
  key: string
  label: string
  unit: string | null
  text: string
}

export function datasheetRows(sheet: DatasheetRecord, defs: Map<string, AttributeDef>): DatasheetRow[] {
  return Object.entries(sheet.values).map(([key, value]) => {
    const def = defOf(defs, key, sheet.document)
    return { key, label: def.label, unit: sheet.units[key] ?? def.unit, text: value === null ? "" : String(value) }
  })
}

// ---- pid -------------------------------------------------------------------

/**
 * The P&ID database: every tag list record as an item, and every drawing it names, with
 * a generated sheet where a template exists. Drawing metadata comes from the drawing's
 * own document record; a drawing missing from the DMS or on another revision fails.
 */
export function buildPid(input: {
  pidTags: PidTagRecord[]
  documents: DocumentRecord[]
  register: RegisterRecord[]
  defs: Map<string, AttributeDef>
}): { items: PidItem[]; drawings: Array<{ row: PidDrawing; svg: string | null }> } {
  const descriptions = new Map<string, string>()
  for (const r of input.register) if (!descriptions.has(r.tag)) descriptions.set(r.tag, r.description)
  const dms = new Map(input.documents.map((d) => [d.number, d]))

  const items = input.pidTags.map(
    (p): PidItem => ({
      tag: p.tag,
      pidTag: p.pid_tag,
      kind: p.kind,
      description: descriptions.get(p.tag) ?? null,
      drawing: p.drawing,
      layoutDrawing: p.layout_drawing ?? null,
      from: p.from ?? null,
      to: p.to ?? null,
      data: Object.entries(p.data).map(([key, value]) => {
        const def = defOf(input.defs, key, `${p.drawing} ${p.tag}`)
        return { key, label: def.label, unit: def.unit, value }
      }),
    })
  )

  const numbers = [...new Set(input.pidTags.map((p) => p.drawing))].sort()
  const drawings = numbers.map((number) => {
    const doc = dms.get(number)
    if (!doc) throw new Error(`P&ID ${number} is not in the document register`)
    const onDrawing = input.pidTags.filter((p) => p.drawing === number)
    for (const p of onDrawing) {
      if (p.drawing_revision && p.drawing_revision !== doc.revision) {
        throw new Error(`${p.tag} is on ${number} rev ${p.drawing_revision}; the DMS has rev ${doc.revision}`)
      }
    }
    const template = TEMPLATES[number]
    const sheet = template
      ? template({ doc, items: onDrawing, descriptions, attribute: (key) => defOf(input.defs, key, number) })
      : null
    const row: PidDrawing = {
      number,
      title: doc.title,
      revision: doc.revision,
      status: doc.status,
      discipline: doc.discipline,
      area: doc.area,
      subsystem: doc.subsystem,
      items: onDrawing.length,
      sheet: sheet ? { file: `${number}.svg`, width: sheet.width, height: sheet.height } : null,
      hotspots: sheet?.hotspots ?? [],
      connections: sheet?.connections ?? [],
    }
    return { row, svg: sheet?.svg ?? null }
  })
  return { items, drawings }
}

/** What a UC3 story names about its defect: the attribute in question and which source differs from the deliverable of record. */
const StoryDefect = z.looseObject({
  use_case: z.literal("UC3"),
  tag: z.string(),
  facts: z.looseObject({
    defect: z.looseObject({ differing_source: z.string(), authoritative_source: z.string() }),
    ecl_requirement: z.looseObject({ key: z.string() }),
  }),
})

/**
 * The staged drop 2 (see PidDrop): for every UC3 story whose P&ID value differs from the
 * datasheet the class library makes the deliverable of record, the datasheet's value of the
 * attribute on the item. Fails when the story's tag is not on a P&ID or has no datasheet value.
 */
export function buildPidDrops(input: { stories: unknown[]; pidTags: PidTagRecord[]; datasheets: DatasheetRecord[]; documents: DocumentRecord[]; defs: Map<string, AttributeDef> }): PidDrop[] {
  const pid = new Map(input.pidTags.map((p) => [p.tag, p]))
  const sheets = new Map(input.datasheets.map((d) => [d.tag, d]))
  const dms = new Map(input.documents.map((d) => [d.number, d]))
  const changes = input.stories.flatMap((raw) => {
    const story = StoryDefect.safeParse(raw)
    if (!story.success) return []
    const { tag, facts } = story.data
    if (facts.defect.differing_source !== "pid" || facts.defect.authoritative_source !== "datasheet") return []
    const key = facts.ecl_requirement.key
    const item = pid.get(tag)
    const sheet = sheets.get(tag)
    const to = sheet?.values[key]
    if (!item || !(key in item.data) || !sheet || to === undefined || to === null) throw new Error(`UC3 story ${tag}: no P&ID value or datasheet value of ${key} to correct`)
    const def = defOf(input.defs, key, `${item.drawing} ${tag}`)
    return [{ tag, drawing: item.drawing, key, label: def.label, unit: def.unit, from: item.data[key]!, to, basis: { document: sheet.document, revision: sheet.revision } }]
  })
  if (!changes.length) return []
  const originators = [...new Set(changes.map((c) => dms.get(c.drawing)?.originator ?? null))]
  if (originators.length !== 1 || originators[0] === null) throw new Error(`the corrected P&IDs have no single originator: ${originators.join(", ")}`)
  return [{ drop: 2, status: "staged", appliedAt: null, originator: originators[0], changes }]
}

// ---- backbone --------------------------------------------------------------

const provenance = (p: "given" | "derived") => (p === "given" ? "provided" : "inferred")

export function buildBackbone(input: {
  register: RegisterRecord[]
  pidTags: PidTagRecord[]
  links: TagDocumentLinks
  index: TagIndex
  /** Zone locator by plant tag, where a generated sheet placed the tag's hotspot. */
  grids: Map<string, string>
}): { tags: BackboneTag[]; links: BackboneLink[]; unmatched: BackboneUnmatched[] } {
  const tags = input.index.tags.map(
    (t): BackboneTag => ({
      tag: t.tag,
      result: t.result,
      registerRecords: t.register_records,
      inModel: t.in_model,
      onPid: t.on_pid,
    })
  )

  const documentLinks = input.links.links.map(
    (l): BackboneLink => ({
      relation: "document",
      tag: l.tag,
      target: l.document,
      documentType: l.type,
      provenance: provenance(l.provenance),
      source: l.provenance === "given" ? l.asserted_by.join(", ") : (l.method ?? "extraction"),
      method: l.method,
      confidence: l.confidence,
      status: l.status,
    })
  )

  // Methods live on the register's alias records; the index says which aliases are ambiguous.
  const aliasMethod = new Map<string, string | null>()
  for (const r of input.register) for (const a of r.aliases) aliasMethod.set(`${r.tag}\u0000${a.alias}`, a.method)
  const aliasLinks = input.index.aliases.flatMap((a) =>
    a.tags.map(
      (tag): BackboneLink => ({
        relation: "alias",
        tag,
        target: a.alias,
        aliasType: a.type,
        provenance: provenance(a.provenance),
        source: a.source,
        method: aliasMethod.get(`${tag}\u0000${a.alias}`) ?? null,
        confidence: a.confidence,
        status: a.ambiguous
          ? "ambiguous"
          : a.provenance === "given"
            ? "confirmed"
            : a.confidence >= 0.8
              ? "inferred"
              : "uncertain",
      })
    )
  )

  const subsystemLinks = input.index.tags.flatMap((t): BackboneLink[] =>
    t.system && t.subsystem
      ? [
          {
            relation: "subsystem",
            tag: t.tag,
            target: t.subsystem,
            system: t.system,
            provenance: "provided",
            source: t.register_records > 0 ? "Asset register" : t.in_model ? "3D model" : "SmartPlant P&ID tag list",
            method: null,
            confidence: 1,
            status: "confirmed",
          },
        ]
      : []
  )

  const pidLinks = input.pidTags.map(
    (p): BackboneLink => ({
      relation: "pid",
      tag: p.tag,
      target: p.drawing,
      grid: input.grids.get(p.tag) ?? null,
      provenance: "provided",
      source: "SmartPlant P&ID tag list",
      method: null,
      confidence: 1,
      status: "confirmed",
    })
  )

  const modelLinks = input.index.tags.flatMap((t): BackboneLink[] =>
    t.in_model && t.global_id
      ? [
          {
            relation: "model",
            tag: t.tag,
            target: t.global_id,
            modelObjects: t.model_objects,
            provenance: "provided",
            source: "3D model",
            method: null,
            confidence: 1,
            status: "confirmed",
          },
        ]
      : []
  )

  const unmatched = input.index.unmatched.map(
    (u): BackboneUnmatched => ({
      text: u.text,
      document: u.document,
      method: u.method,
      nearestTag: u.nearest_tag,
      similarity: u.similarity,
    })
  )

  return { tags, links: [...documentLinks, ...aliasLinks, ...subsystemLinks, ...pidLinks, ...modelLinks], unmatched }
}
