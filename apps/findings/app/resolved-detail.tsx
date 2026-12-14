"use client"

import { Check, X } from "lucide-react"

import { formatRunTime, formatTime, formatValue, SYSTEM_LABEL } from "@/app/ui"
import { subjectOf, type Notification, type ResolvedFinding, type RunView, type SourceSystem } from "@/lib/types"

/** A finding an on-demand run resolved, with the run that resolved it and the attribute it is about. */
export type Resolved = ResolvedFinding & { run: number; started: string; key: string | null }

/** Every finding a run since the nightly one resolved and the latest run does not raise again, the latest resolution of each. */
export function resolvedOf(run: RunView): Resolved[] {
  const open = new Set(run.findings.map((f) => subjectOf(f.id)))
  const out = new Map<string, Resolved>()
  for (const entry of run.log) {
    for (const r of entry.resolved) out.set(subjectOf(r.findingId), { ...r, run: entry.number, started: entry.started, key: r.label ? r.findingId.split("/").slice(2).join("/") : null })
  }
  return [...out.values()].filter((r) => !open.has(subjectOf(r.findingId)))
}

const VERSION_SOURCE: Record<string, string> = { register: "Register", pid: "P&ID database" }

/** What the re-run found (RFP 3.4 step 7): each source's value before and after, and the source versions that brought the change. */
export function ResolvedDetail({ resolved: r, notification, onOpenTag, onClose }: { resolved: Resolved; notification: Notification | null; onOpenTag: (tag: string) => void; onClose: () => void }) {
  const values = r.after.map((s) => formatValue(s.value, r.unit))
  const agree = values.length > 1 && values.every((v) => v === values[0])
  return (
    <section aria-label="Resolved finding" className="fade-in flex max-h-full shrink-0 flex-col overflow-auto border-t border-border-strong" data-testid="resolved-detail" data-finding={r.findingId}>
      <div className="flex items-start gap-2 px-3 pt-2.5">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="flex flex-wrap items-center gap-2">
            <b className="text-[13px] font-semibold">{r.title}</b>
            <button type="button" onClick={() => onOpenTag(r.tag)} className="press hover-muted rounded-[3px] px-0.5 font-mono font-medium underline decoration-border-strong underline-offset-2" title="Select this tag in every panel">
              {r.tag}
            </button>
            <span className="inline-flex h-5 items-center gap-1.5 rounded-full border border-ok-edge bg-ok-tint px-2 font-medium text-ok" data-testid="resolved-chip">
              <Check className="size-3" strokeWidth={3} aria-hidden />
              Resolved
            </span>
          </span>
          <p className="text-muted-foreground" data-testid="resolved-summary">
            Run {r.run} at {formatRunTime(r.started)} no longer raises it
            {r.label ? `: ${r.label.toLowerCase()} ` : ""}
            {agree ? (
              <>
                reads <b className="num font-medium text-foreground">{values[0]}</b> in every source.
              </>
            ) : (
              "."
            )}
          </p>
        </div>
        <button type="button" onClick={onClose} aria-label="Close finding" className="press hover-muted grid size-6 shrink-0 place-items-center rounded-[4px] text-muted-foreground">
          <X className="size-3.5" aria-hidden />
        </button>
      </div>

      {r.after.length > 0 && (
        <table className="mx-3 my-2 border-separate border-spacing-0 text-left text-[11.5px]" data-testid="before-after">
          <thead>
            <tr className="text-[10.5px] text-faint-foreground">
              <th className="border-b border-border py-1 pr-2 font-normal">Source</th>
              <th className="border-b border-border py-1 pr-2 font-normal">Record</th>
              <th className="border-b border-border py-1 pr-2 font-normal">Read at</th>
              <th className="border-b border-border py-1 pr-2 text-right font-normal">Before</th>
              <th className="border-b border-border py-1 text-right font-normal">After</th>
            </tr>
          </thead>
          <tbody>
            {r.after.map((after) => {
              const before = r.before.find((b) => b.system === after.system)
              const changed = formatValue(before?.value ?? null) !== formatValue(after.value)
              return (
                <tr key={after.system} data-testid={`change-${after.system}`} data-changed={changed}>
                  <td className="border-b border-border py-1.5 pr-2 font-medium">{SYSTEM_LABEL[after.system as SourceSystem]}</td>
                  <td className="border-b border-border py-1.5 pr-2 font-mono">{after.record ?? "no record"}</td>
                  <td className="border-b border-border py-1.5 pr-2 text-muted-foreground">
                    {before?.revision !== after.revision ? (
                      <>
                        {before?.revision} → <span className="text-foreground">{after.revision}</span>
                      </>
                    ) : (
                      after.revision
                    )}
                  </td>
                  <td className="border-b border-border py-1.5 pr-2 text-right whitespace-nowrap">
                    <span className={`num ${changed ? "text-muted-foreground line-through decoration-border-strong" : "text-muted-foreground"}`} data-testid="before">
                      {formatValue(before?.value ?? null, before?.value === null ? null : r.unit)}
                    </span>
                  </td>
                  <td className="border-b border-border py-1.5 text-right whitespace-nowrap">
                    <span className={`num inline-block rounded-[3px] px-1 font-medium ${changed ? "bg-ok-tint text-ok" : ""}`} data-testid="after">
                      {formatValue(after.value, r.unit)}
                    </span>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      )}

      <dl className="mb-3 grid grid-cols-[88px_1fr] gap-x-3 gap-y-1 px-3 text-[11.5px]">
        <dt className="text-faint-foreground">Resolved by</dt>
        <dd data-testid="resolved-by">{r.by.length ? r.by.map((b) => `${VERSION_SOURCE[b.system] ?? b.system} ${b.version}`).join(" · ") : "a change to a source this finding reads"}</dd>
        {notification && (
          <>
            <dt className="text-faint-foreground">Notified</dt>
            <dd data-testid="resolved-notification">
              {notification.to} at {formatTime(notification.at)} by {notification.sentByName}
              {notification.corrected && <span className="text-muted-foreground"> · corrected in {notification.corrected.version}, confirmed by run {notification.corrected.run}</span>}
            </dd>
          </>
        )}
      </dl>
    </section>
  )
}
