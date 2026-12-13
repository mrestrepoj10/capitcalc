// Renders the DMS preview pages for the documents on the demo path (equipment datasheets
// and their P&IDs) from the seed values, in Chromium, and records the pixel box of every
// value from the rendered layout. The PNGs go to apps/docs/previews/.
import { mkdirSync, rmSync } from "node:fs"
import { join } from "node:path"
import { chromium } from "playwright"

import { attributeDefs, datasheetRows, pidRows, type DatasheetRow } from "./derive.ts"
import { repoRoot, type LoadedModel } from "./load.ts"
import type { DocumentRecord, PidTagRecord, RegisterRecord } from "./model.ts"
import type { DocsPreview, DocsPreviewField } from "./seed.ts"

/** Tags whose datasheet and P&ID get a generated preview. */
export const PREVIEW_TAGS = ["SCS-P-2101A", "SCS-P-2101B"]

export const previewDir = join(repoRoot, "apps/docs/previews")
const SCALE = 1.5

interface Page {
  html: string
  width: number
  height: number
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
    ["pid", "P&ID", pid ? `${pid.drawing} sh. ${pid.sheet ?? "-"}` : ""],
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

// ---- P&ID sheet ------------------------------------------------------------

const ROWS = "ABCDEFGH"
const COLS = 12

function symbol(kind: string, x: number, y: number): string {
  switch (kind) {
    case "pump":
      return `<circle cx="${x}" cy="${y}" r="24" class="sym"/><path d="M${x - 24} ${y + 4} L${x + 20} ${y - 14} M${x} ${y - 24} L${x + 30} ${y - 24}" class="ln"/>`
    case "pump_motor":
    case "compressor_motor":
      return `<circle cx="${x}" cy="${y}" r="20" class="sym"/><text x="${x}" y="${y + 6}" class="mark">M</text>`
    case "instrument":
      return `<circle cx="${x}" cy="${y}" r="20" class="sym"/><line x1="${x - 20}" y1="${y}" x2="${x + 20}" y2="${y}" class="ln"/>`
    case "line":
      return `<path d="M${x - 70} ${y} L${x + 70} ${y} M${x + 60} ${y - 6} L${x + 70} ${y} L${x + 60} ${y + 6}" class="pipe"/>`
    case "connector":
    case "hv_connector":
      return `<path d="M${x - 14} ${y - 10} L${x - 14} ${y + 10} L${x} ${y} Z M${x + 14} ${y - 10} L${x + 14} ${y + 10} L${x} ${y} Z" class="sym"/>`
    case "module":
      return `<rect x="${x - 90}" y="${y - 50}" width="180" height="100" class="mod"/>`
    default:
      return `<rect x="${x - 22}" y="${y - 16}" width="44" height="32" class="sym"/>`
  }
}

function pidPages(doc: DocumentRecord, tags: PidTagRecord[], register: Map<string, RegisterRecord>, defs: ReturnType<typeof attributeDefs>): Page[] {
  // The zoned drawing area sits above a strip that holds the equipment data and the
  // title block, so no symbol placed by its grid reference is ever covered.
  const width = 1414
  const height = 1100
  const margin = 40
  const strip = 170
  const cellW = (width - 2 * margin) / COLS
  const cellH = (height - 2 * margin - strip) / ROWS.length
  const sheets = Math.max(1, ...tags.map((t) => t.sheet ?? 1))
  const pages: Page[] = []

  for (let sheet = 1; sheet <= sheets; sheet++) {
    const onSheet = tags.filter((t) => (t.sheet ?? 1) === sheet && t.grid)
    const at = (t: PidTagRecord) => {
      const row = ROWS.indexOf(t.grid![0]!)
      const col = Number(t.grid!.slice(1)) - 1
      return { x: margin + (col + 0.5) * cellW, y: margin + (row + 0.5) * cellH }
    }
    const ordered = [...onSheet].sort((a, b) => at(a).x - at(b).x || at(a).y - at(b).y)
    const process = ordered
      .filter((t) => t.kind !== "module")
      .map((t, i, list) => {
        const next = list[i + 1]
        if (!next) return ""
        const [p, q] = [at(t), at(next)]
        return `<path d="M${p.x} ${p.y} L${q.x} ${p.y} L${q.x} ${q.y}" class="${t.kind === "instrument" || next.kind === "instrument" ? "sig" : "pipe"}"/>`
      })
      .join("")

    const svg = ordered
      .map((t) => {
        const { x, y } = at(t)
        const labelY = t.kind === "module" ? y - 58 : t.kind === "line" ? y - 12 : y + 42
        return `${symbol(t.kind, x, y)}`.concat(
          `<foreignObject x="${x - 110}" y="${labelY - 16}" width="220" height="22"><div class="tag">${field(t.tag, "Tag", t.pid_tag)}</div></foreignObject>`
        )
      })
      .join("")

    const equipment = onSheet.filter((t) => Object.keys(t.data).length && !["line", "connector", "hv_connector", "instrument"].includes(t.kind))
    const callouts = equipment
      .map((t) => {
        const rows = pidRows(t, defs)
          .map((r) => `<tr><td>${esc(r.label)}</td><td class="v">${field(`${t.tag}:${r.key}`, r.label, r.text)}</td><td>${esc(r.unit ?? "")}</td></tr>`)
          .join("")
        const desc = register.get(t.tag)?.description ?? t.kind
        return `<div class="callout"><div class="ct">${esc(t.pid_tag)} &nbsp; ${esc(desc.toUpperCase())}</div><table>${rows}</table></div>`
      })
      .join("")

    const ruler = (vertical: boolean) =>
      (vertical ? [...ROWS] : Array.from({ length: COLS }, (_, i) => String(i + 1)))
        .map((label, i) =>
          vertical
            ? `<text x="${margin / 2}" y="${margin + (i + 0.5) * cellH + 5}" class="zone">${label}</text><text x="${width - margin / 2}" y="${margin + (i + 0.5) * cellH + 5}" class="zone">${label}</text>`
            : `<text x="${margin + (i + 0.5) * cellW}" y="${margin / 2 + 5}" class="zone">${label}</text><text x="${margin + (i + 0.5) * cellW}" y="${height - strip - margin / 2 + 5}" class="zone">${label}</text>`
        )
        .join("")

    pages.push({
      width,
      height,
      html: `<!doctype html><html><head><style>${BASE_CSS}
        .page { position: relative; width: ${width}px; height: ${height}px; }
        svg { position: absolute; inset: 0; }
        .frame { fill: none; stroke: #111; stroke-width: 2; }
        .zone { font-size: 13px; text-anchor: middle; fill: #111; }
        .sym { fill: #fff; stroke: #111; stroke-width: 2; }
        .ln { fill: none; stroke: #111; stroke-width: 1.5; }
        .pipe { fill: none; stroke: #111; stroke-width: 2.2; }
        .sig { fill: none; stroke: #111; stroke-width: 1.2; stroke-dasharray: 8 4; }
        .mod { fill: none; stroke: #555; stroke-width: 1.5; stroke-dasharray: 12 6; }
        .mark { font-size: 18px; font-weight: bold; text-anchor: middle; }
        .tag { text-align: center; font-size: 13px; font-weight: bold; }
        .tag span { background: #fff; padding: 0 2px; }
        .callouts { position: absolute; left: ${margin}px; bottom: ${margin}px; display: flex; gap: 12px; }
        .callout { border: 1.5px solid #111; background: #fff; width: 270px; }
        .callout td { border: none; border-top: 1px solid #999; font-size: 12px; padding: 2px 6px; }
        .callout .v { text-align: right; font-weight: bold; }
        .ct { font-size: 12px; font-weight: bold; padding: 4px 6px; }
        .tb { position: absolute; right: ${margin}px; bottom: ${margin}px; width: 500px; background: #fff; }
        .tb td { font-size: 12px; }
        .tb .big { font-size: 15px; font-weight: bold; }
      </style></head><body><div class="page">
        <svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
          <rect x="${margin}" y="${margin}" width="${width - 2 * margin}" height="${height - 2 * margin - strip}" class="frame"/>
          <rect x="4" y="4" width="${width - 8}" height="${height - 8}" class="frame"/>
          ${ruler(false)}${ruler(true)}${process}${svg}
        </svg>
        <div class="callouts">${callouts}</div>
        <table class="tb">
          <tr><td colspan="2" class="big">PIPING AND INSTRUMENTATION DIAGRAM</td></tr>
          <tr><td colspan="2">${esc(doc.title.replace(/^Piping and instrumentation diagram,\s*/, "").toUpperCase())}</td></tr>
          <tr><td style="width:50%">Drawing No.<br>${field("document", "Document number", doc.number)}</td><td>Rev ${field("revision", "Revision", doc.revision)} &nbsp; Sheet ${sheet} of ${sheets}</td></tr>
          <tr><td>${esc(doc.originator)}</td><td>${esc(doc.status)} ${esc(doc.revision_date)}</td></tr>
        </table>
      </div></body></html>`,
    })
  }
  return pages
}

// ---- render ----------------------------------------------------------------

export async function renderPreviews(model: LoadedModel): Promise<DocsPreview[]> {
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

  const jobs: Array<{ doc: DocumentRecord; pages: Page[] }> = []
  const drawings = new Set<string>()
  for (const tag of PREVIEW_TAGS) {
    const sheet = r["datasheets.json"].find((d) => d.tag === tag)
    if (!sheet) throw new Error(`no datasheet values for preview tag ${tag}`)
    const pid = pidByTag.get(tag)
    jobs.push({
      doc: need(sheet.document),
      pages: [datasheetPage(need(sheet.document), datasheetRows(sheet, defs), register.get(tag), pid, sheet.vendor_tag, classes.get(sheet.equipment_class) ?? sheet.equipment_class)],
    })
    if (pid) drawings.add(pid.drawing)
  }
  for (const number of drawings) {
    jobs.push({ doc: need(number), pages: pidPages(need(number), r["pid-tags.json"].filter((p) => p.drawing === number), register, defs) })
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
        const boxes = await page.$$eval("[data-key]", (els) =>
          els.map((el) => {
            const b = el.getBoundingClientRect()
            return { key: el.getAttribute("data-key")!, label: el.getAttribute("data-label")!, text: el.textContent ?? "", x: b.x, y: b.y, w: b.width, h: b.height }
          })
        )
        for (const b of boxes) {
          if (!b.text) continue
          const x = Math.floor(b.x * SCALE)
          const y = Math.floor(b.y * SCALE)
          fields.push({
            page: number,
            key: b.key,
            label: b.label,
            text: b.text,
            box: { x, y, width: Math.ceil((b.x + b.w) * SCALE) - x, height: Math.ceil((b.y + b.h) * SCALE) - y },
          })
        }
      }
      previews.push({ document: job.doc.number, revision: job.doc.revision, pages, fields })
    }
    return previews
  } finally {
    await browser.close()
  }
}
