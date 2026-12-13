// Generates SmartPlant P&ID sheets as SVG from the model's P&ID tag list. Pure: tag records
// in, SVG text and hotspot boxes out. A drawing is generated only when a template knows it;
// a template places every tag on the drawing by its role and fails on a tag it cannot place,
// so a model change shows up as a build error instead of a silently missing symbol.
import type { DocumentRecord, PidTagRecord } from "./model.ts"

export interface Box {
  x: number
  y: number
  width: number
  height: number
}

export interface PidHotspot {
  tag: string
  pidTag: string
  box: Box
}

export interface PidSheet {
  svg: string
  width: number
  height: number
  hotspots: PidHotspot[]
  /** Pairs of plant tags joined on the drawing (pipe, signal or lead). */
  connections: Array<[string, string]>
}

export interface DrawingInput {
  doc: DocumentRecord
  items: PidTagRecord[]
  /** Register description by plant tag, for equipment data and labels. */
  descriptions: Map<string, string>
  /** Attribute label and unit by key, for the equipment data blocks. */
  attribute: (key: string) => { label: string; unit: string | null }
}

/** Which drawings have a template. Add a drawing here when its template exists. */
export const TEMPLATES: Record<string, (input: DrawingInput) => PidSheet> = {
  "JIC-SCS-PR-PID-2101": liquidPumpModule,
  "JIC-SCS-PR-PID-2102": liquidPumpModule,
}

// ---- drawing primitives ----------------------------------------------------

const W = 1400
const H = 900
/** The sheet's zone grid: numbered columns, lettered rows, inside a 20-unit border. */
const ZONE_COLS = 8
const ZONE_ROWS = "ABCDEF"
const zoneW = (W - 40) / ZONE_COLS
const zoneH = (H - 40) / ZONE_ROWS.length

/** The zone locator (row letter, column number, e.g. "D4") of a box's centre on a generated sheet. */
export function gridOf(box: Box): string {
  const col = Math.min(ZONE_COLS, Math.max(1, Math.floor((box.x + box.width / 2 - 20) / zoneW) + 1))
  const row = Math.min(ZONE_ROWS.length - 1, Math.max(0, Math.floor((box.y + box.height / 2 - 20) / zoneH)))
  return `${ZONE_ROWS[row]}${col}`
}
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!)
/** Arial caps and digits run about 0.62 em wide. */
const textWidth = (text: string, size: number) => Math.ceil(text.length * size * 0.62)
const pad = (b: Box, p: number): Box => ({ x: b.x - p, y: b.y - p, width: b.width + 2 * p, height: b.height + 2 * p })
const union = (...boxes: Box[]): Box => {
  const x = Math.min(...boxes.map((b) => b.x))
  const y = Math.min(...boxes.map((b) => b.y))
  return {
    x,
    y,
    width: Math.max(...boxes.map((b) => b.x + b.width)) - x,
    height: Math.max(...boxes.map((b) => b.y + b.height)) - y,
  }
}
const path = (d: string, cls: string) => `<path d="${d}" class="${cls}"/>`
/** `field` marks a value whose box the DMS preview records (render.ts reads data-key). */
const text = (x: number, y: number, s: string, cls: string, anchor: "start" | "middle" | "end" = "start", field?: { key: string; label: string }) =>
  `<text x="${x}" y="${y}" class="${cls}" text-anchor="${anchor}"${field ? ` data-key="${esc(field.key)}" data-label="${esc(field.label)}"` : ""}>${esc(s)}</text>`

/** A label of one or two lines; its box is the hotspot when the symbol is small. */
function label(x: number, y: number, lines: string[], anchor: "start" | "middle" = "start") {
  const [first, ...rest] = lines
  const widths = [textWidth(first!, 11), ...rest.map((l) => textWidth(l, 8.5))]
  const width = Math.max(...widths)
  const left = anchor === "middle" ? x - width / 2 : x
  return {
    svg: text(x, y, first!, "eq", anchor) + rest.map((l, i) => text(x, y + 11 * (i + 1), l, "sub", anchor)).join(""),
    box: { x: left, y: y - 10, width, height: 13 + 11 * rest.length },
  }
}

// ---- the liquid pump module template ----------------------------------------

/** A tag's role on the sheet: the native tag without its module letter, or a line by service and size. */
function roleOf(item: PidTagRecord, lines: PidTagRecord[]): string {
  if (item.kind === "line") {
    const service = String(item.data.service ?? "")
    const size = String(item.data.size_dn ?? "")
    const same = lines.filter((l) => l.data.service === item.data.service && l.data.size_dn === item.data.size_dn)
    const order = same.map((l) => l.tag).sort().indexOf(item.tag) + 1
    return `line:${service}-${size}${same.length > 1 ? `#${order}` : ""}`
  }
  return item.pid_tag.replace(/[A-Z]$/, "")
}

function liquidPumpModule(input: DrawingInput): PidSheet {
  const lines = input.items.filter((i) => i.kind === "line")
  const byRole = new Map<string, PidTagRecord>()
  for (const item of input.items) {
    const role = roleOf(item, lines)
    if (byRole.has(role)) throw new Error(`${input.doc.number}: two tags take role ${role}`)
    byRole.set(role, item)
  }
  const used = new Set<string>()
  const item = (role: string) => {
    const found = byRole.get(role)
    if (!found) throw new Error(`${input.doc.number}: no tag for role ${role} of the liquid pump module template`)
    used.add(role)
    return found
  }
  const desc = (role: string) => input.descriptions.get(item(role).tag) ?? item(role).kind.replace(/_/g, " ")

  const Y = 470 // main process line
  const B = { x: 150, y: 170, right: 1250, bottom: 730 } // module boundary
  const art: string[] = [] // pipes, leads and symbols that are not hotspots
  const hotspots: PidHotspot[] = []
  const links: Array<[string, string]> = []
  const hot = (role: string, svg: string, box: Box, linked: string[] = []) => {
    const it = item(role)
    art.push(svg)
    hotspots.push({ tag: it.tag, pidTag: it.pid_tag, box: pad(box, 3) })
    for (const other of linked) links.push([it.tag, item(other).tag])
  }

  // Instrument bubble on a dashed leader. The leader runs from `to` to the bubble edge.
  const bubble = (role: string, cx: number, cy: number, to: Array<[number, number]>, linked: string[]) => {
    const tag = item(role).pid_tag
    const [, letters, number] = /^([A-Z]+)-(.+)$/.exec(tag)!
    const leader = to.length ? path(`M${cx} ${cy} ${to.map(([x, y]) => `L${x} ${y}`).join(" ")}`, "sig") : ""
    hot(
      role,
      `${leader}<circle cx="${cx}" cy="${cy}" r="16" class="inst"/><line x1="${cx - 16}" y1="${cy}" x2="${cx + 16}" y2="${cy}" class="thin"/>` +
        text(cx, cy - 3, letters!, "it", "middle") +
        text(cx, cy + 10, number!, "it", "middle"),
      { x: cx - 17, y: cy - 17, width: 34, height: 34 },
      linked
    )
  }
  // Two-way valve body on a horizontal or vertical run.
  const valveBody = (x: number, y: number, vertical = false, filled = false) =>
    vertical
      ? path(`M${x - 8} ${y - 10} L${x + 8} ${y - 10} L${x - 8} ${y + 10} L${x + 8} ${y + 10} Z`, filled ? "sym" : "equip")
      : path(`M${x - 10} ${y - 8} L${x - 10} ${y + 8} L${x + 10} ${y - 8} L${x + 10} ${y + 8} Z`, filled ? "sym" : "equip")
  const tagText = (role: string, x: number, y: number, anchor: "start" | "middle" = "middle") => label(x, y, [item(role).pid_tag], anchor)
  const flow = (x: number, y: number, dir: "r" | "l" | "u" | "d") => {
    const d = { r: `M${x - 7} ${y - 5} L${x + 3} ${y} L${x - 7} ${y + 5} Z`, l: `M${x + 7} ${y - 5} L${x - 3} ${y} L${x + 7} ${y + 5} Z`, u: `M${x - 5} ${y + 7} L${x} ${y - 3} L${x + 5} ${y + 7} Z`, d: `M${x - 5} ${y - 7} L${x} ${y + 3} L${x + 5} ${y - 7} Z` }[dir]
    return path(d, "sym")
  }
  const lineLabel = (role: string, x: number, y: number, d: string, linked: string[], cls = "line") => {
    const l = label(x, y, [item(role).pid_tag])
    hot(role, path(d, cls) + l.svg, l.box, linked)
  }

  // Module boundary and its tag.
  art.push(`<rect x="${B.x}" y="${B.y}" width="${B.right - B.x}" height="${B.bottom - B.y}" class="module"/>`)
  {
    const l = label(B.x + 12, B.y + 20, [item("LM-2100").pid_tag, desc("LM-2100").toUpperCase()])
    hot("LM-2100", l.svg, l.box, ["P-2101", "PM-2101"])
  }

  // Suction: tie-in connector at the boundary, isolation valve, injection and recycle tees.
  art.push(path(`M30 ${Y} H${B.x - 9}`, "line"), flow(70, Y, "r"), text(34, Y - 10, "SUCTION", "note"))
  {
    const x = B.x
    const l = tagText("HC-2102", x, Y + 30)
    hot("HC-2102", path(`M${x - 9} ${Y - 9} L${x} ${Y} L${x - 9} ${Y + 9} Z M${x + 9} ${Y - 9} L${x} ${Y} L${x + 9} ${Y + 9} Z`, "sym") + l.svg, union({ x: x - 10, y: Y - 10, width: 20, height: 20 }, l.box), ["line:PL-250"])
  }
  lineLabel("line:PL-250", 345, Y + 22, `M${B.x + 9} ${Y} H602`, ["XV-2111", "P-2101"])
  art.push(flow(300, Y, "r"))
  // XV-2111 with its actuator and position transmitter.
  {
    const x = 240
    const l = tagText("XV-2111", x, Y + 28)
    hot("XV-2111", valveBody(x, Y) + l.svg, union({ x: x - 11, y: Y - 9, width: 22, height: 18 }, l.box), ["line:PL-250"])
    hot("XA-2111", path(`M${x} ${Y - 8} V${Y - 30}`, "thin") + `<rect x="${x - 11}" y="${Y - 52}" width="22" height="22" class="equip"/>` + text(x, Y - 37, "H", "it", "middle") + text(x + 15, Y - 44, item("XA-2111").pid_tag, "tiny"), { x: x - 12, y: Y - 53, width: 64, height: 24 }, ["XV-2111"])
  }
  bubble("ZT-2111", 180, 385, [[229, Y - 41]], ["XA-2111"])
  bubble("PT-2101", 380, 395, [[380, Y]], ["line:PL-250"])
  bubble("TT-2104", 450, 395, [[450, Y]], ["line:PL-250"])

  // Pump, motor and the pump's own instruments.
  const P = { x: 640, y: Y }
  {
    const l = label(P.x, P.y + 74, [item("P-2101").pid_tag, desc("P-2101").toUpperCase()], "middle")
    hot(
      "P-2101",
      `<circle cx="${P.x}" cy="${P.y}" r="38" class="equip"/>` +
        path(`M${P.x} ${P.y - 38} L${P.x + 36} ${P.y - 12} L${P.x} ${P.y} Z`, "sym") +
        path(`M${P.x - 26} ${P.y + 38} h52 l8 14 h-68 z`, "equip") +
        l.svg,
      union({ x: P.x - 40, y: P.y - 40, width: 80, height: 94 }, l.box),
      ["line:PL-250", "line:PL-200", "PM-2101"]
    )
  }
  const M = { x: 640, y: 320 }
  art.push(path(`M${M.x} ${M.y + 30} V${P.y - 38}`, "shaft"))
  {
    const l = label(M.x + 36, M.y + 30, [item("PM-2101").pid_tag, desc("PM-2101").toUpperCase()])
    hot("PM-2101", `<circle cx="${M.x}" cy="${M.y}" r="30" class="equip"/>` + text(M.x, M.y + 7, "M", "mtext", "middle") + l.svg, union({ x: M.x - 31, y: M.y - 31, width: 62, height: 62 }, l.box), [])
  }
  bubble("TT-2102", 565, 400, [[612, 440]], ["P-2101"])
  bubble("VT-2101", 715, 400, [[668, 440]], ["P-2101"])
  bubble("TT-2103", 640, 588, [[640, P.y + 52]], ["P-2101"])
  bubble("PDT-2101", 735, 575, [[735, 612], [580, 612], [580, Y]], ["P-2101", "line:PL-250", "line:PL-200"])
  art.push(path(`M751 575 H790 V${Y}`, "sig"))
  bubble("TT-2101", 760, 290, [[669, 314]], ["PM-2101"])
  bubble("VT-2102", 592, 262, [[619, 298]], ["PM-2101"])

  // Discharge: check valve, flow, recycle tee, isolation valve, tie-in.
  lineLabel("line:PL-200", 1040, Y + 22, `M${P.x + 38} ${Y} H${B.right - 9}`, ["P-2101", "NRV-2111", "XV-2112", "HC-2103"])
  art.push(flow(880, Y, "r"), flow(1210, Y, "r"))
  bubble("PT-2104", 765, 395, [[765, Y]], ["line:PL-200"])
  {
    const x = 815
    const l = tagText("NRV-2111", x, Y + 28)
    hot("NRV-2111", valveBody(x, Y) + path(`M${x + 10} ${Y - 11} V${Y + 11}`, "thin") + l.svg, union({ x: x - 11, y: Y - 12, width: 22, height: 24 }, l.box), ["line:PL-200"])
  }
  bubble("FT-2101", 870, 395, [[870, Y]], ["line:PL-200"])
  {
    const x = 1010
    const l = tagText("XV-2112", x, Y + 28)
    hot("XV-2112", valveBody(x, Y) + l.svg, union({ x: x - 11, y: Y - 9, width: 22, height: 18 }, l.box), ["line:PL-200"])
    hot("XA-2112", path(`M${x} ${Y - 8} V${Y - 30}`, "thin") + `<rect x="${x - 11}" y="${Y - 52}" width="22" height="22" class="equip"/>` + text(x, Y - 37, "H", "it", "middle") + text(x - 15, Y - 44, item("XA-2112").pid_tag, "tiny", "end"), { x: x - 64, y: Y - 53, width: 76, height: 24 }, ["XV-2112"])
  }
  bubble("ZT-2112", 1065, 385, [[1021, Y - 41]], ["XA-2112"])
  bubble("PT-2102", 1150, 395, [[1150, Y]], ["line:PL-200"])
  art.push(path(`M${B.right + 9} ${Y} H1370`, "line"), flow(1330, Y, "r"), text(1366, Y - 10, "DISCHARGE", "note", "end"))
  {
    const x = B.right
    const l = tagText("HC-2103", x, Y + 30)
    hot("HC-2103", path(`M${x - 9} ${Y - 9} L${x} ${Y} L${x - 9} ${Y + 9} Z M${x + 9} ${Y - 9} L${x} ${Y} L${x + 9} ${Y + 9} Z`, "sym") + l.svg, union({ x: x - 10, y: Y - 10, width: 20, height: 20 }, l.box), ["line:PL-200"])
  }

  // Minimum-flow recycle from the discharge tee back to the suction tee.
  const R = 680
  lineLabel("line:PL-100", 545, R + 22, `M930 ${Y} V${R} H530 V${Y}`, ["line:PL-200", "line:PL-250", "FCV-2113"], "line minor")
  art.push(`<circle cx="930" cy="${Y}" r="3" class="sym"/><circle cx="530" cy="${Y}" r="3" class="sym"/>`, flow(930, 600, "d"), flow(600, R, "l"))
  {
    const x = 760
    const l = tagText("FCV-2113", x, R + 28)
    hot("FCV-2113", valveBody(x, R) + path(`M${x} ${R - 8} V${R - 22} M${x - 12} ${R - 22} A12 10 0 0 1 ${x + 12} ${R - 22} Z`, "equip") + l.svg, union({ x: x - 13, y: R - 33, width: 26, height: 42 }, l.box), ["line:PL-100"])
  }
  bubble("ZT-2113", 820, 625, [[772, R - 26]], ["FCV-2113"])
  bubble("FT-2102", 880, 625, [[880, R]], ["line:PL-100"])
  bubble("PT-2105", 620, 642, [[620, R]], ["line:PL-100"])

  // Stab plate on the boundary: methanol injection and barrier fluid supply.
  {
    const x = B.x
    const l = label(x - 6, 318, [item("MQC-2101").pid_tag], "middle")
    hot("MQC-2101", `<rect x="${x - 14}" y="228" width="28" height="64" class="equip"/>` + path(`M${x - 14} 249 h28 M${x - 14} 270 h28`, "thin") + l.svg, union({ x: x - 15, y: 227, width: 30, height: 66 }, l.box), [])
  }
  art.push(path(`M30 260 H${B.x - 14}`, "minor"), flow(70, 260, "r"), text(34, 250, "BF / MEOH", "note"))
  lineLabel("line:MI-25", 176, 298, `M${B.x + 14} 275 H320 V${Y}`, ["MQC-2101", "line:PL-250", "HV-2106"], "minor")
  art.push(flow(320, 420, "d"))
  {
    const y = 350
    const l = tagText("HV-2106", 338, y + 4, "start")
    hot("HV-2106", valveBody(320, y, true) + l.svg, union({ x: 311, y: y - 11, width: 18, height: 22 }, l.box), ["line:MI-25"])
  }
  lineLabel("line:BF-15#1", 176, 237, `M${B.x + 14} 245 H410`, ["MQC-2101", "HV-2107", "ACC-2101"], "minor")
  {
    const x = 300
    const l = tagText("HV-2107", x, 230)
    hot("HV-2107", valveBody(x, 245) + l.svg, union({ x: x - 11, y: 236, width: 22, height: 18 }, l.box), ["line:BF-15#1"])
  }
  // Barrier fluid accumulator and the line to the motor seal.
  {
    const l = label(430, 330, [item("ACC-2101").pid_tag], "middle")
    hot("ACC-2101", `<rect x="410" y="222" width="40" height="84" rx="18" class="equip"/>` + path("M410 250 h40", "thin") + l.svg, union({ x: 409, y: 221, width: 42, height: 86 }, l.box), [])
  }
  bubble("LT-2101", 372, 306, [[410, 290]], ["ACC-2101"])
  lineLabel("line:BF-15#2", 462, 307, `M450 290 H560 V320 H610`, ["ACC-2101", "PM-2101"], "minor")
  bubble("PT-2103", 490, 360, [[490, 290]], ["line:BF-15#2"])
  bubble("TT-2105", 520, 230, [[520, 290]], ["line:BF-15#2"])

  // Motor power: HV connector on the boundary, cable to the terminal box.
  {
    const l = label(M.x + 18, B.y - 8, [item("EC-2101").pid_tag])
    hot("EC-2101", `<rect x="${M.x - 14}" y="${B.y - 10}" width="28" height="20" class="equip"/>` + path(`M${M.x - 8} ${B.y} h16`, "thin") + l.svg, union({ x: M.x - 15, y: B.y - 11, width: 30, height: 22 }, l.box), ["HVJ-2101"])
  }
  art.push(path(`M${M.x} ${B.y - 10} V140`, "elec"), text(M.x + 8, 146, "HV SUPPLY", "note"))
  {
    const l = label(M.x + 8, 235, [item("HVJ-2101").pid_tag])
    hot("HVJ-2101", path(`M${M.x} ${B.y + 10} V${M.y - 30}`, "elec") + l.svg, union({ x: M.x - 4, y: B.y + 10, width: 8, height: 120 }, l.box), ["PM-2101"])
  }

  // Control pod, its power connector and flying leads.
  const S = { x: 1060, y: 220, w: 120, h: 60 }
  {
    const l = label(S.x + 8, S.y + 24, [item("SCM-2101").pid_tag, "CONTROL POD"])
    hot("SCM-2101", `<rect x="${S.x}" y="${S.y}" width="${S.w}" height="${S.h}" class="equip"/>` + l.svg, { x: S.x, y: S.y, width: S.w, height: S.h }, [])
  }
  {
    const x = 1150
    const l = label(x + 18, B.y - 8, [item("EC-2102").pid_tag])
    hot("EC-2102", `<rect x="${x - 14}" y="${B.y - 10}" width="28" height="20" class="equip"/>` + path(`M${x - 8} ${B.y} h16`, "thin") + l.svg, union({ x: x - 15, y: B.y - 11, width: 30, height: 22 }, l.box), [])
    art.push(path(`M${x} ${B.y - 10} V140`, "lead"), text(x + 8, 146, "CONTROL POWER", "note"))
  }
  lineLabel("FL-2101", 1158, 202, `M1150 ${B.y + 10} V${S.y}`, ["EC-2102", "SCM-2101"], "lead")
  lineLabel("FL-2111", 700, 206, `M${S.x + 15} ${S.y} V212 H240 V${Y - 52}`, ["SCM-2101", "XA-2111"], "lead")
  lineLabel("FL-2112", 1018, 345, `M${S.x + 20} ${S.y + S.h} V330 H1010 V${Y - 52}`, ["SCM-2101", "XA-2112"], "lead")
  lineLabel("FL-2102", 790, 244, `M${S.x} 250 H700 V305 L668 316`, ["SCM-2101", "PM-2101"], "lead")

  const unplaced = [...byRole.keys()].filter((r) => !used.has(r))
  if (unplaced.length) throw new Error(`${input.doc.number}: the template does not place ${unplaced.join(", ")}`)

  const equipment = ["P-2101", "PM-2101", "ACC-2101"].map((r) => item(r))
  return {
    svg: sheet(input, art.join("\n"), equipment),
    width: W,
    height: H,
    hotspots,
    connections: links,
  }
}

// ---- sheet furniture: frame, zones, equipment data, title block --------------

function sheet(input: DrawingInput, body: string, equipment: PidTagRecord[]): string {
  const { doc } = input
  const zones = [
    ...Array.from({ length: ZONE_COLS }, (_, i) => text(20 + (i + 0.5) * zoneW, 14, String(i + 1), "zone", "middle") + text(20 + (i + 0.5) * zoneW, H - 7, String(i + 1), "zone", "middle")),
    ...[...ZONE_ROWS].map((r, i) => text(10, 20 + (i + 0.5) * zoneH + 3, r, "zone", "middle") + text(W - 10, 20 + (i + 0.5) * zoneH + 3, r, "zone", "middle")),
    ...Array.from({ length: ZONE_COLS - 1 }, (_, i) => path(`M${20 + (i + 1) * zoneW} 14 v6 M${20 + (i + 1) * zoneW} ${H - 20} v6`, "thin")),
  ].join("")

  const blocks = equipment
    .map((e, i) => {
      const x = 40 + i * 250
      const rowsHtml = Object.entries(e.data).map(([key, value], j) => {
        const a = input.attribute(key)
        const v = value === null ? "" : `${value}${a.unit ? ` ${a.unit === "C" || a.unit === "degC" ? "°C" : a.unit}` : ""}`
        return text(x, 76 + j * 12, a.label.toUpperCase(), "tbs") + text(x + 226, 76 + j * 12, v, "tbt", "end", { key: `${e.tag}:${key}`, label: a.label })
      })
      return (
        text(x, 46, e.pid_tag, "eq") +
        text(x, 60, (input.descriptions.get(e.tag) ?? e.kind).toUpperCase(), "sub") +
        path(`M${x} 65 h226`, "thin") +
        rowsHtml.join("")
      )
    })
    .join("")

  const title = doc.title.replace(/^[^,]*,\s*/, "")
  const kind = doc.title.split(",")[0]!.toUpperCase()
  const revs = doc.revisions.slice(-4).reverse()
  const tbx = 980
  const tby = 762
  const revTable =
    `<g class="tb"><rect x="620" y="${tby}" width="350" height="110"/>` +
    path(`M620 ${tby + 18} h350 M660 ${tby} v110 M740 ${tby} v110`, "") +
    text(626, tby + 13, "REV", "tbs") + text(666, tby + 13, "DATE", "tbs") + text(746, tby + 13, "DESCRIPTION", "tbs") +
    revs.map((r, i) => text(626, tby + 34 + i * 22, r.revision, "tbt") + text(666, tby + 34 + i * 22, r.date, "tbt") + text(746, tby + 34 + i * 22, r.change.toUpperCase(), "tbt")).join("") +
    `</g>`
  const titleBlock =
    `<g class="tb"><rect x="${tbx}" y="${tby}" width="390" height="110"/>` +
    path(`M${tbx} ${tby + 28} h390 M${tbx} ${tby + 62} h390 M${tbx} ${tby + 86} h390 M${tbx + 200} ${tby + 62} v48`, "") +
    text(tbx + 8, tby + 18, `JIC ${doc.area} · ${doc.subsystem.toUpperCase()}`, "tbh") +
    text(tbx + 8, tby + 42, kind, "tbt") +
    text(tbx + 8, tby + 56, title.toUpperCase(), "tbh") +
    text(tbx + 8, tby + 74, "DWG NO", "tbs") + text(tbx + 50, tby + 76, doc.number, "tbh", "start", { key: "document", label: "Document number" }) +
    text(tbx + 208, tby + 74, "REV", "tbs") + text(tbx + 228, tby + 76, doc.revision, "tbh", "start", { key: "revision", label: "Revision" }) +
    text(tbx + 8, tby + 100, "STATUS", "tbs") + text(tbx + 50, tby + 101, doc.status.toUpperCase(), "tbt") +
    text(tbx + 208, tby + 100, "BY", "tbs") + text(tbx + 228, tby + 101, doc.originator.toUpperCase(), "tbt") +
    `</g>`

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" font-family="Arial, Helvetica, sans-serif">
<style>
.sheet{fill:#fff}.frame{fill:none;stroke:#20262c;stroke-width:1.4}.zone{font-size:9px;fill:#6b737c}
.module{fill:none;stroke:#6b737c;stroke-width:1;stroke-dasharray:12 4 2 4}
.line{fill:none;stroke:#14181c;stroke-width:2.6}.minor{fill:none;stroke:#14181c;stroke-width:1.6}
.thin{fill:none;stroke:#14181c;stroke-width:1}.sig{fill:none;stroke:#14181c;stroke-width:0.9;stroke-dasharray:4 3}
.elec{fill:none;stroke:#14181c;stroke-width:1.2;stroke-dasharray:10 3 2 3}.lead{fill:none;stroke:#14181c;stroke-width:1;stroke-dasharray:6 2 1 2 1 2}
.shaft{stroke:#14181c;stroke-width:3.5}.sym{fill:#14181c;stroke:#14181c;stroke-width:1}
.equip,.inst{fill:#fff;stroke:#14181c;stroke-width:1.6}.inst{stroke-width:1.1}
.it{font-size:8.5px;fill:#14181c}.tiny{font-size:8.5px;fill:#14181c;font-weight:700}.mtext{font-size:19px;font-weight:700;fill:#14181c}
.eq{font-size:11px;font-weight:700;fill:#14181c}.sub{font-size:8.5px;fill:#3b434b}.note{font-size:8.5px;fill:#3b434b;letter-spacing:.4px}
.tb rect,.tb path{fill:none;stroke:#20262c;stroke-width:1}.tbh{font-size:10px;font-weight:700;fill:#14181c}.tbt{font-size:9px;fill:#14181c}.tbs{font-size:7px;fill:#6b737c}
</style>
<rect x="0" y="0" width="${W}" height="${H}" class="sheet"/>
<rect x="20" y="20" width="${W - 40}" height="${H - 40}" class="frame"/>
${zones}
${blocks}
${path(`M20 136 H${W - 20}`, "thin")}
${body}
${revTable}
${titleBlock}
</svg>
`
}
