#!/usr/bin/env node
// Drives the 3D Model panel (apps/twin) inside the shell beside the register, the DMS and SmartPlant P&ID,
// in Chromium with software WebGL, and checks RFP 3.1's 3D outcomes against the real apps. Then RFP 3.2's
// completion colours: the overlay over the whole model and, through a UC1 context link, over sub-system
// 21-01 beside the iPIMS CMS, whose counts it must equal. Then RFP 3.3's 4D schedule overlay through a
// UC2 context link: activity selection, the legend at three dates, what it draws there (own material,
// ghosts, the late colour) from the pixels, and the version comparisons against
// the seed's Primavera exports recomputed here, play with reduced motion, and the scrub frame time.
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

import { place, USE_CASES } from "../apps/shell/lib/layout.ts"
import { finishOf, installsWorkPack, startOf } from "../packages/seed/src/xer.ts"
import { assertFree, deployed, deployedServerLog, devServers, evidenceDir, launchBrowser, ORIGINS, root, waitUp } from "./lib/dev-servers.mjs"

const { shell: SHELL, register: REGISTER, docs: DOCS, pid: PID, twin: TWIN, cms: CMS } = ORIGINS
const PUMP_A = "SCS-P-2101A"
const PUMP_B = "SCS-P-2101B"
const REGISTER_ONLY = "SCS-PT-1191A" // model_status no_model_object in the asset register
const DATASHEET = "JIC-SCS-ME-DS-P2101A"
const ATTRIBUTE = "discharge_pressure_barg" // blank in the register for SCS-P-2101A (RFP 3.1 steps 3 to 5)
const AMBIGUOUS_ALIAS = "HV-4162" // P&ID tag of TIE-HV-4162 and SCMS-HV-4162
const UNKNOWN = "XX-9999"
const SUBSYSTEM = "21-01" // UC1: the liquid pump module, pre-commissioning, late for RFC
const PAINT_ROUNDS = 6
// UC2: an installation activity (a rigid spool of 41-02, in derived conflict CF-01), a sub-system
// activity, a project-level milestone and an id the schedule does not hold.
const WORK_PACK_ACTIVITY = "4102-I03"
const SUBSYSTEM_ACTIVITY = "4102-MC"
const PROJECT_ACTIVITY = "M-FID"
const UNKNOWN_ACTIVITY = "X-0000-NONE"
/** Installation in progress (2024-08-10), the data date, and the FCS drive C lift window (2027-01-20). */
const LEGEND_DATES = ["2024-08-10", null, "2027-01-20"]
/** The scrubber's first day (where Home lands, before any installation) and a day inside the seabed survey 0001-I01: the seabed is context, never ghosted or violet. */
const CONTEXT_DATES = [JSON.parse(readFileSync(join(root, "apps/twin/data/overlays/schedule.json"), "utf8")).timeline.range.from, "2022-03-20"]
/** Inside CF-01, the vessel double-booking S1 resolves. */
const COMPARE_DATE = "2026-12-22"
const MODEL_REPO = process.env.JIC_MODEL_REPO ?? "/home/exedev/projects/chevron-rfp/jic-model"
/** The model commit the seed and the twin's data were built from (docs/MODEL.md). */
const MODEL_COMMIT = JSON.parse(readFileSync(join(root, "packages/seed/data/meta.json"), "utf8")).model.commit.slice(0, 7)
const modelFile = (file) => JSON.parse(execFileSync("git", ["-C", MODEL_REPO, "show", `${MODEL_COMMIT}:out/${file}`], { encoding: "utf8", maxBuffer: 64 << 20 }))
/** The model's elements: every sub-system's stage counts, less its tags without a model object (completions.json). */
const MODEL_ELEMENTS = modelFile("completions.json").records.subsystems.reduce((n, s) => n + Object.values(s.stages).reduce((a, b) => a + b, 0) - (s.tags_without_model?.length ?? 0), 0)
const DRAG_ROUNDS = 5
const DRAG_MOVES = 120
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
const bluePixels = (file, crop = [], solid = false) =>
  Math.round(Number(execFileSync("convert", [file, ...crop, "+repage", "-fx", SELECTION_BLUE, ...(solid ? ["-morphology", "Erode", "Square:1"] : []), "-format", "%[fx:mean*w*h]", "info:"], { encoding: "utf8" })))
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
  // Elsewhere counts solid blue only (a pixel whose 3x3 neighbours are blue too): a stray selection is
  // a patch, while the anti-aliased seam where two overlay colours meet (cyan over violet) is not.
  const solidElsewhere = bluePixels(file, [], true) - bluePixels(file, ["-crop", `${w}x${h}+${x0}+${y0}`], true)
  return { box: { x: x0, y: y0, w, h }, blueInBox: inside, blueInBoxShare: Number((inside / (w * h)).toFixed(4)), blueElsewhere: Math.max(0, solidElsewhere), blueElsewhereAnyPixel: all - inside }
}

/**
 * Pixels per legend colour in a shot. A themed surface is drawn as the colour times its light,
 * so a pixel matches a colour by chromaticity (each channel over the brightest), not by value.
 */
function chroma(file, hexes, crop = []) {
  const data = rgb(file, crop)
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
/** A shot's pixels, cropped, as RGB bytes. */
function rgb(file, crop = []) {
  const ppm = execFileSync("convert", [file, ...crop, "+repage", "-depth", "8", "ppm:-"], { maxBuffer: 64 << 20 })
  const header = ppm.subarray(0, 32).toString("latin1").match(/^P6\s+(\d+)\s+(\d+)\s+255\s/)
  return ppm.subarray(header[0].length)
}

/**
 * The model's own steel as it shades, about (139, 117, 41) lit and (69, 59, 24) in shadow: green
 * 0.72 to 0.95 of red, blue under 0.55 of it. Nothing else in the scene is that yellow, so these
 * pixels are the structure drawn in its own material.
 */
function steelPixels(file, crop = []) {
  const data = rgb(file, crop)
  let n = 0
  for (let i = 0; i < data.length; i += 3) {
    const [r, g, b] = [data[i], data[i + 1], data[i + 2]]
    if (r >= 48 && g >= 0.72 * r && g <= 0.95 * r && b < 0.55 * r) n++
  }
  return n
}

/**
 * The share of the scene's pixels that differ between two shots of one camera (any channel by more
 * than 40 of 255). The scene is what is darker than 120 in `a`: the seabed and the model. The pale
 * background beyond the seabed is left out, because the viewer's ground shadow on it comes and goes.
 */
function changedShare(a, b, crop = []) {
  const [p, q] = [rgb(a, crop), rgb(b, crop)]
  let scene = 0
  let n = 0
  for (let i = 0; i < p.length; i += 3) {
    if (Math.max(p[i], p[i + 1], p[i + 2]) >= 120) continue
    scene++
    if (Math.max(Math.abs(p[i] - q[i]), Math.abs(p[i + 1] - q[i + 1]), Math.abs(p[i + 2] - q[i + 2])) > 40) n++
  }
  return Number((n / scene).toFixed(4))
}

/** The normalised RMSE between two shots in the evidence folder: 0 when identical. */
function rmse(a, b) {
  // compare exits 1 when the images differ; its metric is on stderr either way.
  try {
    execFileSync("compare", ["-metric", "RMSE", join(evidence, a), join(evidence, b), "null:"], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] })
    return 0
  } catch (e) {
    return Number(/\(([\d.e-]+)\)/.exec(String(e.stderr))?.[1] ?? 1)
  }
}

/**
 * The share of all pixels that differ between two shots of one camera by more than 40 of 255 in any
 * channel: what a person sees change. The viewer's ambient occlusion and anti-aliasing leave a faint
 * speckle between two draws of the same scene, which RMSE counts and this does not.
 */
function differingShare(a, b) {
  const [p, q] = [rgb(join(evidence, a)), rgb(join(evidence, b))]
  let n = 0
  for (let i = 0; i < p.length; i += 3) if (Math.max(Math.abs(p[i] - q[i]), Math.abs(p[i + 1] - q[i + 1]), Math.abs(p[i + 2] - q[i + 2])) > 40) n++
  return Number((n / (p.length / 3)).toFixed(4))
}

/** A near-grey colour: its chromaticity matches every grey surface, so it cannot be told apart by pixels. */
const neutral = (hex) => {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
  return (Math.max(...c) - Math.min(...c)) / Math.max(...c) < 0.1
}

/**
 * Where a click on `p` reaches `tag` in its 3D Model panel, in page coordinates, or null: the first
 * of the twin's hit points that the shell in front of the frame leaves uncovered. A splitter's hit
 * area reaches 2 px into each panel, and the twin cannot see it.
 */
async function clickPoint(p, tag) {
  const frame = p.frames().find((f) => f.url().startsWith(TWIN))
  const box = await p.locator('[data-panel="twin"] iframe').boundingBox()
  for (const point of await frame.evaluate((t) => window.capitcalcTwin.pointsOf(t), tag)) {
    const at = { x: box.x + point.x, y: box.y + point.y }
    if (await p.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.matches('[data-panel="twin"] iframe') === true, at)) return at
  }
  return null
}

/**
 * Sends a context.select to `p`'s 3D Model panel as the shell does, and resolves with the twin's
 * ack read off the wire and the ms it took, or a null ack after 30 s.
 */
function sendSelect(p, target) {
  return p.evaluate(
    async ({ target, twinOrigin }) => {
      const frame = document.querySelector('[data-panel="twin"] iframe')
      const id = `verify-${Math.random().toString(36).slice(2, 14)}`
      const sent = performance.now()
      const ack = new Promise((resolve) => {
        const on = (e) => {
          if (e.origin !== twinOrigin || e.data?.topic !== "context.ack" || e.data.payload?.selection !== id) return
          removeEventListener("message", on)
          resolve({ ack: e.data.payload, ms: Math.round(performance.now() - sent) })
        }
        addEventListener("message", on)
      })
      frame.contentWindow.postMessage({ protocol: "capitcalc.context", v: 1, id, ts: Date.now(), from: "shell", topic: "context.select", payload: { target, origin: "shell" } }, twinOrigin)
      return Promise.race([ack, new Promise((r) => setTimeout(() => r({ ack: null, ms: null }), 30_000))])
    },
    { target, twinOrigin: TWIN }
  )
}

/**
 * The 3D Model panel's pixels, once the viewer has drawn its final frame of what it shows: on a loaded
 * machine software WebGL can take longer than any fixed wait, and the shot showed the frame before.
 */
async function panelShot(p, file) {
  const twin = p.frames().find((f) => f.url().startsWith(TWIN))
  await twin
    ?.evaluate(() => Promise.race([window.capitcalcTwin?.drawn(), new Promise((r) => setTimeout(r, 90_000))]))
    .catch(() => {})
  await p.locator('[data-panel="twin"] iframe').screenshot({ path: join(evidence, file), timeout: 120_000 })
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
const timings = { rounds: [], reducedMotion: [], overlayPaint: [], scrub: [] }
try {
  await Promise.all([waitUp(SHELL), waitUp(REGISTER), waitUp(DOCS), waitUp(PID), waitUp(TWIN), waitUp(CMS)])
  // VERIFY_BLOCK_3PC=1 blocks third-party cookies here too, as the deployed run claims in its evidence folder.
  browser = await launchBrowser({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] })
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
    register: page.frameLocator('[data-panel="register"] iframe'),
    docs: page.frameLocator('[data-panel="docs"] iframe'),
    pid: page.frameLocator('[data-panel="pid"] iframe'),
    twin: page.frameLocator('[data-panel="twin"] iframe'),
  }
  const origin = { register: REGISTER, docs: DOCS, pid: PID, twin: TWIN }
  const frameOf = (app) => page.frames().find((f) => f.url().startsWith(origin[app]))
  const shot = (file) => panelShot(page, file)
  const log = () => page.getByTestId("message-log").locator("li").allTextContents()
  // Software WebGL draws the full scene over several seconds after the camera rests;
  // screenshots wait for it so they show the model, not a half-drawn frame: five seconds, then
  // the viewer's own final frame (on a loaded machine the progressive render can take longer).
  const drawnOut = async () => {
    await page.waitForTimeout(5000)
    await frameOf("twin")
      ?.evaluate(() => Promise.race([window.capitcalcTwin?.drawn(), new Promise((resolve) => setTimeout(resolve, 20_000))]))
      .catch(() => {})
  }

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
    let point = await clickPoint(page, tag)
    if (!point) {
      // Not in view from here: the station view shows every pump without changing the context.
      await frames.twin.getByRole("button", { name: "Home view" }).click()
      await drawnOut()
      point = await clickPoint(page, tag)
    }
    if (!point) throw new Error(`${tag} is not visible in the 3D Model panel`)
    await page.mouse.click(point.x, point.y, { button })
  }

  /**
   * The share of the 3D Model panel the model's sea-surface reference (the disc at mean sea level and the
   * north arrow on it) covers after each way the model frames work, read once the camera is at rest.
   */
  const seaSurface = []
  const surfaceAfter = async (twinFrame, path) => seaSurface.push({ path, cover: Number((await twinFrame.evaluate(() => window.capitcalcTwin.seaSurfaceCover())).toFixed(4)) })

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
  await surfaceAfter(frameOf("twin"), `fly-to: ${PUMP_A} selected in the register`)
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

  // ---- the ack says the model shows the selection; the camera's flight ends after it -----------
  {
    const from = await now()
    const { ack, ms } = await sendSelect(page, { kind: "tag", id: PUMP_A })
    let flight = []
    for (let wait = 0; wait < 60 && !flight.some((m) => m.name === "twin:select-to-settled"); wait++) {
      await page.waitForTimeout(250)
      flight = (await measures(from)).filter((m) => m.tag === PUMP_A)
    }
    const highlight = flight.find((m) => m.name === "twin:select-to-highlight")?.ms
    const settledMs = flight.find((m) => m.name === "twin:select-to-settled")?.ms
    check("ack-on-highlight", `the 3D Model acks a selection once it is drawn highlighted, before its camera flight to ${PUMP_A} lands; the flight's end is measured on its own (twin:select-to-settled)`, ack?.handled === true && settledMs !== undefined && ms < settledMs, {
      ackMs: ms,
      selectToHighlightMs: highlight,
      selectToSettledMs: settledMs,
      ack,
    })
    await drawnOut()
  }

  // ---- navigation stays on the object: orbit and zoom about what the camera looks at ---------------
  // The viewer's own pivot stayed at the scene origin, about 4.7 km from the station, and its wheel
  // dolly stepped by the distance to it: five notches moved the view 150 m and lost the pump. Now the pivot is
  // what the camera looks at, and a wheel notch scales the distance to the point under the cursor.
  {
    const cam = () => frameOf("twin").evaluate(() => window.capitcalcTwin.camera())
    const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
    const metres = (c) => ({ cameraToTarget: Number((dist(c.position, c.target) / c.metre).toFixed(2)), cameraToPivot: Number((dist(c.position, c.pivot) / c.metre).toFixed(2)), pivotToTarget: Number((dist(c.pivot, c.target) / c.metre).toFixed(2)) })
    const panel = await page.locator('[data-panel="twin"] iframe').boundingBox()
    const onScreen = async () => {
      const b = await boundsOf(PUMP_A)
      return Boolean(b && b.x1 - b.x0 >= 4 && b.y1 - b.y0 >= 4)
    }
    const selected = await cam()
    // A 300 px orbit started on the seabed below the pump.
    const x0 = panel.x + panel.width * 0.25
    const y0 = panel.y + panel.height * 0.8
    await page.mouse.move(x0, y0)
    await page.mouse.down()
    for (let i = 1; i <= 20; i++) {
      await page.mouse.move(x0 + i * 15, y0 - i * 3)
      await page.waitForTimeout(16)
    }
    await page.mouse.up()
    await page.waitForTimeout(1000)
    const orbited = await cam()
    const orbitVisible = await onScreen()
    // Wheel notches over the pump: four out, four in, the camera's distance read after each.
    // Over a point that hits the pump, else the middle of its box on screen (steel may stand in front of it).
    const box = await boundsOf(PUMP_A)
    const over = (await frameOf("twin").evaluate((t) => window.capitcalcTwin.pointsOf(t), PUMP_A))[0] ?? (box && { x: (box.x0 + box.x1) / 2, y: (box.y0 + box.y1) / 2 })
    await page.mouse.move(panel.x + over.x, panel.y + over.y)
    // The browser may split or merge notches (a cross-site frame's wheel goes through the browser's input
    // routing), so each step is judged against the wheel events the frame received. The law: a mouse notch
    // is one step, 0.85 in and its inverse out, whatever its pixels (100 in Chrome on Windows, 120 on
    // Linux), as the browser counts it in whole 120s of wheelDelta; a touchpad's pixel deltas zoom in
    // proportion, a step per 100 px.
    await frameOf("twin").evaluate(() => {
      window.__wheel = []
      addEventListener("wheel", (e) => window.__wheel.push({ px: e.deltaMode === 1 ? e.deltaY * 33 : e.deltaMode === 2 ? e.deltaY * 100 : e.deltaY, ticks: -(e.wheelDeltaY ?? 0) / 120 }), { capture: true })
    })
    const stepsOf = (events) => events.reduce((a, e) => a + (Number.isInteger(e.ticks) && e.ticks !== 0 && Math.abs(e.px / e.ticks) >= 50 ? e.ticks : e.px / 100), 0)
    const received = () => frameOf("twin").evaluate(() => window.__wheel.length)
    const distances = [metres(await cam()).cameraToTarget]
    const steps = []
    let seen = 0
    /** Sends wheel input, waits until the frame has it and nothing more arrives, and judges the step against what arrived. */
    async function wheelStep(send, label) {
      const before = metres(await cam()).cameraToTarget
      await send()
      for (let wait = 0, last = -1; wait < 40; wait++) {
        await page.waitForTimeout(150)
        const n = await received()
        if (n > seen && n === last) break
        last = n
      }
      const events = await frameOf("twin").evaluate((from) => window.__wheel.slice(from), seen)
      seen += events.length
      const d = metres(await cam()).cameraToTarget
      const notches = stepsOf(events)
      const step = { sent: label, events: events.length, px: events.reduce((a, e) => a + e.px, 0), notches: Number(notches.toFixed(3)), ratio: Number((d / before).toFixed(3)), expected: Number(Math.pow(0.85, -notches).toFixed(3)) }
      steps.push(step)
      distances.push(d)
      return step
    }
    const holds = (x) => x.events > 0 && Math.abs(x.ratio / x.expected - 1) <= 0.01
    // Four notches out and four in, at the size of Chrome's on Windows; two out and two in at its size on Linux.
    for (const delta of [100, 100, 100, 100, -100, -100, -100, -100, 120, 120, -120, -120]) await wheelStep(() => page.mouse.wheel(0, delta), delta)
    const cdp = await context.newCDPSession(page)
    // A touchpad: Chrome's own smooth scroll, many events of a few pixels, 60 px out then 60 px in.
    const pad = []
    for (const yDistance of [-60, 60]) {
      pad.push(await wheelStep(() => cdp.send("Input.synthesizeScrollGesture", { x: Math.round(panel.x + over.x), y: Math.round(panel.y + over.y), yDistance, gestureSourceType: "mouse", speed: 400, preventFling: true }), `touchpad ${-yDistance} px`))
    }
    const proportional = pad.every((x) => x.events >= 3 && Math.abs(x.notches) < 1)
    // Up against a surface: the camera 0.2 m in front of the point under the cursor (the pivot the last
    // notch set), looking the same way. The step there scaled by 0.5 m over the distance, in or out: one
    // notch moved the point looked at 2.5 times as far, and a closer surface further.
    const near = []
    const surface = await cam()
    for (const delta of [100, -100]) {
      await frameOf("twin").evaluate(({ c, m }) => {
        const away = c.position.map((v, i) => v - c.pivot[i])
        const length = Math.hypot(...away)
        const position = c.pivot.map((v, i) => v + (away[i] / length) * m * c.metre)
        window.capitcalcTwin.setCamera(position, c.target.map((v, i) => v + position[i] - c.position[i]))
      }, { c: surface, m: 0.2 })
      await page.waitForTimeout(500)
      near.push(await wheelStep(() => page.mouse.wheel(0, delta), `${delta} at 0.2 m from the surface`))
    }
    const zoomVisible = await onScreen()
    const lawHolds = steps.every(holds)
    const outs = steps.filter((x) => x.notches > 0).map((x) => x.ratio)
    const ins = steps.filter((x) => x.notches < 0).map((x) => x.ratio)
    const back = Math.abs(distances[8] / (distances[0] * Math.pow(0.85, -steps.slice(0, 8).reduce((a, x) => a + x.notches, 0))) - 1) <= 0.02
    await frames.twin.getByRole("button", { name: "Home view" }).click()
    await page.waitForTimeout(2000)
    const home = await cam()
    const homeVisible = await onScreen()
    const model = { x: Math.round((selected.model.max[0] - selected.model.min[0]) / selected.metre), y: Math.round((selected.model.max[1] - selected.model.min[1]) / selected.metre) }
    const base = metres(selected).cameraToTarget
    check("navigation", `with ${PUMP_A} selected the pivot is the point the camera looks at; a 300 px orbit keeps the pump on screen at its distance; each mouse notch over it scales the camera's distance by exactly 0.85 in and 1/0.85 out (within 1%), at Chrome's 100 px and 120 px notch, and with the camera 0.2 m from the surface under the cursor; a touchpad's small deltas zoom in proportion, 0.85 per 100 px, never a notch per event; four out and four in end where they began, and the pump stays on screen; Home frames the station (pivot under 1 km away) though the model spans ${model.x} by ${model.y} m`, metres(selected).pivotToTarget <= 1 && metres(orbited).cameraToPivot <= 1.5 * base && orbitVisible && over && lawHolds && proportional && near.length === 2 && outs.every((r) => r > 1) && ins.every((r) => r < 1) && back && zoomVisible && metres(home).cameraToPivot < 1000 && homeVisible, {
      selected: metres(selected),
      orbited: { ...metres(orbited), pumpOnScreen: orbitVisible },
      wheel: { distances, steps, touchpadProportional: proportional, pumpOnScreen: zoomVisible },
      home: { ...metres(home), pumpOnScreen: homeVisible },
      modelExtentMetres: model,
    })
    await drawnOut()
  }

  // ---- a register-only tag: parent shown with a banner, ack handled false -------------------
  const browserButtonBefore = await frames.twin.getByTestId("model-browser-button").boundingBox()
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

  // The model's own chrome never collides: the banner stands beside the model browser button without
  // moving it (shot 13), and the focus chip clears the toolbar, its GlobalId whole (shots 05 and 06).
  {
    const browserButton = await frames.twin.getByTestId("model-browser-button").boundingBox()
    const bannerBox = await frames.twin.getByTestId("banner").boundingBox()
    await openTag(PUMP_A)
    await frames.twin.getByTestId("focus-tag").filter({ hasText: PUMP_A }).waitFor({ timeout: 20_000 })
    const chipBox = await frames.twin.getByTestId("focus-chip").boundingBox()
    const toolbarBox = await frames.twin.getByRole("toolbar", { name: "Model tools" }).boundingBox()
    const meets = (a, b) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
    const globalIdWhole = await frames.twin.getByTestId("focus-globalid").evaluate((el) => el.parentElement.scrollWidth <= el.parentElement.clientWidth)
    check("chrome-layout", "the banner leaves the model browser button where it was and overlaps nothing; the focus chip clears the model toolbar and shows the GlobalId whole", browserButton.y === browserButtonBefore.y && browserButton.x === browserButtonBefore.x && !meets(bannerBox, browserButton) && !meets(chipBox, toolbarBox) && globalIdWhole, {
      browserButtonBefore,
      browserButton,
      banner: bannerBox,
      chip: chipBox,
      toolbar: toolbarBox,
      globalIdWhole,
    })
  }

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
  // RFP 3.1 step 4 in view: the documents by type show without scrolling the card, the card sits beside
  // the pump it was opened on and clear of the model toolbar.
  const cardBox = await card.boundingBox()
  const bodyBox = await card.getByTestId("card-body").boundingBox()
  const datasheetBox = await card.getByTestId(`card-document-${DATASHEET}`).boundingBox()
  const toolbarBox = await frames.twin.getByRole("toolbar", { name: "Model tools" }).boundingBox()
  const pumpCentre = (await frameOf("twin").evaluate((t) => window.capitcalcTwin.pointsOf(t), PUMP_A))[0]
  const twinBox = await page.locator('[data-panel="twin"] iframe').boundingBox()
  const pumpAt = pumpCentre && { x: twinBox.x + pumpCentre.x, y: twinBox.y + pumpCentre.y }
  const inside = (p, b) => p && p.x >= b.x && p.x <= b.x + b.width && p.y >= b.y && p.y <= b.y + b.height
  const cardLayout = {
    documentsInView: datasheetBox.y + datasheetBox.height <= bodyBox.y + bodyBox.height,
    pumpUncovered: Boolean(pumpAt) && !inside(pumpAt, cardBox),
    clearOfToolbar: cardBox.y + cardBox.height <= toolbarBox.y,
    order: ["Systems", "Documents by type", "Critical attributes"].map((t) => cardText.toUpperCase().indexOf(t.toUpperCase())),
  }
  check("card-layout", `the card opens beside ${PUMP_A}, not over it, above the model toolbar, with documents by type in view before critical attributes, aliases and vendor data`, cardLayout.documentsInView && cardLayout.pumpUncovered && cardLayout.clearOfToolbar && cardLayout.order.every((v, i, a) => v >= 0 && (i === 0 || v > a[i - 1])), {
    ...cardLayout,
    card: cardBox,
    pump: pumpAt,
    toolbarTop: toolbarBox.y,
  })
  // RFP 3.2 step 3: the card names the tag's check sheets by type, as the CMS holds them, and opens them there.
  {
    const sheets = readFileSync(join(root, "packages/seed/data/cms/cms_checksheets.jsonl"), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)).filter((c) => c.tag === PUMP_A)
    const want = ["B", "A"].map((t) => [t, sheets.filter((c) => c.type === t).length]).filter(([, n]) => n).map(([t, n]) => `${n} ${t}`).join(", ")
    const row = (await card.getByTestId("card-checksheets").innerText()).replace(/\s+/g, " ").trim()
    check("card-checksheets", `the card's check sheet row for ${PUMP_A} counts the CMS's check sheets by type (${want}) and opens them in iPIMS CMS`, row.includes(want) && row.includes("iPIMS CMS"), { row, seed: want })
  }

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
  const hint = await card.getByTestId(`card-document-${DATASHEET}`).getByTestId("card-document-hint").innerText()
  await card.getByTestId(`card-document-${DATASHEET}`).click()
  await frames.docs.getByTestId("document-number").filter({ hasText: DATASHEET }).waitFor({ timeout: 20_000 })
  messages = await log()
  const docSelect = messages.filter((l) => l.includes("context.select from twin")).at(-1) ?? ""
  // RFP 3.1 step 5: the blank critical attribute travels with the datasheet and the DMS marks its value.
  const marked = await frames.docs.getByTestId(`highlight-${ATTRIBUTE}`).waitFor({ timeout: 20_000 }).then(() => true, () => false)
  await page.screenshot({ path: join(evidence, "06-datasheet-in-dms.png") })
  check("card-attribute", `the datasheet opened from the card carries the attribute blank in the register (${ATTRIBUTE}) with the context, and the DMS marks its value on the preview`, docSelect.includes(`"attribute":"${ATTRIBUTE}"`) && marked && /discharge pressure/i.test(hint), { message: docSelect, dmsMarked: marked, hint })
  check("context-card", `right-clicking ${PUMP_A} shows systems, drawings, critical attributes, vendor data and documents by type; the datasheet opens in the DMS`, ["Systems", "Drawings", "Critical attributes", "Vendor data", "Documents by type", "Datasheet", "blank in register"].every((s) => cardText.toLowerCase().includes(s.toLowerCase())) && docSelect.includes('"kind":"document"') && docSelect.includes(DATASHEET), {
    message: docSelect,
    dmsSelected: await frames.docs.getByTestId("document-number").textContent(),
  })

  // ---- the card at the tour's 1920x1200, where UC0's 3D panel is about 614 px wide: no text is cut,
  // and what the card's height cannot hold scrolls inside it (tour shot 09 cut "Check sheets 4 B, …"). ----
  {
    await page.setViewportSize({ width: 1920, height: 1200 })
    await page.waitForTimeout(1500)
    await drawnOut()
    await clickTag(PUMP_A, "right")
    const small = frames.twin.getByTestId("context-card")
    await small.getByTestId("card-checksheets").waitFor()
    await page.waitForTimeout(400)
    const panelWidth = Math.round((await page.locator('[data-panel="twin"]').boundingBox()).width)
    /** Text an element cuts or pushes past the card's edge, by the element. */
    const cutText = () =>
      small.evaluate((card) => {
        const edge = card.getBoundingClientRect()
        return [...card.querySelectorAll("*")]
          .filter((e) => [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()))
          .filter((e) => {
            const r = e.getBoundingClientRect()
            return (e.clientWidth > 0 && e.scrollWidth > e.clientWidth + 1) || r.right > edge.right + 0.5 || r.left < edge.left - 0.5
          })
          .map((e) => e.textContent.trim().slice(0, 60))
      })
    const cut = await cutText()
    const body = small.getByTestId("card-body")
    const bodyBox = await body.boundingBox()
    const critical = small.getByTestId(`card-attribute-${ATTRIBUTE}`)
    const before = await body.evaluate((el) => ({ scrollTop: el.scrollTop, scrolls: el.scrollHeight > el.clientHeight }))
    await page.mouse.move(bodyBox.x + bodyBox.width / 2, bodyBox.y + bodyBox.height / 2)
    for (let i = 0; i < 20 && !(await body.evaluate((el) => el.scrollTop + el.clientHeight >= el.scrollHeight - 1)); i++) {
      await page.mouse.wheel(0, 200)
      await page.waitForTimeout(80)
    }
    await critical.scrollIntoViewIfNeeded()
    const criticalBox = await critical.boundingBox()
    const after = await body.evaluate((el) => ({ scrollTop: el.scrollTop, atEnd: el.scrollTop + el.clientHeight >= el.scrollHeight - 1 }))
    const criticalInBody = criticalBox.y >= bodyBox.y - 0.5 && criticalBox.y + criticalBox.height <= bodyBox.y + bodyBox.height + 0.5
    await page.locator('[data-panel="twin"]').screenshot({ path: join(evidence, "05b-context-card-1920.png") })
    check(
      "card-fits-panel",
      `at 1920x1200 (the 3D panel ${panelWidth} px wide in UC0) the card cuts no text and pushes none past its edge, check sheets and document numbers whole; the wheel scrolls its body to the end and the critical attributes show inside it`,
      cut.length === 0 && (!before.scrolls || (after.scrollTop > before.scrollTop && after.atEnd)) && criticalInBody,
      { panelWidth, cut, before, after, criticalInBody }
    )
    await page.keyboard.press("Escape")
    await small.waitFor({ state: "detached" })
    await page.setViewportSize({ width: 2200, height: 1600 })
    await page.waitForTimeout(1500)
  }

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

  // ---- the viewer's own toggles (RFP 3.1): Ghost others and Zoom to selection ------------------------
  // Ghost others makes everything but the selection see-through; Zoom to selection off keeps the camera
  // where it is for a selection from another panel, highlights it, and the focus chip's Go to flies there.
  {
    const ghost = frames.twin.getByTestId("toggle-ghost")
    const zoom = frames.twin.getByTestId("toggle-zoom")
    const isPressed = async (b) => (await b.getAttribute("aria-pressed")) === "true"
    const defaults = { ghostOthers: await isPressed(ghost), zoomToSelection: await isPressed(zoom), goToWhileZoomOn: await frames.twin.getByTestId("focus-go-to").count() }
    const cam = () => frameOf("twin").evaluate(() => window.capitcalcTwin.camera())
    const moved = (a, b) => Number((Math.hypot(...a.position.map((v, i) => v - b.position[i])) / a.metre).toFixed(3))
    const area = (b) => (b ? Math.round((b.x1 - b.x0) * (b.y1 - b.y0)) : 0)

    // Ghost others, with the pump the reduced-motion rounds left selected and framed.
    await frames.twin.getByTestId("focus-tag").filter({ hasText: PUMP_A }).waitFor()
    await drawnOut()
    await shot("30-ghost-others-before.png")
    const before = join(evidence, "30-ghost-others-before.png")
    const messagesBefore = (await log()).length
    await ghost.click()
    await page.mouse.move(0, 0)
    await drawnOut()
    await shot("31-ghost-others-on.png")
    const on = join(evidence, "31-ghost-others-on.png")
    const ghosted = { pressed: await isPressed(ghost), steelShare: Number((steelPixels(on) / steelPixels(before)).toFixed(4)), ...selectionPaint(on, await boundsOf(PUMP_A)), chip: (await frames.twin.getByTestId("focus-tag").innerText()).trim() }
    await ghost.click()
    await page.mouse.move(0, 0) // no hover left on the toolbar in the shot
    await drawnOut()
    await shot("32-ghost-others-off.png")
    const restored = { pressed: await isPressed(ghost), differingShare: differingShare("30-ghost-others-before.png", "32-ghost-others-off.png"), rmse: rmse("30-ghost-others-before.png", "32-ghost-others-off.png") }
    // A toggle is the viewer's own: it tells no other panel anything.
    const sent = (await log()).slice(messagesBefore).filter((l) => l.includes("from twin"))
    check(
      "ghost-others",
      `Ghost others is off by default; on, everything but ${PUMP_A} is see-through (the model's steel ghosted) while the pump keeps the viewer's blue and the context; off, the scene is as before (under 1% of pixels visibly changed); the toggle sends no message`,
      !defaults.ghostOthers && ghosted.pressed && ghosted.steelShare < 0.1 && ghosted.blueInBox >= 100 && ghosted.chip === PUMP_A && !restored.pressed && restored.differingShare < 0.01 && sent.length === 0,
      { defaults, ghosted, restored, sentByTwin: sent }
    )

    // Press feedback: a pointer press scales on a transition; a key press changes the state at once; reduced motion has no transition.
    {
      const transition = () => ghost.evaluate((el) => ({ property: getComputedStyle(el).transitionProperty, keyboard: el.hasAttribute("data-keyboard") }))
      const pointer = await transition()
      await ghost.focus()
      await page.keyboard.press("Space")
      const keyed = { ...(await transition()), pressed: await isPressed(ghost) }
      await page.keyboard.press("Space")
      const keyedBack = await isPressed(ghost)
      await ghost.hover()
      await page.mouse.down()
      await page.mouse.up()
      await page.mouse.down()
      await page.mouse.up()
      const pointerAgain = await transition()
      await page.emulateMedia({ reducedMotion: "reduce" })
      const reduced = await transition()
      await page.emulateMedia({ reducedMotion: "no-preference" })
      check(
        "toggle-press",
        "a toolbar toggle pressed with the pointer scales on a transition (scale among its transitioned properties); pressed with Space it toggles with no transition; under reduced motion it has none",
        /\bscale\b/.test(pointer.property) && keyed.pressed && keyed.keyboard && keyed.property === "none" && !keyedBack && !pointerAgain.keyboard && /\bscale\b/.test(pointerAgain.property) && reduced.property === "none" && !(await isPressed(ghost)),
        { pointer, keyed, keyedBack, pointerAgain, reduced }
      )
    }

    // Zoom to selection off: a selection from the register leaves the camera where it is, highlighted; Go to flies there.
    await zoom.click()
    const zoomPressed = await isPressed(zoom)
    await frames.twin.getByRole("button", { name: "Home view" }).click()
    await page.waitForTimeout(1500)
    await drawnOut()
    const still = await cam()
    const from = await now()
    // The twin's acks from here on, read off the wire in the shell.
    await page.evaluate((twin) => {
      window.__twinAcks = []
      addEventListener("message", (e) => e.origin === twin && e.data?.topic === "context.ack" && window.__twinAcks.push(e.data.payload))
    }, TWIN)
    await openTag(PUMP_B)
    await frames.twin.getByTestId("focus-tag").filter({ hasText: PUMP_B }).waitFor({ timeout: 20_000 })
    let got = []
    for (let wait = 0; wait < 40 && !got.some((m) => m.name === "twin:select-to-highlight"); wait++) {
      await page.waitForTimeout(250)
      got = (await measures(from)).filter((m) => m.tag === PUMP_B)
    }
    await page.waitForTimeout(1500)
    await drawnOut()
    const stayed = await cam()
    await shot("33-zoom-off-highlighted.png")
    const highlighted = selectionPaint(join(evidence, "33-zoom-off-highlighted.png"), await boundsOf(PUMP_B))
    // The ack for this selection: the first the twin sent after it.
    const ack = await page.evaluate(() => window.__twinAcks[0] ?? null)
    const goTo = frames.twin.getByTestId("focus-go-to")
    const goToShown = await goTo.count()
    const boxStill = await boundsOf(PUMP_B)
    const flyFrom = await now()
    await goTo.click()
    let flight = []
    for (let wait = 0; wait < 40 && !flight.some((m) => m.name === "twin:select-to-settled"); wait++) {
      await page.waitForTimeout(250)
      flight = (await measures(flyFrom)).filter((m) => m.tag === PUMP_B)
    }
    await drawnOut()
    const flown = await cam()
    await shot("34-zoom-off-go-to.png")
    await surfaceAfter(frameOf("twin"), `Go to ${PUMP_B} on the focus chip`)
    const boxFlown = await boundsOf(PUMP_B)
    check(
      "zoom-off",
      `Zoom to selection is on by default, with no Go to; off, ${PUMP_B} selected in the register leaves the camera where it was (no flight measured), is drawn in the viewer's blue and acked handled; the focus chip offers Go to, which flies to it (twin:select-to-settled) and frames it larger`,
      defaults.zoomToSelection && defaults.goToWhileZoomOn === 0 && !zoomPressed && moved(still, stayed) < 0.01 && got.some((m) => m.name === "twin:select-to-highlight") && !got.some((m) => m.name === "twin:select-to-settled") && highlighted.blueInBox >= 20 && highlighted.blueElsewhere <= Math.max(20, 0.05 * highlighted.blueInBox) && ack?.handled === true && goToShown === 1 && flight.some((m) => m.name === "twin:select-to-settled") && moved(still, flown) > 1 && area(boxFlown) > 4 * area(boxStill),
      { defaults, zoomPressed, cameraMovedM: moved(still, stayed), measures: got, highlighted, ack, goToShown, goTo: { measures: flight, cameraMovedM: moved(still, flown), boxBefore: area(boxStill), boxAfter: area(boxFlown) } }
    )
    // Back to the defaults for the checks that follow: these toggles are remembered in this browser.
    await zoom.click()
    await frames.twin.locator('[data-testid="toggle-zoom"][aria-pressed="true"]').waitFor()

    // A click on a ghost selects what it ghosts: with Ghost others on and PUMP_B selected, PUMP_A is see-through,
    // and a click where it is drawn picks it, at once. The point is where a click reaches PUMP_A with Ghost others off.
    {
      let point = await clickPoint(page, PUMP_A)
      if (!point) {
        await frames.twin.getByRole("button", { name: "Home view" }).click()
        await drawnOut()
        point = await clickPoint(page, PUMP_A)
      }
      await ghost.click()
      await page.mouse.move(0, 0)
      await drawnOut()
      const selectedBefore = (await frames.twin.getByTestId("focus-tag").innerText()).trim()
      const messagesBefore = (await log()).length
      if (point) await page.mouse.click(point.x, point.y)
      const picked = await frames.twin
        .getByTestId("focus-tag")
        .filter({ hasText: PUMP_A })
        .waitFor({ timeout: 15_000 })
        .then(() => true, () => false)
      const registerFollowed = await frames.register
        .getByTestId("detail-tag")
        .filter({ hasText: PUMP_A })
        .waitFor({ timeout: 15_000 })
        .then(() => true, () => false)
      const sent = (await log()).slice(messagesBefore).filter((l) => l.includes("context.select from twin"))
      const chip = (await frames.twin.getByTestId("focus-tag").count()) ? (await frames.twin.getByTestId("focus-tag").innerText()).trim() : null
      await page.mouse.move(0, 0)
      await drawnOut()
      await shot("35-ghost-click.png")
      const paint = selectionPaint(join(evidence, "35-ghost-click.png"), await boundsOf(PUMP_A))
      await ghost.click()
      await frames.twin.locator('[data-testid="toggle-ghost"][aria-pressed="false"]').waitFor()
      // The checks that follow start from a selection.
      if (!picked) {
        await openTag(PUMP_A)
        await frames.twin.getByTestId("focus-tag").filter({ hasText: PUMP_A }).waitFor({ timeout: 20_000 })
      }
      check(
        "ghost-click",
        `with Ghost others on and ${selectedBefore} selected, one click on ${PUMP_A}'s ghost selects ${PUMP_A}: the chip names it, it is drawn in the viewer's blue, and the twin sends context.select so the register follows`,
        point !== null && picked && registerFollowed && sent.some((l) => l.includes(PUMP_A)) && paint.blueInBox >= 20,
        { point, selectedBefore, chip, registerFollowed, sentByTwin: sent, paint }
      )
    }
  }

  // ---- the completion overlay over the whole model: painted, timed, and taken off cleanly --------
  const legendRows = (frame) =>
    frame.getByTestId("legend-row").evaluateAll((rows) => rows.map((r) => ({ status: r.dataset.status, colour: r.dataset.colour, tags: Number(r.dataset.tags), objects: Number(r.dataset.objects) })))
  let modelRows = []
  let modelCrop = []
  {
    await frames.twin.getByRole("button", { name: "Home view" }).click()
    await drawnOut()
    await shot("11-before-overlay.png")
    await surfaceAfter(frameOf("twin"), "Home")
    const toggle = frames.twin.getByTestId("overlay-completion")
    // Alternate on and off: each paint is the whole model's elements, or none.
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
        const frameBox = await page.locator('[data-panel="twin"] iframe').boundingBox()
        const legendBox = await frames.twin.getByTestId("overlay-legend").boundingBox()
        modelCrop = ["-crop", `${Math.floor(legendBox.x - frameBox.x - 4)}x${Math.floor(frameBox.height)}+0+0`]
      }
    }
    await drawnOut()
    await shot("13-overlay-cleared.png")
    const painted = rmse("11-before-overlay.png", "12-overlay-whole-model.png")
    const seen = chroma(join(evidence, "12-overlay-whole-model.png"), modelRows.map((r) => r.colour), modelCrop)
    const pixels = Object.fromEntries(modelRows.map((r) => [r.status, seen[r.colour]]))
    // Every chromatic status the legend counts no object for is absent from the picture; the ones it counts mostly show.
    const absentOk = modelRows.filter((r) => !r.objects && !neutral(r.colour)).every((r) => pixels[r.status] <= 20)
    const shown = modelRows.filter((r) => r.objects >= 100 && pixels[r.status] > 0).length
    const restored = rmse("11-before-overlay.png", "13-overlay-cleared.png")
    // What a person sees change: the compact layout's dense gratings leave an edge speckle RMSE counts (about 0.016).
    const restoredShare = differingShare("11-before-overlay.png", "13-overlay-cleared.png")
    const ms = (on, name) => timings.overlayPaint.filter((r) => r.on === on).flatMap((r) => r.measures.filter((m) => m.name === name).map((m) => m.ms))
    const stats = (xs) => ({ median: median(xs), min: Math.min(...xs), max: Math.max(...xs), n: xs.length })
    check("overlay-model", `the 3D Model's completion control paints every element by its CMS stage and taking it off restores the scene (under 1% of pixels visibly changed); ${PAINT_ROUNDS} paints of the whole model, each timed`, painted > 0.05 && restoredShare < 0.01 && ms(true, "twin:overlay-paint").length === PAINT_ROUNDS && modelRows.reduce((n, r) => n + r.objects, 0) > 12000 && absentOk && shown >= 5, {
      pixelsPerStatus: pixels,
      rmseOverlayVsBefore: painted,
      rmseClearedVsBefore: restored,
      differingShareClearedVsBefore: restoredShare,
      objectsPainted: modelRows.reduce((n, r) => n + r.objects, 0),
      paintMs: stats(ms(true, "twin:overlay-paint")),
      paintToDrawnMs: stats(ms(true, "twin:overlay-drawn")),
      clearMs: stats(ms(false, "twin:overlay-paint")),
      clearToDrawnMs: stats(ms(false, "twin:overlay-drawn")),
    })
  }

  // ---- the late-material overlay frames what it flags (RFP 3.5 step 1, tour shot 59) ------------------
  // Turned on from the Home view, the camera frames every element it gives a status (late, at risk or
  // unknown), as a system selection frames its scope; the selection stays as it was.
  {
    const materials = JSON.parse(readFileSync(join(root, "apps/twin/data/overlays/materials.json"), "utf8"))
    const flagged = Object.keys(materials.byTag)
    await frames.twin.getByRole("button", { name: "Home view" }).click()
    await drawnOut()
    const focusBefore = (await frames.twin.getByTestId("focus-tag").innerText()).trim()
    await frames.twin.getByTestId("overlay-materials").click()
    await frames.twin.locator('[data-testid="overlay-legend"][data-overlay="materials"]').waitFor({ timeout: 60_000 })
    await drawnOut()
    // The model's own colours, without the labels (drawn in the same colours): then with them.
    const labelLayer = (display) => frameOf("twin").evaluate((v) => document.querySelector('[data-testid="scene-labels"]')?.style.setProperty("display", v), display)
    await labelLayer("none")
    await shot("36-materials-framed.png")
    await labelLayer("")
    await shot("36b-materials-labelled.png")
    await surfaceAfter(frameOf("twin"), "the late-material overlay turned on")
    const legendLeft = await frames.twin.getByTestId("overlay-legend").evaluate((el) => el.getBoundingClientRect().left)
    const seen = await frameOf("twin").evaluate((tags) => Object.fromEntries(tags.map((t) => [t, window.capitcalcTwin.boundsOf(t)])), flagged)
    const inModel = flagged.filter((t) => seen[t])
    // On screen: some of its box inside the panel, left of the legend.
    const offScreen = inModel.filter((t) => !(seen[t].x1 > seen[t].x0 && seen[t].y1 > seen[t].y0 && seen[t].x0 < legendLeft))
    const colours = Object.fromEntries(materials.statuses.map((s) => [s.key, s.colour]))
    const frameBox = await page.locator('[data-panel="twin"] iframe').boundingBox()
    const crop = ["-crop", `${Math.floor(legendLeft - 4)}x${Math.floor(frameBox.height)}+0+0`]
    const pixels = chroma(join(evidence, "36-materials-framed.png"), [colours.late, colours["at-risk"]], crop)
    const focusAfter = (await frames.twin.getByTestId("focus-tag").innerText()).trim()
    check(
      "materials-frames",
      `turned on from the Home view, the late or at-risk material overlay frames every element it gives a status: all ${inModel.length} flagged tags with a model object are on screen, clear of the legend, late and at-risk colours show, and the selection (${focusBefore}) stays`,
      inModel.length > 0 && offScreen.length === 0 && pixels[colours.late] >= 50 && pixels[colours["at-risk"]] >= 5 && focusAfter === focusBefore,
      { flagged: flagged.length, withModelObject: inModel.length, offScreen, pixels, focusBefore, focusAfter }
    )

    // ---- what each flagged cluster is (RFP 3.5 step 1, tour shot 59) ----------------------------------
    // One label per group the overlay's data holds, its tags per status summing to the legend's counts,
    // none over another label or the viewer's chrome, at this panel's size and at the 3D Model's in the
    // UC0 and UC4 layouts on a 1920 by 1200 screen; a click selects its tag in every panel and marks it.
    const groups = materials.groups.map((g) => `material-${g.id}`)
    const sum = (rows) => rows.reduce((n, r) => ({ ...n, ...Object.fromEntries(Object.entries(r).map(([k, v]) => [k, (n[k] ?? 0) + v])) }), {})
    const legendCounts = async () => Object.fromEntries((await legendRows(frames.twin)).filter((r) => r.status !== "none" && r.tags).map((r) => [r.status, r.tags]))
    const dataCounts = Object.values(materials.byTag).reduce((n, k) => ({ ...n, [k]: (n[k] ?? 0) + 1 }), {})
    /** The material labels and what they must keep clear of, in the panel's coordinates. */
    const labelState = async () => {
      const state = await frameOf("twin").evaluate(() => {
        const box = (el) => {
          const r = el.getBoundingClientRect()
          return { x0: r.left, y0: r.top, x1: r.right, y1: r.bottom }
        }
        return {
          labels: [...document.querySelectorAll('[data-testid="scene-label"][data-tone="material"]')].map((e) => ({ id: e.dataset.label, tag: e.dataset.tag, lead: e.dataset.lead === "true", counts: JSON.parse(e.dataset.counts), shown: e.style.visibility !== "hidden", text: e.innerText.replace(/\s+/g, " ").trim(), box: box(e.firstElementChild) })),
          chrome: [...document.querySelectorAll('[data-testid="overlay-legend"], [role="toolbar"], [data-testid="focus-chip"], [data-testid="model-browser-button"], [data-testid="model-layout"]')].map((el) => ({ what: el.dataset.testid ?? el.getAttribute("role"), box: box(el) })),
          width: innerWidth,
          height: innerHeight,
        }
      })
      const meet = (a, b) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1
      const shown = state.labels.filter((l) => l.shown)
      const toolbar = state.chrome.find((c) => c.what === "toolbar").box
      const legendBox = state.chrome.find((c) => c.what === "overlay-legend").box
      return {
        ...state,
        size: `${state.width}x${state.height}`,
        labels: state.labels.map(({ box, ...l }) => l),
        oneEach: JSON.stringify(state.labels.map((l) => l.id).sort()) === JSON.stringify([...groups].sort()) && shown.length === groups.length,
        counts: sum(state.labels.map((l) => l.counts)),
        overLabel: shown.flatMap((a, i) => shown.slice(i + 1).filter((b) => meet(a.box, b.box)).map((b) => `${a.id}/${b.id}`)),
        overChrome: shown.flatMap((l) => state.chrome.filter((c) => meet(l.box, c.box)).map((c) => `${l.id}/${c.what}`)),
        outside: shown.filter((l) => l.box.x0 < 0 || l.box.y0 < 0 || l.box.x1 > state.width || l.box.y1 > state.height).map((l) => l.id),
        toolbarOverLegend: meet(toolbar, legendBox),
      }
    }
    const placedWell = (s) => s.oneEach && !s.overLabel.length && !s.overChrome.length && !s.outside.length && !s.toolbarOverLegend
    const here = await labelState()
    const legendHere = await legendCounts()
    // At the 3D Model's size in the UC0 and UC4 layouts at 1920 by 1200, turned on again there, so it frames for that size.
    const sized = {}
    {
      const iframe = page.locator('[data-panel="twin"] iframe')
      const stage = await page.getByTestId("stage").boundingBox()
      const viewport = page.viewportSize()
      const bodyInset = (await page.locator('section.panel[data-panel="twin"]').boundingBox()).height - (await iframe.boundingBox()).height
      const screen = { x: 0, y: 0, w: 1920 - (viewport.width - stage.width), h: 1200 - (viewport.height - stage.height) }
      const saved = await iframe.evaluate((el) => ({ width: el.style.width, height: el.style.height }))
      for (const uc of ["uc0", "uc4"]) {
        const rect = place(USE_CASES.find((u) => u.id === uc).tree, screen).rects.twin
        await iframe.evaluate((el, { width, height }) => Object.assign(el.style, { width: `${width}px`, height: `${height}px` }), { width: rect.w, height: Math.round(rect.h - bodyInset) })
        await frames.twin.getByTestId("overlay-close").click()
        await frames.twin.getByTestId("overlay-legend").waitFor({ state: "detached" })
        await frames.twin.getByTestId("overlay-materials").click()
        await frames.twin.locator('[data-testid="overlay-legend"][data-overlay="materials"]').waitFor({ timeout: 60_000 })
        await drawnOut()
        await shot(`36c-materials-labelled-${uc}-width.png`)
        sized[uc] = await labelState()
      }
      await iframe.evaluate((el, s) => Object.assign(el.style, s), saved)
      await page.waitForTimeout(1000)
    }
    check(
      "materials-labels",
      `the late or at-risk material overlay labels each of its ${groups.length} groups where its objects are (${here.labels.map((l) => l.text).join("; ")}), one label each, every one shown at ${here.size} and at the 3D Model's size in the UC0 and UC4 layouts (${sized.uc0.size}, ${sized.uc4.size})`,
      here.oneEach && sized.uc0.oneEach && sized.uc4.oneEach,
      { groups, here: here.labels, uc0: sized.uc0.labels.map((l) => [l.id, l.shown]), uc4: sized.uc4.labels.map((l) => [l.id, l.shown]) }
    )
    check(
      "materials-label-counts",
      `the labels' tags per status add up to the legend's (${JSON.stringify(legendHere)}) and to the overlay's data, which follows the tracking rules`,
      JSON.stringify(here.counts) === JSON.stringify(legendHere) && JSON.stringify(Object.entries(here.counts).sort()) === JSON.stringify(Object.entries(dataCounts).sort()),
      { labels: here.counts, legend: legendHere, data: dataCounts }
    )
    check(
      "materials-labels-clear",
      `no label covers another, the legend, the toolbar, the focus chip or the model's chrome, and none leaves the panel, at ${here.size}, ${sized.uc0.size} (UC0) and ${sized.uc4.size} (UC4); the toolbar clears the legend at each`,
      [here, sized.uc0, sized.uc4].every(placedWell),
      Object.fromEntries(Object.entries({ here, uc0: sized.uc0, uc4: sized.uc4 }).map(([k, s]) => [k, { size: s.size, overLabel: s.overLabel, overChrome: s.overChrome, outside: s.outside, toolbarOverLegend: s.toolbarOverLegend }]))
    )

    // A label clicked: its tag goes to every panel and its label is the one marked.
    {
      await frames.twin.getByTestId("overlay-close").click()
      await frames.twin.getByTestId("overlay-legend").waitFor({ state: "detached" })
      await frames.twin.getByTestId("overlay-materials").click()
      await frames.twin.locator('[data-testid="overlay-legend"][data-overlay="materials"]').waitFor({ timeout: 60_000 })
      await drawnOut()
      const target = materials.groups.find((g) => g.tags[0].tag !== focusBefore && g.tags[0].status === "at-risk") ?? materials.groups.find((g) => g.tags[0].tag !== focusBefore)
      const tag = target.tags[0].tag
      await frames.twin.locator(`[data-testid="scene-label"][data-label="material-${target.id}"] button`).click()
      await page.waitForFunction((tag) => [...document.querySelectorAll('[data-testid="message-log"] li')].some((li) => li.textContent.includes("context.select from twin") && li.textContent.includes(tag)), tag, { timeout: 20_000 }).catch(() => {})
      const sent = (await log()).filter((l) => l.includes("context.select from twin")).find((l) => l.includes(tag)) ?? ""
      await frames.twin.getByTestId("focus-tag").filter({ hasText: tag }).waitFor({ timeout: 30_000 }).catch(() => {})
      await frames.twin.locator(`[data-testid="scene-label"][data-label="material-${target.id}"][data-lead="true"]`).waitFor({ timeout: 10_000 }).catch(() => {})
      await drawnOut()
      await shot("36d-materials-label-picked.png")
      const after = await labelState()
      const leads = after.labels.filter((l) => l.lead).map((l) => l.id)
      const registerTag = await frames.register.getByTestId("detail-tag").innerText().catch(() => "")
      check(
        "materials-label-select",
        `clicking the label of ${target.id} (${target.name}) sends context.select of ${tag} from the 3D Model, the register follows it, and that label alone is marked as the context's`,
        sent.includes('"kind":"tag"') && sent.includes(tag) && registerTag.includes(tag) && JSON.stringify(leads) === JSON.stringify([`material-${target.id}`]),
        { tag, message: sent, register: registerTag, leads }
      )
    }
    await frames.twin.getByTestId("overlay-close").click()
    await frames.twin.getByTestId("overlay-legend").waitFor({ state: "detached" })
  }

  // ---- a new session shows the context the last one showed (shot 24: a persona switch) ------------
  {
    const before = (await frames.twin.getByTestId("focus-tag").innerText()).trim()
    await frames.twin.getByRole("button", { name: "Account" }).click()
    await frames.twin.getByRole("button", { name: "Sign out" }).click()
    await frames.twin.getByTestId("signed-out").waitFor({ timeout: 30_000 })
    await signIn("twin", "Project reviewer")
    await frames.twin.locator('[data-model-state="ready"]').waitFor({ timeout: 180_000 })
    const shownAgain = await frames.twin.getByTestId("focus-tag").filter({ hasText: before }).waitFor({ timeout: 60_000 }).then(() => true, () => false)
    await drawnOut()
    await shot("02b-session-reapplied.png")
    const box = await boundsOf(before)
    const paint = box && selectionPaint(join(evidence, "02b-session-reapplied.png"), box)
    check("session-reapply", `signed out and in again, the 3D Model shows the context it showed before (${before}) selected, as the register and the DMS do`, shownAgain && paint?.blueInBox >= 100, { before, shownAgain, ...paint })
  }

  // ---- UC1: a context link selects sub-system 21-01; the model colours it beside the CMS ----------
  {
    const uc1 = await context.newPage()
    uc1.on("console", (m) => consoleLines.push(m.text()))
    await uc1.goto(`${SHELL}/?uc=uc1&system=${SUBSYSTEM}`)
    const twin = uc1.frameLocator('[data-panel="twin"] iframe')
    const cms = uc1.frameLocator('[data-panel="cms"] iframe')
    const twinFrame = () => uc1.frames().find((f) => f.url().startsWith(TWIN))
    const twinShot = (file) => panelShot(uc1, file)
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
    // RFP 3.2 steps 1 and 2: the sub-system is coloured among its system's sub-systems, so the one behind stands out.
    const system = twinData.systems.find((g) => g.subsystems.some((x) => x.code === SUBSYSTEM))
    const siblings = overview.subsystems.filter((s) => system.subsystems.some((x) => x.code === s.subsystem))
    const stage = overview.subsystems.find((s) => s.subsystem === SUBSYSTEM).stage
    const stages = [...new Set(siblings.map((s) => s.stage))].sort()
    const legendSystem = await legend.getAttribute("data-system")
    check("uc1-subsystem", `a context.select of sub-system ${SUBSYSTEM} (UC1 context link) colours every sub-system of system ${system.system} by CMS stage (${siblings.map((s) => `${s.subsystem} ${s.stage}`).join(", ")}), frames them and acks handled; the legend lists only the stages present, each with its rule`, ack && chip.includes(SUBSYSTEM) && legendSystem === system.system && JSON.stringify(inScope.map((r) => r.status).sort()) === JSON.stringify(stages) && rows.length === inScope.length && (await twin.getByTestId("legend-rule").count()) === rows.length && settled.length > 0, {
      ack,
      chip,
      legendSystem,
      legend: inScope,
      cms: siblings.map((s) => ({ subsystem: s.subsystem, stage: s.stage })),
      absentRow: await twin.getByTestId("legend-absent").innerText().catch(() => null),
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
    const wantSystem = expected(siblings)
    const wantAll = expected(overview.subsystems)
    check("uc1-counts", `the legend's tags per stage equal the CMS's, for system ${system.system} and for the whole model (${overview.subsystems.length} sub-systems, record issues and tags without a model object included)`, same(shown(rows), wantSystem) && same(shown(modelRows), wantAll), {
      [system.system]: { legend: shown(rows), cms: wantSystem },
      wholeModel: { legend: shown(modelRows), cms: wantAll },
      unmodelled: await twin.getByTestId("overlay-unmodelled").count(),
    })

    // Pixels: left of the legend, the picked sub-system's stage at full colour, its siblings' muted toward
    // the scene's grey (the twin's MUTE), and no other status colour.
    const mute = (hex) => `#${[1, 3, 5].map((i, k) => Math.round(parseInt(hex.slice(i, i + 2), 16) + ([44, 47, 51][k] - parseInt(hex.slice(i, i + 2), 16)) * 0.55).toString(16).padStart(2, "0")).join("")}`
    const frameBox = await uc1.locator('[data-panel="twin"] iframe').boundingBox()
    const legendBox = await legend.boundingBox()
    const sceneCrop = ["-crop", `${Math.floor(legendBox.x - frameBox.x - 4)}x${Math.floor(frameBox.height)}+0+0`]
    const near = (file, hex, crop = sceneCrop) => chroma(join(evidence, file), [hex], crop)[hex]
    const statusColours = Object.fromEntries(JSON.parse(readFileSync(join(root, "apps/twin/data/overlays/completion.json"), "utf8")).statuses.map((x) => [x.key, x.colour]))
    const siblingStages = siblings.filter((s) => s.subsystem !== SUBSYSTEM).map((s) => s.stage).filter((k) => k !== stage)
    const wanted = { full: statusColours[stage], muted: siblingStages.map((k) => mute(statusColours[k])) }
    const others = Object.entries(statusColours).filter(([k, c]) => k !== stage && !neutral(c)).map(([, c]) => c)
    const counted = chroma(join(evidence, "14-uc1-subsystem-21-01.png"), [wanted.full, ...wanted.muted, ...others], sceneCrop)
    const otherPixels = others.reduce((n, c) => n + counted[c], 0)
    const mutedPixels = wanted.muted.map((c) => counted[c])
    const swatch = await twin.locator(`[data-testid="legend-row"][data-status="${stage}"] span[aria-hidden]`).evaluate((el) => getComputedStyle(el).backgroundColor)
    check("uc1-pixels", `the model's pixels match the legend: ${SUBSYSTEM} in the ${stage} swatch's colour (shaded), its sibling sub-systems in their stage's colour muted toward the scene, and no status colour at full strength but ${stage}`, counted[wanted.full] >= 2000 && mutedPixels.every((n) => n >= 500) && otherPixels <= 0.01 * counted[wanted.full] && swatch === `rgb(${[1, 3, 5].map((i) => parseInt(statusColours[stage].slice(i, i + 2), 16)).join(", ")})`, {
      picked: { stage, colour: wanted.full, pixels: counted[wanted.full] },
      siblings: siblingStages.map((k, i) => ({ stage: k, muted: wanted.muted[i], pixels: mutedPixels[i] })),
      otherChromatic: otherPixels,
      swatch,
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
    const point = await clickPoint(uc1, PUMP_A)
    if (!point) throw new Error(`${PUMP_A} is not visible in the UC1 3D Model panel`)
    await uc1.mouse.click(point.x, point.y)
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

    // The overlay follows the context: a tag outside system 21 takes off the colours a system selection put on (shots 36 and 37).
    {
      const OUTSIDE = "TIE-PLET-4162"
      await twin.getByTestId("search-button").click()
      await twin.getByTestId("search-input").fill(OUTSIDE)
      await twin.getByRole("button", { name: new RegExp(`^${OUTSIDE}`) }).first().click()
      await twin.getByTestId("focus-tag").filter({ hasText: OUTSIDE }).waitFor({ timeout: 20_000 })
      const gone = await legend.waitFor({ state: "detached", timeout: 20_000 }).then(() => true, () => false)
      check("uc1-follow", `the completion colours a system selection put on stay while the context is inside system ${system.system} (${PUMP_A}) and come off once it moves outside it (${OUTSIDE}), so no legend names a scope the context left`, status.includes(stage) && gone, { insideChip: status, legendGone: gone })
    }

    // Clearing: the overlay's colours leave the model.
    await twin.getByTestId("overlay-completion").click()
    await legend.waitFor()
    await uc1.waitForTimeout(3000)
    await twin.getByTestId("overlay-close").click()
    await legend.waitFor({ state: "detached" })
    await uc1.waitForTimeout(5000)
    await twinShot("17-uc1-cleared.png")
    const after = near("17-uc1-cleared.png", stageOf[stage].colour, [])
    const pressed = await twin.getByTestId("overlay-completion").getAttribute("aria-pressed")
    check("uc1-clear", `closing the legend takes the colours off: no ${stage} pixel is left and the control is off`, after <= 20 && pressed === "false", { stagePixelsBefore: teal, stagePixelsAfter: after, pressed })
    // The toggles are remembered in this browser, and compose with the completion overlay: Ghost others on and
    // Zoom to selection off, then the shell loaded again on its context link, which selects sub-system 21-01.
    // The overlay colours the system, everything outside it is see-through, and the camera stays on Home.
    {
      await twin.getByTestId("toggle-ghost").click()
      await twin.getByTestId("toggle-zoom").click()
      const set = { ghostOthers: await twin.getByTestId("toggle-ghost").getAttribute("aria-pressed"), zoomToSelection: await twin.getByTestId("toggle-zoom").getAttribute("aria-pressed") }
      messageLog.push(...(await uc1Log()))
      // The shell cleans its address bar once it has read a context link, so the link itself is loaded again.
      await uc1.goto(`${SHELL}/?uc=uc1&system=${SUBSYSTEM}`)
      await twin.locator('[data-model-state="ready"]').waitFor({ timeout: 180_000 })
      await twin.locator(`[data-testid="overlay-legend"][data-scope="${SUBSYSTEM}"]`).waitFor({ timeout: 60_000 })
      const reloaded = { ghostOthers: await twin.getByTestId("toggle-ghost").getAttribute("aria-pressed"), zoomToSelection: await twin.getByTestId("toggle-zoom").getAttribute("aria-pressed") }
      check(
        "toggles-persist",
        "Ghost others and Zoom to selection survive a reload: set on and off in the 3D Model's toolbar, they read the same after the shell loads again in that tab",
        set.ghostOthers === "true" && set.zoomToSelection === "false" && reloaded.ghostOthers === "true" && reloaded.zoomToSelection === "false",
        { set, afterReload: reloaded }
      )
      await uc1.waitForTimeout(2000)
      await twin.getByTestId("focus-tag").filter({ hasText: SUBSYSTEM }).waitFor({ timeout: 20_000 })
      const cam = () => twinFrame().evaluate(() => window.capitcalcTwin.camera())
      const moved = (a, b) => Number((Math.hypot(...a.position.map((v, i) => v - b.position[i])) / a.metre).toFixed(3))
      const flights = await twinFrame().evaluate(() => performance.getEntriesByType("measure").filter((m) => m.name === "twin:select-to-settled" && m.detail?.system).length)
      await uc1.waitForTimeout(3000)
      await twinShot("18-uc1-ghost-others-zoom-off.png")
      const shown = await cam()
      const stageHex = statusColours[stage]
      const ghostOn = { steel: steelPixels(join(evidence, "18-uc1-ghost-others-zoom-off.png"), sceneCrop), stage: near("18-uc1-ghost-others-zoom-off.png", stageHex) }
      await twin.getByTestId("toggle-ghost").click()
      await uc1.waitForTimeout(3000)
      await twinShot("18b-uc1-zoom-off-ghost-off.png")
      const ghostOff = { steel: steelPixels(join(evidence, "18b-uc1-zoom-off-ghost-off.png"), sceneCrop), stage: near("18b-uc1-zoom-off-ghost-off.png", stageHex) }
      // Home lands where the camera already is: the selection did not move it.
      await twin.getByRole("button", { name: "Home view" }).click()
      await uc1.waitForTimeout(2000)
      const home = await cam()
      const from = await twinFrame().evaluate(() => performance.now())
      await twin.getByTestId("focus-go-to").click()
      let fit = []
      for (let wait = 0; wait < 40 && !fit.length; wait++) {
        await uc1.waitForTimeout(250)
        fit = await twinFrame().evaluate((from) => performance.getEntriesByType("measure").filter((m) => m.name === "twin:fit-to-settled" && m.startTime >= from).map((m) => Math.round(m.duration)), from)
      }
      const framed = await cam()
      await uc1.waitForTimeout(3000)
      await twinShot("18c-uc1-go-to.png")
      await surfaceAfter(twinFrame(), `Go to sub-system ${SUBSYSTEM} (UC1, Zoom to selection off)`)
      const legendStill = await legend.getAttribute("data-scope")
      check(
        "uc1-toggles",
        `with Ghost others on and Zoom to selection off, the UC1 context link to ${SUBSYSTEM} colours system ${system.system} by CMS stage (${stage} shows) and ghosts everything outside it (the model's steel under 30% of what Ghost others off leaves), with no camera flight: Home is where the camera stood; Go to frames the system and the overlay stays`,
        flights === 0 && moved(shown, home) < 0.01 && ghostOn.stage >= 200 && ghostOn.steel < 0.3 * ghostOff.steel && ghostOff.stage >= 200 && fit.length > 0 && moved(home, framed) > 1 && legendStill === SUBSYSTEM,
        { flightsMeasured: flights, cameraToHomeM: moved(shown, home), ghostOn, ghostOff, goTo: { fitToSettledMs: fit, cameraMovedM: moved(home, framed) }, legendScope: legendStill }
      )

      // The focus chip with Go to, at the width the 3D Model panel has in the UC0, UC1 and UC4 layouts on a
      // 1920 by 1200 screen with every panel present: the sub-system's name wraps (two lines at most) and is
      // never cut, and the chip stays inside the panel, clear of the toolbar and the legend.
      {
        const iframe = uc1.locator('[data-panel="twin"] iframe')
        const stage = await uc1.getByTestId("stage").boundingBox()
        const viewport = uc1.viewportSize()
        const bodyInset = (await uc1.locator('section.panel[data-panel="twin"]').boundingBox()).height - (await iframe.boundingBox()).height
        const box = { x: 0, y: 0, w: 1920 - (viewport.width - stage.width), h: 1200 - (viewport.height - stage.height) }
        const saved = await iframe.evaluate((el) => ({ width: el.style.width, height: el.style.height }))
        const fits = {}
        for (const uc of ["uc0", "uc1", "uc4"]) {
          const rect = place(USE_CASES.find((u) => u.id === uc).tree, box).rects.twin
          const size = { width: rect.w, height: Math.round(rect.h - bodyInset) }
          await iframe.evaluate((el, { width, height }) => Object.assign(el.style, { width: `${width}px`, height: `${height}px` }), size)
          await twin.getByTestId("focus-go-to").waitFor()
          await uc1.waitForTimeout(500)
          fits[uc] = {
            ...size,
            ...(await twinFrame().evaluate(() => {
              const chip = document.querySelector('[data-testid="focus-chip"]')
              const name = chip.querySelector('[data-testid="focus-tag"]')
              const range = document.createRange()
              range.selectNodeContents(name)
              const c = chip.getBoundingClientRect()
              const overlap = (b) => Boolean(b) && c.left < b.right && b.left < c.right && c.top < b.bottom && b.top < c.bottom
              return {
                name: name.textContent,
                lines: new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size,
                cut: name.scrollWidth > name.clientWidth + 1 || name.scrollHeight > name.clientHeight + 1,
                goTo: chip.querySelector('[data-testid="focus-go-to"]') !== null,
                inside: c.left >= 0 && c.top >= 0 && c.right <= innerWidth && c.bottom <= innerHeight,
                overToolbar: overlap(document.querySelector('[role="toolbar"]')?.getBoundingClientRect()),
                overLegend: overlap(document.querySelector('[data-testid="overlay-legend"]')?.getBoundingClientRect()),
                ...(() => {
                  // The toolbar and the legend's source line (its footer), both whole and apart.
                  const meet = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom
                  const toolbar = document.querySelector('[role="toolbar"]').getBoundingClientRect()
                  const legend = document.querySelector('[data-testid="overlay-legend"]')?.getBoundingClientRect()
                  const source = document.querySelector('[data-testid="overlay-legend"] footer')?.getBoundingClientRect()
                  if (!legend || !source) return { toolbarOverLegend: null, sourceShown: false }
                  return { toolbarOverLegend: meet(toolbar, legend), sourceShown: source.top >= legend.top && source.bottom <= legend.bottom + 0.5 && source.bottom <= innerHeight && !meet(toolbar, source) }
                })(),
              }
            })),
          }
          await twinShot(`18d-uc1-chip-${uc}-width.png`)
        }
        await iframe.evaluate((el, s) => Object.assign(el.style, s), saved)
        check(
          "chip-fit",
          `with Go to shown, the focus chip's "${fits.uc0.name}" is never cut at the 3D Model's width in the UC0, UC1 and UC4 layouts (${Object.values(fits).map((f) => f.width).join(", ")} px at 1920 by 1200): at most two lines, inside the panel, clear of the toolbar and the legend`,
          Object.values(fits).every((f) => f.goTo && !f.cut && f.lines <= 2 && f.inside && !f.overToolbar && !f.overLegend),
          fits
        )
        check(
          "toolbar-clears-legend",
          `with the completion legend shown, the model's toolbar keeps clear of it and its source line shows whole at the 3D Model's width in the UC0, UC1 and UC4 layouts (${Object.values(fits).map((f) => f.width).join(", ")} px at 1920 by 1200)`,
          Object.values(fits).every((f) => !f.toolbarOverLegend && f.sourceShown),
          Object.fromEntries(Object.entries(fits).map(([uc, f]) => [uc, { width: f.width, height: f.height, toolbarOverLegend: f.toolbarOverLegend, sourceShown: f.sourceShown }]))
        )
      }
      // Back to the defaults for the checks that follow.
      await twin.getByTestId("toggle-zoom").click()
      await twin.locator('[data-testid="toggle-zoom"][aria-pressed="true"]').waitFor()
    }

    messageLog.push(...(await uc1Log()))
    await uc1.close()
  }

  // ---- UC2: the 4D schedule overlay (RFP 3.3) -----------------------------------------------------
  {
    const seedRows = (file) =>
      readFileSync(join(root, "packages/seed/data", file), "utf8")
        .split("\n")
        .filter(Boolean)
        .map((l) => JSON.parse(l))
    const activities = seedRows("schedule/schedule_activities.jsonl")
    const byId = new Map(activities.map((a) => [a.activityId, a]))
    const DATA_DATE = seedRows("schedule/schedule_projects.jsonl").find((p) => p.version === "current").dataDate
    // Per version [start, finish]: the baseline and S1 as exported, the current schedule as Primavera holds it (actual, else remaining, else planned).
    const dates = Object.fromEntries(activities.map((a) => [a.activityId, { current: [startOf(a), finishOf(a)] }]))
    for (const v of seedRows("schedule/schedule_versions.jsonl")) dates[v.activityId][v.version] = [v.start, v.finish]
    const RANK = { "not-started": 0, "in-progress": 1, complete: 2 }
    const stateAt = ([start, finish], day) => (finish <= day ? "complete" : start <= day ? "in-progress" : "not-started")
    const keyAt = (id, version, day) => {
      const state = stateAt(dates[id][version], day)
      return version !== "baseline" && RANK[state] < RANK[stateAt(dates[id].baseline, day)] ? "late" : state
    }
    // An element's installation activity: the work-pack activity of its JIC_Tag.WorkPackage; a register tag
    // with no model object takes the one whose link names it. Objects per activity as the link counts them.
    const installs = activities.filter(installsWorkPack)
    const linked = new Set(installs.flatMap((a) => a.link.tags))
    const registerTags = seedRows("register/register_objects.jsonl").filter((o) => o.modelStatus === "modelled").map((o) => o.tag)
    function expectedLegend(version, day) {
      const out = Object.fromEntries(["not-started", "in-progress", "complete", "late", "none"].map((k) => [k, { tags: new Set(), objects: 0 }]))
      for (const a of installs) {
        const row = out[keyAt(a.activityId, version, day)]
        for (const t of a.link.tags) row.tags.add(t)
        row.objects += a.link.modelObjects
      }
      for (const t of registerTags) if (!linked.has(t)) out.none.tags.add(t)
      out.none.objects = MODEL_ELEMENTS - installs.reduce((n, a) => n + a.link.modelObjects, 0)
      return Object.fromEntries(Object.entries(out).map(([k, v]) => [k, { tags: v.tags.size, objects: v.objects }]))
    }
    const expectedDiff = (shown, other, day) => activities.filter((a) => stateAt(dates[a.activityId][shown], day) !== stateAt(dates[a.activityId][other], day)).map((a) => a.activityId).sort()
    const modelSchedule = modelFile("schedule.json")
    const expectedConflicts = (day) => modelSchedule.records.conflicts.filter((c) => c.from <= day && day <= c.to).map((c) => c.id).sort()

    const uc2 = await context.newPage()
    uc2.on("console", (m) => consoleLines.push(m.text()))
    await uc2.goto(`${SHELL}/?uc=uc2&activity=${WORK_PACK_ACTIVITY}`)
    const twin = uc2.frameLocator('[data-panel="twin"] iframe')
    const twinFrame = () => uc2.frames().find((f) => f.url().startsWith(TWIN))
    /** The model alone, its scene labels hidden: what a pixel count of its marks reads (a label's edge over the model blends into their colours). */
    const modelShot = async (file) => {
      // display, not visibility: each placed label sets its own visibility, which a parent's does not override.
      const layer = (v) => twinFrame().evaluate((v) => document.querySelector('[data-testid="scene-labels"]')?.style.setProperty("display", v), v)
      await layer("none")
      await twinShot(file)
      await layer("")
    }
    const twinShot = (file) => panelShot(uc2, file)
    const uc2Log = () => uc2.getByTestId("message-log").locator("li").allTextContents()
    const chip = twin.getByTestId("focus-chip")
    await twin.locator('[data-model-state="ready"]').waitFor({ timeout: 180_000 })

    // A work-pack activity from the shell's context link: its work pack's elements are selected and flown to.
    await twin.locator(`[data-testid="focus-chip"][data-activity="${WORK_PACK_ACTIVITY}"]`).waitFor({ timeout: 60_000 })
    await uc2.waitForFunction(() => document.querySelector('[data-testid="message-log"]')?.textContent?.includes("context.ack from twin"), null, { timeout: 20_000 })
    await uc2.waitForTimeout(5000)
    await twinShot("20-uc2-activity-selected.png")
    await surfaceAfter(twinFrame(), `activity ${WORK_PACK_ACTIVITY} (UC2 context link)`)
    const workPack = byId.get(WORK_PACK_ACTIVITY)
    const chipText = await chip.innerText()
    const ack = (await uc2Log()).filter((l) => l.includes("context.ack from twin")).at(-1) ?? ""
    const blue = bluePixels(join(evidence, "20-uc2-activity-selected.png"))
    // Framed so the selection reads (shot 26): the work pack's box on screen spans most of the panel.
    const panel = await uc2.locator('[data-panel="twin"] iframe').boundingBox()
    const packBox = await twinFrame().evaluate((wp) => window.capitcalcTwin.boundsOf({ kind: "workPack", workPack: wp }), workPack.workPack)
    const packSpan = packBox && Math.max((packBox.x1 - packBox.x0) / panel.width, (packBox.y1 - packBox.y0) / panel.height)
    check("uc2-activity-select", `a context.select of activity ${WORK_PACK_ACTIVITY} (UC2 context link) selects the ${workPack.link.modelObjects} objects of work pack ${workPack.workPack} in the viewer's blue, flies to frame them (their box spans at least half the panel) and acks handled; the chip names the activity`, ack.includes('"handled":true') && chipText.includes(WORK_PACK_ACTIVITY) && chipText.includes(workPack.name) && chipText.includes(`${workPack.link.modelObjects} objects`) && blue >= 400 && packSpan >= 0.5, {
      ack,
      chip: chipText,
      seedModelObjects: workPack.link.modelObjects,
      selectionBluePixels: blue,
      workPackSpan: packSpan && Number(packSpan.toFixed(2)),
    })

    // The other kinds of activity, sent as the shell sends a selection; the twin's own ack is read off the wire.
    const sendSelect = (target) =>
      uc2.evaluate(
        async ({ target, twinOrigin }) => {
          const frame = document.querySelector('[data-panel="twin"] iframe')
          const id = `verify-${Math.random().toString(36).slice(2, 14)}`
          const ack = new Promise((resolve) => {
            const on = (e) => {
              if (e.origin !== twinOrigin || e.data?.topic !== "context.ack" || e.data.payload?.selection !== id) return
              removeEventListener("message", on)
              resolve(e.data.payload)
            }
            addEventListener("message", on)
          })
          frame.contentWindow.postMessage({ protocol: "capitcalc.context", v: 1, id, ts: Date.now(), from: "shell", topic: "context.select", payload: { target, origin: "shell" } }, twinOrigin)
          return Promise.race([ack, new Promise((r) => setTimeout(() => r(null), 30_000))])
        },
        { target, twinOrigin: TWIN }
      )
    const subsystemAck = await sendSelect({ kind: "activity", id: SUBSYSTEM_ACTIVITY })
    const subsystemChip = await twin
      .locator(`[data-testid="focus-chip"][data-activity="${SUBSYSTEM_ACTIVITY}"]`)
      .innerText({ timeout: 20_000 })
      .catch(() => chip.innerText({ timeout: 1000 }).catch(() => "no chip"))
    const projectAck = await sendSelect({ kind: "activity", id: PROJECT_ACTIVITY })
    const projectBanner = await twin.getByTestId("banner").innerText()
    const unknownAck = await sendSelect({ kind: "activity", id: UNKNOWN_ACTIVITY })
    const subsystemCode = byId.get(SUBSYSTEM_ACTIVITY).link.subsystem.split(" ")[0]
    check("uc2-activity-kinds", `a sub-system activity (${SUBSYSTEM_ACTIVITY}) frames sub-system ${subsystemCode} and acks handled; a project-level activity (${PROJECT_ACTIVITY}) and an unknown id ack handled false with a reason`, subsystemAck?.handled === true && subsystemChip.includes(SUBSYSTEM_ACTIVITY) && subsystemChip.includes("sub-system framed") && projectAck?.handled === false && /project-level/.test(projectAck.reason) && unknownAck?.handled === false && unknownAck.reason.includes(UNKNOWN_ACTIVITY), {
      subsystem: { ack: subsystemAck, chip: subsystemChip },
      project: { ack: projectAck, banner: projectBanner },
      unknown: { ack: unknownAck },
    })

    await twin.getByTestId("banner").getByRole("button", { name: "Dismiss" }).click()
    // The scene as the model draws it, from the camera the 4D shots keep: what "own material" looks like.
    await uc2.waitForTimeout(5000)
    await twinShot("20b-uc2-before-4d.png")

    // The 4D overlay: the legend at three dates of the current schedule, equal to the seed recomputed.
    await twin.getByTestId("overlay-schedule").click()
    await twin.getByTestId("scrubber").waitFor()
    const readDay = () => twin.getByTestId("scrub-date").getAttribute("data-day")
    // At the data date the thumb sits on the data-date line: its label stays clear of the thumb (shots 28 to 30),
    // and the date is shown once, written as the app writes dates.
    {
      await uc2.waitForTimeout(400)
      const label = await twin.getByTestId("scrub-data-date-label").boundingBox()
      const thumb = await twin.getByTestId("scrub-thumb").boundingBox()
      const overlap = Math.max(0, Math.min(label.x + label.width, thumb.x + thumb.width) - Math.max(label.x, thumb.x)) * Math.max(0, Math.min(label.y + label.height, thumb.y + thumb.height) - Math.max(label.y, thumb.y))
      const field = await twin.getByTestId("scrub-input").inputValue()
      const nativeDates = await twin.locator('input[type="date"]').count()
      check("uc2-date-label", `at the data date (${DATA_DATE}) the "Data date" label and the scrubber thumb do not overlap, and the date is shown once, in the app's own format`, (await readDay()) === DATA_DATE && overlap === 0 && field === new Date(`${DATA_DATE}T00:00:00Z`).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" }) && nativeDates === 0, { day: await readDay(), label, thumb, overlap, field, nativeDates })
    }
    async function goTo(day) {
      await twin.getByTestId("scrub-input").fill(day)
      await twin.getByTestId("scrub-input").press("Enter")
      await twin.locator(`[data-testid="scrub-date"][data-day="${day}"]`).waitFor({ timeout: 10_000 })
      await uc2.waitForTimeout(150)
    }
    const legendOf = async () => Object.fromEntries((await legendRows(twin)).map((r) => [r.status, { tags: r.tags, objects: r.objects }]))
    const same = (a, b) => JSON.stringify(Object.entries(a).sort()) === JSON.stringify(Object.entries(b).sort())
    const legends = {}
    for (const [i, d] of LEGEND_DATES.entries()) {
      const day = d ?? DATA_DATE
      await goTo(day)
      legends[day] = { legend: await legendOf(), seed: expectedLegend("current", day) }
      await uc2.waitForTimeout(5000)
      await twinShot(`${21 + i}-uc2-4d-current-${day}.png`)
    }
    check("uc2-legend", `the 4D legend on the current schedule equals the seed recomputed (installation activity per work pack, state at the date, late against the baseline) at ${Object.keys(legends).join(", ")}`, Object.values(legends).every((l) => same(l.legend, l.seed)), legends)

    // What the 4D overlay draws, from the pixels of the shots above against the scene before it: the
    // scene left of the legend and above the scrubber and the chip. Complete and unlinked objects keep
    // their own material, so the scene matches the one before; not started is ghosted, so the steel
    // drops out; no object carries the old complete tint; a late object is drawn in the late colour.
    {
      const frameBox = await uc2.locator('[data-panel="twin"] iframe').boundingBox()
      const boxIn = async (id) => twin.getByTestId(id).boundingBox().then((b) => b && { x: b.x - frameBox.x, y: b.y - frameBox.y })
      const [legendAt, scrubberAt, chipAt] = await Promise.all([boxIn("overlay-legend"), boxIn("scrubber"), twin.getByTestId("focus-chip").count().then((n) => (n ? boxIn("focus-chip") : null))])
      const crop = ["-crop", `${Math.floor(legendAt.x - 4)}x${Math.floor(Math.min(scrubberAt.y, chipAt?.y ?? Infinity) - 4)}+0+0`]
      const before = join(evidence, "20b-uc2-before-4d.png")
      const steelBefore = steelPixels(before, crop)
      const statuses = Object.fromEntries((await legendRows(twin)).map((r) => [r.status, r]))
      const lateHex = statuses.late.colour
      const OLD_COMPLETE_TINT = "#3daa8c"
      const looks = await twin.getByTestId("legend-row").evaluateAll((rows) => Object.fromEntries(rows.map((r) => [r.dataset.status, r.dataset.look ?? null])))
      const shots = Object.fromEntries(
        Object.keys(legends).map((day, i) => {
          const file = join(evidence, `${21 + i}-uc2-4d-current-${day}.png`)
          const tints = chroma(file, [OLD_COMPLETE_TINT, lateHex], crop)
          return [day, { changedShare: changedShare(before, file, crop), steelShare: Number((steelPixels(file, crop) / steelBefore).toFixed(3)), completeTintPixels: tints[OLD_COMPLETE_TINT], latePixels: tints[lateHex] }]
        })
      )
      const pixelsOfCrop = (legendAt.x - 4) * (Math.min(scrubberAt.y, chipAt?.y ?? Infinity) - 4)
      // A late tag at the data date, where it is on screen now: its box holds the late colour.
      await goTo(DATA_DATE)
      await uc2.waitForTimeout(5000)
      await twinShot("26-uc2-4d-late-at-data-date.png")
      const lateTags = installs.filter((a) => keyAt(a.activityId, "current", DATA_DATE) === "late").flatMap((a) => a.link.tags)
      let late = null
      for (const tag of lateTags) {
        const box = await twinFrame().evaluate((t) => window.capitcalcTwin.boundsOf(t), tag)
        if (!box || box.x1 - box.x0 < 8 || box.y1 - box.y0 < 8) continue
        const area = { x: Math.floor(box.x0 - frameBox.x), y: Math.floor(box.y0 - frameBox.y), w: Math.ceil(box.x1 - box.x0), h: Math.ceil(box.y1 - box.y0) }
        const inBox = chroma(join(evidence, "26-uc2-4d-late-at-data-date.png"), [lateHex], ["-crop", `${area.w}x${area.h}+${area.x}+${area.y}`])[lateHex]
        late = { tag, box: area, latePixelsInBox: inBox }
        if (inBox >= 20) break
      }
      const [early, dataDate] = [shots["2024-08-10"], shots[DATA_DATE]]
      check(
        "uc2-4d-look",
        `the 4D overlay reads as a construction sequence: complete draws its own material, not started is ghosted, late is in the late colour. At 2024-08-10 most of the structure's steel is ghosted; at the data date the scene matches the one before the overlay (no complete-green field, the seabed untinted) and a late tag is drawn in ${lateHex}; the legend swatches say own colours and ghosted`,
        early.steelShare < 0.5 &&
          dataDate.steelShare > 0.6 &&
          dataDate.changedShare < 0.05 &&
          Object.values(shots).every((s) => s.completeTintPixels < 0.002 * pixelsOfCrop) &&
          dataDate.latePixels >= 100 &&
          late?.latePixelsInBox >= 20 &&
          looks.complete === "own" &&
          looks["not-started"] === "ghost" &&
          looks.none === "own" &&
          !looks["in-progress"] &&
          !looks.late,
        { steelPixelsBefore: steelBefore, shots, late, looks }
      )
    }

    // Version comparisons at a date inside CF-01: the activities whose state differs, by name; the conflicts active then.
    const diffOf = async () => (await twin.getByTestId("diff-activity").evaluateAll((els) => els.map((e) => e.dataset.activity))).sort()
    const namesOk = async () => {
      const shown = await twin.getByTestId("diff-activity").evaluateAll((els) => els.map((e) => [e.dataset.activity, e.querySelector('[data-testid="diff-activity-name"]').textContent]))
      return shown.every(([id, name]) => byId.get(id)?.name === name)
    }
    await goTo(COMPARE_DATE)
    const comparisons = {}
    for (const [shown, other] of [
      ["baseline", "S1"],
      ["current", "S1"],
    ]) {
      await twin.getByTestId(`version-${shown}`).click()
      await twin.locator(`[data-testid="version-${shown}"][aria-pressed="true"]`).waitFor()
      await twin.getByTestId("compare-select").selectOption(other)
      await twin.locator(`[data-testid="diff-list"]`).waitFor()
      comparisons[`${shown} vs ${other}`] = { shown: await diffOf(), seed: expectedDiff(shown, other, COMPARE_DATE), namesMatchSeed: await namesOk() }
    }
    const conflictsCurrent = (await twin.getByTestId("conflict").evaluateAll((els) => els.map((e) => e.dataset.conflict))).sort()
    await twin.getByTestId("version-S1").click()
    await twin.getByTestId("compare-select").selectOption("current")
    await twin.locator(`[data-testid="diff-list"]`).waitFor()
    comparisons["S1 vs current"] = { shown: await diffOf(), seed: expectedDiff("S1", "current", COMPARE_DATE), namesMatchSeed: await namesOk() }
    const conflictsS1 = await twin.getByTestId("conflict").evaluateAll((els) => els.map((e) => ({ id: e.dataset.conflict, resolved: e.dataset.resolved, text: e.innerText })))
    const resolvedByS1 = modelSchedule.records.conflicts.filter((c) => c.resolved_by_scenario === "S1").map((c) => c.id)
    await uc2.waitForTimeout(5000)
    await twinShot("24-uc2-4d-S1-against-current.png")
    await modelShot("24m-uc2-4d-S1-against-current-model.png")
    check("uc2-compare", `at ${COMPARE_DATE} the compare lists name exactly the activities whose state differs between the versions, recomputed from the seed: baseline vs S1, current vs S1 and S1 vs current`, Object.values(comparisons).every((c) => JSON.stringify(c.shown) === JSON.stringify(c.seed) && c.namesMatchSeed && c.shown.length > 0), comparisons)
    check("uc2-conflicts", `the conflicts active at ${COMPARE_DATE} are the model's derived ones whose window holds the date, labelled derived, their temporary works named as demonstration assumptions; S1 marks the one it resolves`, JSON.stringify(conflictsCurrent) === JSON.stringify(expectedConflicts(COMPARE_DATE)) && conflictsS1.length === conflictsCurrent.length && conflictsS1.every((c) => /derived/i.test(c.text) && c.resolved === String(resolvedByS1.includes(c.id))) && conflictsS1.some((c) => c.resolved === "true") && conflictsS1.every((c) => /demonstration assumption/.test(c.text)), {
      current: conflictsCurrent,
      expected: expectedConflicts(COMPARE_DATE),
      S1: conflictsS1.map(({ id, resolved }) => ({ id, resolved })),
      resolvedByS1,
    })

    // The S1 difference and the derived conflict where they happen (RFP 3.3 steps 3, 5 and 6, shot 30): the
    // differing activities' objects marked in the model, the conflict labelled derived at its work and
    // struck through where S1 resolves it, its temporary works drawn as labelled demonstration assumptions.
    {
      const sceneCrop = async () => {
        const frameBox = await uc2.locator('[data-panel="twin"] iframe').boundingBox()
        const legendBox = await twin.getByTestId("overlay-legend").boundingBox()
        return ["-crop", `${Math.floor(legendBox.x - frameBox.x - 4)}x${Math.floor(frameBox.height)}+0+0`]
      }
      const marksOf = () => twin.getByTestId("mark-row").evaluateAll((rows) => Object.fromEntries(rows.map((r) => [r.dataset.kind, Number(r.dataset.objects)])))
      const labelsOf = () => twin.getByTestId("scene-label").evaluateAll((els) => els.map((e) => ({ id: e.dataset.label, tone: e.dataset.tone, struck: e.dataset.struck, text: e.innerText, shown: e.style.visibility !== "hidden" })))
      const resolvedId = resolvedByS1[0]
      const temporary = modelSchedule.records.conflicts.find((c) => c.id === resolvedId).temporary_works
      const inS1 = { marks: await marksOf(), labels: await labelsOf(), differsPixels: chroma(join(evidence, "24m-uc2-4d-S1-against-current-model.png"), ["#36e0b0"], await sceneCrop())["#36e0b0"] }
      await twin.getByTestId("version-current").click()
      await twin.getByTestId("compare-select").selectOption("S1")
      await twin.locator(`[data-testid="scene-label"][data-label="${resolvedId}"][data-struck="false"]`).waitFor({ timeout: 10_000 })
      const from = await twinFrame().evaluate(() => performance.now())
      await twin.locator(`[data-testid="conflict"][data-conflict="${resolvedId}"]`).getByTestId("conflict-open").click()
      let framed = []
      for (let wait = 0; wait < 40 && !framed.length; wait++) {
        await uc2.waitForTimeout(250)
        framed = await twinFrame().evaluate((from) => performance.getEntriesByType("measure").filter((m) => m.name === "twin:conflict-to-settled" && m.startTime >= from).map((m) => Math.round(m.duration)), from)
      }
      await uc2.waitForTimeout(5000)
      await twinShot("24b-uc2-4d-conflict-in-model.png")
      await surfaceAfter(twinFrame(), `conflict ${resolvedId} opened in the 4D review`)
      const inCurrent = { marks: await marksOf(), labels: await labelsOf(), conflictToSettledMs: framed }
      const assumptions = (l) => temporary.every((id) => l.some((x) => x.id === id && x.tone === "assumption" && /demonstration assumption/.test(x.text)))
      const conflictLabel = (l, struck) => l.some((x) => x.id === resolvedId && x.tone === "conflict" && x.struck === String(struck) && /derived|resolved/.test(x.text))
      check("uc2-conflict-in-model", `at ${COMPARE_DATE}, S1 against Current marks the objects of the activities that differ in the model and labels each at its work with both states, and ${resolvedId} stands at its work struck through as resolved in S1; on Current its objects are marked, it is labelled derived conflict, and opening it frames it; its temporary works (${temporary.join(", ")}) are drawn and labelled demonstration assumptions, never model data`, inS1.marks.differs > 0 && comparisons["S1 vs current"].seed.slice(0, 4).every((id) => inS1.labels.some((x) => x.id === `diff-${id}` && x.tone === "differs" && /in S1/.test(x.text) && /in Current/.test(x.text))) && !inS1.marks.conflict && conflictLabel(inS1.labels, true) && assumptions(inS1.labels) && inCurrent.marks.conflict > 0 && conflictLabel(inCurrent.labels, false) && assumptions(inCurrent.labels) && framed.length > 0, { inS1, inCurrent })
    }

    // A compared activity, clicked: the twin selects it and tells the other panels.
    const clicked = (await diffOf())[0]
    await twin.locator(`[data-testid="diff-activity"][data-activity="${clicked}"]`).click()
    await twin.locator(`[data-testid="focus-chip"][data-activity="${clicked}"]`).waitFor({ timeout: 20_000 })
    await uc2.waitForFunction((id) => [...document.querySelectorAll('[data-testid="message-log"] li')].some((li) => li.textContent.includes("context.select from twin") && li.textContent.includes(id)), clicked, { timeout: 20_000 })
    const sent = (await uc2Log()).filter((l) => l.includes("context.select from twin")).at(-1) ?? ""
    check("uc2-diff-select", `clicking ${clicked} in the compare list selects it in the model and sends context.select of the activity`, sent.includes('"kind":"activity"') && sent.includes(clicked), { message: sent, chip: await chip.innerText() })

    // Keys and the look-ahead: arrows step a day, Shift a week, Home and End go to the range's ends.
    await twin.getByTestId("version-current").click()
    await twin.getByTestId("compare-select").selectOption("")
    await goTo(DATA_DATE)
    const slider = twin.getByTestId("scrubber")
    const full = { from: await slider.getAttribute("data-from"), to: await slider.getAttribute("data-to") }
    const shift = (iso, n) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10)
    await slider.focus()
    const keyDays = {}
    // The readout follows on the next animation frame, which software WebGL can hold back for a second or more.
    for (const [key, want] of [
      ["ArrowRight", shift(DATA_DATE, 1)],
      ["Shift+ArrowRight", shift(DATA_DATE, 8)],
      ["ArrowLeft", shift(DATA_DATE, 7)],
      ["Home", full.from],
      ["End", full.to],
    ]) {
      await slider.press(key)
      await twin.locator(`[data-testid="scrub-date"][data-day="${want}"]`).waitFor({ timeout: 10_000 }).catch(() => {})
      keyDays[key] = { want, got: await readDay() }
    }
    await twin.getByTestId("range-month").click()
    await uc2.waitForTimeout(200)
    const month = { from: await slider.getAttribute("data-from"), to: await slider.getAttribute("data-to"), day: await readDay() }
    const lookAhead = modelSchedule.records.look_ahead.find((l) => l.name === "1 month")
    check("uc2-keys-lookahead", "on the slider ArrowRight steps a day, Shift a week, Home and End reach the range's ends; the 1-month look-ahead spans the model's window from the data date and opens on it", Object.values(keyDays).every((k) => k.want === k.got) && month.from === lookAhead.from && month.to === lookAhead.to && month.day === lookAhead.from, {
      keyDays,
      full,
      month,
      modelWindow: { from: lookAhead.from, to: lookAhead.to },
    })
    await uc2.waitForTimeout(4000)
    await twinShot("25-uc2-4d-look-ahead.png")
    await modelShot("25m-uc2-4d-look-ahead-model.png")
    await surfaceAfter(twinFrame(), `the 1-month look-ahead, after ${clicked} picked in the compare list`)
    // RFP 3.3 step 1: the look-ahead marks the work planned to start inside it that has not started yet.
    {
      const inWindow = installs.filter((a) => keyAt(a.activityId, "current", lookAhead.from) === "not-started" && dates[a.activityId].current[0] >= lookAhead.from && dates[a.activityId].current[0] <= lookAhead.to)
      const seedObjects = inWindow.reduce((n, a) => n + a.link.modelObjects, 0)
      const planned = Number(await twin.locator('[data-testid="mark-row"][data-kind="planned"]').getAttribute("data-objects"))
      const frameBox = await uc2.locator('[data-panel="twin"] iframe').boundingBox()
      const legendBox = await twin.getByTestId("overlay-legend").boundingBox()
      const crop = ["-crop", `${Math.floor(legendBox.x - frameBox.x - 4)}x${Math.floor(frameBox.height)}+0+0`]
      const pixels = chroma(join(evidence, "25m-uc2-4d-look-ahead-model.png"), ["#b8f075"], crop)["#b8f075"]
      // The control: the same scene with no look-ahead, where nothing is drawn in that colour.
      const control = chroma(join(evidence, "24m-uc2-4d-S1-against-current-model.png"), ["#b8f075"], crop)["#b8f075"]
      check("uc2-lookahead-planned", `the 1-month look-ahead marks the objects of installation work planned to start in it (${inWindow.map((a) => a.activityId).join(", ")}: ${seedObjects} objects by the seed, less any the conflict at the date marks), and the model shows them`, planned > 0 && planned <= seedObjects && pixels >= 20 && pixels > 5 * (control + 1), { planned, seedObjects, activities: inWindow.map((a) => a.activityId), pixels, controlPixels: control })
    }

    // Play, and its reduced-motion path: a week a step on a timer, no thumb transition, no pop.
    const knob = twin.getByTestId("scrub-thumb")
    // Every day the readout shows while playing, recorded in the frame as it changes: polling it from here
    // under a loaded machine missed steps and read a week's step as 14 or 21 days.
    async function play(ms) {
      await twinFrame().evaluate(() => {
        const read = () => document.querySelector('[data-testid="scrub-date"]')?.dataset.day
        window.__played = [read()]
        window.__playObserver = new MutationObserver(() => {
          const d = read()
          if (d && window.__played.at(-1) !== d) window.__played.push(d)
        })
        window.__playObserver.observe(document.body, { subtree: true, attributes: true, attributeFilter: ["data-day"] })
      })
      await twin.getByTestId("scrub-play").click()
      await uc2.waitForTimeout(ms)
      await twin.getByTestId("scrub-play").click()
      const days = await twinFrame().evaluate(() => {
        window.__playObserver.disconnect()
        return window.__played
      })
      const steps = days.slice(1).map((d, i) => (Date.parse(d) - Date.parse(days[i])) / 86_400_000)
      return { days: days.length, steps }
    }
    await goTo(lookAhead.from)
    const normalPlay = await play(2500)
    const motion = { knobTransition: await knob.evaluate((el) => getComputedStyle(el).transitionDuration), scrubberAnimation: await twin.getByTestId("scrubber-panel").evaluate((el) => getComputedStyle(el).animationName) }
    await uc2.emulateMedia({ reducedMotion: "reduce" })
    await goTo(lookAhead.from)
    const reducedPlay = await play(2300)
    const reduced = {
      knobTransition: await knob.evaluate((el) => getComputedStyle(el).transitionDuration),
      scrubberAnimation: await twin.getByTestId("scrubber-panel").evaluate((el) => getComputedStyle(el).animationName),
      legendAnimation: await twin.getByTestId("overlay-legend").evaluate((el) => getComputedStyle(el).animationName),
    }
    await uc2.emulateMedia({ reducedMotion: "no-preference" })
    check("uc2-reduced-motion", "with prefers-reduced-motion play steps a week at a time on a timer, the thumb has no transition and the scrubber and legend no pop; without it play moves day by day", reducedPlay.steps.length >= 2 && reducedPlay.steps.every((n) => n === 7) && reduced.knobTransition === "0s" && reduced.scrubberAnimation === "none" && reduced.legendAnimation === "none" && motion.knobTransition !== "0s" && motion.scrubberAnimation === "pop-in" && normalPlay.steps.length >= 2 && normalPlay.steps.some((n) => n !== 7), {
      reduced: { ...reduced, steps: reducedPlay.steps },
      normal: { ...motion, distinctDays: normalPlay.days, stepsHead: normalPlay.steps.slice(0, 12) },
    })

    // Scrub frame time over a scripted drag (benchmark-checklist): the main-thread time of each painted frame
    // (twin:scrub-frame), the rAF intervals, and the twin's event-loop stalls over 50 ms (a 10 ms timer's late
    // ticks; long-animation-frame entries are not reported in a cross-site frame). A control drag over July 2025
    // to March 2026, where no installation activity changes state, paints nothing: it separates the frame cost of
    // the viewer's own rendering from the repaint's.
    await twin.getByTestId("range-full").click()
    await goTo(DATA_DATE)
    await uc2.waitForTimeout(1000)
    const span = (Date.parse(full.to) - Date.parse(full.from)) / 86_400_000
    /** The track where it is now: the frame's box on the page plus the track's box in the frame. */
    const trackNow = async () => {
      const frameBox = await uc2.locator('[data-panel="twin"] iframe').boundingBox()
      const r = await twin.getByTestId("scrubber").evaluate((el) => {
        const b = el.getBoundingClientRect()
        return { x: b.x, y: b.y, width: b.width, height: b.height }
      })
      return { x: frameBox.x + r.x, y: frameBox.y + r.y, width: r.width, height: r.height, frameX: frameBox.x, frameY: frameBox.y }
    }
    // Two animation frames in the twin: every frame the last input asked for has run (software WebGL can hold one back for seconds).
    const flush = () => twinFrame().evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))))
    const quiet = ["2025-07-05", "2026-03-12"]
    const busy = ["2021-07-10", "2027-06-10"]
    async function drag([day0, day1]) {
      await flush()
      const track = await trackNow()
      const xOf = (iso) => track.x + ((Date.parse(iso) - Date.parse(full.from)) / 86_400_000 / span) * track.width
      const [x0, x1] = [xOf(day0), xOf(day1)]
      await twinFrame().evaluate(() => {
        performance.clearMeasures("twin:scrub-frame")
        window.__scrub = { raf: [], stalls: [] }
        let lastTick = performance.now()
        window.__scrub.timer = setInterval(() => {
          const t = performance.now()
          if (t - lastTick - 10 > 50) window.__scrub.stalls.push(t - lastTick - 10)
          lastTick = t
        }, 10)
        let last = performance.now()
        const tick = (t) => {
          window.__scrub.raf.push(t - last)
          last = t
          window.__scrub.id = requestAnimationFrame(tick)
        }
        window.__scrub.id = requestAnimationFrame(tick)
      })
      const y = track.y + track.height / 2
      const hit = await twinFrame().evaluate(([x, y]) => {
        const e = document.elementFromPoint(x, y)
        return `${e?.tagName}[${e?.getAttribute("data-testid") ?? e?.className}]`
      }, [x0 - track.frameX, y - track.frameY])
      await uc2.mouse.move(x0, y)
      await uc2.mouse.down()
      for (let k = 1; k <= DRAG_MOVES; k++) {
        await uc2.mouse.move(x0 + ((x1 - x0) * k) / DRAG_MOVES, y)
        await uc2.waitForTimeout(16)
      }
      await uc2.mouse.up()
      // Input can queue behind a stalled frame: wait until the release committed a day near the pointer's last one.
      const end = Date.parse(day1)
      const released = await twinFrame()
        .waitForFunction(
          (end) => {
            const day = document.querySelector('[data-testid="scrub-date"]')?.dataset.day
            const input = document.querySelector('[data-testid="scrub-input"]')?.dataset.day
            return day && day === input && Math.abs(Date.parse(day) - end) <= 3 * 86_400_000
          },
          end,
          { timeout: 30_000 }
        )
        .then(
          () => true,
          () => false
        )
      await flush()
      const result = await twinFrame().evaluate(() => {
        cancelAnimationFrame(window.__scrub.id)
        clearInterval(window.__scrub.timer)
        const frames = performance.getEntriesByType("measure").filter((m) => m.name === "twin:scrub-frame").map((m) => ({ ms: m.duration, ...m.detail }))
        return { frames, raf: window.__scrub.raf.slice(1), stalls: window.__scrub.stalls, input: document.querySelector('[data-testid="scrub-input"]')?.dataset.day, day: document.querySelector('[data-testid="scrub-date"]').dataset.day }
      })
      return { ...result, released, hit, track: { x: Math.round(track.x), width: Math.round(track.width), frameX: track.frameX }, end: day1 }
    }
    // One warm-up drag each way, timed but not reported. They must land on the track too: a thumb layer that
    // overflowed the panel once let the browser scroll the whole panel 663 px sideways.
    const warmup = [await drag(busy), await drag([...busy].reverse())]
    const runs = { busy: [], quiet: [] }
    for (let i = 0; i < DRAG_ROUNDS; i++) {
      runs.busy.push(await drag(i % 2 ? [...busy].reverse() : busy))
      await goTo("2025-10-01") // inside the quiet window, so its first frame changes nothing either
      runs.quiet.push(await drag(i % 2 ? [...quiet].reverse() : quiet))
    }
    const releasedDay = await readDay()
    const releasedLegend = await legendOf()
    const q = (xs, p) => {
      const s = [...xs].sort((a, b) => a - b)
      return s.length ? Number(s[Math.min(s.length - 1, Math.floor(p * s.length))].toFixed(2)) : null
    }
    const stats = (xs) => ({ n: xs.length, p50: q(xs, 0.5), p95: q(xs, 0.95), max: q(xs, 1) })
    const round = (x) => (typeof x === "number" ? Math.round(x * 10) / 10 : x)
    const summary = (list) => {
      const frames = list.flatMap((r) => r.frames)
      const raf = list.flatMap((r) => r.raf)
      const stalls = list.flatMap((r) => r.stalls)
      return {
        paintedFrames: stats(frames.map((f) => f.ms)),
        paintMs: stats(frames.map((f) => f.paintMs)),
        tallyMs: stats(frames.map((f) => f.tallyMs)),
        touched: stats(frames.map((f) => f.touched)),
        framesOver16_7ms: frames.filter((f) => f.ms > 16.7).length,
        // Where the slowest frames went: hiding and showing (ghosts), the ground shadow turned, the rest of the paint, the count.
        slowest: [...frames]
          .sort((a, b) => b.ms - a.ms)
          .slice(0, 3)
          .map((f) => ({ ms: round(f.ms), day: f.day, paintMs: round(f.paintMs), revealMs: round(f.revealMs), shadowMs: round(f.shadowMs), shadowTurned: f.shadowTurned, tallyMs: round(f.tallyMs), touched: f.touched })),
        shadowTurns: frames.filter((f) => f.shadowTurned).map((f) => ({ ms: round(f.ms), shadowMs: round(f.shadowMs), day: f.day })),
        rafIntervalsMs: stats(raf),
        /** Intervals of two frames or more: a frame the display missed. */
        rafMissed: raf.filter((x) => x > 16.7 * 1.5).length,
        rafOver100ms: raf.filter((x) => x > 100).length,
        rafMissedMs: Math.round(raf.filter((x) => x > 16.7 * 1.5).reduce((n, x) => n + x, 0)),
        mainThreadStalls: { n: stalls.length, totalMs: Math.round(stalls.reduce((n, x) => n + x, 0)), max: q(stalls, 1) },
        perRun: list.map((r) => ({ released: r.released, track: r.track, painted: r.frames.length, p50: q(r.frames.map((f) => f.ms), 0.5), max: q(r.frames.map((f) => f.ms), 1), rafP50: q(r.raf, 0.5), rafP95: q(r.raf, 0.95) })),
      }
    }
    const scrub = { warmup: warmup.map((r) => ({ released: r.released, hit: r.hit, track: r.track, day: r.day, end: r.end })), busy: summary(runs.busy), quiet: summary(runs.quiet), load: execFileSync("uptime", { encoding: "utf8" }).trim(), releasedDay }
    timings.scrub = scrub
    const releasedOk = same(releasedLegend, expectedLegend("current", releasedDay))
    check("uc2-scrub-frames", `a scripted drag over the whole schedule (${DRAG_ROUNDS} runs of ${DRAG_MOVES} moves, alternating with a control drag where nothing changes state): each painted frame's main-thread time, no frame turns the ground shadow (the 231 ms frame of 2026-12-13), the control paints no frame, and on release the legend equals the seed at the released day`, [...warmup, ...runs.busy, ...runs.quiet].every((r) => r.released) && runs.busy.every((r) => r.frames.length > 0) && runs.quiet.every((r) => r.frames.length === 0) && releasedOk && scrub.busy.paintedFrames.p50 < 16.7 && scrub.busy.shadowTurns.length === 0, { ...scrub, releasedLegendMatchesSeed: releasedOk })

    // The toggles compose with the 4D overlay. Ghost others adds ghosts to the overlay's and takes none away
    // but the selection's: with a work pack selected at the data date the rest of the model goes see-through,
    // the legend counts the same, a drag over the schedule still turns no ground shadow, and off the scene
    // is the 4D view again. Zoom to selection off: an activity sent as the shell sends it is shown where the
    // camera is, and Go to frames it.
    {
      const cam = () => twinFrame().evaluate(() => window.capitcalcTwin.camera())
      const moved = (a, b) => Number((Math.hypot(...a.position.map((v, i) => v - b.position[i])) / a.metre).toFixed(3))
      const settledSince = (from) => twinFrame().evaluate((from) => performance.getEntriesByType("measure").filter((m) => m.name === "twin:select-to-settled" && m.startTime >= from).map((m) => ({ ms: Math.round(m.duration), activity: m.detail?.activity })), from)
      const packAck = await sendSelect({ kind: "activity", id: WORK_PACK_ACTIVITY })
      await twin.locator(`[data-testid="focus-chip"][data-activity="${WORK_PACK_ACTIVITY}"]`).waitFor({ timeout: 20_000 })
      await goTo(DATA_DATE)
      await uc2.waitForTimeout(5000)
      await twinShot("28-uc2-4d-pack-selected.png")
      const frameBox = await uc2.locator('[data-panel="twin"] iframe').boundingBox()
      const legendBox = await twin.getByTestId("overlay-legend").boundingBox()
      const crop = ["-crop", `${Math.floor(legendBox.x - frameBox.x - 4)}x${Math.floor(frameBox.height)}+0+0`]
      const legendBefore = await legendOf()
      await twin.getByTestId("toggle-ghost").click()
      await uc2.mouse.move(0, 0)
      await uc2.waitForTimeout(5000)
      await twinShot("28b-uc2-4d-ghost-others.png")
      const workPack = byId.get(WORK_PACK_ACTIVITY).workPack
      const ghosted = {
        steelShare: Number((steelPixels(join(evidence, "28b-uc2-4d-ghost-others.png"), crop) / steelPixels(join(evidence, "28-uc2-4d-pack-selected.png"), crop)).toFixed(4)),
        selectionBlue: bluePixels(join(evidence, "28b-uc2-4d-ghost-others.png")),
        legendSame: same(await legendOf(), legendBefore),
      }
      // A drag over the schedule with Ghost others on: every frame released, painted, and none turns the ground shadow.
      const ghostDrags = [await drag(busy), await drag([...busy].reverse())]
      const ghostScrub = summary(ghostDrags)
      await goTo(DATA_DATE)
      await twin.getByTestId("toggle-ghost").click()
      await uc2.mouse.move(0, 0) // no hover left on the toolbar in the shot
      await uc2.waitForTimeout(5000)
      await twinShot("28c-uc2-4d-ghost-off.png")
      const restored = { differingShare: differingShare("28-uc2-4d-pack-selected.png", "28c-uc2-4d-ghost-off.png"), rmse: rmse("28-uc2-4d-pack-selected.png", "28c-uc2-4d-ghost-off.png") }

      await twin.getByTestId("toggle-zoom").click()
      const still = await cam()
      const from = await twinFrame().evaluate(() => performance.now())
      const subsystemAck = await sendSelect({ kind: "activity", id: SUBSYSTEM_ACTIVITY })
      await twin.locator(`[data-testid="focus-chip"][data-activity="${SUBSYSTEM_ACTIVITY}"]`).waitFor({ timeout: 20_000 })
      await uc2.waitForTimeout(2000)
      const stayed = await cam()
      const flightsWhileOff = await settledSince(from)
      const goToShown = await twin.getByTestId("focus-go-to").count()
      const flyFrom = await twinFrame().evaluate(() => performance.now())
      await twin.getByTestId("focus-go-to").click()
      let flight = []
      for (let wait = 0; wait < 40 && !flight.length; wait++) {
        await uc2.waitForTimeout(250)
        flight = await settledSince(flyFrom)
      }
      const flown = await cam()
      await uc2.waitForTimeout(4000)
      await twinShot("28d-uc2-4d-zoom-off-go-to.png")
      await surfaceAfter(twinFrame(), "Go to an activity on the 4D overlay")
      const legendShown = await twin.getByTestId("overlay-legend").getAttribute("data-overlay")
      check(
        "uc2-toggles",
        `with the 4D overlay on at ${DATA_DATE} and work pack ${workPack} selected, Ghost others ghosts the rest of the model (steel under 30% of the 4D view's), keeps the selection blue and the legend's counts; drags over the schedule with it on release, paint, and turn no ground shadow; off, the 4D view is as before (under 1% of pixels visibly changed). With Zoom to selection off, ${SUBSYSTEM_ACTIVITY} from the shell is acked and shown with no camera move, and Go to frames it with the overlay still on`,
        packAck?.handled === true && ghosted.steelShare < 0.3 && ghosted.selectionBlue >= 400 && ghosted.legendSame && ghostDrags.every((r) => r.released && r.frames.length > 0) && ghostScrub.shadowTurns.length === 0 && restored.differingShare < 0.01 && subsystemAck?.handled === true && moved(still, stayed) < 0.01 && flightsWhileOff.length === 0 && goToShown === 1 && flight.some((f) => f.activity === SUBSYSTEM_ACTIVITY) && moved(still, flown) > 1 && legendShown === "schedule",
        { ghosted, ghostScrub: { paintedFrames: ghostScrub.paintedFrames, shadowTurns: ghostScrub.shadowTurns, slowest: ghostScrub.slowest, released: ghostDrags.map((r) => r.released) }, ghostOffVsBefore: restored, zoomOff: { ack: subsystemAck, cameraMovedM: moved(still, stayed), flightsWhileOff, goToShown, goTo: flight, cameraMovedByGoToM: moved(still, flown) }, legendShown }
      )
      timings.scrubGhostOthers = { paintedFrames: ghostScrub.paintedFrames, rafIntervalsMs: ghostScrub.rafIntervalsMs, shadowTurns: ghostScrub.shadowTurns }
      // Back to the defaults for the checks that follow.
      await twin.getByTestId("toggle-zoom").click()
      await twin.locator('[data-testid="toggle-zoom"][aria-pressed="true"]').waitFor()
    }

    // Before any installation, and during the seabed survey: a survey installs nothing, so the seabed and the
    // existing trunkline draw as context in their own material. Seen from the field corridor, where they fill
    // the view (a selection framed close fills it with structure instead): the scene with the overlay at those
    // dates is the one without it but for the ghosted cables, and nothing is violet.
    {
      await twin.getByTestId("model-browser-button").click()
      // The list scrolls inside the browser panel as it pops in: a DOM click is the same press, without the wait for a still element.
      await twin.getByTestId("viewpoint-corridor").dispatchEvent("click")
      await twin.getByTestId("model-browser-button").click()
      await twin.getByTestId("model-browser").waitFor({ state: "detached" })
      await twin.getByTestId("overlay-close").click()
      await twin.getByTestId("overlay-legend").waitFor({ state: "detached" })
      await uc2.waitForTimeout(5000)
      await twinShot("20d-uc2-corridor-before-4d.png")
      const before = join(evidence, "20d-uc2-corridor-before-4d.png")
      await twin.getByTestId("overlay-schedule").click()
      await twin.getByTestId("scrubber").waitFor()
      const frameBox = await uc2.locator('[data-panel="twin"] iframe').boundingBox()
      const boxIn = async (id) => twin.getByTestId(id).boundingBox().then((b) => b && { x: b.x - frameBox.x, y: b.y - frameBox.y })
      const [legendAt, scrubberAt, chipAt] = await Promise.all([boxIn("overlay-legend"), boxIn("scrubber"), twin.getByTestId("focus-chip").count().then((n) => (n ? boxIn("focus-chip") : null))])
      const crop = ["-crop", `${Math.floor(legendAt.x - 4)}x${Math.floor(Math.min(scrubberAt.y, chipAt?.y ?? Infinity) - 4)}+0+0`]
      const pixelsOfCrop = (legendAt.x - 4) * (Math.min(scrubberAt.y, chipAt?.y ?? Infinity) - 4)
      const violetHex = (await legendRows(twin)).find((r) => r.status === "in-progress").colour
      // In this view the ground fills most of the frame: a ghosted seabed would take the terrain out of all of it,
      // while the ghosted field cables, KP markers and mattresses change about 6% of the pixels (measured 2026-12-14).
      const CORRIDOR_CHANGE = 0.15
      const context = {}
      for (const day of CONTEXT_DATES) {
        await goTo(day)
        const legend = await legendOf()
        await uc2.waitForTimeout(5000)
        const file = join(evidence, `20c-uc2-4d-current-${day}.png`)
        await twinShot(`20c-uc2-4d-current-${day}.png`)
        context[day] = { legend, seed: expectedLegend("current", day), changedShare: changedShare(before, file, crop), violetPixels: chroma(file, [violetHex], crop)[violetHex] }
      }
      check(
        "uc2-4d-context",
        `at ${CONTEXT_DATES.join(" and ")} (before any installation, and during the seabed survey) the seabed and the existing trunkline draw in their own material, neither ghosted nor violet: from the field corridor, where the ground fills the view, the scene is the one before the overlay but for the ghosted cables (under ${15}% of pixels changed), no pixel is in ${violetHex}, and the legend (survey objects under no installation activity, none in progress) equals the seed recomputed`,
        Object.values(context).every((c) => same(c.legend, c.seed) && c.legend.none.objects > 0 && c.legend["in-progress"].objects === 0 && c.changedShare < CORRIDOR_CHANGE && c.violetPixels < 0.0005 * pixelsOfCrop),
        context
      )
    }

    // The 4D overlay answers UC2: switching to UC0 takes it off (tour shot 12 had to close it by hand).
    {
      const before = await twin.getByTestId("overlay-legend").getAttribute("data-overlay")
      await uc2.locator('[data-uc="uc0"]').click()
      await uc2.locator('[data-testid="stage"][data-use-case="uc0"]').waitFor()
      const off = await twin.getByTestId("overlay-legend").waitFor({ state: "detached", timeout: 15_000 }).then(() => true, () => false)
      const scrubber = await twin.getByTestId("scrubber").count()
      const view = (await uc2Log()).filter((l) => l.includes("shell.view")).at(-1) ?? ""
      await uc2.waitForTimeout(5000)
      await twinShot("27-uc0-after-uc2-overlay-off.png")
      check(
        "uc-switch-overlay-off",
        "with the 4D overlay on in UC2, switching to UC0 takes it off in the 3D model: the shell tells the panel the use case (shell.view) and the model opens on its own colours, no legend and no scrubber",
        before === "schedule" && off && scrubber === 0 && view.includes('"useCase":"uc0"'),
        { before, off, scrubber, view: view.slice(0, 300) }
      )
    }

    messageLog.push(...(await uc2Log()))
    await uc2.close()
  }

  // ---- the sea-surface reference never stands between the camera and the work ----------------------
  // In the compact layout the water is shallow: a camera framing a group from above stood above the sea
  // surface, and the disc and the north arrow on it covered the work (tour shot 34).
  check(
    "sea-surface",
    `after every way the model frames work (${seaSurface.map((r) => r.path).join("; ")}), no part of the panel shows the sea-surface reference in front of it`,
    seaSurface.length >= 9 && seaSurface.every((r) => r.cover === 0),
    seaSurface
  )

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
  console.log(consoleLines.slice(-20).join("\n"))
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
