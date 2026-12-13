"use client"

import { Navigation, X } from "lucide-react"

import type { Asset, Placement, Work } from "@/lib/types"

export interface Shown {
  asset: Asset
  placement: Placement | null
  /** The alias the user typed, when it was not the tag itself. */
  resolvedFrom: string | null
}

const PLACEMENT_NOTE = {
  parent: "No model object; pinned at its parent",
  "sub-system": "No model object; pinned at its sub-system",
  area: "No model object; pinned at its area",
} as const

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[112px_minmax(0,1fr)] gap-2 py-[3px]">
      <dt className="text-muted-fg">{label}</dt>
      <dd className="min-w-0 truncate">{children}</dd>
    </div>
  )
}

function value(v: Asset["attributes"][number]) {
  if (v.value === null) return <span className="text-amber">blank</span>
  return (
    <span className="tabular-nums">
      {typeof v.value === "number" ? v.value.toLocaleString("en") : v.value}
      {v.unit && <span className="text-muted-fg"> {v.unit}</span>}
    </span>
  )
}

/** The selected asset: identity, where it sits, key attributes, its open work and documents. */
export function AssetCard({ shown, onFly }: { shown: Shown | null; onFly: (tag: string) => void }) {
  if (!shown) {
    return (
      <aside className="grid place-items-center rounded-lg border border-dashed border-line-strong p-6 text-center text-muted-fg" data-testid="asset-card-empty">
        Search a tag or pick one on the map.
      </aside>
    )
  }
  const { asset, placement, resolvedFrom } = shown
  const open = asset.work.filter((w) => w.status === "Open").length
  const blocked = asset.work.length - open
  return (
    <aside key={asset.tag} className="fade-up flex min-h-0 flex-col overflow-auto rounded-lg border border-line bg-surface" data-testid="asset-card">
      <div className="border-b border-line p-3">
        <div className="flex items-center gap-2">
          <span className="size-2 shrink-0 rounded-full bg-ctx" aria-hidden />
          <h2 className="font-mono text-[14px] font-medium" data-testid="card-tag">
            {asset.tag}
          </h2>
        </div>
        <p className="mt-0.5 text-muted-fg">{asset.description}</p>
        {resolvedFrom && (
          <p className="mt-1 text-[11px] text-faint-fg" data-testid="card-resolved">
            Found by alias <span className="font-mono text-muted-fg">{resolvedFrom}</span>
          </p>
        )}
        {placement && placement.via !== "own" && (
          <p className="mt-1 text-[11px] text-amber" data-testid="card-placement">
            {PLACEMENT_NOTE[placement.via]} {placement.of}
          </p>
        )}
      </div>
      <div className="grid grid-cols-3 border-b border-line text-center">
        <Count label="Open work" value={open} testid="card-open" />
        <Count label="Blocked" value={blocked} tone={blocked ? "text-red" : undefined} testid="card-blocked" />
        <Count label="Documents" value={asset.documents} testid="card-documents" />
      </div>
      <dl className="border-b border-line px-3 py-2">
        <Row label="System">{asset.system}</Row>
        <Row label="Sub-system">{asset.subsystem}</Row>
        <Row label="Class">{asset.className}</Row>
        <Row label="Area">{asset.area}</Row>
        <Row label="Vendor">{asset.vendor ?? "None"}</Row>
        {asset.registerRecords > 1 && <Row label="Register">{asset.registerRecords} records of this tag</Row>}
      </dl>
      <div className="border-b border-line px-3 py-2">
        <p className="pb-1 text-[11px] text-faint-fg">Key attributes</p>
        <dl>
          {asset.attributes.map((a) => (
            <Row key={a.label} label={a.label}>
              {value(a)}
            </Row>
          ))}
        </dl>
      </div>
      {asset.aliases.length > 0 && (
        <div className="flex flex-wrap gap-1 border-b border-line px-3 py-2">
          {asset.aliases.map((a) => (
            <span key={a.alias} className="rounded-sm bg-hover px-1.5 py-0.5 font-mono text-[11px] text-muted-fg" title={a.type.replace("_", " ")}>
              {a.alias}
            </span>
          ))}
        </div>
      )}
      <div className="p-3">
        <button
          type="button"
          onClick={() => onFly(asset.tag)}
          className="flex h-7 w-full items-center justify-center gap-1.5 rounded-md border border-line-strong text-fg transition-colors hover:bg-hover active:scale-[0.98]"
          data-testid="fly-to"
        >
          <Navigation className="size-3.5" aria-hidden /> Fly to in 3D
        </button>
      </div>
    </aside>
  )
}

function Count({ label, value, tone, testid }: { label: string; value: number; tone?: string; testid: string }) {
  return (
    <div className="border-r border-line px-2 py-1.5 last:border-r-0">
      <p className={`text-[16px] font-medium tabular-nums ${tone ?? ""}`} data-testid={testid}>
        {value}
      </p>
      <p className="text-[11px] text-muted-fg">{label}</p>
    </div>
  )
}

const PILL = {
  Blocked: "bg-red-tint text-red",
  Overdue: "bg-amber-tint text-amber",
  Open: "bg-green-tint text-green",
} as const

const severity = (w: Work, dataDate: string): keyof typeof PILL => (w.status === "Blocked" ? "Blocked" : w.planned < dataDate ? "Overdue" : "Open")

/** The selected tag's open and blocked check sheets, with coloured status pills. */
export function WorkTable({ asset, dataDate }: { asset: Asset | null; dataDate: string }) {
  return (
    <section className="shrink-0 rounded-lg border border-line bg-surface" aria-label="Open work" data-testid="work-table">
      <header className="flex items-center justify-between border-b border-line px-3 py-2">
        <h2 className="font-medium">Open work{asset && <span className="font-mono font-normal text-muted-fg"> · {asset.tag}</span>}</h2>
        <span className="flex gap-3 text-[11px]">
          <span className="text-red">Blocked</span>
          <span className="text-amber">Overdue</span>
          <span className="text-green">Open</span>
        </span>
      </header>
      {!asset ? (
        <p className="px-3 py-3 text-muted-fg">Choose a tag to see its open check sheets.</p>
      ) : asset.work.length === 0 ? (
        <p className="px-3 py-3 text-muted-fg">No open check sheets for {asset.tag}.</p>
      ) : (
        <div className="max-h-44 overflow-auto">
          <table className="w-full text-left">
            <thead className="sticky top-0 bg-surface text-[11px] text-faint-fg">
              <tr>
                <th className="px-3 py-1.5 font-normal">Status</th>
                <th className="px-3 py-1.5 font-normal">Check sheet</th>
                <th className="px-3 py-1.5 font-normal">Title</th>
                <th className="px-3 py-1.5 font-normal">Discipline</th>
                <th className="px-3 py-1.5 font-normal">Planned</th>
              </tr>
            </thead>
            <tbody>
              {asset.work.map((w) => {
                const s = severity(w, dataDate)
                return (
                  <tr key={w.id} className="border-t border-line">
                    <td className="px-3 py-1.5">
                      <span className={`rounded-full px-2 py-0.5 text-[11px] ${PILL[s]}`}>{s}</span>
                    </td>
                    <td className="px-3 py-1.5 font-mono text-[11px] text-muted-fg">{w.id}</td>
                    <td className="px-3 py-1.5" title={w.blockedReason ?? undefined}>
                      {w.title}
                      {w.blockedReason && <span className="text-muted-fg"> · {w.blockedReason}</span>}
                    </td>
                    <td className="px-3 py-1.5 text-muted-fg">{w.discipline}</td>
                    <td className="px-3 py-1.5 tabular-nums text-muted-fg">{w.planned}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}

export function Notice({ text, onDismiss }: { text: string; onDismiss: () => void }) {
  return (
    <div role="status" className="fade-up pointer-events-auto flex items-center gap-2 rounded-md border border-amber/40 bg-[#1f1a10] px-2.5 py-1.5 text-amber" data-testid="notice">
      {text}
      <button type="button" onClick={onDismiss} aria-label="Dismiss" className="text-amber/70 hover:text-amber">
        <X className="size-3.5" aria-hidden />
      </button>
    </div>
  )
}

/** An alias of several tags: say so and let the user choose; nothing is broadcast until then. */
export function Picker({ alias, tags, onPick }: { alias: string; tags: { tag: string; description: string }[]; onPick: (tag: string) => void }) {
  return (
    <div className="fade-up pointer-events-auto w-72 rounded-md border border-line-strong bg-raised p-1 shadow-(--shadow-pop)" data-testid="picker">
      <p className="px-2 py-1 text-[11px] text-muted-fg">
        <span className="font-mono text-fg">{alias}</span> is an alias of {tags.length} tags
      </p>
      {tags.map((t) => (
        <button key={t.tag} type="button" onClick={() => onPick(t.tag)} className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left hover:bg-hover">
          <span className="font-mono">{t.tag}</span>
          <span className="truncate text-muted-fg">{t.description}</span>
        </button>
      ))}
    </div>
  )
}
