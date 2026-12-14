// Renders the DMS preview pages for the documents the demo stories open in Chromium, and
// records the pixel box of every value from the rendered layout. A datasheet page carries the
// model's datasheet values, a vendor document its cover and the equipment it covers, and a
// P&ID page is the sheet the P&ID generator drew, the one the P&ID app serves.
// The PNGs go to apps/docs/previews/.
import { mkdirSync, rmSync } from "node:fs"
import { join } from "node:path"
import { chromium } from "playwright"

import { attributeDefs, datasheetRows, type DatasheetRow } from "./derive.ts"
import { repoRoot, type LoadedModel } from "./load.ts"
import type { DemoStory, DocumentRecord, PidTagRecord, RegisterRecord } from "./model.ts"
import type { DocsPreview, DocsPreviewField } from "./seed.ts"

/** Document types with a page generator of their own (P&IDs come from the P&ID generator). */
const VENDOR_TYPES = new Set(["Vendor manual", "Vendor data book"])

/**
 * The documents the demo stories open (demo-stories.json): every document a story names, and
 * the datasheet and P&ID of every tag it names. Names are found anywhere in a story, so a
 * story that gains a tag or a document gains its preview on the next build.
 */
export function storyDocuments(stories: DemoStory[], datasheetOf: Map<string, string>, pidOf: Map<string, string>, documents: Set<string>): string[] {
  const found = new Set<string>()
  const walk = (value: unknown): void => {
    if (typeof value === "string") {
      if (documents.has(value)) found.add(value)
      const sheet = datasheetOf.get(value)
      if (sheet) found.add(sheet)
      const pid = pidOf.get(value)
      if (pid && datasheetOf.has(value)) found.add(pid)
    } else if (Array.isArray(value)) value.forEach(walk)
    else if (value && typeof value === "object") Object.values(value).forEach(walk)
  }
  walk(stories)
  return [...found].sort()
}

export const previewDir = join(repoRoot, "apps/docs/previews")
const SCALE = 1.5

interface Page {
  html: string
  width: number
  height: number
  /** Boxes known before rendering, in page units; the rest are read from data-key elements. */
  boxes?: Array<Omit<DocsPreviewField, "page">>
}

/** A drawing the P&ID generator drew (derive.ts buildPid). */
export interface GeneratedSheet {
  number: string
  svg: string
  width: number
  height: number
  hotspots: Array<{ tag: string; pidTag: string; box: DocsPreviewField["box"] }>
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!)
/** A value whose box is recorded. `key` is unique within the document. */
const field = (key: string, label: string, text: string) =>
  `<span data-key="${esc(key)}" data-label="${esc(label)}">${esc(text)}</span>`

const BASE_CSS = `
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { font-family: "Liberation Sans", Arial, sans-serif; color: #111; background: #fff; }
  table { border-collapse: collapse; width: 100%; }
  td, th { border: 1px solid #222; padding: 4px 6px; font-size: 13px; vertical-align: middle; text-align: left; }
  th { background: #e8e8e8; font-weight: bold; font-size: 12px; }
`

// ---- equipment datasheet ---------------------------------------------------

const SECTIONS: Array<[string, string[]]> = [
  ["OPERATING CONDITIONS", ["suction_pressure_barg", "discharge_pressure_barg", "flow_m3h", "flow_msm3d", "duty_kw", "speed_rpm"]],
  ["DESIGN CONDITIONS", ["design_pressure_barg", "design_temperature_c", "volume_m3", "capacity_t", "size_dn", "service"]],
  ["ELECTRICAL", ["rated_power_kw", "voltage_kv", "rating_mva", "signal", "range"]],
  ["CONSTRUCTION", ["material", "dry_weight_t", "diameter_mm", "length_m", "mbl_kn"]],
  ["SITE CONDITIONS", ["water_depth_m"]],
]

function datasheetPage(doc: DocumentRecord, rows: DatasheetRow[], record: RegisterRecord | undefined, pid: PidTagRecord | undefined, vendorTag: string, className: string): Page {
  const byKey = new Map(rows.map((r) => [r.key, r]))
  const placed = new Set<string>()
  let item = 0
  const sectionHtml = [...SECTIONS, ["OTHER DATA", rows.map((r) => r.key)] as [string, string[]]]
    .map(([title, keys]) => {
      const sectionRows = keys.filter((k) => byKey.has(k) && !placed.has(k)).map((k) => byKey.get(k)!)
      if (!sectionRows.length) return ""
      for (const r of sectionRows) placed.add(r.key)
      return `<tr><th colspan="4" class="section">${title}</th></tr>${sectionRows
        .map(
          (r) =>
            `<tr><td class="item">${++item}</td><td>${esc(r.label)}</td><td class="unit">${esc(r.unit ?? "")}</td><td class="value">${field(r.key, r.label, r.text)}</td></tr>`
        )
        .join("")}`
    })
    .join("")

  const revisions = [...doc.revisions]
    .reverse()
    .map((r) => `<tr><td>${esc(r.revision)}</td><td>${esc(r.date)}</td><td>${esc(r.change)}</td><td>${esc(r.status)}</td></tr>`)
    .join("")
  const service = doc.title.replace(/^Datasheet,\s*/, "")
  const general: Array<[string, string, string]> = [
    ["tag", "Tag No.", record?.tag ?? doc.tags[0] ?? ""],
    ["service", "Service", service],
    ["vendor", "Manufacturer", doc.originator],
    ["vendor_tag", "Manufacturer tag", vendorTag],
    ["equipment_class", "Equipment class", className],
    ["subsystem", "Sub-system", doc.subsystem],
    ["pid", "P&ID", pid?.drawing ?? ""],
    ["area", "Area", doc.area],
  ]
  const generalHtml = []
  for (let i = 0; i < general.length; i += 2) {
    const [a, b] = [general[i]!, general[i + 1]]
    generalHtml.push(
      `<tr><td class="label">${a[1]}</td><td>${field(a[0], a[1], a[2])}</td>${
        b ? `<td class="label">${b[1]}</td><td>${field(b[0], b[1], b[2])}</td>` : "<td></td><td></td>"
      }</tr>`
    )
  }

  const width = 1000
  const height = 1414
  return {
    width,
    height,
    html: `<!doctype html><html><head><style>${BASE_CSS}
      .page { width: ${width}px; height: ${height}px; padding: 40px 44px; display: flex; flex-direction: column; gap: 14px; }
      .head td { height: 34px; }
      .logo { font-size: 20px; font-weight: bold; letter-spacing: 0.5px; width: 30%; }
      .title { text-align: center; font-size: 19px; font-weight: bold; }
      .title small { display: block; font-size: 14px; font-weight: normal; margin-top: 4px; }
      .label { background: #f3f3f3; width: 16%; font-size: 12px; }
      .item { width: 44px; text-align: center; }
      .unit { width: 90px; }
      .value { width: 32%; font-size: 14px; }
      .section { background: #d9d9d9; }
      .notes { border: 1px solid #222; padding: 6px 8px; font-size: 12px; min-height: 110px; }
      .revs { margin-top: auto; }
      .foot { font-size: 11px; display: flex; justify-content: space-between; }
    </style></head><body><div class="page">
      <table class="head"><tr>
        <td class="logo" rowspan="3">${esc(doc.originator.toUpperCase())}</td>
        <td class="title" rowspan="3">EQUIPMENT DATASHEET<small>${esc(className.toUpperCase())}</small></td>
        <td class="label">Doc. No.</td><td>${field("document", "Document number", doc.number)}</td></tr>
        <tr><td class="label">Revision</td><td>${field("revision", "Revision", doc.revision)}</td></tr>
        <tr><td class="label">Date / Sheet</td><td>${esc(doc.revision_date)} &nbsp; 1 of 1</td></tr>
      </table>
      <table>${generalHtml.join("")}</table>
      <table><tr><th>Item</th><th>Description</th><th>Unit</th><th>Value</th></tr>${sectionHtml}</table>
      <div class="notes"><b>NOTES</b><br>1. Pressures are gauge unless stated otherwise.<br>2. Values apply to the revision shown in the title block.</div>
      <table class="revs"><tr><th style="width:60px">Rev</th><th style="width:110px">Date</th><th>Description</th><th style="width:200px">Status</th></tr>${revisions}</table>
      <div class="foot"><span>${esc(doc.number)}</span><span>Rev ${esc(doc.revision)}</span></div>
    </div></body></html>`,
  }
}

// ---- vendor document (manual, data book) -------------------------------------

/** Rows of the equipment list that fit one A4 page under the title block. */
const COVERED_ROWS = 40

function vendorPage(doc: DocumentRecord, register: Map<string, RegisterRecord>): Page {
  const covered = doc.tags.slice(0, COVERED_ROWS)
  const more = doc.tags.length - covered.length
  const equipment = covered
    .map((tag, i) => `<tr><td class="item">${i + 1}</td><td>${field(tag, "Tag", tag)}</td><td>${esc(register.get(tag)?.description ?? "")}</td></tr>`)
    .join("")
  const revisions = [...doc.revisions]
    .reverse()
    .map((r) => `<tr><td>${esc(r.revision)}</td><td>${esc(r.date)}</td><td>${esc(r.change)}</td><td>${esc(r.status)}</td></tr>`)
    .join("")
  const width = 1000
  const height = 1414
  return {
    width,
    height,
    html: `<!doctype html><html><head><style>${BASE_CSS}
      .page { width: ${width}px; height: ${height}px; padding: 40px 44px; display: flex; flex-direction: column; gap: 14px; }
      .head td { height: 34px; }
      .logo { font-size: 20px; font-weight: bold; letter-spacing: 0.5px; width: 30%; }
      .title { text-align: center; font-size: 19px; font-weight: bold; }
      .title small { display: block; font-size: 14px; font-weight: normal; margin-top: 4px; }
      .label { background: #f3f3f3; width: 16%; font-size: 12px; }
      .item { width: 44px; text-align: center; }
      .section { background: #d9d9d9; }
      td { font-size: 12.5px; padding: 3px 6px; }
      .revs { margin-top: auto; }
      .foot { font-size: 11px; display: flex; justify-content: space-between; }
    </style></head><body><div class="page">
      <table class="head"><tr>
        <td class="logo" rowspan="3">${esc(doc.originator.toUpperCase())}</td>
        <td class="title" rowspan="3">${esc(doc.type.toUpperCase())}<small>${esc(doc.title)}</small></td>
        <td class="label">Doc. No.</td><td>${field("document", "Document number", doc.number)}</td></tr>
        <tr><td class="label">Revision</td><td>${field("revision", "Revision", doc.revision)}</td></tr>
        <tr><td class="label">Date</td><td>${esc(doc.revision_date)}</td></tr>
      </table>
      <table>
        <tr><td class="label">Status</td><td>${field("status", "Status", doc.status)}</td><td class="label">Discipline</td><td>${esc(doc.discipline)}</td></tr>
        <tr><td class="label">Sub-system</td><td>${esc(doc.subsystem)}</td><td class="label">Area</td><td>${esc(doc.area)}</td></tr>
      </table>
      <table><tr><th colspan="3" class="section">EQUIPMENT COVERED BY THIS DOCUMENT</th></tr><tr><th>Item</th><th style="width:30%">Tag No.</th><th>Description</th></tr>${equipment}${
        more > 0 ? `<tr><td></td><td colspan="2">and ${more} more tag${more > 1 ? "s" : ""} listed in the document index</td></tr>` : ""
      }</table>
      <table class="revs"><tr><th style="width:60px">Rev</th><th style="width:110px">Date</th><th>Description</th><th style="width:200px">Status</th></tr>${revisions}</table>
      <div class="foot"><span>${esc(doc.number)}</span><span>Rev ${esc(doc.revision)}</span></div>
    </div></body></html>`,
  }
}

// ---- P&ID sheet ------------------------------------------------------------

/** The sheet the P&ID app serves, as the DMS's page: same SVG, tags boxed where the generator placed their hotspots. */
function pidPage(sheet: GeneratedSheet): Page {
  return {
    width: sheet.width,
    height: sheet.height,
    html: `<!doctype html><html><head><style>* { margin: 0; padding: 0; } svg { display: block; }</style></head><body>${sheet.svg}</body></html>`,
    boxes: sheet.hotspots.map((h) => ({ key: h.tag, label: "Tag", text: h.pidTag, box: h.box })),
  }
}

// ---- render ----------------------------------------------------------------

export async function renderPreviews(model: LoadedModel, sheets: GeneratedSheet[]): Promise<DocsPreview[]> {
  const r = model.records
  const defs = attributeDefs(r["ecl.json"], r["data-dictionary.json"])
  const docs = new Map(r["document-register.json"].map((d) => [d.number, d]))
  const register = new Map(r["asset-register.json"].map((x) => [x.tag, x]))
  const classes = new Map(r["ecl.json"].map((c) => [c.equipment_class, c.name]))
  const pidByTag = new Map(r["pid-tags.json"].map((p) => [p.tag, p]))
  const need = (number: string) => {
    const doc = docs.get(number)
    if (!doc) throw new Error(`preview document ${number} is not in the document register`)
    return doc
  }

  const datasheets = new Map(r["datasheets.json"].map((d) => [d.document, d]))
  const numbers = storyDocuments(
    r["demo-stories.json"],
    new Map(r["datasheets.json"].map((d) => [d.tag, d.document])),
    new Map(r["pid-tags.json"].map((p) => [p.tag, p.drawing])),
    new Set(docs.keys())
  )
  const jobs: Array<{ doc: DocumentRecord; pages: Page[] }> = []
  for (const number of numbers) {
    const doc = need(number)
    const sheet = datasheets.get(number)
    if (sheet) {
      const tag = sheet.tag
      jobs.push({ doc, pages: [datasheetPage(doc, datasheetRows(sheet, defs), register.get(tag), pidByTag.get(tag), sheet.vendor_tag, classes.get(sheet.equipment_class) ?? sheet.equipment_class)] })
    } else if (VENDOR_TYPES.has(doc.type)) {
      jobs.push({ doc, pages: [vendorPage(doc, register)] })
    } else {
      // A P&ID previews as the sheet the P&ID generator drew; a drawing it has not drawn yet, and
      // any other type without a page generator, stays "Preview not generated" in the DMS.
      const drawn = sheets.find((s) => s.number === number)
      if (drawn) jobs.push({ doc, pages: [pidPage(drawn)] })
    }
  }

  rmSync(previewDir, { recursive: true, force: true })
  mkdirSync(previewDir, { recursive: true })
  const browser = await chromium.launch()
  try {
    const context = await browser.newContext({ deviceScaleFactor: SCALE, viewport: { width: 1414, height: 1414 } })
    const page = await context.newPage()
    const previews: DocsPreview[] = []
    for (const job of jobs) {
      const pages: DocsPreview["pages"] = []
      const fields: DocsPreviewField[] = []
      for (const [index, p] of job.pages.entries()) {
        const number = index + 1
        await page.setViewportSize({ width: p.width, height: p.height })
        await page.setContent(p.html, { waitUntil: "load" })
        const file = `${job.doc.number}-${number}.png`
        await page.screenshot({ path: join(previewDir, file), clip: { x: 0, y: 0, width: p.width, height: p.height } })
        pages.push({ page: number, file, width: Math.round(p.width * SCALE), height: Math.round(p.height * SCALE) })
        const measured = await page.$$eval("[data-key]", (els) =>
          els.map((el) => {
            const b = el.getBoundingClientRect()
            return { key: el.getAttribute("data-key")!, label: el.getAttribute("data-label")!, text: el.textContent ?? "", box: { x: b.x, y: b.y, width: b.width, height: b.height } }
          })
        )
        for (const b of [...(p.boxes ?? []), ...measured]) {
          if (!b.text) continue
          const x = Math.floor(b.box.x * SCALE)
          const y = Math.floor(b.box.y * SCALE)
          const box = { x, y, width: Math.ceil((b.box.x + b.box.width) * SCALE) - x, height: Math.ceil((b.box.y + b.box.height) * SCALE) - y }
          fields.push({ page: number, key: b.key, label: b.label, text: b.text, box })
        }
      }
      previews.push({ document: job.doc.number, revision: job.doc.revision, pages, fields })
    }
    return previews
  } finally {
    await browser.close()
  }
}
