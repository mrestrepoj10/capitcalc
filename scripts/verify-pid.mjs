#!/usr/bin/env node
// Drives the SmartPlant P&ID source app framed by the shell beside the two iPIMS apps, in
// Chromium: RFP 3.1 "P&ID to model and back, retaining tag context in both directions",
// and the UC3 P&ID record (RFP 3.4). Checks each outcome against the real apps.
//
//   node scripts/verify-pid.mjs           starts shell, register, docs and pid dev servers, runs, stops them
//   node scripts/verify-pid.mjs --reuse   uses servers already running on the origins below
//   VERIFY_SHELL_ORIGIN=... VERIFY_<APP>_ORIGIN=... node scripts/verify-pid.mjs
//                                         drives deployed apps (see scripts/lib/dev-servers.mjs)
//
// Writes screenshots and result.json to docs/evidence/pid/. Exits 1 if any check fails.
import { execFileSync } from "node:child_process"
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"

import { assertFree, deployed, deployedServerLog, devServers, evidenceDir, launchBrowser, ORIGINS, root, seed, waitUp } from "./lib/dev-servers.mjs"

const { shell: SHELL, register: REGISTER, docs: DOCS, pid: PID } = ORIGINS
const evidence = evidenceDir("pid")
/** Every drawing in the P&ID database, as the seed has it. */
const DRAWINGS = readFileSync(join(root, "packages/seed/data/pid/pid_drawings.jsonl"), "utf8").trim().split("\n").length
mkdirSync(evidence, { recursive: true })

const checks = []
function check(id, name, pass, detail) {
  checks.push({ id, name, pass: Boolean(pass), detail })
  console.log(`${pass ? "PASS" : "FAIL"} (${id}) ${name}: ${JSON.stringify(detail).slice(0, 400)}`)
}

// Falkor and the 3D model only hold their UC0 slots, so the P&ID gets its UC0 slot size; nobody signs in to them.
const APPS = ["shell", "register", "docs", "pid", "falkor", "twin"]
const servers = devServers(APPS)
if (!process.argv.includes("--reuse") && !deployed) {
  await assertFree(APPS.map((a) => ORIGINS[a]))
  servers.start()
}
process.on("exit", servers.stop)
// The UC3 check reads the register's blank value for SCS-P-2101B: start from the seed.
seed("register")
const startedAt = new Date().toISOString()

let browser
const secrets = { codes: [], cookies: [] }
const urls = []
const messageLog = []
try {
  await Promise.all(APPS.map((a) => waitUp(ORIGINS[a])))
  browser = await launchBrowser()

  const record = (context) =>
    context.on("request", (r) => {
      urls.push(r.url())
      if (r.url().endsWith("/api/auth/exchange")) secrets.codes.push(JSON.parse(r.postData() ?? "{}").code)
    })

  // ---- the shell with three panels, each signed in on its own -----------------------
  const context = await browser.newContext({ viewport: { width: 2200, height: 1700 } })
  record(context)
  const page = await context.newPage()
  await page.goto(SHELL)
  const titles = { register: "Asset Register", docs: "Document Register", pid: "SmartPlant P&ID" }
  const origin = { register: REGISTER, docs: DOCS, pid: PID }
  const frame = (app) => page.frameLocator(`[data-panel="${app}"] iframe`)
  const { register, docs, pid } = { register: frame("register"), docs: frame("docs"), pid: frame("pid") }
  const shot = (file) => page.screenshot({ path: join(evidence, file) })
  const pidShot = (file) => page.locator(`[data-panel="pid"] iframe`).screenshot({ path: join(evidence, file) })
  const log = () => page.getByTestId("message-log").locator("li").allTextContents()

  async function signIn(app, persona) {
    const f = frame(app)
    await f.getByRole("button", { name: "Sign in" }).and(f.locator(":enabled")).waitFor({ timeout: 60_000 })
    const popup = page.waitForEvent("popup")
    await f.getByRole("button", { name: "Sign in" }).click()
    const p = await popup
    await p.getByRole("button", { name: persona }).and(p.locator(":enabled")).click()
    await f.getByTestId("auth-state").filter({ hasText: `Signed in as ${persona}` }).waitFor({ timeout: 30_000 })
    await page.getByTestId(`panel-status-${app}`).filter({ hasText: `Signed in as ${persona}` }).waitFor()
    for (const c of await context.cookies(origin[app])) if (c.name.endsWith("_session")) secrets.cookies.push(c.value)
  }
  async function openInRegister(tag) {
    await register.getByTestId("filter-tag").fill(tag)
    await register.locator("[data-row-key]").filter({ hasText: tag }).first().click()
    await register.getByTestId("detail-tag").filter({ hasText: tag }).waitFor()
  }
  const lastAck = async (panel) => (await log()).filter((l) => l.includes(`context.ack from ${panel}`)).at(-1) ?? null
  const prop = async (key) => (await pid.getByTestId(key).textContent())?.trim()

  for (const app of ["register", "docs", "pid"]) await signIn(app, "Package engineer")
  await shot("01-shell-three-panels-signed-in.png")

  // ---- register -> P&ID: the drawing opens on the pump, hotspot in context -------------
  await openInRegister("SCS-P-2101A")
  await pid.getByTestId("drawing-number").filter({ hasText: "JIC-SCS-PR-PID-2101" }).waitFor({ timeout: 15_000 })
  await pid.locator('[data-testid="hotspot-SCS-P-2101A"][data-context="true"]').waitFor()
  await pid.getByTestId("props-title").filter({ hasText: "P-2101A" }).waitFor()
  await pid.locator('svg[data-loaded="true"]').waitFor()
  await page.waitForTimeout(400) // the glide to the hotspot
  const hotBox = await pid.getByTestId("hotspot-SCS-P-2101A").boundingBox()
  const canvasBox = await pid.getByTestId("sheet-canvas").boundingBox()
  const inView = hotBox && canvasBox && hotBox.x >= canvasBox.x && hotBox.x + hotBox.width <= canvasBox.x + canvasBox.width && hotBox.y >= canvasBox.y && hotBox.y + hotBox.height <= canvasBox.y + canvasBox.height
  const ack = await lastAck("pid")
  check("register-to-pid", "selecting SCS-P-2101A in the register opens JIC-SCS-PR-PID-2101 with that hotspot in context and in view", inView && ack?.includes('"handled":true'), {
    drawing: await pid.getByTestId("drawing-number").textContent(),
    properties: { itemTag: await prop("props-item-tag"), plantTag: await prop("props-plant-tag"), dischargePressure: await prop("prop-discharge_pressure_barg") },
    hotspotInCanvas: inView,
    ack,
  })
  await shot("02-register-to-pid.png")
  await pidShot("03-pid-panel-p2101a.png")

  // ---- the pump stays in view when the P&ID's slot changes size: UC0 at the demo's 1920 x 1080 ----
  {
    const visible = async () => {
      const frameBox = await page.locator(`[data-panel="pid"] iframe`).boundingBox()
      const canvas = await pid.getByTestId("sheet-canvas").boundingBox()
      const hot = await pid.getByTestId("hotspot-SCS-P-2101A").boundingBox()
      const area = { x: Math.max(frameBox.x, canvas.x), y: Math.max(frameBox.y, canvas.y), right: Math.min(frameBox.x + frameBox.width, canvas.x + canvas.width), bottom: Math.min(frameBox.y + frameBox.height, canvas.y + canvas.height) }
      const inside = hot.x >= area.x && hot.y >= area.y && hot.x + hot.width <= area.right && hot.y + hot.height <= area.bottom
      const offCentre = { x: Math.round(hot.x + hot.width / 2 - (area.x + area.right) / 2), y: Math.round(hot.y + hot.height / 2 - (area.y + area.bottom) / 2) }
      return { slot: { width: Math.round(frameBox.width), height: Math.round(frameBox.height) }, inside, offCentre }
    }
    const panels = await page.locator(".panel:not([data-hidden])").evaluateAll((els) => els.map((e) => e.dataset.panel))
    const syncPump = async () => {
      await openInRegister("SCS-PT-2102A")
      await pid.locator('[data-testid="hotspot-SCS-PT-2102A"][data-context="true"]').waitFor()
      await openInRegister("SCS-P-2101A")
      await pid.locator('[data-testid="hotspot-SCS-P-2101A"][data-context="true"]').waitFor()
      await page.waitForTimeout(600) // the glide to the hotspot
    }
    // verify:falkor's order: the pump synced in a tall window, then the window shrinks to the demo size.
    await page.setViewportSize({ width: 2200, height: 2500 })
    await page.waitForTimeout(1000) // the stage re-lays out the panels
    await syncPump()
    const tall = await visible()
    await page.setViewportSize({ width: 1920, height: 1080 })
    await page.waitForTimeout(1000)
    const resized = await visible()
    await pidShot("03a-pid-uc0-slot-after-resize.png")
    await syncPump()
    const synced = await visible()
    await pidShot("03b-pid-uc0-slot-synced.png")
    await shot("03c-uc0-1920.png")
    check("uc0-slot-in-view", "in UC0 at 1920 x 1080 the pump's hotspot is inside the P&ID's visible canvas, after the window shrinks under a synced pump and after a fresh sync", ["falkor", "twin", "pid", "register", "docs"].every((p) => panels.includes(p)) && resized.inside && synced.inside, { panels, tall, resized, synced })

    // ---- tour shot 07: at its UC0 slot the P&ID shows the pump's record, names the drawing, and keeps the label readable ----
    const frameBox = await page.locator(`iframe[title="${titles.pid}"]`).boundingBox()
    const inside = (b, o) => Boolean(b && o) && b.x >= o.x - 0.5 && b.y >= o.y - 0.5 && b.x + b.width <= o.x + o.width + 0.5 && b.y + b.height <= o.y + o.height + 0.5
    const pane = await pid.getByTestId("side-pane").boundingBox().catch(() => null)
    const pressure = await pid.getByTestId("prop-discharge_pressure_barg").boundingBox().catch(() => null)
    const bar = await pid.locator("header").first().boundingBox()
    const number = await pid.getByTestId("drawing-number").boundingBox()
    const record = {
      slotWidth: Math.round(frameBox.width),
      paneWidth: pane && Math.round(pane.width),
      title: await prop("props-title"),
      dischargePressure: await prop("prop-discharge_pressure_barg"),
      pressureInView: inside(pressure, pane) && inside(pressure, frameBox),
      drawingNumber: (await pid.getByTestId("drawing-number").textContent())?.trim(),
      numberWhole: inside(number, bar) && inside(number, frameBox),
      status: (await pid.getByTestId("drawing-status").innerText()).trim(),
      sourceBadge: (await pid.getByText("Read-only source").count()) === 1,
    }
    check("uc0-record", "in UC0 at 1920 x 1080 the P&ID shows Properties beside the drawing with the pump's record in view, and its bar keeps the whole drawing number (status shortened to AFC) with a read-only source badge", record.slotWidth < 640 && record.paneWidth >= 190 && record.title === "P-2101A" && record.dischargePressure === "125 barg" && record.pressureInView && record.drawingNumber === "JIC-SCS-PR-PID-2101" && record.numberWhole && record.status === "AFC" && record.sourceBadge, record)
    // The selected pump's label is ink on the context yellow: the darkest pixel inside the hotspot (inset past its ink outline) is near black.
    const hot = await pid.getByTestId("hotspot-SCS-P-2101A").boundingBox()
    const inset = 6
    const labelPng = join(evidence, "03d-pid-selected-label.png")
    await page.screenshot({ path: labelPng, clip: { x: hot.x + inset, y: hot.y + inset, width: hot.width - 2 * inset, height: hot.height - 2 * inset } })
    const stats = execFileSync("convert", [labelPng, "-colorspace", "gray", "-format", "%[fx:minima] %[fx:maxima]", "info:"], { encoding: "utf8" }).trim().split(" ").map(Number)
    const yellow = execFileSync("convert", [labelPng, "-format", "%[fx:mean.r] %[fx:mean.g] %[fx:mean.b]", "info:"], { encoding: "utf8" }).trim().split(" ").map(Number)
    check("ink-on-yellow", "inside the selected pump's hotspot the drawing's own ink stays ink (darkest pixel near black) on a context-yellow ground", stats[0] < 0.15 && yellow[0] > 0.7 && yellow[1] > 0.6 && yellow[2] < 0.45, { darkest: stats[0], meanRgb: yellow, crop: labelPng.split("/").at(-1) })

    // ---- tour shot 02: the drawing list opens readable at the same slot ----
    await pid.getByTestId("drawings-link").click()
    await pid.getByTestId("drawing-list").waitFor()
    await pidShot("03e-pid-uc0-drawing-list.png")
    const list = await pid.getByTestId("drawing-list").evaluate((el) => {
      const lines = (td) => {
        const r = document.createRange()
        r.selectNodeContents(td)
        return new Set([...r.getClientRects()].map((x) => Math.round(x.top))).size
      }
      const rows = [...el.querySelectorAll("tbody tr")]
      return {
        headers: [...el.querySelectorAll("thead th")].map((th) => th.textContent),
        rows: rows.length,
        numbersOnOneLine: rows.every((tr) => lines(tr.cells[0]) === 1),
        notGenerated: el.innerText.includes("Not generated"),
        rowHeights: [...new Set(rows.slice(0, 12).map((tr) => Math.round(tr.getBoundingClientRect().height)))],
      }
    })
    check("uc0-drawing-list", "the P&ID's opening list at its UC0 slot shows every drawing number on one line, one row per drawing, and no Not generated column", list.rows === DRAWINGS && list.numbersOnOneLine && !list.notGenerated && !list.headers.includes("Sheet") && Math.max(...list.rowHeights) < 32, list)
    await syncPump()
    await page.setViewportSize({ width: 2200, height: 1700 })
    await page.waitForTimeout(1000)
  }

  // ---- the DMS preview of the P&ID is the sheet the P&ID app serves ----------------------
  {
    const DRAWING = "JIC-SCS-PR-PID-2101"
    const frameOf = (app) => page.frames().find((f) => f.url().startsWith(origin[app]))
    const served = await frameOf("pid").evaluate(async (n) => {
      const detail = await (await fetch(`/api/drawings/${n}`, { credentials: "include" })).json()
      const svg = await (await fetch(`/api/drawings/${n}/sheet`, { credentials: "include" })).text()
      return { sheet: detail.drawing.sheet, hotspots: detail.drawing.hotspots, svg }
    }, DRAWING)
    const dms = await frameOf("docs").evaluate(async (n) => {
      const detail = await (await fetch(`/api/documents/${n}`, { credentials: "include" })).json()
      const bytes = new Uint8Array(await (await fetch(`/api/preview/${n}/1`, { credentials: "include" })).arrayBuffer())
      let binary = ""
      for (const b of bytes) binary += String.fromCharCode(b)
      return { preview: detail.preview, png: btoa(binary) }
    }, DRAWING)
    const dmsPng = join(evidence, "14-dms-preview-pid-2101.png")
    writeFileSync(dmsPng, Buffer.from(dms.png, "base64"))
    // Rasterize the P&ID app's sheet at the DMS page size and compare pixels.
    const scale = dms.preview.pages[0].width / served.sheet.width
    const raster = await browser.newContext({ viewport: { width: served.sheet.width, height: served.sheet.height }, deviceScaleFactor: scale })
    const rp = await raster.newPage()
    await rp.setContent(`<style>*{margin:0}svg{display:block}</style>${served.svg}`)
    const pidPng = join(evidence, "15-pid-sheet-2101-rasterized.png")
    await rp.screenshot({ path: pidPng })
    await raster.close()
    const meanDiff = Number(execFileSync("convert", [dmsPng, pidPng, "-compose", "difference", "-composite", "-colorspace", "gray", "-format", "%[fx:mean]", "info:"], { encoding: "utf8" }))
    const fieldOf = (key) => dms.preview.fields.find((f) => f.key === key)
    const scaled = (b) => ({ x: Math.floor(b.x * scale), y: Math.floor(b.y * scale), width: Math.ceil((b.x + b.width) * scale) - Math.floor(b.x * scale), height: Math.ceil((b.y + b.height) * scale) - Math.floor(b.y * scale) })
    const sameBox = (a, b) => Boolean(a) && ["x", "y", "width", "height"].every((k) => a[k] === b[k])
    const boxMismatch = served.hotspots.filter((h) => !sameBox(fieldOf(h.tag)?.box, scaled(h.box))).map((h) => h.tag)
    const pump = { dms: fieldOf("SCS-P-2101A:discharge_pressure_barg")?.text, pid: await prop("prop-discharge_pressure_barg") }
    check(
      "dms-pid-same-sheet",
      `the DMS preview of ${DRAWING} is the P&ID app's sheet: one page, same pixels, a tag box at every hotspot, the same pump value`,
      dms.preview.pages.length === 1 && meanDiff < 0.002 && served.hotspots.length > 40 && boxMismatch.length === 0 && pump.dms === pump.pid && pump.pid === "125 barg",
      { pages: dms.preview.pages, meanPixelDiff: meanDiff, hotspots: served.hotspots.length, boxMismatch, pump }
    )
  }

  // ---- P&ID -> register and DMS: click the PT-2102A hotspot ----------------------------
  await pid.getByRole("button", { name: "Fit drawing" }).click()
  await page.waitForTimeout(400)
  await pid.getByTestId("hotspot-SCS-PT-2102A").click()
  await register.getByTestId("detail-tag").filter({ hasText: "SCS-PT-2102A" }).waitFor({ timeout: 15_000 })
  await docs.getByTestId("tag-context").filter({ hasText: "SCS-PT-2102A" }).waitFor({ timeout: 15_000 })
  const dmsDoc = (await docs.getByTestId("document-number").textContent())?.trim()
  let lines = await log()
  const select = lines.filter((l) => l.includes("context.select from pid")).at(-1) ?? ""
  const acks = { register: await lastAck("register"), docs: await lastAck("docs") }
  check("pid-to-others", "clicking the PT-2102A hotspot selects SCS-PT-2102A in the register and the DMS", select.includes('"id":"SCS-PT-2102A"') && Object.values(acks).every((a) => a?.includes('"handled":true')), {
    select,
    registerDetail: await register.getByTestId("detail-tag").textContent(),
    dmsDocument: dmsDoc,
    acks,
  })
  const bubble = await pid.getByTestId("hotspot-bubble").isVisible()
  check("alias", "the P&ID shows its native tag PT-2102A and the shell log carries it as resolvedFrom", select.includes('"resolvedFrom":"PT-2102A"') && (await prop("props-item-tag")) === "PT-2102A" && (await prop("props-plant-tag")) === "SCS-PT-2102A", {
    itemTag: await prop("props-item-tag"),
    plantTag: await prop("props-plant-tag"),
    bubbleOpen: bubble,
    select,
  })
  await shot("04-pid-to-register-and-dms.png")
  await pidShot("05-pid-panel-pt2102a-bubble.png")

  // "Show in Model" sends the same selection again, for the 3D panel.
  const before = (await log()).filter((l) => l.includes("context.select from pid")).length
  await pid.getByRole("button", { name: "Show in Model" }).click()
  await page.waitForFunction((n) => [...document.querySelectorAll('[data-testid="message-log"] li')].filter((li) => li.textContent.includes("context.select from pid")).length > n, before)
  lines = await log()
  const again = lines.filter((l) => l.includes("context.select from pid")).at(-1)
  check("show-in-model", "Show in Model sends context.select for the item's plant tag with its native tag", again.includes('"id":"SCS-PT-2102A"') && again.includes('"resolvedFrom":"PT-2102A"'), { select: again })

  // Related Items lists what the drawing connects the pump to; picking one broadcasts it.
  await openInRegister("SCS-P-2101A")
  await pid.locator('[data-testid="hotspot-SCS-P-2101A"][data-context="true"]').waitFor()
  await pid.getByTestId("tab-related").click()
  const related = await pid.getByTestId("related").locator("[data-testid^=related-]").allTextContents()
  await pidShot("06-pid-related-items.png")
  await pid.getByTestId("tab-properties").click()
  check("related", "Related Items lists the pump's connections on the drawing", related.some((r) => r.includes("PM-2101A")) && related.some((r) => r.includes("DN250-PL-2111")), { related })

  // ---- UC3: the P&ID record of SCS-P-2101B holds 110 barg ------------------------------
  await openInRegister("SCS-P-2101B")
  await pid.getByTestId("drawing-number").filter({ hasText: "JIC-SCS-PR-PID-2102" }).waitFor({ timeout: 15_000 })
  await pid.getByTestId("props-title").filter({ hasText: "P-2101B" }).waitFor()
  await pid.locator('svg[data-loaded="true"]').waitFor()
  await page.waitForTimeout(400)
  const uc3 = {
    pid: await prop("prop-discharge_pressure_barg"),
    register: (await register.getByTestId("value-discharge_pressure_barg").textContent())?.trim() || "(blank)",
  }
  check("uc3-pid-value", "the P&ID shows its own discharge pressure for SCS-P-2101B (110 barg), the register's stays blank", uc3.pid === "110 barg" && uc3.register === "(blank)", uc3)
  await shot("07-uc3-p2101b.png")
  await pidShot("08-pid-panel-p2101b.png")

  // ---- quiet state: a tag on a drawing with no generated sheet --------------------------
  await openInRegister("SCS-E-3102")
  await pid.getByTestId("not-generated").waitFor({ timeout: 15_000 })
  await pid.getByTestId("props-title").filter({ hasText: "E-3102" }).waitFor()
  const quiet = {
    drawing: await pid.getByTestId("drawing-number").textContent(),
    state: (await pid.getByTestId("not-generated").textContent())?.trim(),
    pidDesignPressure: await prop("prop-design_pressure_barg"),
    ack: await lastAck("pid"),
  }
  check("not-generated", "a tag on a drawing without a generated sheet shows the quiet state and still its P&ID record", quiet.state.startsWith("Not on a generated drawing") && quiet.pidDesignPressure === "250 barg" && quiet.ack?.includes('"handled":true'), quiet)
  await pidShot("09-pid-not-generated.png")

  // ---- deep links, top level -------------------------------------------------------------
  const solo = await browser.newContext({ viewport: { width: 1400, height: 820 } })
  record(solo)
  const top = await solo.newPage()
  await top.goto(`${PID}/tag/P-2101B`)
  await top.getByRole("button", { name: "Sign in" }).and(top.locator(":enabled")).waitFor({ timeout: 60_000 })
  const popup = top.waitForEvent("popup")
  await top.getByRole("button", { name: "Sign in" }).click()
  await (await popup).getByRole("button", { name: "Project reviewer" }).and((await popup).locator(":enabled")).click()
  await top.getByTestId("auth-state").filter({ hasText: "Project reviewer" }).waitFor()
  await top.locator('[data-testid="hotspot-SCS-P-2101B"][data-context="true"]').waitFor({ timeout: 15_000 })
  await top.locator('svg[data-loaded="true"]').waitFor()
  await top.waitForTimeout(400)
  await top.screenshot({ path: join(evidence, "10-deep-link-native-tag.png") })
  await top.goto(`${PID}/drawing/JIC-SCS-PR-PID-2101`)
  await top.getByTestId("drawing-number").filter({ hasText: "JIC-SCS-PR-PID-2101" }).waitFor()
  await top.locator('svg[data-loaded="true"]').waitFor()
  await top.screenshot({ path: join(evidence, "11-deep-link-drawing.png") })
  await top.goto(`${PID}/tag/NKS-P-23049`)
  await top.getByTestId("context-note").waitFor()
  const notOnPid = (await top.getByTestId("context-note").textContent())?.trim()
  await top.screenshot({ path: join(evidence, "12-not-on-a-pid.png") })
  await top.goto(`${PID}/`)
  await top.getByTestId("drawing-list").waitFor()
  const listed = await top.getByTestId("drawing-list").locator("tbody tr").count()
  await top.screenshot({ path: join(evidence, "13-drawing-list.png") })
  check("deep-links", "/tag/<native tag>, /drawing/<no> select by URL; a tag on no P&ID gets a quiet note; the list shows every drawing", notOnPid.startsWith("Not on a P&ID") && listed === DRAWINGS, {
    links: ["/tag/P-2101B", "/drawing/JIC-SCS-PR-PID-2101", "/tag/NKS-P-23049", "/"],
    notOnPid,
    drawingsListed: listed,
  })

  // The sheet is served to a signed-in session only, and the reviewer has no write path.
  const sheet = await top.evaluate(async () => {
    const r = await fetch("/api/drawings/JIC-SCS-PR-PID-2101/sheet", { credentials: "include" })
    return { status: r.status, type: r.headers.get("content-type"), svg: (await r.text()).startsWith("<svg") }
  })
  const anonymous = await fetch(`${PID}/api/drawings/JIC-SCS-PR-PID-2101/sheet`)
  check("sheet-session", "the generated sheet is served to a signed-in session only", sheet.status === 200 && sheet.svg && anonymous.status === 401, { signedIn: sheet, anonymousStatus: anonymous.status })
  for (const c of await solo.cookies()) if (c.name.endsWith("_session")) secrets.cookies.push(c.value)

  // ---- frame-ancestors from env --------------------------------------------------------
  const csp = {}
  for (const [app, o] of Object.entries({ register: REGISTER, docs: DOCS, pid: PID })) csp[app] = (await fetch(`${o}/`)).headers.get("content-security-policy")
  check("csp", "every source app sends frame-ancestors with the shell origin only", Object.values(csp).every((v) => v === `frame-ancestors ${SHELL}`), csp)

  // ---- nothing secret in messages, URLs or server logs ---------------------------------
  messageLog.push(...(await log()))
  const needles = [...secrets.codes, ...secrets.cookies].filter(Boolean)
  const leaks = []
  const serverLog = deployed ? deployedServerLog(startedAt) : servers.log
  for (const [where, items] of Object.entries({ messageLog, urls, serverLog })) {
    for (const item of items) for (const needle of needles) if (item.includes(needle)) leaks.push({ where, item: item.slice(0, 120) })
  }
  check("no-leak", "no message, URL or server log line carries a sign-in code or session value", needles.length >= 8 && leaks.length === 0, {
    secretsSearchedFor: needles.length,
    searched: { messageLog: messageLog.length, urls: urls.length, serverLog: serverLog.length },
    leaks,
  })
} catch (error) {
  check("run", "script completed", false, String(error?.stack ?? error))
} finally {
  await browser?.close()
  servers.stop()
}

writeFileSync(join(evidence, "message-log.json"), JSON.stringify(messageLog, null, 2) + "\n")
writeFileSync(join(evidence, "result.json"), JSON.stringify({ ranAt: new Date().toISOString(), chromium: browser?.version(), origins: ORIGINS, checks }, null, 2) + "\n")
const failed = checks.filter((c) => !c.pass)
console.log(failed.length ? `\n${failed.length} check(s) failed` : `\nall ${checks.length} checks passed`)
process.exit(failed.length ? 1 : 0)
