"use client"

import { SegmentedControl, SegmentedControlIndicator, SegmentedControlItem } from "@ui-sdk/react/segmented-control"
import { useState } from "react"

import { GROUP_COLOR, GROUP_LABEL, GroupGlyph } from "@/app/ui"
import type { CompletenessRow, Dimension, Group, Run } from "@/lib/types"

const GROUPS: Group[] = ["confirmed", "gap", "uncertain", "not_assessable", "cleared"]
const DIMENSIONS: Array<[Dimension, string]> = [
  ["class", "Equipment type"],
  ["system", "System"],
  ["discipline", "Discipline"],
  ["po", "Purchase order"],
]
const pct = (n: number, of: number) => (of ? (100 * n) / of : 100)
const complete = (r: CompletenessRow) => pct(r.filled + r.notApplicable, r.required)

/** Progress views of engineering data status from the run's real counts (RFP 3.4 dashboards). */
export function Dashboards({ run }: { run: Run }) {
  const [dim, setDim] = useState<Dimension>("class")
  const rows = [...run.dashboards.completeness[dim]].sort((a, b) => complete(a) - complete(b) || a.key.localeCompare(b.key))
  const all = run.dashboards.completeness.class.reduce(
    (t, r) => ({ required: t.required + r.required, filled: t.filled + r.filled, notApplicable: t.notApplicable + r.notApplicable, blank: t.blank + r.blank, records: t.records + r.records }),
    { required: 0, filled: 0, notApplicable: 0, blank: 0, records: 0 }
  )
  return (
    <div className="flex flex-col gap-5 p-3" data-testid="dashboards">
      <div className="grid grid-cols-4 gap-px overflow-hidden rounded-md border border-border bg-border" data-testid="tiles">
        <Tile label="Required values" value={all.required} detail={`${all.records.toLocaleString("en-US")} register records`} id="required" />
        <Tile label="Complete" value={`${pct(all.filled + all.notApplicable, all.required).toFixed(1)}%`} detail={`${all.filled.toLocaleString("en-US")} filled, ${all.notApplicable} not applicable`} id="complete" />
        <Tile label="Blank" value={all.blank} detail="required, no value" id="blank" />
        <Tile label="Findings" value={run.findings.length} detail={`${run.run.rules.length} rules`} id="findings" />
      </div>

      <section aria-labelledby="by-rule" className="flex flex-col gap-2">
        <header className="flex items-center gap-3">
          <h2 id="by-rule" className="text-[12px] font-semibold">
            Findings by rule
          </h2>
          <Legend />
        </header>
        <ByRule run={run} />
      </section>

      <section aria-labelledby="completeness" className="flex flex-col gap-2">
        <header className="flex flex-wrap items-center gap-3">
          <h2 id="completeness" className="text-[12px] font-semibold">
            Completeness of required attributes
          </h2>
          <SegmentedControl value={dim} onValueChange={(v) => v && setDim(v as Dimension)} aria-label="Group by" data-testid="dimension">
            <SegmentedControlIndicator />
            {DIMENSIONS.map(([value, label]) => (
              <SegmentedControlItem key={value} value={value} data-testid={`dim-${value}`}>
                {label}
              </SegmentedControlItem>
            ))}
          </SegmentedControl>
          <span className="ml-auto flex items-center gap-3 text-[11px] text-muted-foreground">
            <Key color="var(--ok)" label="Filled" />
            <Key color="var(--ok-soft)" label="Not applicable, confirmed" />
            <Key color="var(--warn)" label="Blank" />
          </span>
        </header>
        <table className="w-full border-separate border-spacing-0 text-[11.5px]" data-testid="completeness" data-dimension={dim}>
          <thead>
            <tr className="text-left text-[10.5px] text-faint-foreground">
              <th className="border-b border-border py-1 pr-2 font-normal">{DIMENSIONS.find(([d]) => d === dim)![1]}</th>
              <th className="w-[40%] border-b border-border py-1 pr-2 font-normal">Required values</th>
              <th className="border-b border-border py-1 pr-2 text-right font-normal">Complete</th>
              <th className="border-b border-border py-1 pr-2 text-right font-normal">Blank</th>
              <th className="border-b border-border py-1 text-right font-normal">Records</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr
                key={r.key}
                data-testid="completeness-row"
                data-key={r.key}
                data-required={r.required}
                data-filled={r.filled}
                data-na={r.notApplicable}
                data-blank={r.blank}
                data-records={r.records}
                title={`${r.key}: ${r.filled} filled, ${r.notApplicable} not applicable (confirmed), ${r.blank} blank of ${r.required} required values`}
              >
                <td className="max-w-0 truncate border-b border-border py-1 pr-2">{r.key}</td>
                <td className="border-b border-border py-1 pr-2">
                  <Segmented parts={[[r.filled, "var(--ok)"], [r.notApplicable, "var(--ok-soft)"], [r.blank, "var(--warn)"]]} />
                </td>
                <td className="num border-b border-border py-1 pr-2 text-right font-medium">{complete(r).toFixed(1)}%</td>
                <td className={`num border-b border-border py-1 pr-2 text-right ${r.blank ? "text-warn" : "text-faint-foreground"}`}>{r.blank}</td>
                <td className="num border-b border-border py-1 text-right text-muted-foreground">{r.records}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  )
}

function Tile({ label, value, detail, id }: { label: string; value: number | string; detail: string; id: string }) {
  return (
    <div className="flex flex-col gap-0.5 bg-background px-3 py-2" data-testid={`tile-${id}`}>
      <span className="text-[11px] text-muted-foreground">{label}</span>
      <b className="num text-[20px] leading-6 font-semibold tracking-[-0.02em]" data-testid="tile-value">
        {typeof value === "number" ? value.toLocaleString("en-US") : value}
      </b>
      <span className="truncate text-[11px] text-faint-foreground">{detail}</span>
    </div>
  )
}

function Legend() {
  return (
    <span className="flex flex-wrap items-center gap-3 text-[11px] text-muted-foreground">
      {GROUPS.map((g) => (
        <span key={g} className="inline-flex items-center gap-1">
          <GroupGlyph group={g} />
          {GROUP_LABEL[g]}
        </span>
      ))}
    </span>
  )
}

function Key({ color, label }: { color: string; label: string }) {
  return (
    <span className="inline-flex items-center gap-1">
      <i aria-hidden className="inline-block h-2 w-3 rounded-full" style={{ background: color }} />
      {label}
    </span>
  )
}

/** One whole split into parts: an 8 px bar, 2 px surface gaps, rounded ends, no text. */
function Segmented({ parts }: { parts: Array<[number, string]> }) {
  const total = parts.reduce((n, [v]) => n + v, 0)
  return (
    <span className="flex h-2 w-full gap-[2px]" aria-hidden>
      {parts
        .filter(([v]) => v > 0)
        .map(([v, color], i) => (
          <i key={i} className="h-full rounded-full" style={{ width: `${(100 * v) / total}%`, background: color }} />
        ))}
    </span>
  )
}

/** A horizontal stacked bar per rule, segments by finding class, the total at the tip; hover names each part. */
function ByRule({ run }: { run: Run }) {
  const [hover, setHover] = useState<{ rule: string; group: Group; n: number; x: number; y: number } | null>(null)
  const rows = run.dashboards.byRule.map((r) => ({ ...r, total: GROUPS.reduce((n, g) => n + r[g], 0) }))
  const max = Math.max(...rows.map((r) => r.total), 1)
  return (
    <div className="relative" onMouseLeave={() => setHover(null)}>
      <table className="w-full border-separate border-spacing-y-[3px] text-[11.5px]" data-testid="by-rule">
        <caption className="sr-only">Findings by rule and class</caption>
        <tbody>
          {rows.map((r) => (
            <tr key={r.rule} data-testid="rule-row" data-rule={r.rule} data-total={r.total} {...Object.fromEntries(GROUPS.map((g) => [`data-${g.replace("_", "-")}`, r[g]]))}>
              <th scope="row" className="w-[46%] max-w-0 truncate pr-2 text-left font-normal">
                <span className="font-mono text-muted-foreground">{r.rule}</span> {r.name}
              </th>
              <td className="pr-2">
                <span className="flex h-3 items-center gap-[2px]" style={{ width: `${(100 * r.total) / max}%` }}>
                  {GROUPS.filter((g) => r[g] > 0).map((g, i, shown) => (
                    <i
                      key={g}
                      aria-label={`${r.rule} ${GROUP_LABEL[g]}: ${r[g]}`}
                      onMouseMove={(e) => {
                        const box = e.currentTarget.closest("div")!.getBoundingClientRect()
                        setHover({ rule: r.rule, group: g, n: r[g], x: e.clientX - box.left, y: e.clientY - box.top })
                      }}
                      className={`h-full ${i === 0 ? "rounded-l-[4px]" : ""} ${i === shown.length - 1 ? "rounded-r-[4px]" : ""}`}
                      style={{ width: `${(100 * r[g]) / r.total}%`, background: GROUP_COLOR[g] }}
                    />
                  ))}
                </span>
              </td>
              <td className="num w-8 text-right font-medium">{r.total}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {hover && (
        <div className="pointer-events-none absolute z-10 rounded-md border border-border bg-background px-2 py-1 text-[11px] shadow-[0_1px_2px_rgb(11_11_12/0.06),0_8px_24px_-6px_rgb(11_11_12/0.16)]" style={{ left: hover.x + 12, top: hover.y - 30 }}>
          <span className="font-mono">{hover.rule}</span> · {GROUP_LABEL[hover.group]} <b className="num font-medium">{hover.n}</b>
        </div>
      )}
    </div>
  )
}
