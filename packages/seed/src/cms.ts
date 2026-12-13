// The iPIMS CMS seed: the completions records as the CMS holds them. Pure; no IO.
import type { Completions } from "./model.ts"
import type { CmsCertificate, CmsChecksheet, CmsCounts, CmsPunch, CmsStatus, CmsSubsystem } from "./seed.ts"

export function buildCms(c: Completions) {
  const statuses = c.status_mapping.map(
    (s): CmsStatus => ({ stage: s.stage, colour: s.colour, order: s.order, meaning: s.meaning, sourceRule: s.source_rule, kind: s.kind })
  )

  const checksheets = c.itrs.map(
    (i): CmsChecksheet => ({
      itrId: i.id,
      tag: i.tag,
      subsystem: i.subsystem,
      type: i.type,
      form: i.form,
      title: i.title,
      discipline: i.discipline,
      status: i.status,
      planned: i.planned,
      completed: i.completed,
      result: null,
      completedBy: null,
      blockedReason: i.blocked_reason,
      awaitingDocument: i.awaiting_document,
    })
  )

  const punch = c.punch_items.map(
    (p): CmsPunch => ({
      punchId: p.id,
      tag: p.tag,
      subsystem: p.subsystem,
      category: p.category,
      description: p.description,
      discipline: p.discipline,
      status: p.status,
      raised: p.raised,
      cleared: p.cleared,
      blocks: p.blocks,
      raisedBy: null,
    })
  )

  const subsystems = c.subsystems.map((s): CmsSubsystem => {
    const counts: CmsCounts = {
      itrATotal: s.itr_a_total,
      itrAComplete: s.itr_a_complete,
      itrBTotal: s.itr_b_total,
      itrBComplete: s.itr_b_complete,
      itrBlocked: s.itr_blocked,
      punchAOpen: s.punch_a_open,
      punchBOpen: s.punch_b_open,
    }
    // The CMS keeps the counts in step with its records; they must start out agreeing.
    const derived = countsOf(
      checksheets.filter((i) => i.subsystem === s.subsystem),
      punch.filter((p) => p.subsystem === s.subsystem)
    )
    if (JSON.stringify(derived) !== JSON.stringify(counts)) {
      throw new Error(`${s.subsystem}: the completions summary disagrees with its own records: ${JSON.stringify({ summary: counts, records: derived })}`)
    }
    return {
      subsystem: s.subsystem,
      name: s.name,
      system: s.system,
      stage: s.stage,
      colour: s.colour,
      mcStatus: s.mc_status,
      commissioningStatus: s.commissioning_status,
      mc: s.mc,
      rfc: s.rfc,
      rfsu: s.rfsu,
      rfcSlipDays: s.rfc_slip_days,
      tags: s.tags,
      tagsWithoutModel: s.tags_without_model,
      counts,
      recordIssues: { conflicting: s.record_issues.conflicting, incomplete: s.record_issues.incomplete, noRecords: s.record_issues.no_records },
      vendorHold: s.vendor_hold ? { reason: s.vendor_hold.reason, awaitingDocument: s.vendor_hold.awaiting_document } : null,
    }
  })

  const certificates = c.certificates.map(
    (x): CmsCertificate => ({
      number: x.number,
      type: x.type,
      subsystem: x.subsystem,
      status: x.status,
      date: x.date,
      planned: x.planned,
      forecast: x.forecast,
      signedBy: x.signed_by,
      exceptions: x.exceptions,
      document: x.document,
    })
  )

  return { statuses, subsystems, checksheets, punch, certificates }
}

export function countsOf(checksheets: Pick<CmsChecksheet, "type" | "status">[], punch: Pick<CmsPunch, "category" | "status">[]): CmsCounts {
  const of = (type: "A" | "B") => checksheets.filter((i) => i.type === type)
  return {
    itrATotal: of("A").length,
    itrAComplete: of("A").filter((i) => i.status === "Complete").length,
    itrBTotal: of("B").length,
    itrBComplete: of("B").filter((i) => i.status === "Complete").length,
    itrBlocked: checksheets.filter((i) => i.status === "Blocked").length,
    punchAOpen: punch.filter((p) => p.category === "A" && p.status === "Open").length,
    punchBOpen: punch.filter((p) => p.category === "B" && p.status === "Open").length,
  }
}
