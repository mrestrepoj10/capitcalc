// One Convex project for the repo. Tables are namespaced by the app that owns them:
// auth_* (sign-in codes and sessions, one row per app; the 3D viewer, twin, Falkor Surface, falkor, and the class library, ecl, have only these), register_* (iPIMS Asset
// Register), docs_* (iPIMS DMS), pid_* (SmartPlant P&ID), backbone_* (the relationship index). Rows of the seeded
// tables come from packages/seed/data/<app>/<table>.jsonl.
import { defineSchema, defineTable } from "convex/server"
import { v } from "convex/values"

export const appName = v.union(v.literal("register"), v.literal("docs"), v.literal("twin"), v.literal("pid"), v.literal("falkor"), v.literal("ecl"))
export const value = v.union(v.number(), v.string(), v.null())
const nullable = <T extends Parameters<typeof v.union>[0]>(x: T) => v.union(x, v.null())

export const changeStatus = v.union(v.literal("pending"), v.literal("approved"), v.literal("rejected"))

export default defineSchema({
  auth_codes: defineTable({
    app: appName,
    persona: v.string(),
    codeHash: v.string(),
    expiresAt: v.number(),
    spentAt: nullable(v.number()),
  }).index("by_hash", ["codeHash"]),

  auth_sessions: defineTable({
    app: appName,
    persona: v.string(),
    tokenHash: v.string(),
    expiresAt: v.number(),
  }).index("by_hash", ["tokenHash"]),

  register_objects: defineTable({
    objectId: v.string(),
    tag: v.string(),
    description: v.string(),
    objectType: v.literal("Tag/Object"),
    area: v.string(),
    system: v.string(),
    subsystem: v.string(),
    discipline: v.string(),
    equipmentClass: v.string(),
    equipmentClassName: v.string(),
    vendor: v.string(),
    vendorTag: v.string(),
    pidTag: v.string(),
    workPackage: v.string(),
    modelStatus: v.union(v.literal("modelled"), v.literal("no_model_object")),
    ifcClass: nullable(v.string()),
    globalId: nullable(v.string()),
    aliases: v.array(v.object({ alias: v.string(), type: v.string(), source: v.string() })),
    attributes: v.array(
      v.object({
        key: v.string(),
        property: v.string(),
        label: v.string(),
        unit: nullable(v.string()),
        required: v.boolean(),
        critical: v.boolean(),
        value,
        notApplicable: nullable(
          v.object({
            confirmed: v.boolean(),
            confirmedBy: nullable(v.string()),
            basis: nullable(v.string()),
            reference: nullable(v.string()),
          })
        ),
      })
    ),
    documents: v.array(
      v.object({
        type: v.string(),
        number: v.string(),
        title: nullable(v.string()),
        revision: nullable(v.string()),
        status: nullable(v.string()),
      })
    ),
    related: v.array(v.object({ relation: v.string(), tag: v.string() })),
  })
    .index("by_objectId", ["objectId"])
    .index("by_tag", ["tag"]),

  register_activities: defineTable({
    activityId: v.string(),
    tag: v.string(),
    kind: v.string(),
    form: v.string(),
    title: v.string(),
    discipline: v.string(),
    status: v.string(),
    planned: v.string(),
    completed: nullable(v.string()),
    blockedReason: nullable(v.string()),
  }).index("by_tag", ["tag"]),

  register_changes: defineTable({
    objectId: v.string(),
    tag: v.string(),
    attribute: v.string(),
    label: v.string(),
    unit: nullable(v.string()),
    oldValue: value,
    newValue: value,
    status: changeStatus,
    submittedBy: v.string(),
    submittedAt: v.number(),
    decidedBy: nullable(v.string()),
    decidedAt: nullable(v.number()),
    comment: nullable(v.string()),
  })
    .index("by_status", ["status"])
    .index("by_object", ["objectId", "attribute", "status"]),

  register_log: defineTable({
    objectId: v.string(),
    tag: v.string(),
    at: v.number(),
    actor: v.string(),
    action: v.union(v.literal("Submitted for approval"), v.literal("Approved"), v.literal("Rejected")),
    attribute: v.string(),
    label: v.string(),
    unit: nullable(v.string()),
    oldValue: value,
    newValue: value,
    changeId: v.id("register_changes"),
    comment: nullable(v.string()),
  })
    .index("by_object", ["objectId", "at"])
    .index("by_at", ["at"]),

  docs_documents: defineTable({
    number: v.string(),
    title: v.string(),
    documentType: v.string(),
    discipline: v.string(),
    subsystem: v.string(),
    area: v.string(),
    originator: v.string(),
    revision: v.string(),
    revisionStatus: v.string(),
    docStatus: v.union(v.literal("Planned"), v.literal("Released")),
    releaseCode: nullable(v.string()),
    revisionDate: v.string(),
    revisions: v.array(
      v.object({ revision: v.string(), status: v.string(), date: v.string(), change: v.string(), releaseCode: nullable(v.string()) })
    ),
    tags: v.array(v.string()),
    holdReason: nullable(v.string()),
  }).index("by_number", ["number"]),

  docs_previews: defineTable({
    document: v.string(),
    revision: v.string(),
    pages: v.array(v.object({ page: v.number(), file: v.string(), width: v.number(), height: v.number() })),
    fields: v.array(
      v.object({
        page: v.number(),
        key: v.string(),
        label: v.string(),
        text: v.string(),
        box: v.object({ x: v.number(), y: v.number(), width: v.number(), height: v.number() }),
      })
    ),
  }).index("by_document", ["document"]),

  pid_items: defineTable({
    tag: v.string(),
    pidTag: v.string(),
    kind: v.string(),
    description: nullable(v.string()),
    drawing: v.string(),
    layoutDrawing: nullable(v.string()),
    from: nullable(v.string()),
    to: nullable(v.string()),
    data: v.array(v.object({ key: v.string(), label: v.string(), unit: nullable(v.string()), value })),
  })
    .index("by_tag", ["tag"])
    .index("by_drawing", ["drawing"]),

  pid_drawings: defineTable({
    number: v.string(),
    title: v.string(),
    revision: v.string(),
    status: v.string(),
    discipline: v.string(),
    area: v.string(),
    subsystem: v.string(),
    items: v.number(),
    sheet: nullable(v.object({ file: v.string(), width: v.number(), height: v.number() })),
    hotspots: v.array(
      v.object({
        tag: v.string(),
        pidTag: v.string(),
        box: v.object({ x: v.number(), y: v.number(), width: v.number(), height: v.number() }),
      })
    ),
    connections: v.array(v.array(v.string())),
  }).index("by_number", ["number"]),

  backbone_tags: defineTable({
    tag: v.string(),
    result: v.union(v.literal("matched"), v.literal("not_in_register"), v.literal("no_model_object"), v.literal("pid_only")),
    registerRecords: v.number(),
    inModel: v.boolean(),
    onPid: v.boolean(),
  }).index("by_tag", ["tag"]),

  backbone_links: defineTable({
    relation: v.union(v.literal("document"), v.literal("alias"), v.literal("subsystem"), v.literal("pid"), v.literal("model")),
    tag: v.string(),
    target: v.string(),
    provenance: v.union(v.literal("provided"), v.literal("inferred")),
    source: v.string(),
    method: nullable(v.string()),
    confidence: v.number(),
    status: v.string(),
    documentType: v.optional(v.string()),
    aliasType: v.optional(v.string()),
    system: v.optional(v.string()),
    sheet: v.optional(nullable(v.number())),
    grid: v.optional(nullable(v.string())),
    modelObjects: v.optional(v.number()),
  })
    .index("by_tag", ["tag", "relation"])
    .index("by_target", ["target", "relation"]),

  backbone_unmatched: defineTable({
    text: v.string(),
    document: v.string(),
    method: v.string(),
    nearestTag: v.string(),
    similarity: v.number(),
  }),
})
