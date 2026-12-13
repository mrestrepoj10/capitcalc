"use client"

import type { DocsDetail } from "@capitcalc/backend/types"
import { Badge, DetailTabs, TabTable } from "@capitcalc/pims-ui"
import { FileText, Menu } from "lucide-react"
import { useState } from "react"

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
          <h2 className="truncate text-[18px] font-semibold" data-testid="document-title">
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

/** The page images with an optional outline around one recorded value box. */
function PreviewPages({ number, revision, preview, highlight }: { number: string; revision: string; preview: Preview; highlight: string | null }) {
  const marked = highlight ? preview.fields.filter((f) => f.key === highlight) : []
  return (
    <div className="flex min-h-full flex-col bg-[#3b3f45]">
      <div className="flex h-10 shrink-0 items-center gap-3 bg-[#1f2226] px-3 text-[13px] text-[#c9ced4]">
        <Menu className="size-4" aria-hidden />
        <FileText className="size-4" aria-hidden />
        <span>
          {number}.pdf <span className="text-[#8b939c]">rev {revision}</span>
        </span>
        <span className="ml-auto tabular">{preview.pages.length} page{preview.pages.length > 1 ? "s" : ""}</span>
      </div>
      <div className="flex flex-col items-center gap-4 p-4">
        {preview.pages.map((page) => (
          <div key={page.page} className="relative w-full max-w-[900px] bg-white shadow-md" data-testid={`preview-page-${page.page}`}>
            {/* eslint-disable-next-line @next/next/no-img-element -- session-checked route, not a static asset */}
            <img src={`/api/preview/${encodeURIComponent(number)}/${page.page}`} alt={`${number} page ${page.page}`} width={page.width} height={page.height} className="block h-auto w-full" />
            {marked
              .filter((f) => f.page === page.page)
              .map((f) => (
                <span
                  key={`${f.key}-${f.box.x}`}
                  data-testid={`highlight-${f.key}`}
                  title={`${f.label}: ${f.text}`}
                  className="pointer-events-none absolute rounded-[2px] outline-2 outline-offset-2 outline-[#e0701b]"
                  style={{
                    left: `${(f.box.x / page.width) * 100}%`,
                    top: `${(f.box.y / page.height) * 100}%`,
                    width: `${(f.box.width / page.width) * 100}%`,
                    height: `${(f.box.height / page.height) * 100}%`,
                  }}
                />
              ))}
          </div>
        ))}
      </div>
    </div>
  )
}
