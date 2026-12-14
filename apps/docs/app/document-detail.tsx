"use client"

import type { DocsDetail } from "@capitcalc/backend/types"
import { Badge, DetailTabs, TabTable } from "@capitcalc/pims-ui"
import { FileText, Menu } from "lucide-react"
import { useLayoutEffect, useRef, useState } from "react"

import { formatDate } from "@/lib/format"

type Preview = NonNullable<DocsDetail["preview"]>

export function DocumentDetail({
  detail,
  highlight,
  onOpenTag,
}: {
  detail: DocsDetail
  highlight: string | null
  onOpenTag: (tag: string) => void
}) {
  const { document: doc, preview } = detail
  const [tab, setTab] = useState("preview")

  return (
    <div className="flex min-h-0 flex-1 flex-col" data-testid="document-detail" data-number={doc.number}>
      <div className="flex h-9 shrink-0 items-end gap-1 border-b border-[var(--pims-border)] bg-[#fafbfc] px-2 text-[13px] font-semibold">
        <span className="border-b-2 border-[var(--pims-tab-active)] px-3 pb-1.5 text-[#1d2633]">Details App</span>
        <span className="px-3 pb-1.5 text-[var(--pims-tab)]">Group By Folders</span>
      </div>
      <div className="flex shrink-0 items-start justify-between gap-3 px-3 pt-2 pb-2">
        <div className="min-w-0">
          <h2 className="line-clamp-2 text-[18px] leading-snug font-semibold" data-testid="document-title">
            {doc.title}
          </h2>
          <div className="text-[15px] font-semibold" data-testid="document-number">
            {doc.number}
          </div>
        </div>
        {doc.docStatus === "Released" ? (
          <Badge tone="ok" testId="doc-status">
            Released
          </Badge>
        ) : (
          <Badge tone="muted" testId="doc-status">
            Planned
          </Badge>
        )}
      </div>
      {doc.holdReason && <p className="px-3 pb-2 text-[var(--pims-danger)]">On hold: {doc.holdReason}</p>}
      <DetailTabs
        label="Document"
        value={tab}
        onValueChange={setTab}
        tabs={[
          {
            value: "preview",
            label: "Preview",
            content: preview ? (
              <PreviewPages number={doc.number} revision={doc.revision} preview={preview} highlight={highlight} />
            ) : (
              <div className="m-3 rounded-[3px] border border-dashed border-[var(--pims-border)] px-4 py-10 text-center text-[var(--pims-muted)]" data-testid="preview-missing">
                Preview not generated for this document.
              </div>
            ),
          },
          {
            value: "revisions",
            label: `Revisions (${doc.revisions.length})`,
            content: (
              <TabTable
                rows={[...doc.revisions].reverse()}
                rowKey={(r) => r.revision}
                empty="No revisions."
                columns={[
                  { header: "Rev", width: "10%", cell: (r) => r.revision },
                  { header: "Date", width: "16%", cell: (r) => formatDate(r.date) },
                  { header: "Release Code", width: "16%", cell: (r) => r.releaseCode ?? "" },
                  { header: "Status", width: "26%", cell: (r) => r.status },
                  { header: "Change", cell: (r) => r.change },
                ]}
              />
            ),
          },
          {
            value: "tags",
            label: `Tags (${doc.tags.length})`,
            content: (
              <TabTable
                testId="document-tags"
                rows={doc.tags}
                rowKey={(t) => t}
                empty="The DMS indexes no tag on this document."
                columns={[
                  {
                    header: "Tag No",
                    cell: (t) => (
                      <button type="button" className="text-[var(--pims-link)] hover:underline" onClick={() => onOpenTag(t)}>
                        {t}
                      </button>
                    ),
                  },
                  { header: "Indexed by", cell: () => "Document control" },
                ]}
              />
            ),
          },
        ]}
      />
    </div>
  )
}

/** On-screen height, in px, the value in context is drawn at: readable from a seat. */
const LEGIBLE_BOX_PX = 16

/**
 * The page images, fitted to the pane's width. With a value in context (`highlight`), the page
 * is drawn at least large enough to read that value, and the pane scrolls to it, the value
 * marked as a highlighter would on paper.
 */
function PreviewPages({ number, revision, preview, highlight }: { number: string; revision: string; preview: Preview; highlight: string | null }) {
  const marked = highlight ? preview.fields.filter((f) => f.key === highlight) : []
  const root = useRef<HTMLDivElement>(null)
  const mark = useRef<HTMLSpanElement>(null)
  const [paneWidth, setPaneWidth] = useState<number | null>(null)

  useLayoutEffect(() => {
    const scroller = root.current?.closest<HTMLElement>('[role="tabpanel"]')
    if (!scroller) return
    const measure = () => setPaneWidth(scroller.clientWidth)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(scroller)
    return () => observer.disconnect()
  }, [])

  const first = marked[0]
  const scale = (page: Preview["pages"][number]) => {
    const fit = paneWidth ? Math.max(paneWidth - 32, 120) / page.width : 1
    return first && first.page === page.page ? Math.max(fit, LEGIBLE_BOX_PX / first.box.height) : fit
  }

  // Scroll the pane, never the framed document, so the value sits in view with its label to its left.
  const zoom = first ? scale(preview.pages.find((p) => p.page === first.page) ?? preview.pages[0]!) : null
  useLayoutEffect(() => {
    const scroller = root.current?.closest<HTMLElement>('[role="tabpanel"]')
    if (!scroller || !mark.current || !paneWidth) return
    const view = scroller.getBoundingClientRect()
    const at = mark.current.getBoundingClientRect()
    scroller.scrollTop += at.top - view.top - view.height / 3
    scroller.scrollLeft += Math.max(0, at.right - view.left - view.width * 0.85)
  }, [highlight, zoom, paneWidth])

  return (
    <div ref={root} className="flex min-h-full w-max min-w-full flex-col bg-[#3b3f45]" data-zoom={zoom ? zoom.toFixed(2) : undefined}>
      <div className="sticky top-0 left-0 z-10 flex h-10 w-[var(--pane)] shrink-0 items-center gap-3 overflow-clip bg-[#1f2226] px-3 text-[13px] whitespace-nowrap text-[#c9ced4]" style={{ ["--pane" as string]: paneWidth ? `${paneWidth}px` : "100%" }}>
        <Menu className="size-4 shrink-0" aria-hidden />
        <FileText className="size-4 shrink-0" aria-hidden />
        <span className="min-w-0 truncate">
          {number}.pdf <span className="text-[#8b939c]">rev {revision}</span>
        </span>
        <span className="ml-auto tabular">
          {preview.pages.length} page{preview.pages.length > 1 ? "s" : ""}
        </span>
      </div>
      <div className="flex flex-col items-center gap-4 p-4">
        {preview.pages.map((page) => {
          const k = scale(page)
          return (
            <div key={page.page} className="relative bg-white shadow-md" style={{ width: Math.round(page.width * k) }} data-testid={`preview-page-${page.page}`}>
              {/* eslint-disable-next-line @next/next/no-img-element -- session-checked route, not a static asset */}
              <img src={`/api/preview/${encodeURIComponent(number)}/${page.page}`} alt={`${number} page ${page.page}`} width={page.width} height={page.height} className="block h-auto w-full max-w-none" />
              {marked
                .filter((f) => f.page === page.page)
                .map((f) => (
                  <span
                    key={`${f.key}-${f.box.x}`}
                    ref={f === first ? mark : undefined}
                    data-testid={`highlight-${f.key}`}
                    data-guide={f === first ? "value" : undefined}
                    title={`${f.label}: ${f.text}`}
                    className="pointer-events-none absolute rounded-[2px] bg-[#ffe600]/55 mix-blend-multiply shadow-[0_0_0_1px_#1a1a1a] transition-opacity duration-200 ease-out motion-reduce:transition-none starting:opacity-0"
                    style={{
                      left: `calc(${(f.box.x / page.width) * 100}% - 3px)`,
                      top: `calc(${(f.box.y / page.height) * 100}% - 2px)`,
                      width: `calc(${(f.box.width / page.width) * 100}% + 6px)`,
                      height: `calc(${(f.box.height / page.height) * 100}% + 4px)`,
                    }}
                  />
                ))}
            </div>
          )
        })}
      </div>
    </div>
  )
}
