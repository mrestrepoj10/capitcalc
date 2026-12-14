#!/usr/bin/env node
// Drives the presenter tray and the panel registry in the workspace shell with every built
// panel (material tracking included), in Chrome (Playwright's chromium channel; the headless shell
// hides cross-frame timing) with software WebGL: the tray stays hidden until its shortcut (pressed in
// the shell or inside a framed panel); a persona switch signs every app out through its own
// server and in through its own window, and the register's server then answers the reviewer
// with 403; reset returns every app to its seed through its own server, twice with the same
// end state; an offline or degraded link shows in the trust badge and the scorecard from what
// the shell measures; the stage's controls remove, replace and add panels without touching the
// others, timed by the registry's stopwatch, and reset returns the stage to its preset; and no
// sign-in code or session value reaches the shell.
//
//   node scripts/verify-tray.mjs           resets the register to its seed, starts every app, runs, stops them
//   node scripts/verify-tray.mjs --reuse   uses servers already running on the origins below
//   VERIFY_SHELL_ORIGIN=... (one VERIFY_<APP>_ORIGIN per app) VERIFY_ENV_FILE=... node scripts/verify-tray.mjs
//                                          drives the deployed apps (see scripts/lib/dev-servers.mjs)
//
// Writes screenshots and result.json to docs/evidence/tray/ (deployed: docs/evidence/deploy/<browser>/tray/).
import { mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"

import { assertFree, browserName, deployed, deployedServerLog, devServers, evidenceDir, launchBrowser, ORIGINS, seed, thirdPartyCookiesBlocked, waitUp } from "./lib/dev-servers.mjs"

const { shell: SHELL } = ORIGINS
const TAG = "SCS-P-2101A"
const ATTR = "discharge_pressure_barg"
const PANELS = ["falkor", "twin", "pid", "register", "docs", "ecl", "findings", "cms", "tracking"]
const UC0 = ["falkor", "twin", "pid", "register", "docs"]
const TITLES = { register: "Asset Register", docs: "Document Register", pid: "SmartPlant P&ID", twin: "3D Model", falkor: "Falkor Surface", ecl: "ECL", findings: "Validation findings", cms: "Completions", tracking: "Material tracking" }
const SHORTCUT = "Control+Shift+Period"
const evidence = evidenceDir("tray")
mkdirSync(evidence, { recursive: true })

const checks = []
function check(id, name, pass, detail) {
  checks.push({ id, name, pass: Boolean(pass), detail })
  console.log(`${pass ? "PASS" : "FAIL"} (${id}) ${name}: ${JSON.stringify(detail).slice(0, 600)}`)
}

const APPS = ["shell", ...PANELS]
const servers = devServers(APPS)
if (!process.argv.includes("--reuse") && !deployed) {
  await assertFree(APPS.map((a) => ORIGINS[a]))
  servers.start()
}
process.on("exit", servers.stop)
seed("register")
const startedAt = new Date().toISOString()

let browser
let page
const secrets = { codes: [], cookies: [] }
const urls = []
const shellBodies = []
let inbox = []
const shellErrors = []
const frameErrors = []
let messageLog = []
try {
  await Promise.all(APPS.map((a) => waitUp(ORIGINS[a])))
  browser = await launchBrowser({ channel: "chromium", args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] })
  const context = await browser.newContext({ viewport: { width: 1920, height: 1080 } })
  // Everything the shell's own window receives over postMessage, from any sender.
  await context.addInitScript((shell) => {
    if (location.origin !== shell || window.top !== window) return
    window.__inbox = []
    addEventListener("message", (e) => window.__inbox.push(`${e.origin} ${JSON.stringify(e.data)}`), true)
  }, SHELL)
  context.on("request", (r) => {
    urls.push(r.url())
    if (r.url().endsWith("/api/auth/exchange")) secrets.codes.push(JSON.parse(r.postData() ?? "{}").code)
  })
  context.on("response", async (r) => {
    try {
      if (r.url().endsWith("/api/auth/code")) secrets.codes.push((await r.json()).code)
      else if (r.url().startsWith(SHELL)) shellBodies.push(await r.text())
    } catch {}
  })
  page = await context.newPage()
  page.on("console", (m) => m.type() === "error" && m.location().url.startsWith(SHELL) && shellErrors.push(m.text().slice(0, 300)))
  // An uncaught error from a framed app (the 3D viewer's CDN script on teardown) surfaces here too;
  // only one whose stack runs through the shell's own code counts against the shell.
  page.on("pageerror", (e) => (String(e.stack).includes(SHELL) ? shellErrors : frameErrors).push(`pageerror ${String(e.stack ?? e).slice(0, 400)}`))
  const popups = []
  context.on("page", (p) => popups.push(p))
  await page.goto(SHELL)
  await page.locator(".split").first().waitFor()
  const stageBoxes = () => page.locator(".panel:not([data-hidden])").evaluateAll((els) => Object.fromEntries(els.map((e) => [e.dataset.panel, [e.offsetLeft, e.offsetTop, e.offsetWidth, e.offsetHeight].join(",")])))
  const storedLayouts = () => page.evaluate(() => Object.keys(JSON.parse(localStorage.getItem("capitcalc.layouts.v1") ?? "{}")))
  const presetBoxes = await stageBoxes()
  // The panels whose frame loads at start: every panel a use case's preset places. The ECL, on no
  // preset, loads only once a presenter puts it on a stage; a deployed shell frames Primavera too.
  const LOADED = await page.locator("section.panel").evaluateAll((els) => els.map((e) => e.dataset.panel))

  const f = Object.fromEntries(PANELS.map((app) => [app, page.frameLocator(`[data-panel="${app}"] iframe`)]))
  const frameOf = (app) => page.frames().find((fr) => fr.url().startsWith(ORIGINS[app]))
  const tray = page.getByTestId("tray")
  const chip = (app) => page.getByTestId(`sync-dot-${app}`)
  const shot = (file) => page.screenshot({ path: join(evidence, file) })
  const log = () => page.getByTestId("message-log").locator("li").allTextContents()
  const status = (app) => page.getByTestId(`panel-status-${app}`)
  /** Every panel and drawer motion has finished, so a screenshot or a box shows the settled layout. */
  const settled = async () => {
    await page.waitForTimeout(100)
    await page.waitForFunction(() => document.getAnimations().filter((a) => a.playState === "running" && a.effect?.target?.closest?.(".panel, .drawer")).length === 0)
  }
  const collectCookies = async () => {
    for (const app of PANELS) for (const c of await context.cookies(ORIGINS[app])) if (c.name.endsWith("_session") && c.value) secrets.cookies.push(c.value)
  }
  /** Focus back in the shell (a click in a frame keeps the keys there), on the command bar. */
  const focusShell = () => page.getByTestId("command-input").focus()
  async function openTray() {
    if (await tray.isVisible()) return
    await focusShell()
    await page.keyboard.press(SHORTCUT)
    await tray.waitFor()
  }
  async function closeTray() {
    if (!(await tray.isVisible())) return
    await page.getByRole("button", { name: "Close the presenter tray" }).click()
    await tray.waitFor({ state: "detached" })
  }
  /**
   * One tray click; then every panel must report the persona and still report it once every
   * sign-in window has closed and any late message has had time to land (it signed most panels
   * out again in Chrome when the switch also sent a sign-out command).
   */
  async function switchTo(persona, key) {
    await openTray()
    const before = popups.length
    await page.getByTestId(`persona-${key}`).click()
    for (let i = 0; i < 200 && popups.length - before < LOADED.length; i++) await page.waitForTimeout(100)
    for (const p of popups.slice(before)) if (!p.isClosed()) await p.waitForEvent("close", { timeout: 60_000 }).catch(() => {})
    await page.waitForTimeout(6000)
    const statuses = Object.fromEntries(await Promise.all(LOADED.map(async (a) => [a, (await status(a).textContent())?.trim()])))
    const converged = LOADED.every((a) => statuses[a]?.includes(`Signed in as ${persona}`))
    if (!converged) console.log(`switch to ${persona} did not converge: ${JSON.stringify(statuses)}`)
    return { popups: popups.slice(before), statuses, converged }
  }
  async function broadcast(tag) {
    await focusShell()
    await page.getByTestId("command-input").fill(tag)
    await page.getByTestId("command-input").and(page.locator('[data-resolved="one"]')).waitFor()
    await page.keyboard.press("Enter")
  }
  async function openTag(tag) {
    await f.register.getByTestId("filter-tag").fill(tag)
    await f.register.locator("[data-row-key]").filter({ hasText: tag }).first().click()
    await f.register.getByTestId("detail-tag").filter({ hasText: tag }).waitFor()
  }
  async function submit(value) {
    await f.register.getByTestId(`edit-button-${ATTR}`).click()
    await f.register.getByTestId(`edit-${ATTR}`).fill(value)
    const response = page.waitForResponse((r) => r.url() === `${ORIGINS.register}/api/changes` && r.request().method() === "POST")
    await f.register.getByTestId(`submit-${ATTR}`).click()
    return (await response).status()
  }
  /** The register's own server's view of pump A's discharge pressure, read inside its frame. */
  async function registerRecord() {
    // A reset that changed the register reloads its frame: wait for the new one to be signed in.
    await f.register.getByTestId("auth-state").filter({ hasText: "Signed in as" }).waitFor({ timeout: 60_000 })
    return frameOf("register").evaluate(async ({ tag, attr }) => {
      const objects = await (await fetch("/api/objects", { credentials: "include" })).json()
      const row = objects.find((o) => o.tag === tag)
      const detail = await (await fetch(`/api/objects/${encodeURIComponent(row.objectId)}`, { credentials: "include" })).json()
      return { value: detail.object.attributes.find((a) => a.key === attr).value, pending: detail.pending.length, log: detail.log.length }
    }, { tag: TAG, attr: ATTR })
  }
  async function resetAndWait() {
    await openTray()
    await page.getByTestId("reset").click()
    await page.getByTestId("reset-results").waitFor()
    await page.waitForFunction(
      (n) => {
        const rows = [...document.querySelectorAll('[data-testid="reset-results"] li')]
        return rows.length === n && rows.every((r) => r.dataset.result !== "waiting")
      },
      LOADED.length,
      { timeout: 120_000 }
    )
    return Object.fromEntries(await page.getByTestId("reset-results").locator("li").evaluateAll((els) => els.map((e) => [e.dataset.panel, { result: e.dataset.result, detail: e.querySelector(".detail")?.textContent }])))
  }

  // ---- the tray is hidden until its shortcut ---------------------------------------------------------
  const hiddenText = await page.locator("body").innerText()
  const trayInDom = await tray.count()
  check("hidden", "on load the tray is not in the page, and no word of it (Presenter, Reset, chaos) is on screen", trayInDom === 0 && !/presenter|reset to seed|degraded/i.test(hiddenText), { trayInDom })
  await page.locator(".brand-name").click()
  await page.keyboard.press(SHORTCUT)
  const openedFromShell = await tray.isVisible()
  await page.keyboard.press(SHORTCUT)
  const closedFromShell = (await tray.count()) === 0
  // Inside a framed panel: the key never reaches the shell, the panel names the shortcut.
  await f.register.getByRole("button", { name: "Sign in" }).waitFor({ timeout: 90_000 })
  await f.register.getByRole("button", { name: "Sign in" }).focus()
  const focusInFrame = await page.evaluate(() => document.activeElement?.tagName === "IFRAME")
  await page.keyboard.press(SHORTCUT)
  await tray.waitFor({ timeout: 10_000 })
  const shortcutMessage = (await page.evaluate(() => window.__inbox)).filter((m) => m.includes('"shell.shortcut"'))
  check(
    "shortcut",
    "Ctrl+Shift+. toggles the tray in the shell; pressed with focus inside the register frame, the panel sends shell.shortcut and the tray opens; the message names the shortcut and no key",
    openedFromShell && closedFromShell && focusInFrame && shortcutMessage.length === 1 && shortcutMessage[0].includes('"payload":{"shortcut":"presenter-tray"}'),
    { openedFromShell, closedFromShell, focusInFrame, shortcutMessage }
  )

  // ---- persona switch: one click signs every app in, each through its own window --------------------
  const { popups: firstPopups, converged: firstConverged, statuses: firstStatuses } = await switchTo("Package engineer", "package-engineer")
  const popupUrls = firstPopups.map((p) => p.url())
  await page.waitForTimeout(1500)
  const stillOpen = firstPopups.filter((p) => !p.isClosed()).length
  await collectCookies()
  check(
    "persona-sign-in",
    "from signed out, one tray click opens each app's own sign-in window on its own origin with only a persona hint; each closes itself and every panel reports Package engineer",
    firstPopups.length === LOADED.length && LOADED.every((a) => popupUrls.some((u) => u === `${ORIGINS[a]}/signin?persona=package-engineer`)) && stillOpen === 0 && firstConverged,
    { popupUrls, stillOpen, statuses: firstStatuses }
  )
  await f.twin.locator('[data-model-state="ready"]').waitFor({ timeout: 180_000 })
  await shot("01-tray-persona-1920.png")
  await closeTray()

  // ---- the register's server decides: reviewer 403, engineer 200 --------------------------------------
  const urlsBefore = urls.length
  const toReviewer = await switchTo("Project reviewer", "project-reviewer")
  const reviewerPopups = toReviewer.popups
  const signOuts = LOADED.filter((a) => urls.slice(urlsBefore).includes(`${ORIGINS[a]}/api/auth/signout`))
  check(
    "persona-switch-converges",
    "from every panel signed in as Package engineer, one tray click to Project reviewer leaves every panel signed in as Project reviewer once the windows have closed and 6 s have passed (in Chrome a late sign-out used to sign most of them out again)",
    toReviewer.converged,
    toReviewer.statuses
  )
  await collectCookies()
  await openTag(TAG)
  const reviewerStatus = await submit("130")
  await f.register.getByTestId("submit-result").waitFor()
  const refusal = await f.register.getByTestId("submit-result").innerText()
  await page.screenshot({ path: join(evidence, "02-reviewer-403-1920.png") })
  const backToEngineer = await switchTo("Package engineer", "package-engineer")
  await collectCookies()
  await openTag(TAG)
  const engineerStatus = await submit("125")
  await f.register.getByTestId(`pending-${ATTR}`).waitFor()
  check(
    "persona-rights",
    "switching to Project reviewer signs each app out through its own server first, then the register's server refuses the reviewer's submit with 403; back as Package engineer the same submit is 200",
    reviewerPopups.length === LOADED.length && signOuts.length === LOADED.length && reviewerStatus === 403 && /read-only/i.test(refusal) && backToEngineer.converged && engineerStatus === 200,
    { signedOutWithOwnServer: signOuts, reviewerStatus, refusal, backToEngineer: backToEngineer.converged, engineerStatus }
  )

  // ---- a selection made while the 3D model is off the stage: it acks once applied, not once seen again ----
  // (Chrome draws no frame of a hidden cross-site frame: the tour's twin acked 32 to 44 s later, on its return.)
  {
    await page.locator('[data-uc="uc3"]').click()
    await page.locator('[data-testid="stage"][data-use-case="uc3"]').waitFor()
    await page.waitForTimeout(1000)
    const twinHidden = await page.locator('section.panel[data-panel="twin"]').evaluate((el) => el.hasAttribute("data-hidden"))
    await page.evaluate(() => document.querySelectorAll('[data-testid="message-log"] li').forEach((li) => (li.dataset.old = "1")))
    await broadcast("SCS-P-2101B")
    const ackLine = () =>
      page.evaluate(() => [...document.querySelectorAll('[data-testid="message-log"] li')].find((li) => !li.dataset.old && li.textContent.includes("context.ack from twin"))?.textContent ?? null)
    const acked = await page.waitForFunction(() => [...document.querySelectorAll('[data-testid="message-log"] li')].some((li) => !li.dataset.old && li.textContent.includes("context.ack from twin")), null, { timeout: 15_000 }).then(() => true, () => false)
    const offStageAck = await ackLine()
    // Back on a stage with the 3D model: UC1, which has no context of its own yet, so the shared one stays
    // (UC0 would open on its own last context, the pump before).
    await page.locator('[data-uc="uc1"]').click()
    await page.locator('[data-testid="stage"][data-use-case="uc1"]').waitFor()
    await chip("twin").filter({ hasText: "SCS-P-2101B" }).and(page.locator('[data-state="acked"]')).waitFor({ timeout: 60_000 }).catch(() => {})
    const chipText = (await chip("twin").innerText()).replace(/\s+/g, " ").trim()
    const ms = Number(/(\d+) ms/.exec(chipText)?.[1] ?? NaN)
    await f.twin.getByTestId("focus-tag").filter({ hasText: "SCS-P-2101B" }).waitFor({ timeout: 20_000 }).catch(() => {})
    const focus = await f.twin.getByTestId("focus-tag").textContent().catch(() => null)
    check(
      "offstage-ack",
      "with the 3D model off the stage (UC3), a tag broadcast from the shell is acked by it within 15 s, handled, while still off the stage; back on a stage (UC1, which keeps the shared context) its chip shows that ack in under 5 s and the model shows the tag",
      twinHidden && acked && offStageAck?.includes('"handled":true') && ms < 5000 && focus === "SCS-P-2101B",
      { twinHidden, offStageAck: offStageAck?.slice(0, 300), chipText, focus }
    )
    await page.locator('[data-uc="uc0"]').click()
    await page.locator('[data-testid="stage"][data-use-case="uc0"]').waitFor()
  }

  // ---- the approver approves, so reset has a value to restore -------------------------------------------
  const toApprover = await switchTo("Approver", "approver")
  if (!toApprover.converged) throw new Error(`switch to Approver did not converge: ${JSON.stringify(toApprover.statuses)}`)
  await collectCookies()
  await f.register.getByTestId("open-approvals").click()
  await f.register.getByTestId(`approve-${TAG}-${ATTR}`).click()
  await f.register.getByTestId("decision-result").waitFor()
  const approved = await registerRecord()

  // ---- reset: every app back to its seed through its own server, twice ---------------------------------
  await broadcast(TAG) // a context, a pill, a layout: the workspace's own state to clear
  await page.locator('[data-uc="uc3"]').click()
  const first = await resetAndWait()
  await shot("03-tray-reset-1920.png")
  const afterFirst = await registerRecord()
  const registerHellos1 = (await page.evaluate(() => window.__inbox)).length
  const second = await resetAndWait()
  const afterSecond = await registerRecord()
  const pills = await page.getByTestId("pill").count()
  const useCase = await page.getByTestId("stage").getAttribute("data-use-case")
  const idle = await Promise.all(UC0.map((a) => chip(a).getAttribute("data-state")))
  const signedInAfter = await Promise.all(LOADED.map((a) => status(a).textContent()))
  check(
    "reset",
    "reset asks every app back to its seed through its own server: the register restores the approved 125 to blank and drops its change and log; the workspace returns to UC0 with no context; sessions stay; a second reset finds every app at seed and changes nothing",
    approved.value === 125 &&
      first.register?.result === "changed" &&
      afterFirst.value === null &&
      afterFirst.pending === 0 &&
      afterFirst.log === 0 &&
      LOADED.every((a) => second[a]?.result === "unchanged") &&
      JSON.stringify(afterSecond) === JSON.stringify(afterFirst) &&
      pills === 0 &&
      useCase === "uc0" &&
      idle.every((s) => s === "idle") &&
      signedInAfter.every((s) => s.includes("Approver")),
    { approved, first, afterFirst, second, afterSecond, pills, useCase, idle, registerHellos1 }
  )
  await closeTray()

  // ---- chaos: the P&ID offline, the DMS degraded; the badges and scorecard show what is measured ----------
  await broadcast(TAG)
  for (const a of UC0) await chip(a).and(page.locator('[data-state="acked"], [data-state="origin"]')).waitFor({ timeout: 45_000 })
  await openTray()
  await page.getByTestId("link-pid-offline").click()
  await page.getByTestId("link-docs-degraded").click()
  await closeTray()
  await page.getByTestId("offline-pid").waitFor()
  await broadcast("SCS-P-2101B")
  await chip("docs").and(page.locator('[data-state="acked"]')).filter({ hasText: "SCS-P-2101B" }).waitFor({ timeout: 45_000 })
  const trust = { pid: await page.getByTestId("trust-pid").getAttribute("data-trust"), docs: await page.getByTestId("trust-docs").getAttribute("data-trust") }
  const pidChip = await chip("pid").getAttribute("data-state")
  const docsMs = Number((await chip("docs").innerText()).match(/(\d+) ms/)?.[1])
  await page.getByTestId("drawer-score").click()
  await settled()
  const scorePanels = (await page.getByTestId("score-panels").innerText()).replace(/\s+/g, " ")
  const scoreChaos = await page.getByTestId("score-chaos").innerText()
  const rowHealth = { pid: await page.getByTestId("score-row-pid").getAttribute("data-health"), docs: await page.getByTestId("score-row-docs").getAttribute("data-health") }
  await shot("04-chaos-scorecard-1920.png")
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.waitForTimeout(2500) // the framed apps reflow to their new size
  await settled()
  await shot("05-chaos-scorecard-1440.png")
  await page.setViewportSize({ width: 1920, height: 1080 })
  const selectTo = (await page.getByTestId("message-log").locator("li", { hasText: "context.select from shell" }).last().textContent()) ?? ""
  check(
    "chaos",
    "offline P&ID: its badge says Source down, its chip holds the tag, the broadcast skips it, the scorecard counts it out and says why; degraded DMS: its badge says Degraded and its measured ack carries the 1.2 s delay",
    trust.pid === "offline" && trust.docs === "degraded" && pidChip === "held" && !selectTo.includes("pid") && docsMs >= 1200 && new RegExp(`^${LOADED.length - 1}\\s*of ${LOADED.length}`).test(scorePanels) && /1 source down/.test(scoreChaos) && /1 degraded/.test(scoreChaos) && rowHealth.pid === "offline" && rowHealth.docs === "degraded",
    { trust, pidChip, docsAckMs: docsMs, scorePanels, scoreChaos, rowHealth, selectTo }
  )
  await page.getByTestId("drawer-score").click()
  await openTray()
  await page.getByTestId("link-pid-live").click()
  await page.getByTestId("link-docs-live").click()
  await closeTray()
  await chip("pid").and(page.locator('[data-state="acked"]')).filter({ hasText: "SCS-P-2101B" }).waitFor({ timeout: 60_000 })
  const back = { trust: await page.getByTestId("trust-pid").getAttribute("data-trust"), chip: (await chip("pid").innerText()).replace(/\s+/g, " ") }
  check("chaos-recovers", "the P&ID's link back: its frame loads again and the workspace delivers the held context to it alone; its chip acks SCS-P-2101B", back.trust === "live" && back.chip.includes("SCS-P-2101B"), back)

  // ---- the stage: remove, replace, add from the panels' own menus; nobody else is touched ---------------------
  const others = ["falkor", "register", "docs"]
  // Their chips settle first (the DMS was degraded a moment ago, so its ack is late): what is checked is that the stage changes leave them as they are.
  for (const a of others) await chip(a).and(page.locator('[data-state="acked"]')).waitFor({ timeout: 60_000 })
  for (const a of others) await frameOf(a).evaluate((m) => (window.__mark = m), `mark-${a}`)
  const helloCount = async (a) => (await log()).filter((l) => l.includes(`panel.hello from ${a}`)).length
  const othersHellos = Object.fromEntries(await Promise.all(others.map(async (a) => [a, await helloCount(a)])))
  const othersChips = Object.fromEntries(await Promise.all(others.map(async (a) => [a, (await chip(a).innerText()).replace(/\s+/g, " ")])))
  await page.getByTestId("drawer-registry").click() // the stopwatch, open beside the stage
  await page.getByTestId("panel-menu-pid").click()
  await page.getByTestId("remove-pid").click()
  await page.locator('[data-panel="pid"]').waitFor({ state: "detached" })
  await settled() // the layout settles before its boxes are read
  const removed = (await page.locator(".panel:not([data-hidden])").evaluateAll((els) => els.map((e) => e.dataset.panel))).sort()
  const twinBox = await page.locator('[data-panel="twin"]').boundingBox()
  let clicked = Date.now()
  await page.getByTestId("panel-menu-twin").click()
  await page.getByTestId("replace-twin").click()
  await page.getByTestId("replace-twin-with-pid").click()
  await page.getByTestId("stopwatch-sync").filter({ hasText: / s$/ }).waitFor({ timeout: 60_000 })
  const replaceWall = Date.now() - clicked
  const replaced = { manifest: await page.getByTestId("stopwatch-manifest").innerText(), sync: await page.getByTestId("stopwatch-sync").innerText() }
  await page.waitForTimeout(400)
  const pidBox = await page.locator('[data-panel="pid"]').boundingBox()
  const twinGone = (await page.locator('[data-panel="twin"]').count()) === 0
  await shot("06-registry-replace-1920.png")
  clicked = Date.now()
  await page.getByTestId("add-panel").click()
  await page.getByTestId("add-twin").click()
  await page.getByTestId("stopwatch-total").filter({ hasText: /^\d/ }).waitFor({ timeout: 120_000 })
  await page.getByTestId("stopwatch-sync").filter({ hasText: / s$/ }).waitFor({ timeout: 120_000 })
  const addWall = Date.now() - clicked
  const added = { manifest: await page.getByTestId("stopwatch-manifest").innerText(), sync: await page.getByTestId("stopwatch-sync").innerText(), total: (await page.getByTestId("stopwatch-total").innerText()).replace(/\s+/g, " ") }
  await page.waitForTimeout(1500)
  await shot("07-registry-stopwatch-1920.png")
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.waitForTimeout(2500) // the framed apps reflow to their new size
  await settled()
  await shot("08-registry-stopwatch-1440.png")
  await page.setViewportSize({ width: 1920, height: 1080 })
  const marks = Object.fromEntries(await Promise.all(others.map(async (a) => [a, await frameOf(a).evaluate(() => window.__mark)])))
  const othersHellosAfter = Object.fromEntries(await Promise.all(others.map(async (a) => [a, await helloCount(a)])))
  const othersChipsAfter = Object.fromEntries(await Promise.all(others.map(async (a) => [a, (await chip(a).innerText()).replace(/\s+/g, " ")])))
  const reloadedCounts = await page.getByTestId("registry-changes").locator("li").evaluateAll((els) => els.map((e) => e.dataset.reloaded))
  const secs = (t) => Number(t.match(/([\d.]+) s/)?.[1])
  await page.getByTestId("drawer-score").click()
  await page.waitForTimeout(300)
  const scoreOnboarding = (await page.getByTestId("score-onboarding").innerText()).replace(/\s+/g, " ")
  await shot("09-scorecard-onboarding-1920.png")
  check(
    "registry",
    "from the stage: remove P&ID (its ⋯), replace 3D Model with P&ID (it takes the model's place), add 3D Model back (+ Panel): Falkor, register and DMS keep their frame (a mark set inside each survives), send no new hello and keep their chips; the stopwatch times each joining panel to its manifest and its first synced event, within the wall time measured here; the scorecard shows the last onboarding",
    !removed.includes("pid") &&
      twinGone &&
      Math.abs(pidBox.x - twinBox.x) < 2 &&
      Math.abs(pidBox.width - twinBox.width) < 2 &&
      others.every((a) => marks[a] === `mark-${a}` && othersHellosAfter[a] === othersHellos[a] && othersChipsAfter[a] === othersChips[a]) &&
      reloadedCounts.every((n) => n === "0") &&
      secs(replaced.manifest) > 0 &&
      secs(replaced.sync) >= secs(replaced.manifest) &&
      secs(replaced.sync) * 1000 <= replaceWall + 50 &&
      secs(added.sync) >= secs(added.manifest) &&
      secs(added.sync) * 1000 <= addWall + 50 &&
      scoreOnboarding.startsWith(added.sync.replace(" s", "")),
    { removed, twinGone, twinBox, pidBox, marks, othersHellos, othersHellosAfter, othersChips, othersChipsAfter, reloadedCounts, replaced, replaceWallMs: replaceWall, added, addWallMs: addWall, scoreOnboarding }
  )
  await page.getByTestId("drawer-score").click()

  // ---- reset returns the stage to its preset too: the layout the presenter changed is forgotten ---------------
  // (The changes above end on UC0's preset: the 3D Model, added back, takes its preset place.)
  await page.getByTestId("panel-menu-docs").click()
  await page.getByTestId("remove-docs").click()
  await page.locator('[data-panel="docs"]').waitFor({ state: "detached" })
  const changedLayouts = await storedLayouts()
  await resetAndWait()
  await closeTray()
  await settled()
  const afterReset = { stored: await storedLayouts(), boxes: await stageBoxes() }
  check(
    "reset-stage",
    "with the DMS taken off UC0 the use case is kept as changed (this browser stores it); the tray's reset brings UC0 back to its preset, every panel in its preset rect, and forgets the stored layout",
    JSON.stringify(changedLayouts) === '["uc0"]' && afterReset.stored.length === 0 && Object.keys(afterReset.boxes).length === UC0.length && UC0.every((a) => afterReset.boxes[a] === presetBoxes[a]),
    { changedLayouts, presetBoxes, afterReset }
  )

  // ---- tray screenshots at both sizes ---------------------------------------------------------------------
  await openTray()
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.waitForTimeout(2500) // the framed apps reflow to their new size
  await settled()
  await shot("10-tray-1440.png")
  await page.setViewportSize({ width: 1920, height: 1080 })
  await closeTray()

  // ---- nothing secret reached the shell ----------------------------------------------------------------------
  await collectCookies()
  inbox = await page.evaluate(() => window.__inbox)
  await page.getByTestId("drawer-log").click()
  messageLog = await log()
  const needles = [...new Set([...secrets.codes, ...secrets.cookies].filter(Boolean))]
  if (deployed) await new Promise((r) => setTimeout(r, 15_000)) // let Vercel ingest the run's log lines
  const serverLog = deployed ? deployedServerLog(startedAt) : servers.log
  const leaks = []
  for (const [where, items] of Object.entries({ shellInbox: inbox, messageLog, urls, shellResponses: shellBodies, serverLog })) {
    for (const item of items) for (const needle of needles) if (item.includes(needle)) leaks.push({ where, item: item.slice(0, 120) })
  }
  const commands = inbox.filter((m) => m.includes('"shell.command"') || m.includes('"command.result"')).length
  check(
    "no-leak",
    "every message the shell window received (contract or not), every URL, every shell response and the server logs are free of every sign-in code and session value minted in the run",
    needles.length >= 24 && leaks.length === 0,
    { secretsSearchedFor: needles.length, searched: { shellInbox: inbox.length, commandMessages: commands, messageLog: messageLog.length, urls: urls.length, shellResponses: shellBodies.length, serverLog: serverLog.length }, leaks }
  )
  check("console", "the shell logged no error through the whole run (uncaught errors from framed apps are listed, not counted)", shellErrors.length === 0, { shellErrors, frameErrors })
} catch (error) {
  await page?.screenshot({ path: join(evidence, "failure.png") }).catch(() => {})
  check("run", "script completed", false, String(error?.stack ?? error))
} finally {
  await browser?.close()
  servers.stop()
}

writeFileSync(join(evidence, "message-log.json"), JSON.stringify(messageLog, null, 2) + "\n")
writeFileSync(join(evidence, "shell-inbox.json"), JSON.stringify(inbox, null, 2) + "\n")
writeFileSync(join(evidence, "result.json"), JSON.stringify({ ranAt: new Date().toISOString(), browser: `${browserName} ${browser?.version()}`, thirdPartyCookiesBlocked, origins: ORIGINS, checks }, null, 2) + "\n")
const failed = checks.filter((c) => !c.pass)
console.log(failed.length ? `\n${failed.length} check(s) failed` : `\nall ${checks.length} checks passed`)
process.exit(failed.length ? 1 : 0)
