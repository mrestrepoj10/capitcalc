// The tag index of one loaded model, built from the model itself: each node's JIC_Tag
// TagNumber, SubSystem and ParentTag properties and its externalId (base64 of the IFC
// GlobalId). Pure: the viewer module feeds it rows and the instance tree's parent links.
// dbIds stay inside lib/viewer; callers speak tags and GlobalIds.

export interface TagRow {
  dbId: number
  externalId: string | undefined
  tag: string
  subsystem: string | null
  parentTag: string | null
}

export interface TagObjects {
  /** Every node carrying the tag. Selection and framing use all of them. */
  dbIds: number[]
  /** GlobalIds of the outermost nodes of the tag (an assembly, not its members). */
  globalIds: string[]
}

export type SubsystemParent =
  | { kind: "tag"; tag: string }
  | { kind: "subsystem"; subsystem: string; dbIds: number[] }

export interface TagMap {
  readonly size: number
  get(tag: string): TagObjects | undefined
  /** The tag a picked node belongs to: its own, or the first tagged ancestor's. */
  tagAt(dbId: number): string | undefined
  /**
   * Where to show something of a sub-system that has no object of its own: the sub-system's
   * root tag (the tag most of its tagged objects name as ParentTag), else all its objects.
   */
  subsystemParent(subsystem: string): SubsystemParent | null
  tags(): string[]
}

export function buildTagMap(rows: TagRow[], parentOf: (dbId: number) => number): TagMap {
  const tagOf = new Map<number, string>()
  const byTag = new Map<string, number[]>()
  const bySubsystem = new Map<string, TagRow[]>()
  for (const row of rows) {
    tagOf.set(row.dbId, row.tag)
    const list = byTag.get(row.tag)
    if (list) list.push(row.dbId)
    else byTag.set(row.tag, [row.dbId])
    if (row.subsystem) {
      const members = bySubsystem.get(row.subsystem)
      if (members) members.push(row)
      else bySubsystem.set(row.subsystem, [row])
    }
  }
  const externalIds = new Map(rows.map((r) => [r.dbId, r.externalId]))

  const objects = new Map<string, TagObjects>()
  for (const [tag, dbIds] of byTag) {
    const set = new Set(dbIds)
    const outermost = dbIds.filter((dbId) => {
      for (let node = parentOf(dbId); node > 0 && node !== parentOf(node); node = parentOf(node)) if (set.has(node)) return false
      return true
    })
    objects.set(tag, { dbIds, globalIds: outermost.map((d) => decode(externalIds.get(d))).filter((g): g is string => g !== null) })
  }

  return {
    size: objects.size,
    get: (tag) => objects.get(tag),
    tagAt(dbId) {
      for (let node = dbId; node > 0; ) {
        const tag = tagOf.get(node)
        if (tag) return tag
        const parent = parentOf(node)
        if (parent === node) return undefined
        node = parent
      }
      return undefined
    },
    subsystemParent(subsystem) {
      const members = bySubsystem.get(subsystem)
      if (!members?.length) return null
      const children = new Map<string, number>()
      for (const m of members) if (m.parentTag && m.parentTag !== m.tag) children.set(m.parentTag, (children.get(m.parentTag) ?? 0) + 1)
      const root = [...children].filter(([tag]) => objects.has(tag)).sort((a, b) => b[1] - a[1])[0]
      if (root) return { kind: "tag", tag: root[0] }
      return { kind: "subsystem", subsystem, dbIds: members.map((m) => m.dbId) }
    },
    tags: () => [...objects.keys()],
  }
}

function decode(externalId: string | undefined): string | null {
  if (!externalId) return null
  try {
    return atob(externalId)
  } catch {
    return null
  }
}
