// One Convex project for the repo. Tables are namespaced by the app that owns them:
// auth_* (sign-in codes and sessions, one row per app; the 3D viewer, twin, Falkor Surface, falkor, and the class library, ecl, have only these), register_* (iPIMS Asset
// Register), docs_* (iPIMS DMS), pid_* (SmartPlant P&ID), cms_* (iPIMS CMS, completions), findings_* (validation findings, a derived panel), tracking_* (material tracking, a derived panel), schedule_* (Primavera), backbone_* (the relationship index). Rows of the seeded
// tables come from packages/seed/data/<app>/<table>.jsonl.
import { defineSchema, defineTable } from "convex/server"
import { v } from "convex/values"

export const appName = v.union(v.literal("register"), v.literal("docs"), v.literal("twin"), v.literal("pid"), v.literal("falkor"), v.literal("ecl"), v.literal("cms"), v.literal("findings"), v.literal("tracking"), v.literal("schedule"))
export const value = v.union(v.number(), v.string(), v.null())
const nullable = <T extends Parameters<typeof v.union>[0]>(x: T) => v.union(x, v.null())

const cmsStage = v.union(
  v.literal("Not installed"),
  v.literal("Installed"),
  v.literal("MC in progress"),
  v.literal("MC complete"),
  v.literal("Pre-commissioning"),
  v.literal("Commissioning"),
  v.literal("Ready for start-up"),
  v.literal("Conflicting records"),
  v.literal("No completion records")
)
const cmsDates = v.object({ planned: nullable(v.string()), forecast: nullable(v.string()), actual: nullable(v.string()) })
export const checkResult = v.union(v.literal("Pass"), v.literal("N/A"))

/** The mitigation options of RFP 3.5 step 6. */
export const mitigation = v.union(
  v.literal("accelerate-vendor-action"),
  v.literal("prioritise-inspection"),
  v.literal("expedite-shipment"),
  v.literal("resequence-installation")
)

const day = v.string()
const scheduleConstraint = nullable(v.object({ type: v.string(), date: day }))
export const activityStatus = v.union(v.literal("Not Started"), v.literal("In Progress"), v.literal("Completed"))
/** The progress fields a native update may change, each logged with its value before. */
export const progressFields = {
  status: activityStatus,
  percentComplete: v.number(),
  actualStart: nullable(day),
  actualFinish: nullable(day),
  remainingDuration: v.number(),
  remainingStart: nullable(day),
  remainingFinish: nullable(day),
}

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

  /**
   * A data drop from the engineering company that owns the P&ID database. The seed stages drop 2,
   * its correction of a UC3 story's value; applying it (a presenter's demo event standing in for
   * the owner's delivery) writes each change into pid_items. Reset puts every `from` back.
   */
  pid_drops: defineTable({
    drop: v.number(),
    status: v.union(v.literal("staged"), v.literal("applied")),
    appliedAt: nullable(v.number()),
    originator: v.string(),
    changes: v.array(
      v.object({
        tag: v.string(),
        drawing: v.string(),
        key: v.string(),
        label: v.string(),
        unit: nullable(v.string()),
        from: value,
        to: value,
        basis: v.object({ document: v.string(), revision: v.string() }),
      })
    ),
  }).index("by_drop", ["drop"]),

  /**
   * A discrepancy reported to the owner of a source the panel cannot correct (RFP 3.4 step 6): the
   * P&ID database's engineering company, with the tag, the validated value and unit and the
   * datasheet revision behind it. Stored only; nothing is sent outside the demo.
   */
  findings_notifications: defineTable({
    findingId: v.string(),
    tag: v.string(),
    attribute: v.string(),
    label: v.string(),
    unit: nullable(v.string()),
    /** The validated value, from the approved review. */
    value,
    basis: v.object({ document: v.string(), revision: v.string() }),
    /** What the P&ID holds, as the run read it. */
    pid: v.object({ drawing: v.string(), revision: nullable(v.string()), value }),
    to: v.string(),
    request: v.string(),
    sentBy: v.string(),
    sentByName: v.string(),
    at: v.number(),
  })
    .index("by_finding", ["findingId"])
    .index("by_at", ["at"]),

  /**
   * An on-demand validation run after a source change (the seed's nightly run is run 1 and is not
   * stored). `sources` is what the run read from each source's export: with the seed's inputs it
   * reproduces the run. `resolved` and `raised` compare it with the run before it.
   */
  findings_runs: defineTable({
    number: v.number(),
    at: v.number(),
    by: v.string(),
    byName: v.string(),
    sources: v.object({
      register: v.object({ version: v.string(), values: v.array(v.object({ objectId: v.string(), key: v.string(), value })) }),
      pid: v.object({ version: v.string(), values: v.array(v.object({ tag: v.string(), key: v.string(), value })) }),
    }),
    findings: v.number(),
    resolved: v.array(
      v.object({
        findingId: v.string(),
        tag: v.string(),
        title: v.string(),
        label: nullable(v.string()),
        unit: nullable(v.string()),
        before: v.array(v.object({ system: v.string(), record: nullable(v.string()), revision: nullable(v.string()), value })),
        after: v.array(v.object({ system: v.string(), record: nullable(v.string()), revision: nullable(v.string()), value })),
        /** The source versions, new in this run, that changed the finding's record. */
        by: v.array(v.object({ system: v.string(), version: v.string() })),
      })
    ),
    raised: v.array(v.string()),
  }).index("by_number", ["number"]),

  /** A proposed validated value for a validation finding, and the decision on it (UC3, derived panel). */
  findings_reviews: defineTable({
    findingId: v.string(),
    /** The validation run the finding came from. */
    run: v.string(),
    tag: v.string(),
    attribute: v.string(),
    label: v.string(),
    unit: nullable(v.string()),
    value,
    source: v.union(v.literal("register"), v.literal("datasheet"), v.literal("pid")),
    record: nullable(v.string()),
    revision: nullable(v.string()),
    comment: nullable(v.string()),
    status: v.union(v.literal("proposed"), v.literal("approved"), v.literal("rejected")),
    /** Who proposed, by persona, so no one approves their own. */
    proposedBy: v.string(),
    proposedByName: v.string(),
    /** Last change: the proposal, then the decision. */
    at: v.number(),
    decidedBy: nullable(v.string()),
    decidedByName: nullable(v.string()),
    decidedAt: nullable(v.number()),
    decisionComment: nullable(v.string()),
  })
    .index("by_finding", ["findingId", "status"])
    .index("by_at", ["at"]),

  /** A material constraint escalated to its stakeholders, and the mitigation agreed for it (UC4, derived panel). */
  tracking_escalations: defineTable({
    materialId: v.string(),
    tag: v.string(),
    po: v.string(),
    subsystem: v.string(),
    /** The status and constraint as the tracking rules derived them when it was raised. */
    riskStatus: v.string(),
    constraint: v.string(),
    requiredOnSite: v.string(),
    forecastOnSite: nullable(v.string()),
    daysLate: nullable(v.number()),
    activity: v.string(),
    activityName: v.string(),
    stakeholders: v.array(v.string()),
    comment: nullable(v.string()),
    status: v.union(v.literal("open"), v.literal("agreed")),
    raisedBy: v.string(),
    raisedByName: v.string(),
    /** Last change: the escalation, then the agreed mitigation. */
    at: v.number(),
    mitigation: nullable(mitigation),
    decidedBy: nullable(v.string()),
    decidedByName: nullable(v.string()),
    decidedAt: nullable(v.number()),
    decisionComment: nullable(v.string()),
  })
    .index("by_material", ["materialId", "status"])
    .index("by_at", ["at"]),

  /** The current schedule, its baseline and the prepared what-if (Primavera). */
  schedule_projects: defineTable({
    version: v.union(v.literal("current"), v.literal("baseline"), v.literal("S1")),
    shortName: v.string(),
    name: v.string(),
    dataDate: day,
    finish: day,
    title: v.string(),
    basis: v.string(),
    readOnly: v.boolean(),
  }),

  schedule_wbs: defineTable({
    wbsId: v.string(),
    code: v.string(),
    shortName: v.string(),
    name: v.string(),
    parent: nullable(v.string()),
    seq: v.number(),
  }),

  /** The current schedule's activities: the live source, updated natively. */
  schedule_activities: defineTable({
    activityId: v.string(),
    name: v.string(),
    wbs: v.string(),
    type: v.union(v.literal("Task Dependent"), v.literal("Start Milestone"), v.literal("Finish Milestone")),
    calendar: v.string(),
    ...progressFields,
    originalDuration: v.number(),
    plannedStart: day,
    plannedFinish: day,
    lateStart: nullable(day),
    lateFinish: nullable(day),
    totalFloat: nullable(v.number()),
    freeFloat: nullable(v.number()),
    critical: v.boolean(),
    constraint: scheduleConstraint,
    codes: v.record(v.string(), v.object({ value: v.string(), description: v.string() })),
    vessel: nullable(v.string()),
    workArea: nullable(v.string()),
    workPack: nullable(v.string()),
    predecessors: v.array(v.object({ activityId: v.string(), type: v.union(v.literal("FS"), v.literal("SS"), v.literal("FF"), v.literal("SF")), lag: v.number() })),
    link: v.object({
      relation: v.string(),
      scope: v.union(v.literal("work_pack"), v.literal("subsystem"), v.literal("project")),
      subsystem: nullable(v.string()),
      workPack: nullable(v.string()),
      tags: v.array(v.string()),
      modelObjects: v.number(),
      provenance: v.union(v.literal("given"), v.literal("derived")),
      method: v.string(),
      confidence: v.number(),
      cardinality: v.union(v.literal("none"), v.literal("one-to-many"), v.literal("many-to-many")),
      status: v.union(v.literal("confirmed"), v.literal("inferred"), v.literal("uncertain")),
    }),
  }).index("by_activity", ["activityId"]),

  /** An activity's dates in a read-only project: the baseline or the what-if. */
  schedule_versions: defineTable({
    version: v.union(v.literal("baseline"), v.literal("S1")),
    activityId: v.string(),
    start: day,
    finish: day,
    totalFloat: nullable(v.number()),
    critical: v.boolean(),
    constraint: scheduleConstraint,
  }).index("by_version", ["version", "activityId"]),

  /** Every activity a tag is linked to, from the relationship index. */
  schedule_tags: defineTable({
    tag: v.string(),
    activities: v.array(v.string()),
  }).index("by_tag", ["tag"]),

  /** Each native progress update: who, when, and every field's value before and after. */
  schedule_log: defineTable({
    activityId: v.string(),
    at: v.number(),
    actor: v.string(),
    persona: v.string(),
    changes: v.array(v.object({ field: v.string(), from: v.union(v.string(), v.number(), v.null()), to: v.union(v.string(), v.number(), v.null()) })),
    before: v.object(progressFields),
  })
    .index("by_activity", ["activityId", "at"])
    .index("by_at", ["at"]),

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

  cms_statuses: defineTable({
    stage: cmsStage,
    colour: v.string(),
    order: v.number(),
    meaning: v.string(),
    sourceRule: v.string(),
    kind: v.union(v.literal("stage"), v.literal("record status")),
  }),

  cms_subsystems: defineTable({
    subsystem: v.string(),
    name: v.string(),
    system: v.string(),
    stage: cmsStage,
    colour: v.string(),
    mcStatus: nullable(v.union(v.literal("Not started"), v.literal("In progress"), v.literal("Complete"))),
    commissioningStatus: v.union(v.literal("Not started"), v.literal("Pre-commissioning"), v.literal("Commissioning"), v.literal("Ready for start-up")),
    mc: cmsDates,
    rfc: cmsDates,
    rfsu: cmsDates,
    rfcSlipDays: nullable(v.number()),
    tags: v.number(),
    tagsWithoutModel: v.array(v.string()),
    counts: v.object({
      itrATotal: v.number(),
      itrAComplete: v.number(),
      itrBTotal: v.number(),
      itrBComplete: v.number(),
      itrBlocked: v.number(),
      punchAOpen: v.number(),
      punchBOpen: v.number(),
    }),
    recordIssues: v.object({ conflicting: v.array(v.string()), incomplete: v.array(v.string()), noRecords: v.array(v.string()) }),
    vendorHold: nullable(v.object({ reason: v.string(), awaitingDocument: v.string() })),
  }).index("by_subsystem", ["subsystem"]),

  cms_checksheets: defineTable({
    itrId: v.string(),
    tag: v.string(),
    subsystem: v.string(),
    type: v.union(v.literal("A"), v.literal("B")),
    form: v.string(),
    title: v.string(),
    discipline: v.string(),
    status: v.union(v.literal("Complete"), v.literal("Blocked"), v.literal("Open")),
    planned: v.string(),
    completed: nullable(v.string()),
    result: nullable(checkResult),
    completedBy: nullable(v.string()),
    blockedReason: nullable(v.string()),
    awaitingDocument: nullable(v.string()),
  })
    .index("by_itr", ["itrId"])
    .index("by_tag", ["tag"])
    .index("by_subsystem", ["subsystem"]),

  cms_punch: defineTable({
    punchId: v.string(),
    tag: v.string(),
    subsystem: v.string(),
    category: v.union(v.literal("A"), v.literal("B")),
    description: v.string(),
    discipline: v.string(),
    status: v.union(v.literal("Open"), v.literal("Closed")),
    raised: v.string(),
    cleared: nullable(v.string()),
    blocks: v.string(),
    raisedBy: nullable(v.string()),
  })
    .index("by_punch", ["punchId"])
    .index("by_tag", ["tag"])
    .index("by_subsystem", ["subsystem"]),

  cms_certificates: defineTable({
    number: v.string(),
    type: v.union(v.literal("Mechanical completion certificate"), v.literal("Ready for commissioning certificate"), v.literal("Ready for start-up certificate")),
    subsystem: v.string(),
    status: v.union(v.literal("Issued"), v.literal("Pending")),
    date: nullable(v.string()),
    planned: nullable(v.string()),
    forecast: nullable(v.string()),
    signedBy: v.array(v.string()),
    exceptions: v.array(v.string()),
    document: nullable(v.string()),
  }).index("by_subsystem", ["subsystem"]),

  /** A check sheet completion waiting for, or decided by, the approver. */
  cms_changes: defineTable({
    itrId: v.string(),
    tag: v.string(),
    subsystem: v.string(),
    title: v.string(),
    type: v.union(v.literal("A"), v.literal("B")),
    result: checkResult,
    comment: nullable(v.string()),
    status: changeStatus,
    submittedBy: v.string(),
    /** Who submitted, by persona, so no one approves their own completion. */
    submittedPersona: v.string(),
    submittedAt: v.number(),
    decidedBy: nullable(v.string()),
    decidedAt: nullable(v.number()),
    decisionComment: nullable(v.string()),
  })
    .index("by_status", ["status"])
    .index("by_itr", ["itrId", "status"]),

  cms_log: defineTable({
    /** The check sheet or punch item the entry is about. */
    record: v.string(),
    tag: v.string(),
    at: v.number(),
    actor: v.string(),
    action: v.union(v.literal("Submitted for approval"), v.literal("Approved"), v.literal("Rejected"), v.literal("Punch raised")),
    detail: nullable(v.string()),
  })
    .index("by_record", ["record", "at"])
    .index("by_at", ["at"]),
})
