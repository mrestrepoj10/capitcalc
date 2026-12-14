#!/usr/bin/env node
// Drives the Falkor Surface panel (apps/falkor) inside the shell beside the register, the DMS,
// the P&ID and the 3D model, in Chromium with software WebGL. RFP 3.1 UC0 steps 1 and 2 start
// here: search the pump in Falkor, choose it, and every other panel follows.
//
//   node scripts/verify-falkor.mjs           starts shell, register, docs, pid, twin and falkor, runs, stops them
//   node scripts/verify-falkor.mjs --reuse   uses servers already running on the origins below
//   VERIFY_SHELL_ORIGIN=... VERIFY_<APP>_ORIGIN=... node scripts/verify-falkor.mjs
//                                            drives deployed apps (see scripts/lib/dev-servers.mjs)
//
// Writes screenshots and result.json to docs/evidence/falkor/ (deployed: docs/evidence/deploy/<browser>/falkor/).
// Exits 1 if any check fails.
import { mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { chromium } from "playwright"

import { assertFree, deployed, deployedServerLog, devServers, evidenceDir, ORIGINS, waitUp, signInMode } from "./lib/dev-servers.mjs"
import { headerLayout, injectWorstCase } from "./lib/falkor-header.mjs"

const { shell: SHELL, register: REGISTER, docs: DOCS, pid: PID, twin: TWIN, falkor: FALKOR } = ORIGINS
const PUMP_A = "SCS-P-2101A"
const PUMP_B = "SCS-P-2101B"
const VENDOR_ALIAS = "NKS-P-23049" // vendor tag of SCS-P-2101A in the asset register
const REGISTER_ONLY = "SCS-PT-1191A" // model_status no_model_object
const AMBIGUOUS_ALIAS = "HV-4162" // P&ID tag of TIE-HV-4162 and SCMS-HV-4162
const evidence = evidenceDir("falkor")
mkdirSync(evidence, { recursive: true })

const checks = []
function check(id, name, pass, detail) {
  checks.push({ id, name, pass: Boolean(pass), detail })
  console.log(`${pass ? "PASS" : "FAIL"} (${id}) ${name}: ${JSON.stringify(detail).slice(0, 500)}`)
}

const APPS = ["shell", "register", "docs", "pid", "twin", "falkor"]
const servers = devServers(APPS)
if (!process.argv.includes("--reuse") && !deployed) {
  await assertFree(APPS.map((a) => ORIGINS[a]))
  servers.start()
}
process.on("exit", servers.stop)
const startedAt = new Date().toISOString()

let browser
const secrets = { codes: [], cookies: [] }
const urls = []
const consoleLines = []
let messageLog = []
try {
  await Promise.all(APPS.map((a) => waitUp(ORIGINS[a])))
  browser = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] })
  const context = await browser.newContext({ viewport: { width: 2200, height: 2500 } })
  await signInMode(context, "required") // the panels sign in through their own windows below
  context.on("request", (r) => {
    urls.push(r.url())
    if (r.url().endsWith("/api/auth/exchange")) secrets.codes.push(JSON.parse(r.postData() ?? "{}").code)
  })
  const page = await context.newPage()
  page.on("console", (m) => consoleLines.push(m.text()))
  await page.goto(SHELL)
  const titles = { register: "Asset Register", docs: "Document Register", pid: "SmartPlant P&ID", twin: "3D Model", falkor: "Falkor Surface" }
  const origin = { register: REGISTER, docs: DOCS, pid: PID, twin: TWIN, falkor: FALKOR }
  const frame = (app) => page.frameLocator(`[data-panel="${app}"] iframe`)
  const f = Object.fromEntries(Object.keys(titles).map((app) => [app, frame(app)]))
  const falkorShot = (file) => page.locator(`[data-panel="falkor"] iframe`).screenshot({ path: join(evidence, file) })
  const log = () => page.getByTestId("message-log").locator("li").allTextContents()

  async function signIn(app, persona) {
    const fr = f[app]
    await fr.getByRole("button", { name: "Sign in" }).and(fr.locator(":enabled")).waitFor({ timeout: 60_000 })
    const popup = page.waitForEvent("popup")
    await fr.getByRole("button", { name: "Sign in" }).click()
    const p = await popup
    await p.getByRole("button", { name: persona }).and(p.locator(":enabled")).click()
    await fr.getByTestId("auth-state").filter({ hasText: `Signed in as ${persona}` }).waitFor({ timeout: 30_000 })
    await page.getByTestId(`panel-status-${app}`).filter({ hasText: `Signed in as ${persona}` }).waitFor()
    for (const c of await context.cookies(origin[app])) if (c.name.endsWith("_session")) secrets.cookies.push(c.value)
  }
  async function searchInFalkor(text, tag) {
    const input = f.falkor.getByTestId("falkor-search")
    await input.click()
    await input.fill(text)
    const hit = f.falkor.getByTestId(`hit-${tag}`)
    await hit.waitFor({ timeout: 10_000 })
    const alias = await hit.getAttribute("data-alias")
    await hit.click()
    return alias
  }
  async function openInRegister(tag) {
    await f.register.getByTestId("filter-tag").fill(tag)
    await f.register.locator("[data-row-key]").filter({ hasText: tag }).first().click()
    await f.register.getByTestId("detail-tag").filter({ hasText: tag }).waitFor()
  }
  /** Marks every log line so far, so a later wait only counts new lines. */
  const markLog = () => page.evaluate(() => document.querySelectorAll('[data-testid="message-log"] li').forEach((li) => (li.dataset.old = "1")))
  const newLines = () => page.evaluate(() => [...document.querySelectorAll('[data-testid="message-log"] li')].filter((li) => !li.dataset.old).map((li) => li.textContent))
  const waitNew = (needle) =>
    page.waitForFunction((needle) => [...document.querySelectorAll('[data-testid="message-log"] li')].some((li) => !li.dataset.old && li.textContent.includes(needle)), needle, { timeout: 30_000 })

  await signIn("register", "Package engineer")
  await signIn("docs", "Package engineer")
  await signIn("pid", "Package engineer")
  await signIn("twin", "Package engineer")
  await signIn("falkor", "Package engineer")
  await f.twin.locator('[data-model-state="ready"]').waitFor({ timeout: 180_000 })
  await f.falkor.getByTestId("site-map").waitFor()
  await falkorShot("01-signed-in.png")

  // ---- UC0 steps 1 and 2: search the pump in Falkor, choose it, every panel follows -------
  await markLog()
  await searchInFalkor(PUMP_A, PUMP_A)
  await f.falkor.getByTestId("card-tag").filter({ hasText: PUMP_A }).waitFor()
  await f.falkor.locator(`[data-testid="pin"][data-tag="${PUMP_A}"]`).waitFor()
  await f.register.getByTestId("detail-tag").filter({ hasText: PUMP_A }).waitFor({ timeout: 20_000 })
  await f.docs.getByTestId("tag-context").filter({ hasText: PUMP_A }).waitFor({ timeout: 20_000 })
  await f.pid.locator(`[data-testid="hotspot-${PUMP_A}"][data-context="true"]`).waitFor({ timeout: 20_000 })
  await f.twin.getByTestId("focus-tag").filter({ hasText: PUMP_A }).waitFor({ timeout: 30_000 })
  for (const app of ["register", "docs", "pid", "twin"]) await waitNew(`context.ack from ${app}`)
  const lines = await newLines()
  const select = lines.find((l) => l.includes("context.select from falkor")) ?? ""
  const acks = Object.fromEntries(["register", "docs", "pid", "twin"].map((app) => [app, lines.find((l) => l.includes(`context.ack from ${app}`)) ?? ""]))
  await page.waitForTimeout(5000) // software WebGL finishes drawing the fly-to
  await page.screenshot({ path: join(evidence, "02-uc0-search-in-falkor.png") })
  await falkorShot("03-falkor-card-pin.png")
  check(
    "uc0-search",
    `searching ${PUMP_A} in Falkor and choosing it shows its card and pin and sends context.select; the register, DMS, P&ID and 3D model all follow and ack handled true`,
    select.includes(`"id":"${PUMP_A}"`) && ["register", "docs", "pid", "twin"].every((app) => acks[app].includes('"handled":true')),
    {
      select,
      acks,
      falkorCard: await f.falkor.getByTestId("card-tag").textContent(),
      falkorView: await f.falkor.getByTestId("site-map").getAttribute("data-view"),
      register: await f.register.getByTestId("detail-tag").textContent(),
      docs: await f.docs.getByTestId("tag-context").textContent(),
      pid: await f.pid.getByTestId("props-title").textContent(),
      twin: await f.twin.getByTestId("focus-tag").textContent(),
    }
  )
  const card = await f.falkor.getByTestId("asset-card").innerText()
  check("card", `the ${PUMP_A} card shows tag, description, system, sub-system, key attributes (discharge pressure blank, as in the register), open work and linked documents`, ["Liquid pump A", "21 Liquid Pumping", "21-01 Liquid Pump Module A", "Discharge pressure", "blank", "Open work", "Documents"].every((s) => card.includes(s)), {
    card: card.replace(/\s+/g, " ").slice(0, 400),
    openWork: await f.falkor.getByTestId("card-open").textContent(),
    documents: await f.falkor.getByTestId("card-documents").textContent(),
  })

  // ---- the register selects pump B: Falkor shows its card and pin ---------------------------
  await markLog()
  await openInRegister(PUMP_B)
  await f.falkor.getByTestId("card-tag").filter({ hasText: PUMP_B }).waitFor({ timeout: 20_000 })
  await f.falkor.locator(`[data-testid="pin"][data-tag="${PUMP_B}"][data-via="own"]`).waitFor()
  await waitNew("context.ack from falkor")
  const ackB = (await newLines()).find((l) => l.includes("context.ack from falkor")) ?? ""
  await page.waitForTimeout(300)
  await falkorShot("04-register-select-pump-b.png")
  check("inbound", `selecting ${PUMP_B} in the register shows its card and pin in Falkor; Falkor acks handled true`, ackB.includes('"handled":true'), { ack: ackB })

  // ---- a register-only tag: pinned at what stands for it, said on the card -----------------
  await markLog()
  await openInRegister(REGISTER_ONLY)
  await f.falkor.getByTestId("card-tag").filter({ hasText: REGISTER_ONLY }).waitFor({ timeout: 20_000 })
  const placement = await f.falkor.getByTestId("card-placement").innerText()
  const via = await f.falkor.locator(`[data-testid="pin"][data-tag="${REGISTER_ONLY}"]`).getAttribute("data-via")
  await page.waitForTimeout(300)
  await falkorShot("05-register-only.png")
  check("no-position", `${REGISTER_ONLY} (no model object) gets a dashed pin at its sub-system and a note on the card`, via === "sub-system" && placement.includes("No model object"), { via, placement })

  // ---- an alias resolves: the vendor tag finds the pump, the select names the alias ----------
  await markLog()
  const alias = await searchInFalkor(VENDOR_ALIAS, PUMP_A)
  await f.falkor.getByTestId("card-tag").filter({ hasText: PUMP_A }).waitFor()
  await f.register.getByTestId("detail-tag").filter({ hasText: PUMP_A }).waitFor({ timeout: 20_000 })
  const aliasSelect = (await newLines()).find((l) => l.includes("context.select from falkor")) ?? ""
  const resolved = await f.falkor.getByTestId("card-resolved").innerText()
  await falkorShot("06-alias.png")
  check("alias", `searching vendor tag ${VENDOR_ALIAS} lists ${PUMP_A}; choosing it selects ${PUMP_A} everywhere with resolvedFrom ${VENDOR_ALIAS}`, alias === VENDOR_ALIAS && aliasSelect.includes(`"id":"${PUMP_A}"`) && aliasSelect.includes(`"resolvedFrom":"${VENDOR_ALIAS}"`) && resolved.includes(VENDOR_ALIAS), {
    hitAlias: alias,
    select: aliasSelect,
    card: resolved,
  })

  // ---- deep link, top level; an alias of two tags opens a picker ------------------------------
  const solo = await context.newPage()
  await solo.setViewportSize({ width: 1100, height: 720 })
  await solo.goto(`${FALKOR}/tag/${PUMP_B}`)
  const soloPopup = solo.waitForEvent("popup")
  await solo.getByRole("button", { name: "Sign in" }).and(solo.locator(":enabled")).click()
  const personaPopup = await soloPopup
  await personaPopup.getByRole("button", { name: "Project reviewer" }).and(personaPopup.locator(":enabled")).click()
  await solo.getByTestId("auth-state").filter({ hasText: "Signed in as Project reviewer" }).waitFor({ timeout: 30_000 })
  for (const c of await context.cookies(FALKOR)) if (c.name.endsWith("_session")) secrets.cookies.push(c.value)
  await solo.getByTestId("card-tag").filter({ hasText: PUMP_B }).waitFor({ timeout: 20_000 })
  await solo.waitForTimeout(300)
  await solo.screenshot({ path: join(evidence, "07-deep-link.png") })
  await solo.goto(`${FALKOR}/tag/${AMBIGUOUS_ALIAS}`)
  await solo.getByTestId("picker").waitFor({ timeout: 20_000 })
  const choices = await solo.getByTestId("picker").locator("button span.font-mono").allTextContents()
  await solo.screenshot({ path: join(evidence, "08-alias-picker.png") })
  await solo.goto(`${FALKOR}/tag/XX-9999`)
  const unknown = await solo.getByTestId("notice").innerText({ timeout: 20_000 })
  check("deep-link", `/tag/${PUMP_B} opens on its card; alias ${AMBIGUOUS_ALIAS} offers its two tags; XX-9999 is reported`, choices.length === 2 && choices.includes("TIE-HV-4162") && choices.includes("SCMS-HV-4162") && unknown.includes("XX-9999"), { choices, unknown })
  await solo.close()

  // ---- the header and view bar read on one line from 600 px up, with demo and worst-case names --
  // 690 px is what the shell gives Falkor in UC0 at 1920. The worst case (emil:break-ui) enters at the
  // API boundary: a long persona name from the sign-in exchange, long view titles from the site map.
  {
    const layouts = []
    // In the shell at the demo size, as the room sees it, with the pump selected everywhere.
    await page.setViewportSize({ width: 1920, height: 1080 })
    await page.waitForTimeout(5000) // the panels re-lay out; software WebGL redraws the model
    await page.screenshot({ path: join(evidence, "11-uc0-1920.png") })
    layouts.push({ data: "uc0 shell 1920", ...(await headerLayout(page.frames().find((fr) => fr.url().startsWith(FALKOR)))) })
    for (const data of ["demo", "worst"]) {
      const narrow = await browser.newContext({ viewport: { width: 690, height: 600 } })
      const p = await narrow.newPage()
      if (data === "worst") await injectWorstCase(p, FALKOR)
      await p.goto(FALKOR)
      const popup = p.waitForEvent("popup")
      await p.getByRole("button", { name: "Sign in" }).and(p.locator(":enabled")).click()
      const persona = await popup
      await persona.getByRole("button", { name: "Project reviewer" }).and(persona.locator(":enabled")).click()
      await p.getByTestId("site-map").waitFor({ timeout: 30_000 })
      for (const c of await narrow.cookies(FALKOR)) if (c.name.endsWith("_session")) secrets.cookies.push(c.value)
      for (const width of [600, 690]) {
        await p.setViewportSize({ width, height: 600 })
        await p.waitForTimeout(300)
        layouts.push({ data, ...(await headerLayout(p)) })
        await p.screenshot({ path: join(evidence, `10-header-${width}-${data}.png`), clip: { x: 0, y: 0, width, height: 140 } })
      }
      await narrow.close()
    }
    const pieces = layouts.reduce((n, l) => n + l.pieces.length, 0)
    check("header-fit", "in the shell's UC0 layout at 1920, and alone at 600 and 690 px with demo and worst-case names, every header and view-bar label sits on one line inside its bar, overlaps nothing, and carries a title when cut short", layouts.length === 5 && pieces >= 45 && layouts.every((l) => l.problems.length === 0), {
      widths: layouts.map((l) => `${l.data}: ${l.width} px`),
      piecesChecked: pieces,
      problems: layouts.flatMap((l) => l.problems.map((p) => `${l.data} ${l.width}: ${p}`)),
      cut: layouts.flatMap((l) => l.pieces.filter((p) => p.cut).map((p) => `${l.data} ${l.width}: ${p.label} (${p.width} px)`)),
    })
  }

  // ---- frame-ancestors from env; data only for a signed-in caller ------------------------------
  const csp = {}
  for (const path of ["/", "/api/map", `/tag/${PUMP_A}`, "/signin"]) csp[path] = (await fetch(`${FALKOR}${path}`)).headers.get("content-security-policy")
  const anonymous = {}
  for (const path of ["/api/map", "/api/search?q=SCS", `/api/assets/${PUMP_A}`]) anonymous[path] = (await fetch(`${FALKOR}${path}`)).status
  check("csp", "Falkor sends frame-ancestors with the shell origin only; its data routes refuse an anonymous caller", Object.values(csp).every((v) => v === `frame-ancestors ${SHELL}`) && Object.values(anonymous).every((s) => s === 401), { csp, anonymous })

  // ---- nothing secret in messages, URLs, console or server logs ---------------------------------
  await page.screenshot({ path: join(evidence, "09-final.png") })
  messageLog = await log()
  const needles = [...secrets.codes, ...secrets.cookies].filter(Boolean)
  if (deployed) await new Promise((r) => setTimeout(r, 15_000)) // let Vercel ingest the run's log lines
  const serverLog = deployed ? deployedServerLog(startedAt) : servers.log
  const leaks = []
  for (const [where, items] of Object.entries({ messageLog, urls, console: consoleLines, serverLog })) {
    for (const item of items) for (const needle of needles) if (item.includes(needle)) leaks.push({ where, item: item.slice(0, 120) })
  }
  check("no-leak", "no message, URL, console line or server log line carries a sign-in code or a session value", needles.length >= 12 && leaks.length === 0, {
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
writeFileSync(join(evidence, "result.json"), JSON.stringify({ ranAt: new Date().toISOString(), origins: ORIGINS, checks }, null, 2) + "\n")
const failed = checks.filter((c) => !c.pass)
console.log(failed.length ? `\n${failed.length} check(s) failed` : `\nall ${checks.length} checks passed`)
process.exit(failed.length ? 1 : 0)
