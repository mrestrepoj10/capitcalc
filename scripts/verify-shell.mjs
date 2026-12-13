#!/usr/bin/env node
// Drives the workspace shell (apps/shell) with every built UC0 panel, in Chromium with
// software WebGL, at the demo size 1920x1080: the tag command bar, the sync chips, the seam
// travel, the use-case switcher, the drawer and its message log. Takes the evidence
// screenshots at 1920, 1440 and 390 wide.
//
//   node scripts/verify-shell.mjs           starts shell, register, docs, pid, twin and falkor, runs, stops them
//   node scripts/verify-shell.mjs --reuse   uses servers already running on the origins below
//
// Writes screenshots and result.json to docs/evidence/shell/. Exits 1 if any check fails.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { chromium } from "playwright"

import { assertFree, deployed, devServers, ORIGINS, root, waitUp } from "./lib/dev-servers.mjs"

const { shell: SHELL } = ORIGINS
const PUMP_A = "SCS-P-2101A"
const PUMP_B = "SCS-P-2101B"
const INFERRED_ALIAS = "NKS-P-69838" // vendor tag of SCS-P-2101B, inferred 0.98 from its datasheet title block
const PROVIDED_ALIAS = "P-2101A" // P&ID tag of SCS-P-2101A, provided by the P&ID tag list
const AMBIGUOUS = "SCS-P-2101" // tag without suffix: pump A and pump B
const UNKNOWN = "SCS-P-9999"
const PANELS = ["falkor", "twin", "pid", "register", "docs"]
const TITLES = { register: "Asset Register", docs: "Document Register", pid: "SmartPlant P&ID", twin: "3D Model", falkor: "Falkor Surface" }
const evidence = join(root, "docs/evidence/shell")
mkdirSync(evidence, { recursive: true })

const checks = []
function check(id, name, pass, detail) {
  checks.push({ id, name, pass: Boolean(pass), detail })
  console.log(`${pass ? "PASS" : "FAIL"} (${id}) ${name}: ${JSON.stringify(detail).slice(0, 500)}`)
}

const APPS = ["shell", ...PANELS]
const servers = devServers(APPS)
if (!process.argv.includes("--reuse") && !deployed) {
  await assertFree(APPS.map((a) => ORIGINS[a]))
  servers.start()
}
process.on("exit", servers.stop)

const shellKey = readFileSync(deployed ? process.env.VERIFY_ENV_FILE : join(root, "apps/shell/.env.local"), "utf8").match(/^SHELL_SERVER_KEY=(.+)$/m)?.[1]
let browser
let page
const shellBodies = []
const urls = []
let messageLog = []
try {
  await Promise.all(APPS.map((a) => waitUp(ORIGINS[a])))
  browser = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] })
  const context = await browser.newContext({ viewport: { width: 1920, height: 1080 } })
  context.on("request", (r) => urls.push(r.url()))
  context.on("response", async (r) => {
    if (!r.url().startsWith(SHELL)) return
    try {
      shellBodies.push(await r.text())
    } catch {}
  })
  page = await context.newPage()
  await page.goto(SHELL)
  await page.locator(".split").first().waitFor()
  const f = Object.fromEntries(PANELS.map((app) => [app, page.frameLocator(`iframe[title="${TITLES[app]}"]`)]))
  const input = page.getByTestId("command-input")
  const chip = (app) => page.getByTestId(`sync-chip-${app}`)
  const shot = (file) => page.screenshot({ path: join(evidence, file) })
  const log = () => page.getByTestId("message-log").locator("li").allTextContents()
  const seamAnimations = () => page.evaluate(() => document.getAnimations().filter((a) => a.effect?.target?.matches?.("[data-seam]")).length)

  async function signIn(app, persona) {
    const fr = f[app]
    await fr.getByRole("button", { name: "Sign in" }).and(fr.locator(":enabled")).waitFor({ timeout: 90_000 })
    const popup = page.waitForEvent("popup")
    await fr.getByRole("button", { name: "Sign in" }).click()
    const p = await popup
    await p.getByRole("button", { name: persona }).and(p.locator(":enabled")).click()
    await fr.getByTestId("auth-state").filter({ hasText: `Signed in as ${persona}` }).waitFor({ timeout: 30_000 })
    await page.getByTestId(`panel-status-${app}`).filter({ hasText: `Signed in as ${persona}` }).waitFor()
  }
  /** Focuses the command bar with "/" (unless it has focus) and types the way a person does. */
  async function type(text) {
    if (!(await input.evaluate((el) => el === document.activeElement))) await page.keyboard.press("/")
    await input.fill("")
    await input.pressSequentially(text, { delay: 15 })
  }
  /** Types into the command bar and presses Enter. */
  async function broadcast(text) {
    await type(text)
    await page.getByTestId("command-input").and(page.locator(`[data-resolved="one"], [data-resolved="many"], [data-resolved="none"]`)).waitFor()
    await page.keyboard.press("Enter")
  }
  /** Every panel's chip has acked the current context; returns each chip's text. */
  async function allAcked(tag, apps = PANELS) {
    for (const app of apps) await chip(app).and(page.locator(`[data-state="acked"], [data-state="origin"]`)).filter({ hasText: tag }).waitFor({ timeout: 45_000 })
    return Object.fromEntries(await Promise.all(apps.map(async (app) => [app, (await chip(app).innerText()).replace(/\s+/g, " ")])))
  }
  const lastSelect = async () => (await log()).filter((l) => l.includes("context.select from")).at(-1) ?? ""

  // ---- the layout: UC0 frames every built panel, Falkor first --------------------------------
  const boxes = Object.fromEntries(await Promise.all(PANELS.map(async (app) => [app, await page.locator(`[data-panel="${app}"]`).boundingBox()])))
  const order = [...PANELS].sort((a, b) => boxes[a].y - boxes[b].y || boxes[a].x - boxes[b].x)
  const seams = await page.locator(".split").count()
  check("layout", "UC0 shows all five built panels edge to edge, Falkor first (top left), split by seams", order[0] === "falkor" && PANELS.every((a) => boxes[a].width > 300) && seams === 4, { order, seams, boxes })

  await signIn("falkor", "Package engineer")
  await signIn("register", "Package engineer")
  await signIn("docs", "Package engineer")
  await signIn("pid", "Package engineer")
  await signIn("twin", "Project reviewer")
  await f.twin.locator('[data-model-state="ready"]').waitFor({ timeout: 180_000 })
  await page.waitForTimeout(3000)
  const trust = Object.fromEntries(await Promise.all(PANELS.map(async (a) => [a, await page.getByTestId(`trust-${a}`).getAttribute("data-trust")])))
  check("trust", "each header's trust badge comes from the panel's own manifest and status: twin is derived, the rest live sources", trust.twin === "derived" && ["falkor", "pid", "register", "docs"].every((a) => trust[a] === "live"), trust)
  await shot("01-uc0-signed-in-1920.png")

  // ---- Enter in the command bar syncs every panel ---------------------------------------------
  const before = (await log()).length
  await page.frames().find((fr) => fr.url().startsWith(ORIGINS.register)).evaluate(() => {
    window.__received = []
    addEventListener("message", (e) => window.__received.push(e.data))
  })
  await broadcast(PUMP_A)
  // Mid-travel: the seams run before the acknowledgements arrive. Held at 150 ms for the shot.
  const travelling = await page.evaluate(async () => {
    const seams = () => document.getAnimations().filter((a) => a.effect?.target?.matches?.("[data-seam]"))
    for (let i = 0; i < 30 && seams().length === 0; i++) await new Promise(requestAnimationFrame)
    const running = seams()
    running.forEach((a) => (a.pause(), (a.currentTime = 150)))
    return running.length
  })
  await shot("02-sync-travel-midframe-1920.png")
  await page.evaluate(() => document.getAnimations().forEach((a) => a.effect?.target?.matches?.("[data-seam]") && a.play()))
  const chips = await allAcked(PUMP_A)
  await f.register.getByTestId("detail-tag").filter({ hasText: PUMP_A }).waitFor({ timeout: 20_000 })
  await f.docs.getByTestId("tag-context").filter({ hasText: PUMP_A }).waitFor({ timeout: 20_000 })
  await f.pid.locator(`[data-testid="hotspot-${PUMP_A}"][data-context="true"]`).waitFor({ timeout: 20_000 })
  await f.twin.getByTestId("focus-tag").filter({ hasText: PUMP_A }).waitFor({ timeout: 30_000 })
  await f.falkor.getByTestId("card-tag").filter({ hasText: PUMP_A }).waitFor({ timeout: 20_000 })
  const lines = (await log()).slice(before)
  const select = lines.find((l) => l.includes("context.select from shell")) ?? ""
  const acks = Object.fromEntries(PANELS.map((a) => [a, lines.find((l) => l.includes(`context.ack from ${a}`)) ?? ""]))
  check(
    "enter-syncs",
    `typing ${PUMP_A} and Enter broadcasts from the shell to all five panels; each acks handled true and shows the pump`,
    select.includes(`to ${["register", "docs", "pid", "twin", "falkor"].join(", ")}`) && select.includes(`"id":"${PUMP_A}"`) && PANELS.every((a) => acks[a].includes('"handled":true')),
    { select, acks }
  )
  check("travel", "the seam travel plays on Enter: one band per seam animates", travelling === seams, { seamAnimations: travelling, seams })

  // ---- each chip shows its own ack time, the same the log measured -----------------------------
  await page.getByTestId("drawer-log").click()
  const settled = () => page.waitForFunction(() => document.getAnimations().filter((a) => a.playState === "running" && a.effect?.target?.closest?.(".panel, .drawer")).length === 0)
  await page.waitForTimeout(100)
  await settled()
  const ackMs = Object.fromEntries(
    await Promise.all(
      PANELS.map(async (a) => {
        const row = page.getByTestId("message-log").locator("li", { hasText: `context.ack from ${a}` }).last()
        return [a, (await row.locator(".ms").innerText()).trim()]
      })
    )
  )
  const chipMs = Object.fromEntries(PANELS.map((a) => [a, chips[a].match(/(\d+) ms/)?.[0] ?? null]))
  check("chip-acks", "every header chip shows the tag and its own ack time, equal to the time the log measured for that panel", PANELS.every((a) => chips[a].includes(PUMP_A) && chipMs[a] && chipMs[a] === ackMs[a]), { chips, logAckMs: ackMs })
  const twinLate = Number(chipMs.twin?.split(" ")[0]) >= 600

  // ---- the drawer pushes the panels up and shows the real envelopes ------------------------------
  const stage = await page.getByTestId("stage").boundingBox()
  const drawer = await page.getByTestId("drawer").boundingBox()
  const lowest = Math.max(...(await Promise.all(PANELS.map(async (a) => page.locator(`[data-panel="${a}"]`).boundingBox()))).map((b) => b.y + b.height))
  await page.getByTestId("message-log").locator("li", { hasText: "context.select from shell" }).last().click()
  const shown = JSON.parse(await page.getByTestId("envelope-json").innerText())
  const inFrame = await page.frames().find((fr) => fr.url().startsWith(ORIGINS.register)).evaluate(() => window.__received.filter((m) => m?.topic === "context.select"))
  const delivered = inFrame.find((m) => m.id === shown.id)
  check("drawer-log", "the drawer pushes the panels up, and its log shows the very envelope the register frame received", Math.abs(stage.y + stage.height - drawer.y) <= 1 && lowest <= drawer.y + 1 && JSON.stringify(delivered) === JSON.stringify(shown), {
    stageBottom: stage.y + stage.height,
    drawerTop: drawer.y,
    lowestPanelBottom: lowest,
    shown,
    receivedByRegister: delivered ?? null,
  })
  await shot("03-drawer-message-log-1920.png")
  await page.getByTestId("drawer-score").click()
  await page.waitForTimeout(400)
  const p50 = (await page.getByTestId("score-p50").innerText()).replace(/\s+/g, " ")
  const panelsActive = (await page.getByTestId("score-panels").innerText()).replace(/\s+/g, " ")
  check("scorecard", "the scorecard shows measured values: every registered panel active (at least the five UC0 panels) and a p50 from the acks", /^(\d+)\s*of \1\b/.test(panelsActive) && Number(panelsActive.match(/^\d+/)?.[0]) >= PANELS.length && /^\d+\s*ms p50/.test(p50), { panelsActive, p50 })
  await shot("04-drawer-scorecard-1920.png")
  await page.getByTestId("drawer-score").click() // close
  await page.waitForTimeout(400)

  // ---- an alias resolves to the right tag, with its chain and provenance -----------------------
  await type(INFERRED_ALIAS)
  const option = page.getByTestId("command-option").first()
  await option.waitFor()
  const optionText = (await option.innerText()).replace(/\s+/g, " ")
  const provenance = await option.getByTestId("provenance").innerText()
  await shot("05-bar-alias-1920.png")
  await page.keyboard.press("Enter")
  await allAcked(PUMP_B)
  const aliasSelect = await lastSelect()
  const activePill = (await page.locator('[data-testid="pill"][data-active]').innerText()).replace(/\s+/g, " ")
  await type(PROVIDED_ALIAS)
  const provided = (await page.getByTestId("command-option").first().innerText()).replace(/\s+/g, " ")
  await page.keyboard.press("Escape")
  check(
    "alias",
    `${INFERRED_ALIAS} resolves to ${PUMP_B} (INFERRED 0.98) and broadcasts it with resolvedFrom; the pill keeps the chain; ${PROVIDED_ALIAS} resolves to ${PUMP_A} as PROVIDED`,
    optionText.startsWith(PUMP_B) && /inferred 0\.98/i.test(provenance) && aliasSelect.includes(`"id":"${PUMP_B}"`) && aliasSelect.includes(`"resolvedFrom":"${INFERRED_ALIAS}"`) && activePill.includes(`${INFERRED_ALIAS} → ${PUMP_B}`) && provided.startsWith(PUMP_A) && /provided/i.test(provided),
    { option: optionText, provenance, select: aliasSelect, activePill, provided }
  )

  // ---- several matches wait for a pick; no match broadcasts nothing ------------------------------
  const selectsBefore = (await log()).filter((l) => l.includes("context.select")).length
  await type(AMBIGUOUS)
  await page.getByTestId("command-results").getByText("Nothing broadcast yet").waitFor()
  const many = await page.getByTestId("command-option").allInnerTexts()
  await shot("06-bar-picker-1920.png")
  await type(UNKNOWN)
  await page.getByTestId("command-results").getByText("Nothing will be broadcast").waitFor()
  await page.keyboard.press("Enter")
  const missPill = page.locator(".pill.miss", { hasText: UNKNOWN })
  await missPill.waitFor()
  await page.waitForTimeout(500)
  const selectsAfter = (await log()).filter((l) => l.includes("context.select")).length
  check("no-match", `${AMBIGUOUS} offers its two pumps and broadcasts nothing until a pick; ${UNKNOWN} becomes a dashed pill and nothing is broadcast`, many.length === 2 && many.every((m) => m.includes(PUMP_A) || m.includes(PUMP_B)) && selectsAfter === selectsBefore, {
    matches: many.map((m) => m.split("\n")[0]),
    selectsBefore,
    selectsAfter,
  })
  await page.keyboard.press("Escape")

  // ---- a selection made inside a panel: that panel is the origin ---------------------------------
  await f.register.getByTestId("filter-tag").fill(PUMP_A)
  await f.register.locator("[data-row-key]").filter({ hasText: PUMP_A }).first().click()
  await chip("register").and(page.locator('[data-state="origin"]')).waitFor({ timeout: 20_000 })
  const fromPanel = await allAcked(PUMP_A)
  check("origin", "a selection made in the register marks its chip 'origin' and every other chip acks", fromPanel.register.includes("origin") && ["falkor", "twin", "pid", "docs"].every((a) => / \d+ ms/.test(fromPanel[a])), fromPanel)
  await page.waitForTimeout(4000)
  await shot("07-uc0-synced-1920.png")

  // ---- switching use case keeps the context -------------------------------------------------------
  const selectsAtSwitch = (await log()).filter((l) => l.includes("context.select")).length
  const pillsBefore = await page.getByTestId("pill").allInnerTexts()
  // Keys reach the shell, not a panel: focus leaves the frame the way a presenter's click does.
  await page.locator(".brand").click()
  await page.keyboard.press("2") // keys switch instantly
  await page.getByTestId("stage").and(page.locator('[data-use-case="uc1"]')).waitFor()
  const layoutAnimationsByKey = await page.evaluate(() => document.getAnimations().filter((a) => a.effect?.target?.matches?.(".panel")).length)
  const uc1Visible = await page.locator(".panel:not([data-hidden])").evaluateAll((els) => els.map((e) => e.dataset.panel))
  const uc1Chips = Object.fromEntries(await Promise.all(uc1Visible.map(async (a) => [a, (await chip(a).innerText()).replace(/\s+/g, " ")])))
  // The pointer animates: surviving panels travel, the rest fade.
  await page.locator('[data-uc="uc3"]').click()
  await page.waitForTimeout(30)
  const layoutAnimationsByPointer = await page.evaluate(() => document.getAnimations().filter((a) => a.effect?.target?.matches?.(".panel")).length)
  await page.evaluate(() => document.getAnimations().forEach((a) => a.effect?.target?.closest?.(".panel") && (a.pause(), (a.currentTime = 140))))
  await shot("08-layout-change-midframe-1920.png")
  await page.evaluate(() => document.getAnimations().forEach((a) => a.effect?.target?.closest?.(".panel") && a.play()))
  await page.getByTestId("stage").and(page.locator('[data-use-case="uc3"]')).waitFor()
  await page.waitForTimeout(500)
  await shot("09-uc3-1920.png")
  await page.keyboard.press("1")
  await page.getByTestId("stage").and(page.locator('[data-use-case="uc0"]')).waitFor()
  const back = await allAcked(PUMP_A)
  const pillsAfter = await page.getByTestId("pill").allInnerTexts()
  const selectsAfterSwitch = (await log()).filter((l) => l.includes("context.select")).length
  check(
    "switch-keeps-context",
    "keys 2 then 1 and a click on UC3 change the layout; the context, the pills and every chip stay, and nothing is re-broadcast; keys switch without motion, the pointer with it",
    uc1Visible.length >= 1 && Object.values(uc1Chips).every((c) => c.includes(PUMP_A)) && JSON.stringify(pillsBefore) === JSON.stringify(pillsAfter) && selectsAfterSwitch === selectsAtSwitch && PANELS.every((a) => back[a].includes(PUMP_A)) && layoutAnimationsByKey === 0 && layoutAnimationsByPointer > 0,
    { uc1Visible, uc1Chips, pillsBefore, pillsAfter, selectsAtSwitch, selectsAfterSwitch, layoutAnimationsByKey, layoutAnimationsByPointer }
  )

  // ---- reduced motion skips the travel, and the state still changes --------------------------------
  await page.emulateMedia({ reducedMotion: "reduce" })
  await broadcast(PUMP_B)
  let reducedTravel = 0
  for (let i = 0; i < 10; i++) {
    reducedTravel = Math.max(reducedTravel, await seamAnimations())
    await page.waitForTimeout(30)
  }
  const reducedChips = await allAcked(PUMP_B)
  await page.locator('[data-uc="uc3"]').click()
  await page.waitForTimeout(40)
  const reducedLayoutMoves = await page.evaluate(() => document.getAnimations().filter((a) => a.effect?.target?.matches?.(".panel") && JSON.stringify(a.effect.getKeyframes()).includes("translate")).length)
  await page.keyboard.press("1")
  await page.emulateMedia({ reducedMotion: "no-preference" })
  check("reduced-motion", "with prefers-reduced-motion the seams never animate and no panel travels, while every chip still takes the new tag", reducedTravel === 0 && reducedLayoutMoves === 0 && PANELS.every((a) => reducedChips[a].includes(PUMP_B)), {
    seamAnimations: reducedTravel,
    layoutMoves: reducedLayoutMoves,
    chips: reducedChips,
  })

  // ---- the twin acks late, after it resolves --------------------------------------------------------
  check("twin-late", "the 3D model's chip shows its own late ack: the twin acks only after its 600 ms flight to the tag", twinLate, chipMs)

  // ---- screenshots at 1440 and 390 ------------------------------------------------------------------
  await broadcast(PUMP_A)
  await allAcked(PUMP_A)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.waitForTimeout(4000)
  await shot("10-uc0-1440.png")
  const names = await page.locator('[data-testid="use-case-switcher"] > .uc-list .uc-item .l').evaluateAll((els) => els.filter((e) => getComputedStyle(e).display !== "none").map((e) => e.textContent))
  await page.getByTestId("drawer-score").click()
  await page.waitForTimeout(500)
  await shot("11-drawer-scorecard-1440.png")
  await page.getByTestId("drawer-score").click()
  check("switcher-1440", "at 1440 px only the active use case shows its name", names.length === 1 && names[0] === "Core", { names })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.waitForTimeout(3000)
  await shot("12-uc0-390.png")
  await page.getByTestId("stage").evaluate((el) => el.scrollTo(0, 1200))
  await page.waitForTimeout(1500)
  await shot("13-uc0-390-scrolled.png")
  await page.setViewportSize({ width: 1920, height: 1080 })

  // ---- the shell's key never reaches the browser -------------------------------------------------------
  messageLog = await log()
  const leaks = shellKey ? [...shellBodies, ...urls, ...messageLog].filter((s) => s.includes(shellKey)).length : -1
  check("no-key", "the shell's backbone key appears in no response the browser received, no URL and no message", shellKey && shellKey.length >= 32 && leaks === 0, {
    responsesSearched: shellBodies.length,
    urlsSearched: urls.length,
    messages: messageLog.length,
    leaks,
  })
} catch (error) {
  await page?.screenshot({ path: join(evidence, "failure.png") }).catch(() => {})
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
