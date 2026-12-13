#!/usr/bin/env node
// Drives the 3D Model panel (apps/twin) inside the shell beside the register, the DMS and SmartPlant P&ID,
// in Chromium with software WebGL, and checks RFP 3.1's 3D outcomes against the real apps. Then RFP 3.2's
// completion colours: the overlay over the whole model and, through a UC1 context link, over sub-system
// 21-01 beside the iPIMS CMS, whose counts it must equal.
//
//   node scripts/verify-twin.mjs           starts shell, register, docs, pid, twin and cms dev servers, runs, stops them
//   node scripts/verify-twin.mjs --reuse   uses servers already running on the origins below
//   VERIFY_SHELL_ORIGIN=... VERIFY_<APP>_ORIGIN=... node scripts/verify-twin.mjs
//                                          drives deployed apps (see scripts/lib/dev-servers.mjs)
//
// Writes screenshots, timings and result.json to docs/evidence/twin/ (deployed: docs/evidence/deploy/<browser>/twin/).
// Exits 1 if any check fails.
import { execFileSync } from "node:child_process"
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { chromium } from "playwright"

import { assertFree, deployed, deployedServerLog, devServers, evidenceDir, ORIGINS, root, waitUp } from "./lib/dev-servers.mjs"

const { shell: SHELL, register: REGISTER, docs: DOCS, pid: PID, twin: TWIN, cms: CMS } = ORIGINS
const PUMP_A = "SCS-P-2101A"
const PUMP_B = "SCS-P-2101B"
const REGISTER_ONLY = "SCS-PT-1191A" // model_status no_model_object in the asset register
const DATASHEET = "JIC-SCS-ME-DS-P2101A"
const AMBIGUOUS_ALIAS = "HV-4162" // P&ID tag of TIE-HV-4162 and SCMS-HV-4162
const UNKNOWN = "XX-9999"
const SUBSYSTEM = "21-01" // UC1: the liquid pump module, pre-commissioning, late for RFC
const PAINT_ROUNDS = 6
const TIMING_ROUNDS = 6
const evidence = evidenceDir("twin")
mkdirSync(evidence, { recursive: true })

const twinData = JSON.parse(readFileSync(join(root, "apps/twin/data/twin.json"), "utf8"))
const checks = []
function check(id, name, pass, detail) {
  checks.push({ id, name, pass: Boolean(pass), detail })
  console.log(`${pass ? "PASS" : "FAIL"} (${id}) ${name}: ${JSON.stringify(detail).slice(0, 500)}`)
}

const servers = devServers(["shell", "register", "docs", "pid", "twin", "cms"])
if (!process.argv.includes("--reuse") && !deployed) {
  await assertFree([SHELL, REGISTER, DOCS, PID, TWIN, CMS])
  servers.start()
}
process.on("exit", servers.stop)
const startedAt = new Date().toISOString()

/** Standard deviation of all channels, via ImageMagick: a blank canvas is near 0. */
function stddev(file) {
  return Number(Number(execFileSync("convert", [file, "-format", "%[fx:standard_deviation]", "info:"], { encoding: "utf8" })).toFixed(4))
}

// The viewer's own selection colour (#6699ff) as it shades a surface, about (94, 131, 199): red
// under 0.6 of blue, green under 0.78. The model has nothing like it. Its steel is yellow and its
// light-blue flowlines, about (162, 196, 237), are paler: red near 0.7 of blue, green near 0.83.
const SELECTION_BLUE = "(r<0.6*b && g<0.78*b && b>0.3) ? 1 : 0"
const bluePixels = (file, crop = []) =>
  Math.round(Number(execFileSync("convert", [file, ...crop, "+repage", "-fx", SELECTION_BLUE, "-format", "%[fx:mean*w*h]", "info:"], { encoding: "utf8" })))
/** Margin around the projected box, for the selection's anti-aliased edge. */
const EDGE_PX = 6

/**
 * Selection-blue pixels in a shot of the twin panel: inside the selected tag's box on screen,
 * and everywhere else. `box` is in the panel's coordinates.
 */
function selectionPaint(file, box) {
  const x0 = Math.max(0, Math.floor(box.x0 - EDGE_PX))
  const y0 = Math.max(0, Math.floor(box.y0 - EDGE_PX))
  const w = Math.ceil(box.x1 + EDGE_PX) - x0
  const h = Math.ceil(box.y1 + EDGE_PX) - y0
  const all = bluePixels(file)
  const inside = bluePixels(file, ["-crop", `${w}x${h}+${x0}+${y0}`])
  return { box: { x: x0, y: y0, w, h }, blueInBox: inside, blueInBoxShare: Number((inside / (w * h)).toFixed(4)), blueElsewhere: all - inside }
}

/**
 * Pixels per legend colour in a shot. A themed surface is drawn as the colour times its light,
 * so a pixel matches a colour by chromaticity (each channel over the brightest), not by value.
 */
function chroma(file, hexes, crop = []) {
  const ppm = execFileSync("convert", [file, ...crop, "+repage", "-depth", "8", "ppm:-"], { maxBuffer: 64 << 20 })
  const header = ppm.subarray(0, 32).toString("latin1").match(/^P6\s+(\d+)\s+(\d+)\s+255\s/)
  const data = ppm.subarray(header[0].length)
  const targets = hexes.map((h) => {
    const c = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16))
    return c.map((v) => v / Math.max(...c))
  })
  const counts = hexes.map(() => 0)
  for (let i = 0; i < data.length; i += 3) {
    const m = Math.max(data[i], data[i + 1], data[i + 2])
    if (m < 64) continue
    const p = [data[i] / m, data[i + 1] / m, data[i + 2] / m]
    targets.forEach((t, k) => {
      if (Math.abs(p[0] - t[0]) < 0.04 && Math.abs(p[1] - t[1]) < 0.04 && Math.abs(p[2] - t[2]) < 0.04) counts[k]++
    })
  }
  return Object.fromEntries(hexes.map((h, k) => [h, counts[k]]))
}
/** A near-grey colour: its chromaticity matches every grey surface, so it cannot be told apart by pixels. */
const neutral = (hex) => {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
  return (Math.max(...c) - Math.min(...c)) / Math.max(...c) < 0.1
}

const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b)
  return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : null
}

let browser
const secrets = { codes: [], cookies: [], apsTokens: [] }
const urls = []
const consoleLines = []
let messageLog = []
const timings = { rounds: [], reducedMotion: [], overlayPaint: [] }
try {
  await Promise.all([waitUp(SHELL), waitUp(REGISTER), waitUp(DOCS), waitUp(PID), waitUp(TWIN), waitUp(CMS)])
  browser = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] })
  const context = await browser.newContext({ viewport: { width: 2200, height: 1600 } })
  context.on("request", (r) => {
    urls.push(r.url())
    if (r.url().endsWith("/api/auth/exchange")) secrets.codes.push(JSON.parse(r.postData() ?? "{}").code)
  })
  context.on("response", async (r) => {
    if (r.url() === `${TWIN}/api/viewer-token` && r.ok()) secrets.apsTokens.push((await r.json()).accessToken)
  })
  const page = await context.newPage()
  page.on("console", (m) => consoleLines.push(m.text()))
  await page.goto(SHELL)
  const frames = {
    register: page.frameLocator('iframe[title="Asset Register"]'),
    docs: page.frameLocator('iframe[title="Document Register"]'),
    pid: page.frameLocator('iframe[title="SmartPlant P&ID"]'),
    twin: page.frameLocator('iframe[title="3D Model"]'),
  }
  const origin = { register: REGISTER, docs: DOCS, pid: PID, twin: TWIN }
  const frameOf = (app) => page.frames().find((f) => f.url().startsWith(origin[app]))
  const twinBox = () => page.locator('iframe[title="3D Model"]').boundingBox()
  const shot = (file) => page.locator('iframe[title="3D Model"]').screenshot({ path: join(evidence, file) })
  const log = () => page.getByTestId("message-log").locator("li").allTextContents()
  // Software WebGL draws the full scene over several seconds after the camera rests;
  // screenshots wait for it so they show the model, not a half-drawn frame.
  const drawnOut = () => page.waitForTimeout(5000)

  async function signIn(app, persona) {
    const frame = frames[app]
    await frame.getByRole("button", { name: "Sign in" }).and(frame.locator(":enabled")).waitFor({ timeout: 60_000 })
    const popup = page.waitForEvent("popup")
    await frame.getByRole("button", { name: "Sign in" }).click()
    const p = await popup
    await p.getByRole("button", { name: persona }).and(p.locator(":enabled")).click()
    await frame.getByTestId("auth-state").filter({ hasText: `Signed in as ${persona}` }).waitFor({ timeout: 30_000 })
    await page.getByTestId(`panel-status-${app}`).filter({ hasText: `Signed in as ${persona}` }).waitFor()
    for (const c of await context.cookies(origin[app])) if (c.name.endsWith("_session")) secrets.cookies.push(c.value)
  }
  async function openTag(tag) {
    await frames.register.getByTestId("filter-tag").fill(tag)
    await frames.register.locator("[data-row-key]").filter({ hasText: tag }).first().click()
    await frames.register.getByTestId("detail-tag").filter({ hasText: tag }).waitFor()
  }
  /** Twin measures recorded since `from` (performance entries in the twin frame). */
  const measures = (from = 0) =>
    frameOf("twin").evaluate(
      (from) =>
        performance
          .getEntriesByType("measure")
          .filter((m) => m.name.startsWith("twin:") && m.startTime >= from)
          .map((m) => ({ name: m.name, ms: Math.round(m.duration), tag: m.detail?.tag, steps: m.detail?.steps })),
      from
    )
  const now = () => frameOf("twin").evaluate(() => performance.now())
  /** The tag's box on screen, in the twin panel's coordinates. */
  const boundsOf = (tag) => frameOf("twin").evaluate((t) => window.capitcalcTwin.boundsOf(t), tag)
  async function clickTag(tag, button = "left") {
    let point = await frameOf("twin").evaluate((t) => window.capitcalcTwin.pointOf(t), tag)
    if (!point) {
      // Not in view from here: the station view shows every pump without changing the context.
      await frames.twin.getByRole("button", { name: "Home view" }).click()
      await drawnOut()
      point = await frameOf("twin").evaluate((t) => window.capitcalcTwin.pointOf(t), tag)
    }
    if (!point) throw new Error(`${tag} is not visible in the 3D Model panel`)
    const box = await twinBox()
    await page.mouse.click(box.x + point.x, box.y + point.y, { button })
  }

  await signIn("register", "Package engineer")
  await signIn("docs", "Package engineer")
  await signIn("pid", "Package engineer")
  await signIn("twin", "Project reviewer")
  await frames.twin.locator('[data-model-state="ready"]').waitFor({ timeout: 180_000 })
  await drawnOut()

  // ---- the model rendered ----------------------------------------------------------------
  await shot("01-model-loaded.png")
  const loaded = { stddev: stddev(join(evidence, "01-model-loaded.png")), selectionBlue: bluePixels(join(evidence, "01-model-loaded.png")) }
  const tagCount = Number(await frames.twin.getByTestId("twin").getAttribute("data-tags"))
  check("render", "the APS model renders in the twin panel: a non-blank canvas and a tag map built from the model", loaded.stddev > 0.08 && tagCount > 2000, { ...loaded, tagsInModel: tagCount })

  // ---- register selects pump A: the twin highlights and flies to it -----------------------
  let since = await now()
  await openTag(PUMP_A)
  await frames.twin.getByTestId("focus-tag").filter({ hasText: PUMP_A }).waitFor({ timeout: 20_000 })
  await page.waitForFunction(() => document.querySelector('[data-testid="message-log"]')?.textContent?.includes("context.ack from twin"), null, { timeout: 20_000 })
  await drawnOut()
  const globalId = await frames.twin.getByTestId("focus-globalid").textContent()
  let messages = await log()
  const ackA = messages.filter((l) => l.includes("context.ack from twin")).at(-1) ?? ""
  const selectA = await measures(since)
  await shot("02-select-pump-a.png")
  const paintA = selectionPaint(join(evidence, "02-select-pump-a.png"), await boundsOf(PUMP_A))
  check("select-fly", `selecting ${PUMP_A} in the register selects it in the model and flies to it; the GlobalId matches the register`, ackA.includes('"handled":true') && globalId === twinData.tags[PUMP_A].globalId && selectA.some((m) => m.name === "twin:select-to-settled"), {
    ack: ackA,
    chipGlobalId: globalId,
    registerGlobalId: twinData.tags[PUMP_A].globalId,
    measures: selectA,
  })

  // ---- clicking pump B in the model selects it in the register -----------------------------
  await clickTag(PUMP_B)
  await frames.register.getByTestId("detail-tag").filter({ hasText: PUMP_B }).waitFor({ timeout: 20_000 })
  await frames.twin.getByTestId("focus-tag").filter({ hasText: PUMP_B }).waitFor()
  messages = await log()
  const fromTwin = messages.filter((l) => l.includes("context.select from twin")).at(-1) ?? ""
  await drawnOut()
  await shot("03-click-pump-b.png")
  const paintB = selectionPaint(join(evidence, "03-click-pump-b.png"), await boundsOf(PUMP_B))
  // The model alone has no selection blue; a selected pump fills part of its box with it, and no
  // other pixel has it. A pump clicked from the station view stays small: the camera does not move.
  const painted = (p) => p.blueInBox >= 100 && p.blueInBoxShare >= 0.03 && p.blueElsewhere <= Math.max(20, 0.01 * p.blueInBox)
  check("selection-colour", `the selected element, and nothing else, is in the viewer's selection blue: none before a selection, ${PUMP_A} from the register, ${PUMP_B} clicked in the model`, loaded.selectionBlue <= 20 && painted(paintA) && painted(paintB), {
    beforeSelection: loaded.selectionBlue,
    [PUMP_A]: paintA,
    [PUMP_B]: paintB,
  })
  check("click-select", `clicking the ${PUMP_B} object in the model sends context.select and the register follows`, fromTwin.includes(PUMP_B) && fromTwin.includes("register"), {
    message: fromTwin,
    registerDetail: await frames.register.getByTestId("detail-tag").textContent(),
  })

  // ---- a register-only tag: parent shown with a banner, ack handled false -------------------
  await openTag(REGISTER_ONLY)
  await frames.twin.getByTestId("banner").waitFor({ timeout: 20_000 })
  await page.waitForFunction((tag) => [...document.querySelectorAll('[data-testid="message-log"] li')].some((li) => li.textContent.includes("context.ack from twin") && li.textContent.includes('"handled":false')), REGISTER_ONLY, { timeout: 20_000 })
  await drawnOut()
  const banner = await frames.twin.getByTestId("banner").innerText()
  const chip = await frames.twin.getByTestId("focus-chip").innerText()
  messages = await log()
  const ackOnly = messages.filter((l) => l.includes("context.ack from twin")).at(-1) ?? ""
  await shot("04-register-only-parent.png")
  check("no-3d", `${REGISTER_ONLY} (no model object) shows its sub-system module with a banner and acks handled false with a reason`, banner.includes("has no model object") && chip.includes(`shown for ${REGISTER_ONLY}`) && ackOnly.includes('"handled":false') && ackOnly.includes("no 3D object"), {
    banner,
    chip,
    ack: ackOnly,
  })

  // ---- right-click pump A: the card, documents by type, datasheet opens in the DMS -----------
  await openTag(PUMP_A)
  await frames.twin.getByTestId("focus-tag").filter({ hasText: PUMP_A }).waitFor()
  await drawnOut()
  await clickTag(PUMP_A, "right")
  const card = frames.twin.getByTestId("context-card")
  await card.getByText("Documents by type").waitFor()
  await card.getByTestId(`card-document-${DATASHEET}`).waitFor()
  await page.waitForTimeout(400)
  await shot("05-context-card.png")
  const cardText = await card.innerText()

  // The card's P&ID locator is the zone printed on the generated sheet around the pump's hotspot.
  {
    const DRAWING = "JIC-SCS-PR-PID-2101"
    const svg = readFileSync(join(root, "apps/pid/drawings", `${DRAWING}.svg`), "utf8")
    const labels = [...svg.matchAll(/<text x="([\d.]+)" y="([\d.]+)" class="zone"[^>]*>([A-Z0-9]+)<\/text>/g)].map(([, x, y, t]) => ({ x: Number(x), y: Number(y), t }))
    const drawing = readFileSync(join(root, "packages/seed/data/pid/pid_drawings.jsonl"), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)).find((d) => d.number === DRAWING)
    const { box } = drawing.hotspots.find((h) => h.tag === PUMP_A)
    const nearest = (list, key, v) => list.reduce((a, b) => (Math.abs(b[key] - v) < Math.abs(a[key] - v) ? b : a)).t
    const printed = nearest(labels.filter((l) => /[A-Z]/.test(l.t)), "y", box.y + box.height / 2) + nearest(labels.filter((l) => /\d/.test(l.t)), "x", box.x + box.width / 2)
    const row = (await card.getByTestId(`card-drawing-${DRAWING}`).innerText()).replace(/\s+/g, " ").trim()
    check("card-pid-locator", `the card locates ${PUMP_A} on ${DRAWING} by the zone printed around its hotspot on the generated sheet, with no sheet number`, row.endsWith(`${printed} · ${twinData.tags[PUMP_A].drawings[0].revision}`) && !/\bsh\b/.test(row), {
      cardRow: row,
      printedZone: printed,
      hotspot: box,
    })
  }
  await card.getByTestId(`card-document-${DATASHEET}`).click()
  await frames.docs.getByTestId("document-number").filter({ hasText: DATASHEET }).waitFor({ timeout: 20_000 })
  messages = await log()
  const docSelect = messages.filter((l) => l.includes("context.select from twin")).at(-1) ?? ""
  await page.screenshot({ path: join(evidence, "06-datasheet-in-dms.png") })
  check("context-card", `right-clicking ${PUMP_A} shows systems, drawings, critical attributes, vendor data and documents by type; the datasheet opens in the DMS`, ["Systems", "Drawings", "Critical attributes", "Vendor data", "Documents by type", "Datasheet", "blank in register"].every((s) => cardText.toLowerCase().includes(s.toLowerCase())) && docSelect.includes('"kind":"document"') && docSelect.includes(DATASHEET), {
    message: docSelect,
    dmsSelected: await frames.docs.getByTestId("document-number").textContent(),
  })

  // ---- the card's P&ID row opens that drawing in SmartPlant P&ID and in the DMS ---------------
  {
    const DRAWING = "JIC-SCS-PR-PID-2101"
    // Start SmartPlant P&ID on its drawing list, so only the document selection can open the drawing.
    await frames.pid.getByTestId("drawings-link").click()
    await frames.pid.getByTestId("drawing-list").waitFor()
    await clickTag(PUMP_A, "right")
    await card.getByTestId(`card-drawing-${DRAWING}`).click()
    await frames.pid.getByTestId("drawing-number").filter({ hasText: DRAWING }).waitFor({ timeout: 20_000 })
    await frames.pid.locator('svg[data-loaded="true"]').waitFor()
    await frames.docs.getByTestId("document-number").filter({ hasText: DRAWING }).waitFor({ timeout: 20_000 })
    await page.waitForTimeout(300) // the acks follow the panels' own updates
    messages = await log()
    const select = messages.filter((l) => l.includes("context.select from twin")).at(-1) ?? ""
    const acks = Object.fromEntries(["pid", "docs"].map((p) => [p, messages.filter((l) => l.includes(`context.ack from ${p}`)).at(-1) ?? ""]))
    await page.screenshot({ path: join(evidence, "10-drawing-in-pid-and-dms.png") })
    check("card-drawing", `the card's P&ID row sends context.select of document ${DRAWING}; SmartPlant P&ID and the DMS both open it`, select.includes('"kind":"document"') && select.includes(DRAWING) && Object.values(acks).every((a) => a.includes('"handled":true')), {
      select,
      acks,
      pidDrawing: await frames.pid.getByTestId("drawing-number").textContent(),
      dmsDocument: await frames.docs.getByTestId("document-number").textContent(),
    })
    // The register narrowed its grid to the drawing's tags; the timings below need every pump.
    await frames.register.getByRole("button", { name: "Clear document context" }).click()
  }

  // ---- timings: select to highlight and to camera at rest, alternating pumps -----------------
  for (let i = 0; i < TIMING_ROUNDS; i++) {
    const tag = i % 2 ? PUMP_B : PUMP_A
    since = await now()
    await openTag(tag)
    let got = []
    for (let wait = 0; wait < 40 && !got.some((m) => m.name === "twin:select-to-settled"); wait++) {
      await page.waitForTimeout(250)
      got = await measures(since)
    }
    timings.rounds.push({ tag, measures: got })
  }
  const hl = timings.rounds.flatMap((r) => r.measures.filter((m) => m.name === "twin:select-to-highlight").map((m) => m.ms))
  const st = timings.rounds.flatMap((r) => r.measures.filter((m) => m.name === "twin:select-to-settled").map((m) => m.ms))
  check("timings", "every selection recorded select-to-highlight and select-to-settled", hl.length === TIMING_ROUNDS && st.length === TIMING_ROUNDS, {
    highlightMs: { median: median(hl), min: Math.min(...hl), max: Math.max(...hl), n: hl.length },
    settledMs: { median: median(st), min: Math.min(...st), max: Math.max(...st), n: st.length },
  })

  // ---- reduced motion: the camera cuts --------------------------------------------------------
  await page.emulateMedia({ reducedMotion: "reduce" })
  for (let i = 0; i < 4; i++) {
    const tag = i % 2 ? PUMP_A : PUMP_B
    since = await now()
    await openTag(tag)
    let got = []
    for (let wait = 0; wait < 40 && !got.some((m) => m.name === "twin:select-to-settled"); wait++) {
      await page.waitForTimeout(250)
      got = await measures(since)
    }
    timings.reducedMotion.push({ tag, measures: got })
  }
  await page.emulateMedia({ reducedMotion: "no-preference" })
  // The cut is behaviour, not time: one camera step instead of one per frame. Wall time under
  // software WebGL rises with the machine's load, so it is reported, not judged.
  const settledOf = (rounds) => rounds.flatMap((r) => r.measures.filter((m) => m.name === "twin:select-to-settled"))
  const rst = settledOf(timings.reducedMotion)
  const animatedSteps = settledOf(timings.rounds).map((m) => m.steps)
  check("reduced-motion", "with prefers-reduced-motion the camera cuts: one camera step to the pump, against one per frame of the eased move", rst.length === 4 && rst.every((m) => m.steps === 1) && median(animatedSteps) > 1, {
    reducedSteps: rst.map((m) => m.steps),
    animatedSteps,
    settledMs: { median: median(rst.map((m) => m.ms)), min: Math.min(...rst.map((m) => m.ms)), max: Math.max(...rst.map((m) => m.ms)), n: rst.length },
    animatedMedianMs: median(st),
  })

  // ---- the completion overlay over the whole model: painted, timed, and taken off cleanly --------
  const legendRows = (frame) =>
    frame.getByTestId("legend-row").evaluateAll((rows) => rows.map((r) => ({ status: r.dataset.status, colour: r.dataset.colour, tags: Number(r.dataset.tags), objects: Number(r.dataset.objects) })))
  let modelRows = []
  let modelCrop = []
  {
    await frames.twin.getByRole("button", { name: "Home view" }).click()
    await drawnOut()
    await shot("11-before-overlay.png")
    const toggle = frames.twin.getByTestId("overlay-completion")
    // Alternate on and off: each paint is the whole model's 12,752 elements, or none.
    for (let i = 0; i < PAINT_ROUNDS * 2; i++) {
      const from = await now()
      await toggle.click()
      if (i % 2 === 0) await frames.twin.getByTestId("overlay-legend").waitFor()
      else await frames.twin.getByTestId("overlay-legend").waitFor({ state: "detached" })
      let got = []
      for (let wait = 0; wait < 40 && got.length < 2; wait++) {
        await page.waitForTimeout(100)
        got = (await measures(from)).filter((m) => m.name.startsWith("twin:overlay"))
      }
      timings.overlayPaint.push({ on: i % 2 === 0, measures: got })
      if (i === PAINT_ROUNDS * 2 - 2) {
        await drawnOut()
        await shot("12-overlay-whole-model.png")
        modelRows = await legendRows(frames.twin)
        const frameBox = await page.locator('iframe[title="3D Model"]').boundingBox()
        const legendBox = await frames.twin.getByTestId("overlay-legend").boundingBox()
        modelCrop = ["-crop", `${Math.floor(legendBox.x - frameBox.x - 4)}x${Math.floor(frameBox.height)}+0+0`]
      }
    }
    await drawnOut()
    await shot("13-overlay-cleared.png")
    const rmse = (a, b) => {
      // compare exits 1 when the images differ; its metric is on stderr either way.
      try {
        execFileSync("compare", ["-metric", "RMSE", join(evidence, a), join(evidence, b), "null:"], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] })
        return 0
      } catch (e) {
        return Number(/\(([\d.e-]+)\)/.exec(String(e.stderr))?.[1] ?? 1)
      }
    }
    const painted = rmse("11-before-overlay.png", "12-overlay-whole-model.png")
    const seen = chroma(join(evidence, "12-overlay-whole-model.png"), modelRows.map((r) => r.colour), modelCrop)
    const pixels = Object.fromEntries(modelRows.map((r) => [r.status, seen[r.colour]]))
    // Every chromatic status the legend counts no object for is absent from the picture; the ones it counts mostly show.
    const absentOk = modelRows.filter((r) => !r.objects && !neutral(r.colour)).every((r) => pixels[r.status] <= 20)
    const shown = modelRows.filter((r) => r.objects >= 100 && pixels[r.status] > 0).length
    const restored = rmse("11-before-overlay.png", "13-overlay-cleared.png")
    const ms = (on, name) => timings.overlayPaint.filter((r) => r.on === on).flatMap((r) => r.measures.filter((m) => m.name === name).map((m) => m.ms))
    const stats = (xs) => ({ median: median(xs), min: Math.min(...xs), max: Math.max(...xs), n: xs.length })
    check("overlay-model", `the 3D Model's completion control paints every element by its CMS stage and taking it off restores the scene pixel for pixel; ${PAINT_ROUNDS} paints of the whole model, each timed`, painted > 0.05 && restored < 0.01 && ms(true, "twin:overlay-paint").length === PAINT_ROUNDS && modelRows.reduce((n, r) => n + r.objects, 0) > 12000 && absentOk && shown >= 5, {
      pixelsPerStatus: pixels,
      rmseOverlayVsBefore: painted,
      rmseClearedVsBefore: restored,
      objectsPainted: modelRows.reduce((n, r) => n + r.objects, 0),
      paintMs: stats(ms(true, "twin:overlay-paint")),
      paintToDrawnMs: stats(ms(true, "twin:overlay-drawn")),
      clearMs: stats(ms(false, "twin:overlay-paint")),
      clearToDrawnMs: stats(ms(false, "twin:overlay-drawn")),
    })
  }

  // ---- UC1: a context link selects sub-system 21-01; the model colours it beside the CMS ----------
  {
    const uc1 = await context.newPage()
    uc1.on("console", (m) => consoleLines.push(m.text()))
    await uc1.goto(`${SHELL}/?uc=uc1&system=${SUBSYSTEM}`)
    const twin = uc1.frameLocator('iframe[title="3D Model"]')
    const cms = uc1.frameLocator('iframe[title="Completions"]')
    const twinFrame = () => uc1.frames().find((f) => f.url().startsWith(TWIN))
    const twinShot = (file) => uc1.locator('iframe[title="3D Model"]').screenshot({ path: join(evidence, file) })
    const uc1Log = () => uc1.getByTestId("message-log").locator("li").allTextContents()
    // The twin keeps its sign-in (same shell, same partition); the CMS signs in itself.
    await cms.getByRole("button", { name: "Sign in" }).and(cms.locator(":enabled")).waitFor({ timeout: 60_000 })
    const popup = uc1.waitForEvent("popup")
    await cms.getByRole("button", { name: "Sign in" }).click()
    const p = await popup
    await p.getByRole("button", { name: "Package engineer" }).and(p.locator(":enabled")).click()
    await cms.getByTestId("auth-state").filter({ hasText: "Signed in as Package engineer" }).waitFor({ timeout: 30_000 })
    for (const c of await context.cookies(CMS)) if (c.name.endsWith("_session")) secrets.cookies.push(c.value)
    await twin.locator('[data-model-state="ready"]').waitFor({ timeout: 180_000 })
    const legend = twin.getByTestId("overlay-legend")
    await twin.locator(`[data-testid="overlay-legend"][data-scope="${SUBSYSTEM}"]`).waitFor({ timeout: 60_000 })
    let settled = []
    for (let wait = 0; wait < 40 && !settled.length; wait++) {
      await uc1.waitForTimeout(250)
      settled = (await twinFrame().evaluate(() => performance.getEntriesByType("measure").filter((m) => m.name === "twin:select-to-settled" && m.detail?.system).map((m) => Math.round(m.duration))))
    }
    await uc1.waitForTimeout(5000)
    await twinShot("14-uc1-subsystem-21-01.png")
    await uc1.screenshot({ path: join(evidence, "15-uc1-beside-cms.png") })
    const rows = await legendRows(twin)
    const chip = await twin.getByTestId("focus-tag").innerText()
    const messages = await uc1Log()
    const ack = messages.filter((l) => l.includes("context.ack from twin") && l.includes('"handled":true')).at(-1) ?? ""
    const overview = await uc1.frames().find((f) => f.url().startsWith(CMS)).evaluate(async () => (await (await fetch("/api/overview", { credentials: "include" })).json()))
    const stageOf = Object.fromEntries(rows.map((r) => [r.status, r]))
    const inScope = rows.filter((r) => r.objects || r.tags)
    check("uc1-subsystem", `a context.select of sub-system ${SUBSYSTEM} (UC1 context link) colours its elements by CMS stage, frames it and acks handled; the rest of the model stays dimmed`, ack && chip.includes(SUBSYSTEM) && inScope.length === 1 && inScope[0].status === overview.subsystems.find((s) => s.subsystem === SUBSYSTEM).stage && settled.length > 0, {
      ack,
      chip,
      legend: inScope,
      cmsStage: overview.subsystems.find((s) => s.subsystem === SUBSYSTEM).stage,
      selectToSettledMs: settled,
    })

    // Counts: per status, the legend's tags (with and without a model object) equal the CMS's.
    const expected = (subsystems) => {
      const out = {}
      const add = (k, n) => n && (out[k] = (out[k] ?? 0) + n)
      for (const s of subsystems) {
        add(s.stage, s.tags - s.recordIssues.conflicting.length - s.recordIssues.noRecords.length)
        add("Conflicting records", s.recordIssues.conflicting.length)
        add("No completion records", s.recordIssues.noRecords.length)
      }
      return out
    }
    const shown = (list) => Object.fromEntries(list.filter((r) => r.tags).map((r) => [r.status, r.tags]))
    const same = (a, b) => JSON.stringify(Object.entries(a).sort()) === JSON.stringify(Object.entries(b).sort())
    const want21 = expected(overview.subsystems.filter((s) => s.subsystem === SUBSYSTEM))
    const wantAll = expected(overview.subsystems)
    check("uc1-counts", `the legend's tags per stage equal the CMS's, for sub-system ${SUBSYSTEM} and for the whole model (${overview.subsystems.length} sub-systems, record issues and tags without a model object included)`, same(shown(rows), want21) && same(shown(modelRows), wantAll), {
      [SUBSYSTEM]: { legend: shown(rows), cms: want21, objects: stageOf[inScope[0]?.status]?.objects },
      wholeModel: { legend: shown(modelRows), cms: wantAll },
      unmodelled: await twin.getByTestId("overlay-unmodelled").count(),
    })

    // Pixels: the scene (left of the legend) holds the legend's colour for the stage, and no other status colour.
    const frameBox = await uc1.locator('iframe[title="3D Model"]').boundingBox()
    const legendBox = await legend.boundingBox()
    const sceneCrop = ["-crop", `${Math.floor(legendBox.x - frameBox.x - 4)}x${Math.floor(frameBox.height)}+0+0`]
    const near = (file, hex, crop = sceneCrop) => chroma(join(evidence, file), [hex], crop)[hex]
    const counted = chroma(join(evidence, "14-uc1-subsystem-21-01.png"), rows.map((r) => r.colour), sceneCrop)
    const colours = Object.fromEntries(rows.map((r) => [r.status, counted[r.colour]]))
    const stage = inScope[0]?.status
    // A near-white or grey status matches every grey surface of the model, so only the chromatic ones are counted.
    const others = rows.filter((r) => r.status !== stage && !neutral(r.colour)).reduce((n, r) => n + colours[r.status], 0)
    const swatch = await twin.locator(`[data-testid="legend-row"][data-status="${stage}"] span[aria-hidden]`).evaluate((el) => getComputedStyle(el).backgroundColor)
    check("uc1-pixels", `the model's pixels match the legend: ${SUBSYSTEM} is drawn in the ${stage} swatch's colour (shaded), and no other chromatic status colour is on screen`, colours[stage] >= 2000 && others <= 0.01 * colours[stage] && swatch === `rgb(${[1, 3, 5].map((i) => parseInt(stageOf[stage].colour.slice(i, i + 2), 16)).join(", ")})`, {
      pixelsPerStatus: colours,
      otherChromatic: others,
      notCounted: rows.filter((r) => neutral(r.colour)).map((r) => r.status),
      swatch,
      legendColour: stageOf[stage]?.colour,
    })

    // Reduced motion: the Fit to the sub-system cuts, and the legend appears without its pop.
    async function fit() {
      const from = await twinFrame().evaluate(() => performance.now())
      await twin.getByRole("button", { name: "Fit the selection" }).click()
      let got = []
      for (let wait = 0; wait < 40 && !got.length; wait++) {
        await uc1.waitForTimeout(100)
        got = await twinFrame().evaluate((from) => performance.getEntriesByType("measure").filter((m) => m.name === "twin:fit-to-settled" && m.startTime >= from).map((m) => ({ ms: Math.round(m.duration), steps: m.detail.steps })), from)
      }
      return got
    }
    // A Fit from where the camera already rests still runs the full eased move: the animated baseline.
    const animatedFits = []
    for (let i = 0; i < 4; i++) animatedFits.push(...(await fit()))
    await uc1.emulateMedia({ reducedMotion: "reduce" })
    const fits = []
    for (let i = 0; i < 4; i++) fits.push(...(await fit()))
    // The media query is live: the shown legend's pop is off while motion is reduced, and back after.
    const legendAnimation = await legend.evaluate((el) => getComputedStyle(el).animationName)
    await uc1.emulateMedia({ reducedMotion: "no-preference" })
    const legendAnimationNormally = await legend.evaluate((el) => getComputedStyle(el).animationName)
    const msOf = (xs) => ({ median: median(xs.map((x) => x.ms)), min: Math.min(...xs.map((x) => x.ms)), max: Math.max(...xs.map((x) => x.ms)), n: xs.length })
    check("uc1-reduced-motion", `with prefers-reduced-motion the Fit to ${SUBSYSTEM} cuts (one camera step against one per frame) and the legend has no pop`, fits.length === 4 && animatedFits.length === 4 && fits.every((f) => f.steps === 1) && median(animatedFits.map((f) => f.steps)) > 1 && legendAnimation === "none" && legendAnimationNormally === "pop-in", {
      reducedSteps: fits.map((f) => f.steps),
      animatedSteps: animatedFits.map((f) => f.steps),
      fitSettledMs: msOf(fits),
      animatedFitMs: msOf(animatedFits),
      legendAnimation: { reduced: legendAnimation, normally: legendAnimationNormally },
    })

    // The selection wins: a pump of the coloured sub-system clicked in the model is the viewer's blue.
    const point = await twinFrame().evaluate((t) => window.capitcalcTwin.pointOf(t), PUMP_A)
    if (!point) throw new Error(`${PUMP_A} is not visible in the UC1 3D Model panel`)
    await uc1.mouse.click(frameBox.x + point.x, frameBox.y + point.y)
    await twin.getByTestId("focus-tag").filter({ hasText: PUMP_A }).waitFor({ timeout: 20_000 })
    await uc1.waitForTimeout(5000)
    await twinShot("16-uc1-pump-selected.png")
    const box = await twinFrame().evaluate((t) => window.capitcalcTwin.boundsOf(t), PUMP_A)
    const paint = selectionPaint(join(evidence, "16-uc1-pump-selected.png"), box)
    const teal = near("16-uc1-pump-selected.png", stageOf[stage].colour)
    const status = await twin.getByTestId("focus-status").innerText()
    check("uc1-selection-blue", `${PUMP_A}, clicked inside the coloured ${SUBSYSTEM}, is in the viewer's selection blue and nothing else is; the rest of ${SUBSYSTEM} keeps its ${stage} colour and the chip names the stage`, paint.blueInBox >= 100 && paint.blueElsewhere <= Math.max(20, 0.01 * paint.blueInBox) && teal >= 1000 && status.includes(stage), {
      ...paint,
      stagePixels: teal,
      chipStatus: status,
    })

    // Clearing: the overlay's colours leave the model.
    await twin.getByTestId("overlay-close").click()
    await legend.waitFor({ state: "detached" })
    await uc1.waitForTimeout(5000)
    await twinShot("17-uc1-cleared.png")
    const after = near("17-uc1-cleared.png", stageOf[stage].colour, [])
    const pressed = await twin.getByTestId("overlay-completion").getAttribute("aria-pressed")
    check("uc1-clear", `closing the legend takes the colours off: no ${stage} pixel is left and the control is off`, after <= 20 && pressed === "false", { stagePixelsBefore: teal, stagePixelsAfter: after, pressed })
    messageLog.push(...(await uc1Log()))
    await uc1.close()
  }

  // ---- deep link, top level -------------------------------------------------------------------
  // Top level is another cookie partition than the frame in the shell: sign in again, as a person would.
  const solo = await context.newPage()
  await solo.goto(`${TWIN}/tag/${PUMP_B}`)
  const soloPopup = solo.waitForEvent("popup")
  await solo.getByRole("button", { name: "Sign in" }).and(solo.locator(":enabled")).click()
  const personaPopup = await soloPopup
  await personaPopup.getByRole("button", { name: "Planner" }).and(personaPopup.locator(":enabled")).click()
  await solo.getByTestId("auth-state").filter({ hasText: "Signed in as Planner" }).waitFor({ timeout: 30_000 })
  for (const c of await context.cookies(TWIN)) if (c.name.endsWith("_session")) secrets.cookies.push(c.value)
  await solo.locator('[data-model-state="ready"]').waitFor({ timeout: 180_000 })
  await solo.getByTestId("focus-tag").filter({ hasText: PUMP_B }).waitFor({ timeout: 20_000 })
  await solo.waitForTimeout(5000)
  await solo.screenshot({ path: join(evidence, "07-deep-link.png") })
  check("deep-link", `/tag/${PUMP_B} opens the model on that tag`, true, { url: `/tag/${PUMP_B}` })

  // ---- an alias of two tags asks which; an unknown tag says so ----------------------------------
  await solo.goto(`${TWIN}/tag/${AMBIGUOUS_ALIAS}`)
  await solo.locator('[data-model-state="ready"]').waitFor({ timeout: 180_000 })
  const picker = solo.getByTestId("picker")
  await picker.waitFor({ timeout: 20_000 })
  const choices = await picker.locator("button span.font-mono").allTextContents()
  await solo.screenshot({ path: join(evidence, "09-alias-picker.png") })
  await solo.goto(`${TWIN}/tag/${UNKNOWN}`)
  await solo.locator('[data-model-state="ready"]').waitFor({ timeout: 180_000 })
  const unknownBanner = await solo.getByTestId("banner").innerText({ timeout: 20_000 })
  check("matches", `alias ${AMBIGUOUS_ALIAS} opens a picker of its tags; ${UNKNOWN} is reported as in neither the model nor the register`, choices.length === 2 && choices.every((c) => twinData.aliases[AMBIGUOUS_ALIAS].includes(c)) && unknownBanner.includes("No tag"), {
    choices,
    unknownBanner,
  })
  await solo.close()

  // ---- frame-ancestors from env ------------------------------------------------------------
  const csp = {}
  for (const path of ["/", "/api/model", `/tag/${PUMP_A}`]) csp[path] = (await fetch(`${TWIN}${path}`)).headers.get("content-security-policy")
  const anonymousToken = await fetch(`${TWIN}/api/viewer-token`, { headers: { "sec-fetch-site": "same-origin" } })
  check("csp", "the twin sends frame-ancestors with the shell origin only; the token route refuses an anonymous caller", Object.values(csp).every((v) => v === `frame-ancestors ${SHELL}`) && anonymousToken.status === 401, { csp, anonymousTokenStatus: anonymousToken.status })

  // ---- nothing secret in messages, URLs, console or server logs ----------------------------------
  await shot("08-final.png")
  messageLog = [...(await log()), ...messageLog]
  const needles = [...secrets.codes, ...secrets.cookies, ...secrets.apsTokens].filter(Boolean)
  if (deployed) await new Promise((r) => setTimeout(r, 15_000)) // let Vercel ingest the run's log lines
  const serverLog = deployed ? deployedServerLog(startedAt) : servers.log
  const leaks = []
  for (const [where, items] of Object.entries({ messageLog, urls, console: consoleLines, serverLog })) {
    for (const item of items) for (const needle of needles) if (item.includes(needle)) leaks.push({ where, item: item.slice(0, 120) })
  }
  check("no-leak", "no message, URL, console line or server log line carries the APS token, a sign-in code or a session value", secrets.apsTokens.length >= 1 && needles.length >= 7 && leaks.length === 0, {
    apsTokensSearchedFor: secrets.apsTokens.length,
    secretsSearchedFor: needles.length,
    searched: { messageLog: messageLog.length, urls: urls.length, console: consoleLines.length, serverLog: serverLog.length },
    leaks,
  })
} catch (error) {
  check("run", "script completed", false, String(error?.stack ?? error))
} finally {
  await browser?.close()
  servers.stop()
}

writeFileSync(join(evidence, "message-log.json"), JSON.stringify(messageLog, null, 2) + "\n")
writeFileSync(join(evidence, "timings.json"), JSON.stringify(timings, null, 2) + "\n")
writeFileSync(join(evidence, "result.json"), JSON.stringify({ ranAt: new Date().toISOString(), chromium: browser?.version(), renderer: "swiftshader (software WebGL)", origins: ORIGINS, checks }, null, 2) + "\n")
const failed = checks.filter((c) => !c.pass)
console.log(failed.length ? `\n${failed.length} check(s) failed` : `\nall ${checks.length} checks passed`)
process.exit(failed.length ? 1 : 0)
