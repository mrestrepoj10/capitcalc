// An on-demand run after a source change (RFP 3.4 step 7): the seed's inputs with what the sources'
// exports changed since, through the same rules; then what it resolved and raised against the run
// before it. Pure.
import { subjectOf as subjectOfId, type Finding, type ResolvedFinding, type Run, type SourceChanges, type SourceSnapshot, type TagValues } from "../lib/types.ts"
import { KINDS } from "../lib/kinds.ts"
import type { Inputs } from "./inputs.ts"

/** The inputs of a run that read `changes`, started at `started` (an ISO time). Inputs are not modified. */
export function withChanges(inputs: Inputs, changes: SourceChanges, started: string): Inputs {
  const register = new Map(changes.register.values.map((c) => [`${c.objectId}/${c.key}`, c.value]))
  const pid = new Map(changes.pid.values.map((c) => [`${c.tag}/${c.key}`, c.value]))
  return {
    ...inputs,
    objects: inputs.objects.map((o) => ({ ...o, attributes: o.attributes.map((a) => (register.has(`${o.objectId}/${a.key}`) ? { ...a, value: register.get(`${o.objectId}/${a.key}`)! } : a)) })),
    pidItems: inputs.pidItems.map((i) => ({ ...i, data: i.data.map((d) => (pid.has(`${i.tag}/${d.key}`) ? { ...d, value: pid.get(`${i.tag}/${d.key}`)! } : d)) })),
    rules: {
      ...inputs.rules,
      run: { ...inputs.rules.run, started, source_versions: { ...inputs.rules.run.source_versions, "Asset register": changes.register.version, "P&ID database": changes.pid.version } },
    },
  }
}

/** The records whose value `next` reads differently from `prev`, keyed as `withChanges` keys them. */
export function changedRecords(prev: SourceChanges | null, next: SourceChanges): { register: Set<string>; pid: Set<string> } {
  const diff = <T extends { key: string; value: unknown }>(before: T[], after: T[], id: (c: T) => string) => {
    const was = new Map(before.map((c) => [id(c), c.value]))
    return new Set(after.filter((c) => !was.has(id(c)) || was.get(id(c)) !== c.value).map(id))
  }
  return {
    register: diff(prev?.register.values ?? [], next.register.values, (c) => `${c.objectId}/${c.key}`),
    pid: diff(prev?.pid.values ?? [], next.pid.values, (c) => `${c.tag}/${c.key}`),
  }
}

/** A blank that becomes a conflict is the same subject: a finding is followed by its subject across runs. */
const subjectOf = (f: Finding) => subjectOfId(f.id)

/**
 * What `next` resolved and raised against `prev`. A finding is resolved when no finding of `next`
 * is about its subject, raised when none of `prev` was. `changed` names, per source, the records
 * whose values differ between the two runs' inputs, and the version that brought them.
 */
export function compareRuns(
  prev: Run,
  next: { run: Run; tags: Record<string, TagValues> },
  changed: { register: { version: string; records: Set<string> }; pid: { version: string; records: Set<string> } }
): { resolved: ResolvedFinding[]; raised: string[] } {
  const before = new Set(prev.findings.map(subjectOf))
  const after = new Set(next.run.findings.map(subjectOf))
  const resolved = prev.findings
    .filter((f) => !after.has(subjectOf(f)))
    .map((f): ResolvedFinding => {
      const t = next.tags[f.tag]
      const row = f.attribute ? t?.rows.find((r) => r.key === f.attribute!.key) : undefined
      const now: SourceSnapshot[] =
        row && t
          ? f.sources.map((s) => ({
              system: s.system,
              record: s.record,
              revision: s.system === "register" ? next.run.run.sourceVersions["Asset register"]! : s.system === "datasheet" ? (t.datasheet?.revision ?? s.revision) : (t.pid?.revision ?? s.revision),
              value: row[s.system],
            }))
          : []
      const key = f.attribute ? `${f.tag}/${f.attribute.key}` : null
      const by = (["register", "pid"] as const).flatMap((system) => {
        const record = system === "register" ? `${f.objectId}/${f.attribute?.key}` : key
        return record && changed[system].records.has(record) ? [{ system, version: changed[system].version }] : []
      })
      return {
        findingId: f.id,
        tag: f.tag,
        title: KINDS[f.kind].title,
        label: f.attribute?.label ?? null,
        unit: f.attribute?.unit ?? null,
        before: f.sources.map((s) => ({ system: s.system, record: s.record, revision: s.revision, value: s.value })),
        after: now,
        by,
      }
    })
  const raised = next.run.findings.filter((f) => !before.has(subjectOf(f))).map((f) => f.id)
  return { resolved, raised }
}
