// The command bar's pills: the shared context, and the contexts it replaced. Pure.
import type { SelectionTarget } from "@capitcalc/contract"

export interface Pill {
  key: number
  /** Null for text that matched nothing: kept as a dashed pill, never broadcast. */
  target: SelectionTarget | null
  text: string
  /** The alias the tag was resolved from, kept as the pill's chain. */
  via?: string
}

/**
 * `current` is the context every panel was last sent, null when none is held; `recent` holds what
 * it replaced and what was cleared, newest first. A recent pill picked again swaps places with the current one, so flipping between two
 * contexts is the same click on the same spot every time.
 */
export interface Pills {
  current: Pill | null
  recent: Pill[]
}

export const RECENT_KEPT = 2
export const NO_PILLS: Pills = { current: null, recent: [] }

export const sameTarget = (a: SelectionTarget | null, b: SelectionTarget | null) => !!a && !!b && a.kind === b.kind && a.id === b.id

/** The context moved to `next`: a new one becomes current, a recent one swaps with current. */
export function advance(pills: Pills, next: Pill): Pills {
  const { current, recent } = pills
  if (current && sameTarget(current.target, next.target)) return next.via && next.via !== current.via ? { current: { ...current, via: next.via }, recent } : pills
  const i = recent.findIndex((p) => sameTarget(p.target, next.target))
  if (i >= 0) {
    const picked = recent[i]!
    const rest = current ? recent.with(i, current) : recent.toSpliced(i, 1)
    return { current: next.via && next.via !== picked.via ? { ...picked, via: next.via } : picked, recent: rest }
  }
  return { current: next, recent: [...(current ? [current] : []), ...recent].slice(0, RECENT_KEPT) }
}

/** The context was cleared: its pill waits first under Recent, so one click brings it back. */
export const discard = (pills: Pills): Pills => (pills.current ? { current: null, recent: [pills.current, ...pills.recent].slice(0, RECENT_KEPT) } : pills)

/** Text that matched nothing: shown as a dashed recent pill; the context does not change. */
export const miss = ({ current, recent }: Pills, pill: Pill): Pills => ({ current, recent: [pill, ...recent].slice(0, RECENT_KEPT) })

export const drop = ({ current, recent }: Pills, pill: Pill): Pills => ({ current, recent: recent.filter((p) => p !== pill) })

/**
 * The pill's kind label. The contract has one kind for a system and a sub-system; the id tells
 * them apart: a sub-system is NN-NN (21-01), a system its number or name (21, 21 Liquid Pumping).
 */
export function kindLabel(target: SelectionTarget | null): string {
  if (!target) return "no match"
  return target.kind === "system" && /^\d+-\d+\b/.test(target.id) ? "sub-system" : target.kind
}
