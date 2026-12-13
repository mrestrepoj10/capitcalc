// What the tag command bar understood from the text typed so far, resolved against the
// backbone's tags and aliases (served by /api/backbone). Pure.

/** The wire shape of /api/backbone: tuples, as backbone:searchIndex returns them. */
export interface IndexPayload {
  tags: Array<[tag: string, subsystem: string | null, result: string]>
  aliases: Array<[alias: string, tag: string, type: string, provenance: string, confidence: number, source: string, method: string | null, status: string]>
}

export interface Alias {
  text: string
  tag: string
  kind: string
  provenance: "provided" | "inferred"
  confidence: number
  source: string
  method: string | null
}

export interface TagEntry {
  tag: string
  subsystem: string | null
  aliases: Alias[]
}

export interface TagIndex {
  tags: ReadonlyMap<string, TagEntry>
  aliases: ReadonlyMap<string, Alias[]>
}

const KIND: Record<string, string> = {
  vendor_tag: "Vendor tag",
  pid_tag: "P&ID tag",
  legacy_tag: "Legacy tag",
  completions_tag: "Completions tag",
  tag_without_suffix: "Tag without suffix",
}

export function buildIndex(payload: IndexPayload): TagIndex {
  const tags = new Map<string, TagEntry>(payload.tags.map(([tag, subsystem]) => [tag, { tag, subsystem, aliases: [] }]))
  const aliases = new Map<string, Alias[]>()
  for (const [text, tag, type, provenance, confidence, source, method] of payload.aliases) {
    const alias: Alias = {
      text: text.toUpperCase(),
      tag,
      kind: KIND[type] ?? type.replace(/_/g, " "),
      provenance: provenance === "provided" ? "provided" : "inferred",
      confidence,
      source,
      method,
    }
    tags.get(tag)?.aliases.push(alias)
    aliases.set(alias.text, [...(aliases.get(alias.text) ?? []), alias])
  }
  return { tags, aliases }
}

export interface Hit {
  entry: TagEntry
  /** Set when the text matched an alias rather than the tag itself. */
  alias?: Alias
}

export type Result =
  | { kind: "empty"; q: string; hits: [] }
  | { kind: "one"; q: string; hits: [Hit] }
  | { kind: "many"; q: string; hits: Hit[] }
  | { kind: "none"; q: string; hits: [] }

const LIMIT = 50

export function search(index: TagIndex, raw: string): Result {
  const q = raw.trim().toUpperCase()
  if (!q) return { kind: "empty", q, hits: [] }
  const exact = index.tags.get(q)
  if (exact) return { kind: "one", q, hits: [{ entry: exact }] }
  const named = (index.aliases.get(q) ?? []).flatMap((alias) => {
    const entry = index.tags.get(alias.tag)
    return entry ? [{ entry, alias }] : []
  })
  if (named.length === 1) return { kind: "one", q, hits: [named[0]!] }
  if (named.length > 1) return { kind: "many", q, hits: named }
  if (q.length < 2) return { kind: "none", q, hits: [] }
  const hits: Hit[] = []
  for (const entry of index.tags.values()) {
    if (entry.tag.includes(q)) hits.push({ entry })
    else {
      const alias = entry.aliases.find((a) => a.text.includes(q))
      if (alias) hits.push({ entry, alias })
    }
    if (hits.length >= LIMIT) break
  }
  // Shorter matches first: "P-2101" puts SCS-P-2101A before SCS-P-2101AB.
  hits.sort((a, b) => (a.alias?.text ?? a.entry.tag).length - (b.alias?.text ?? b.entry.tag).length)
  return hits.length ? { kind: "many", q, hits } : { kind: "none", q, hits: [] }
}
