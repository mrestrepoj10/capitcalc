"use client"

import { useEffect, useState } from "react"

import { formatValue, ProvenanceBadge } from "@/app/ui"
import type { Extraction } from "@/lib/data"
import { callJson } from "@/lib/fetch"
import { valueProvenance, type TagValues, type Value } from "@/lib/types"

const DOC_TYPE: Record<string, string> = { GADrawing: "GA drawing", PID: "P&ID", VendorManual: "Vendor manual", Datasheet: "Datasheet" }
const ALIAS_TYPE: Record<string, string> = { vendor_tag: "Vendor tag", pid_tag: "P&ID tag", completions_tag: "Completions tag", tag_without_suffix: "Without suffix" }
const agree = (a: Value, b: Value) => a === null || b === null || String(a).toLowerCase() === String(b).toLowerCase()

/**
 * Where every value came from. For the context tag: each required attribute as the register, the
 * datasheet and the P&ID hold it, the datasheet value marked PROVIDED (vendor feed) or INFERRED
 * (OCR, with its confidence), and the tag's document links as the backbone holds them. With no
 * tag: the extractions a reviewer should check first.
 */
export function ProvenanceView({ tag, onOpenTag }: { tag: string | null; onOpenTag: (tag: string) => void }) {
  const [values, setValues] = useState<{ tag: string; body: TagValues | null } | null>(null)
  const [overview, setOverview] = useState<{ totals: { provided: number; inferred: number }; uncertain: Extraction[] } | null>(null)

  useEffect(() => {
    if (!tag) return
    let live = true
    void callJson<TagValues>(`/api/tags/${encodeURIComponent(tag)}`).then((res) => live && setValues({ tag, body: res.ok ? res.body : null }))
    return () => {
      live = false
    }
  }, [tag])
  useEffect(() => {
    if (tag || overview) return
    void callJson<NonNullable<typeof overview>>("/api/provenance").then((res) => res.ok && setOverview(res.body))
  }, [tag, overview])

  if (!tag) {
    return (
      <div className="flex flex-col gap-3 p-3" data-testid="provenance-overview">
        <p className="text-muted-foreground">Select a finding or a tag to see where each of its values came from.</p>
        {overview && (
          <>
            <p data-testid="extraction-totals">
              The run read <b className="num font-medium">{overview.totals.provided.toLocaleString("en-US")}</b> datasheet values from vendor data feeds <ProvenanceBadge provenance={{ kind: "provided", source: "Vendor data feed", method: null, confidence: 1 }} /> and{" "}
              <b className="num font-medium">{overview.totals.inferred.toLocaleString("en-US")}</b> by OCR of the datasheet PDF{" "}
              <ProvenanceBadge provenance={{ kind: "inferred", source: "OCR of the datasheet PDF", method: null, confidence: 0.9 }} />. The extraction flagged{" "}
              <b className="num font-medium">{overview.uncertain.length}</b> values as uncertain:
            </p>
            <table className="w-full border-separate border-spacing-0 text-left text-[11.5px]" data-testid="uncertain">
              <thead>
                <tr className="text-[10.5px] text-faint-foreground">
                  <th className="border-b border-border py-1 pr-2 font-normal">Tag</th>
                  <th className="border-b border-border py-1 pr-2 font-normal">Attribute</th>
                  <th className="border-b border-border py-1 pr-2 text-right font-normal">Read</th>
                  <th className="border-b border-border py-1 pr-2 text-right font-normal">Register</th>
                  <th className="border-b border-border py-1 font-normal">Datasheet</th>
                </tr>
              </thead>
              <tbody>
                {overview.uncertain.map((x) => (
                  <tr key={`${x.tag}/${x.key}`} className="hover-muted cursor-default" onClick={() => onOpenTag(x.tag)} data-testid="uncertain-row">
                    <td className="border-b border-border py-1.5 pr-2 font-mono">{x.tag}</td>
                    <td className="border-b border-border py-1.5 pr-2">{x.label}</td>
                    <td className="border-b border-border py-1.5 pr-2 text-right">
                      <span className="inline-flex items-center gap-1.5">
                        <b className="num font-medium">{formatValue(x.value, x.unit)}</b>
                        <ProvenanceBadge provenance={{ kind: "inferred", source: x.document, method: "OCR of the datasheet PDF", confidence: x.confidence }} />
                      </span>
                    </td>
                    <td className="num border-b border-border py-1.5 pr-2 text-right text-muted-foreground">{formatValue(x.register)}</td>
                    <td className="border-b border-border py-1.5 font-mono text-muted-foreground">
                      {x.document} {x.revision}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}
      </div>
    )
  }
  if (!values || values.tag !== tag) return <p className="p-3 text-muted-foreground">Loading {tag}…</p>
  const t = values.body
  if (!t) return <p className="p-3 text-muted-foreground">The register has no record of {tag}; the run read no values for it.</p>
  return (
    <div className="flex flex-col gap-3 p-3" data-testid="provenance" data-tag={t.tag}>
      <div className="flex flex-col gap-1">
        <span>
          <b className="font-mono font-medium">{t.tag}</b> <span className="text-muted-foreground">{t.description} · {t.equipmentClass}</span>
        </span>
        {t.datasheet ? (
          <span className="flex flex-wrap items-center gap-1.5 text-muted-foreground" data-testid="datasheet-chain">
            Tag
            {t.datasheet.link ? <ProvenanceBadge provenance={t.datasheet.link} /> : <span>unlinked</span>}
            <span>to datasheet</span>
            <span className="font-mono text-foreground">{t.datasheet.document}</span>
            <span>rev {t.datasheet.revision}, values</span>
            <ProvenanceBadge provenance={t.datasheet.extraction} />
            <span>{t.datasheet.extraction.method}</span>
          </span>
        ) : (
          <span className="text-warn">No datasheet values: the run had no extraction for this tag.</span>
        )}
      </div>
      <table className="w-full border-separate border-spacing-0 text-left text-[11.5px]" data-testid="values">
        <thead>
          <tr className="text-[10.5px] text-faint-foreground">
            <th className="border-b border-border py-1 pr-2 font-normal">Required attribute</th>
            <th className="border-b border-border py-1 pr-2 text-right font-normal">Register</th>
            <th className="border-b border-border py-1 pr-2 text-right font-normal">Datasheet</th>
            <th className="border-b border-border py-1 pr-2 font-normal">Extraction</th>
            <th className="border-b border-border py-1 text-right font-normal">P&amp;ID {t.pid?.revision ? `rev ${t.pid.revision}` : ""}</th>
          </tr>
        </thead>
        <tbody>
          {t.rows.map((r) => {
            const differs = !agree(r.register, r.datasheet) || !agree(r.register, r.pid) || !agree(r.datasheet, r.pid)
            return (
              <tr key={r.key} data-testid={`value-${r.key}`} data-differs={differs}>
                <td className="border-b border-border py-1.5 pr-2">
                  {r.label}
                  {r.critical && <span className="text-faint-foreground"> · critical</span>}
                </td>
                <td className={`num border-b border-border py-1.5 pr-2 text-right ${r.register === null ? "text-warn" : ""}`}>{formatValue(r.register, r.register === null ? null : r.unit)}</td>
                <td className="num border-b border-border py-1.5 pr-2 text-right">
                  <span className={`rounded-[3px] px-1 ${differs && r.datasheet !== null ? "bg-bad-tint text-bad" : ""}`}>{formatValue(r.datasheet, r.datasheet === null ? null : (r.datasheetUnit ?? r.unit))}</span>
                </td>
                <td className="border-b border-border py-1.5 pr-2">{t.datasheet && r.datasheet !== null && <ProvenanceBadge provenance={valueProvenance(t.datasheet, r)} testId="value-provenance" />}</td>
                <td className="num border-b border-border py-1.5 text-right">
                  <span className={`rounded-[3px] px-1 ${differs && r.pid !== null ? "bg-bad-tint text-bad" : r.pid === null ? "text-faint-foreground" : ""}`}>{formatValue(r.pid, r.pid === null ? null : r.unit)}</span>
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
      <div className="flex flex-col gap-1">
        <b className="text-[11px] font-medium text-muted-foreground">Document links in the backbone</b>
        <ul className="flex flex-col" data-testid="documents">
          {t.documents.map((d) => (
            <li key={`${d.type}/${d.number}`} className="flex items-center gap-2 border-b border-border py-1 text-[11.5px]">
              <span className="w-24 shrink-0 text-muted-foreground">{DOC_TYPE[d.type] ?? d.type}</span>
              <span className="font-mono">{d.number}</span>
              <ProvenanceBadge provenance={d.provenance} />
              <span className="truncate text-muted-foreground">{d.provenance.kind === "inferred" ? d.provenance.method : d.provenance.source}</span>
              {d.status !== "confirmed" && d.status !== "inferred" && <span className="ml-auto shrink-0 text-warn">{d.status.replace(/_/g, " ")}</span>}
            </li>
          ))}
        </ul>
      </div>
      <div className="flex flex-col gap-1">
        <b className="text-[11px] font-medium text-muted-foreground">Aliases that resolve to {t.tag}</b>
        <ul className="flex flex-col" data-testid="aliases">
          {t.aliases.map((a) => (
            <li key={`${a.type}/${a.alias}`} className="flex items-center gap-2 border-b border-border py-1 text-[11.5px]">
              <span className="w-24 shrink-0 text-muted-foreground">{ALIAS_TYPE[a.type] ?? a.type}</span>
              <span className="font-mono">
                {a.alias} <span className="text-faint-foreground">→</span> {t.tag}
              </span>
              <ProvenanceBadge provenance={a.provenance} />
              <span className="truncate text-muted-foreground">{a.provenance.method ?? a.provenance.source}</span>
              {a.status === "ambiguous" && <span className="ml-auto shrink-0 text-warn">several matches</span>}
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}
