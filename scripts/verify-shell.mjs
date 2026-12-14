#!/usr/bin/env node
// Drives the workspace shell (apps/shell) with every built UC0 panel, in Chromium with
// software WebGL, at the demo size 1920x1080: the tag command bar, the sync row, the use-case
// switcher, the stage controls (+ Panel, each header's ⋯), the drawer and its message log.
// Proves how the movers behave together (Emil review pass 1): the drawer moves alone, a layout
// change never scales a panel, the sync row's dots go hollow on a broadcast and fill in the real ack order,
// a panel is added, removed, replaced and restored on the stage without reloading any other, a
// picked pill stays where it is, the kit primitives answer the keyboard, a focused panel forwards
// the shell's keys, and what was removed is gone. Takes the evidence screenshots at 1920, 1440
// and 390 wide.
//
//   node scripts/verify-shell.mjs           starts shell, register, docs, pid, twin, falkor, ecl, tracking and schedule, runs, stops them
//   node scripts/verify-shell.mjs --reuse   uses servers already running on the origins below
//
// Writes screenshots and result.json to docs/evidence/shell/. Exits 1 if any check fails.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { chromium } from "playwright"

import { assertFree, deployed, devServers, ORIGINS, root, waitUp, signInMode } from "./lib/dev-servers.mjs"

const { shell: SHELL } = ORIGINS
const PUMP_A = "SCS-P-2101A"
const PUMP_B = "SCS-P-2101B"
const INFERRED_ALIAS = "NKS-P-69838" // vendor tag of SCS-P-2101B, inferred 0.98 from its datasheet title block
const PROVIDED_ALIAS = "P-2101A" // P&ID tag of SCS-P-2101A, provided by the P&ID tag list
const AMBIGUOUS = "SCS-P-2101" // tag without suffix: pump A and pump B
const UNKNOWN = "SCS-P-9999"
const PANELS = ["falkor", "twin", "pid", "register", "docs"]
// The product names RFP 3.1 to 3.3 give the panels ("the live iPIMS Asset Register panel", "the iPIMS DMS panel", "the 3D viewer").
const TITLES = { register: "iPIMS Asset Register", docs: "iPIMS DMS", pid: "SmartPlant P&ID", twin: "3D viewer", falkor: "Falkor Surface" }
const VENDOR_DOC = "JIC-NKS-VM-2101" // a document of pump A in the DMS
// UC2 frames tracking and Primavera beside the register: their floors are what the layout must honour.
const UC2 = ["twin", "tracking", "schedule", "register"]
const evidence = join(root, "docs/evidence/shell")
mkdirSync(evidence, { recursive: true })

const checks = []
function check(id, name, pass, detail) {
  checks.push({ id, name, pass: Boolean(pass), detail })
  console.log(`${pass ? "PASS" : "FAIL"} (${id}) ${name}: ${JSON.stringify(detail).slice(0, 500)}`)
}

// The ECL is on the allowlist and on no preset: the panel the stage controls add, replace and remove.
const APPS = ["shell", ...PANELS, "ecl", "tracking", "schedule"]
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
let popupCount = 0
try {
  await Promise.all(APPS.map((a) => waitUp(ORIGINS[a])))
  browser = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] })
  const context = await browser.newContext({ viewport: { width: 1920, height: 1080 } })
  await signInMode(context, "required") // each panel signs in through its own window below
  context.on("request", (r) => urls.push(r.url()))
  context.on("response", async (r) => {
    if (!r.url().startsWith(SHELL)) return
    try {
      shellBodies.push(await r.text())
    } catch {}
  })
  page = await context.newPage()
  context.on("page", () => popupCount++)
  await page.goto(SHELL)
  await page.locator(".split").first().waitFor()
  const f = Object.fromEntries([...PANELS, "ecl", "tracking"].map((app) => [app, page.frameLocator(`[data-panel="${app}"] iframe`)]))
  const input = page.getByTestId("command-input")
  const chip = (app) => page.getByTestId(`sync-dot-${app}`)
  const shot = async (file) => {
    await page.mouse.move(1, 1) // off every tooltip trigger
    await page.screenshot({ path: join(evidence, file), timeout: 90_000 })
  }
  const log = () => page.getByTestId("message-log").locator("li").allTextContents()
  /**
   * Records every change of every header chip (state and text) with the time it happened, from a
   * MutationObserver, so no change is missed between samples on a loaded machine.
   */
  const watchChips = () =>
    page.evaluate(() => {
      window.__chips = []
      const t0 = performance.now()
      const note = (el) => window.__chips.push({ t: performance.now() - t0, id: el.dataset.testid.slice(9), state: el.dataset.state, text: el.textContent })
      window.__chipObserver?.disconnect()
      window.__chipObserver = new MutationObserver((records) => {
        for (const el of new Set(records.map((r) => (r.target.nodeType === 1 ? r.target : r.target.parentElement)?.closest('[data-testid^="sync-dot-"]')).filter(Boolean))) note(el)
      })
      window.__chipObserver.observe(document.querySelector('[data-testid="sync-row"]'), { subtree: true, attributes: true, attributeFilter: ["data-state"], characterData: true, childList: true })
    })
  const chipHistory = () => page.evaluate(() => (window.__chipObserver.disconnect(), window.__chips))

  async function signIn(app, persona) {
    const fr = f[app]
    await fr.getByRole("button", { name: "Sign in" }).and(fr.locator(":enabled")).waitFor({ timeout: 90_000 })
    const popup = page.waitForEvent("popup")
    await fr.getByRole("button", { name: "Sign in" }).click()
    const p = await popup
    await p.getByRole("button", { name: persona }).and(p.locator(":enabled")).click()
    await fr.getByTestId("auth-state").filter({ hasText: `Signed in as ${persona}` }).waitFor({ timeout: 90_000 })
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

  /**
   * Records, every 25 ms until stopped, what `probe` (a function source evaluated in the page)
   * returns, with the time since sampling began. A timer, not animation frames: a machine busy
   * rendering the 3D model can starve frames for seconds. The movers are judged on these samples.
   */
  async function sample(probe, run) {
    await page.evaluate((src) => {
      const probe = (0, eval)(`(${src})`)
      window.__frames = []
      const t0 = performance.now()
      window.__t0 = t0
      window.__sampling = setInterval(() => window.__frames.push({ t: Math.round(performance.now() - t0), ...probe() }), 25)
    }, probe.toString())
    await run()
    return page.evaluate(() => {
      clearInterval(window.__sampling)
      return window.__frames
    })
  }
  const panelProbe = () => ({
    phase: document.querySelector('[data-testid="drawer"]').dataset.phase,
    sheet: getComputedStyle(document.querySelector(".dsheet")).transform,
    panels: [...document.querySelectorAll(".panel:not([data-hidden])")].map((p) => {
      const r = p.getBoundingClientRect()
      const style = getComputedStyle(p)
      const m = new DOMMatrixReadOnly(style.transform === "none" ? undefined : style.transform)
      return {
        id: p.dataset.panel,
        rect: [r.x, r.y, r.width, r.height].map(Math.round).join(","),
        scale: [m.a, m.d],
        moved: m.e !== 0 || m.f !== 0,
        clip: style.clipPath,
        body: Number(getComputedStyle(p.querySelector(".frame")).opacity),
        anims: p.getAnimations().length,
      }
    }),
  })
  const layoutOf = (frame) => frame.panels.map((p) => `${p.id}@${p.rect}`).join(" ")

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
  const titles = Object.fromEntries(await Promise.all(PANELS.map(async (a) => [a, await page.locator(`[data-panel="${a}"] .ptitle`).innerText()])))
  check("titles", "each panel header names the product the RFP names for it: iPIMS Asset Register, iPIMS DMS, SmartPlant P&ID, 3D viewer, Falkor Surface", PANELS.every((a) => titles[a] === TITLES[a]), titles)

  // ---- Enter in the command bar syncs every panel ---------------------------------------------
  const before = (await log()).length
  await page.frames().find((fr) => fr.url().startsWith(ORIGINS.register)).evaluate(() => {
    window.__received = []
    addEventListener("message", (e) => window.__received.push(e.data))
  })
  await watchChips()
  await broadcast(PUMP_A)
  // The header row as the first chips fill. A shot takes long on a loaded machine, so the hollow
  // state is proven by the recorded chip changes, not by this picture.
  await page.locator('[data-testid^="sync-dot-"][data-state="acked"]').first().waitFor({ timeout: 45_000 })
  await page.screenshot({ path: join(evidence, "02b-sync-row-filling-closeup.png"), clip: { x: 0, y: 0, width: 1920, height: 48 }, animations: "disabled" })
  const midSync = await page.locator('[data-testid^="sync-dot-"]').evaluateAll((els) => els.map((e) => `${e.dataset.testid.slice(9)}:${e.dataset.state}`))
  const chips = await allAcked(PUMP_A)
  await shot("02-sync-chips-filled-1920.png")
  const chipEvents = await chipHistory()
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
  // Every chip went hollow (the new tag and "…") before it filled; the order they filled in is the
  // order the log received the acks; no band or any other element stands in for them.
  const ackOrder = lines.map((l) => /context\.ack from (\w+)/.exec(l)?.[1]).filter((a) => PANELS.includes(a))
  const filledAt = Object.fromEntries(PANELS.map((a) => [a, chipEvents.find((e) => e.id === a && e.state === "acked" && e.text.includes(PUMP_A))?.t ?? null]))
  const hollowFirst = Object.fromEntries(PANELS.map((a) => [a, chipEvents.some((e) => e.id === a && e.state === "waiting" && e.text.includes(PUMP_A) && e.text.includes("…") && e.t <= (filledAt[a] ?? -1))]))
  const fillOrder = [...PANELS].sort((a, b) => filledAt[a] - filledAt[b])
  const inLogOrder = ackOrder.every((a, i) => i === 0 || filledAt[ackOrder[i - 1]] <= filledAt[a])
  check(
    "chips-ack-order",
    "on Enter every dot of the sync row turns hollow for the new tag, then fills when its panel acks: they fill in the order the log received the acks, and no seam band or other element moves",
    PANELS.every((a) => hollowFirst[a] && filledAt[a] !== null) && ackOrder.length === PANELS.length && inLogOrder && midSync.some((c) => c.endsWith(":acked")) && seams === (await page.locator(".split").count()) && (await page.locator("[data-seam], .seam").count()) === 0,
    { ackOrder, fillOrder, filledAt: Object.fromEntries(Object.entries(filledAt).map(([a, t]) => [a, Math.round(t)])), hollowFirst, midSync }
  )
  // Hollow and filled read apart from the back of a room: an ink ring on white against a yellow fill; only colour and opacity change, in 120 ms.
  const looks = await page.evaluate(async () => {
    const dot = document.querySelector('[data-testid="sync-dot-register"]')
    const ring = dot.querySelector("i")
    const fill = () => getComputedStyle(ring, "::after")
    const acked = { fill: fill().backgroundColor, opacity: fill().opacity, color: getComputedStyle(dot).color }
    dot.dataset.state = "waiting" // as it is between a broadcast and its ack, read once its 120 ms change is over
    await new Promise((r) => setTimeout(r, 300))
    const waiting = { opacity: fill().opacity, ring: getComputedStyle(ring).boxShadow, color: getComputedStyle(dot).color }
    dot.dataset.state = "acked"
    const style = getComputedStyle(dot)
    return { acked, waiting, transition: { chip: `${style.transitionProperty} ${style.transitionDuration}`, fill: `${fill().transitionProperty} ${fill().transitionDuration}` } }
  })
  check(
    "chips-legible",
    "a waiting dot in the sync row is hollow (no fill, a 2 px ink ring, ink text); an acked dot is filled yellow; the change is colour and opacity only, 120 ms",
    looks.waiting.opacity === "0" && /rgb\(11, 11, 12\) 0px 0px 0px 2px inset/.test(looks.waiting.ring) && looks.waiting.color === "rgb(11, 11, 12)" && looks.acked.opacity === "1" && looks.acked.fill === "rgb(255, 230, 0)" && /^color 0\.12s$/.test(looks.transition.chip) && /^opacity 0\.12s$/.test(looks.transition.fill),
    looks
  )
  // The headers lost their chips: each keeps a small grey dot, and no header shows the tag.
  const headers = await page.locator(".phead").evaluateAll((els) => els.filter((h) => !h.closest("[data-hidden]")).map((h) => ({ dot: !!h.querySelector('[data-testid^="panel-sync-"]'), tag: h.innerText.includes("SCS-P-2101A") })))
  check("quiet-headers", "no panel header carries a yellow chip or the tag; each keeps a small sync dot", headers.length === PANELS.length && headers.every((h) => h.dot && !h.tag) && (await page.locator(".phead .pctx").count()) === 0, headers)

  // ---- the drawer is the only mover: it slides over the stage, which makes room once it lands ----
  await page.mouse.move(1, 1)
  const drawerFrames = await sample(panelProbe, async () => {
    await page.getByRole("button", { name: "Open the drawer" }).click()
    await page.locator('[data-testid="drawer"][data-phase="open"]').waitFor()
    await page.waitForTimeout(300)
    await page.getByRole("button", { name: "Close the drawer" }).click()
    await page.locator('[data-testid="drawer"][data-phase="closed"]').waitFor()
    await page.waitForTimeout(300)
  })
  const layoutSteps = drawerFrames.slice(1).filter((fr, i) => layoutOf(fr) !== layoutOf(drawerFrames[i])).map((fr) => fr.phase)
  const overStage = drawerFrames.filter((fr) => fr.phase === "opening" && fr.sheet !== "none" && layoutOf(fr) === layoutOf(drawerFrames[0])).length
  const panelMotion = drawerFrames.reduce((n, fr) => n + fr.panels.filter((p) => p.anims > 0 || p.moved || p.scale.some((v) => Math.abs(v - 1) > 1e-3)).length, 0)
  check(
    "drawer-alone",
    "opening and closing the drawer moves no panel: no panel animates in any frame; the sheet slides over the stage, which changes size once as the drawer lands and once as it starts to leave",
    panelMotion === 0 && overStage > 0 && layoutSteps.length === 2 && layoutSteps[0] === "open" && ["closing", "closed"].includes(layoutSteps[1]),
    { frames: drawerFrames.length, panelFramesInMotion: panelMotion, framesSlidingOverStage: overStage, layoutChangedAt: layoutSteps }
  )

  // ---- each chip shows its own ack time, the same the log measured -----------------------------
  await page.getByTestId("drawer-log").click()
  const settled = async () => {
    await page.waitForFunction(() => document.getAnimations().filter((a) => a.playState === "running" && a.effect?.target?.closest?.(".panel, .drawer")).length === 0)
    await page.locator('[data-testid="drawer"][data-phase="open"], [data-testid="drawer"][data-phase="closed"]').waitFor()
    // The stage has made room: the panels are laid out inside it again (a frame after the drawer lands).
    await page.waitForFunction(() => {
      const stage = document.querySelector('[data-testid="stage"]').getBoundingClientRect()
      return [...document.querySelectorAll(".panel:not([data-hidden])")].every((p) => p.getBoundingClientRect().bottom <= stage.bottom + 1)
    })
  }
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
  const legible = {
    axis: (await page.getByTestId("score-axis").innerText()).replace(/\s+/g, " "),
    origins: await page.locator('[data-testid^="score-row-"] td.mono').evaluateAll((tds) => tds.map((td) => ({ text: td.textContent, cut: td.scrollWidth > td.clientWidth + 1 }))),
  }
  check("scorecard-legible", "the latency chart says what its bars are and its top value in ms; every origin in the sign-in table is shown whole (shot 15)", /^last \d+ acks, newest right top \d+ ms$/.test(legible.axis) && legible.origins.length >= PANELS.length && legible.origins.every((o) => !o.cut), legible)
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
  check("origin", "a selection made in the register marks its chip 'from here' and every other chip acks", fromPanel.register.includes("from here") && ["falkor", "twin", "pid", "docs"].every((a) => / \d+ ms/.test(fromPanel[a])), fromPanel)
  await page.waitForTimeout(4000)
  await shot("07-uc0-synced-1920.png")

  // ---- each use case opens on its own context: its last one, else its story's start ------------------
  const shellSelects = async () => (await log()).filter((l) => l.includes("context.select from shell"))
  const selectsAtSwitch = (await shellSelects()).length
  const pillsBefore = await page.getByTestId("pill").allInnerTexts()
  // Keys reach the shell, not a panel: focus leaves the frame the way a presenter's click does.
  await page.locator(".brand").click()
  await page.keyboard.press("2") // keys switch instantly
  await page.getByTestId("stage").and(page.locator('[data-use-case="uc1"]')).waitFor()
  const layoutAnimationsByKey = await page.evaluate(() => document.getAnimations().filter((a) => a.effect?.target?.matches?.(".panel")).length)
  const uc1Visible = await page.locator(".panel:not([data-hidden])").evaluateAll((els) => els.map((e) => e.dataset.panel))
  const uc1Chips = Object.fromEntries(await Promise.all(uc1Visible.map(async (a) => [a, (await chip(a).innerText()).replace(/\s+/g, " ")])))
  const pillsUc1 = await page.getByTestId("pill").allInnerTexts()
  const selectsUc1 = (await shellSelects()).length
  // The pointer animates: surviving panels travel, the rest fade.
  // Read the moves as the layout commits and hold them at 140 ms for the shot: the switch also sends
  // UC3's context, and the renders its acks cause can keep the page busy past the 280 ms move.
  await page.evaluate(() => {
    window.__moves = new Promise((resolve) =>
      new MutationObserver((_, o) => {
        o.disconnect()
        const moves = document.getAnimations().filter((a) => a.effect?.target?.closest?.(".panel"))
        moves.forEach((a) => (a.pause(), (a.currentTime = 140)))
        resolve(moves.filter((a) => a.effect.target.matches(".panel")).length)
      }).observe(document.querySelector('[data-testid="stage"]'), { attributes: true, attributeFilter: ["data-use-case"] })
    )
  })
  await page.locator('[data-uc="uc3"]').click()
  const layoutAnimationsByPointer = await page.evaluate(() => window.__moves)
  await shot("08-layout-change-midframe-1920.png")
  await page.evaluate(() => document.getAnimations().forEach((a) => a.effect?.target?.closest?.(".panel") && a.play()))
  await page.getByTestId("stage").and(page.locator('[data-use-case="uc3"]')).waitFor()
  // UC3's story starts on pump B: the shell sends it as an ordinary context.select, and every panel on the stage acks it.
  // The ones this run signs in: deployed, UC3 also frames the findings panel, never signed in here, which holds the context.
  const uc3Stage = (await page.locator(".panel:not([data-hidden])").evaluateAll((els) => els.map((e) => e.dataset.panel))).filter((a) => PANELS.includes(a))
  const uc3 = await allAcked(PUMP_B, uc3Stage).catch(() => ({}))
  const uc3Pill = await page.getByTestId("pill").and(page.locator("[data-active]")).innerText()
  await page.waitForTimeout(500)
  await shot("09-uc3-1920.png")
  await page.keyboard.press("1")
  await page.getByTestId("stage").and(page.locator('[data-use-case="uc0"]')).waitFor()
  // UC0 gets its own last context back.
  const back = await allAcked(PUMP_A)
  const pillsAfter = await page.getByTestId("pill").and(page.locator("[data-active]")).innerText()
  const sent = (await shellSelects()).slice(selectsAtSwitch)
  check(
    "switch-own-context",
    `each use case opens on its own context, sent from the shell as a context.select: UC1 (no start of its own, ${PUMP_A} usable) keeps ${PUMP_A} and nothing is sent; UC3 opens on its story's ${PUMP_B}; back on UC0, its last ${PUMP_A}; keys switch without motion, the pointer with it`,
    uc1Visible.length >= 1 && Object.values(uc1Chips).every((c) => c.includes(PUMP_A)) && JSON.stringify(pillsBefore) === JSON.stringify(pillsUc1) && selectsUc1 === selectsAtSwitch &&
      uc3Pill.includes(PUMP_B) && uc3Stage.every((a) => uc3[a]?.includes(PUMP_B)) && pillsAfter.includes(PUMP_A) && PANELS.every((a) => back[a].includes(PUMP_A)) &&
      sent.length === 2 && sent[0].includes(PUMP_B) && sent[1].includes(PUMP_A) && layoutAnimationsByKey === 0 && layoutAnimationsByPointer > 0,
    { uc1Visible, uc1Chips, pillsBefore, pillsUc1, uc3Pill, uc3, pillsAfter, sent: sent.map((l) => l.slice(0, 100)), layoutAnimationsByKey, layoutAnimationsByPointer }
  )

  // ---- a layout change moves panels at their final size: no scale, no dim, a clip reveals them ------
  await page.mouse.move(1, 1)
  const layoutFrames = await sample(panelProbe, async () => {
    await page.locator('[data-uc="uc3"]').click()
    await page.getByTestId("stage").and(page.locator('[data-use-case="uc3"]')).waitFor()
    await page.waitForTimeout(700)
  })
  const allPanels = layoutFrames.flatMap((fr) => fr.panels)
  const scaled = allPanels.filter((p) => p.scale.some((v) => Math.abs(v - 1) > 1e-3)).length
  const dimmed = allPanels.filter((p) => p.body < 0.999).length
  const travelled = allPanels.filter((p) => p.moved).length
  const revealed = allPanels.filter((p) => p.clip.startsWith("inset(") && !/^inset\(0px( 0px)*\)$/.test(p.clip)).length
  await page.locator(".brand").click()
  await page.keyboard.press("1")
  await page.getByTestId("stage").and(page.locator('[data-use-case="uc0"]')).waitFor()
  check(
    "layout-no-scale",
    "UC0 to UC3 with the pointer: in no frame is a panel scaled or its body dimmed; surviving panels travel by translate and are revealed by a clip from their old rectangle",
    layoutFrames.length >= 5 && scaled === 0 && dimmed === 0 && travelled > 0 && revealed > 0,
    { frames: layoutFrames.length, panelFrames: allPanels.length, scaled, dimmed, translatedPanelFrames: travelled, clippedPanelFrames: revealed }
  )

  // ---- one yellow pill is the context; the ones it replaced wait apart under "Recent" -------------
  // Picking a recent pill swaps it with the current one, so flipping between two contexts is the same
  // click on the same spot: the Recent group is held against the bar's right end, so a slot keeps its
// right edge (shots 12, 14, 21: the old row of pills read as a three-part selection).
  const bar = () =>
    page.evaluate(() => {
      const input = document.querySelector('[data-testid="command-input"]').getBoundingClientRect()
      const group = document.querySelector('[data-testid="recent-pills"]')
      const pills = [...document.querySelectorAll('[data-testid="pill"]')].map((e) => ({ text: e.querySelector(".v")?.textContent, active: e.hasAttribute("data-active"), recent: !!e.closest('[data-testid="recent-pills"]'), x: Math.round(e.getBoundingClientRect().x * 10) / 10, right: Math.round(e.getBoundingClientRect().right * 10) / 10, fill: getComputedStyle(e).backgroundColor }))
      return { inputX: input.x, groupX: group?.getBoundingClientRect().x ?? null, clipped: !!group && (group.scrollWidth > group.clientWidth + 1 || [...group.querySelectorAll('[data-testid="pill"]')].some((p) => p.getBoundingClientRect().top > group.getBoundingClientRect().top + 4)), label: group?.querySelector(".recent-label")?.textContent ?? null, pills }
    })
  const barBefore = await bar()
  const slotB = barBefore.pills.find((p) => p.recent && p.text === PUMP_B)
  await page.locator('[data-testid="recent-pills"] [data-testid="pill"]').filter({ hasText: PUMP_B }).locator(".v").click()
  await page.getByTestId("pill").and(page.locator("[data-active]")).filter({ hasText: PUMP_B }).waitFor()
  const barAfter = await bar()
  await allAcked(PUMP_B)
  // The same spot flips back.
  await page.mouse.click(slotB.right - 45, (await page.getByTestId("command-bar").boundingBox()).y + 17)
  await page.getByTestId("pill").and(page.locator("[data-active]")).filter({ hasText: PUMP_A }).waitFor()
  const barBack = await bar()
  await allAcked(PUMP_A)
  const oneContext = (b) => b.pills.filter((p) => p.active).length === 1 && b.pills.filter((p) => p.active).every((p) => !p.recent && p.x < b.inputX && p.fill === "rgb(255, 230, 0)") && b.pills.filter((p) => p.recent).every((p) => p.x > b.inputX && p.fill === "rgba(0, 0, 0, 0)") && b.label === "Recent" && !b.clipped
  check(
    "pills-history",
    `the bar holds one yellow pill, the context, left of the field; past contexts sit after the field under "Recent", unfilled; clicking recent ${PUMP_B} makes it the context and puts ${PUMP_A} in its place, and a click on that same spot flips back`,
    !!slotB && [barBefore, barAfter, barBack].every(oneContext) && barAfter.pills.find((p) => p.active)?.text === PUMP_B && Math.abs((barAfter.pills.find((p) => p.recent && p.text === PUMP_A)?.right ?? -99) - slotB.right) < 0.5 && barBack.pills.find((p) => p.active)?.text === PUMP_A && Math.abs((barBack.pills.find((p) => p.recent && p.text === PUMP_B)?.right ?? -99) - slotB.right) < 0.5,
    { before: barBefore, afterPick: barAfter, afterSameSpot: barBack }
  )
  await shot("14-command-bar-recent-1920.png")

  // ---- Share context links what RFP 3.2 step 5 asks for: the CMS's outstanding items for a tag ------
  // A document opened since (the awaited vendor document) cannot name outstanding items in the CMS.
  await f.docs.locator(`[data-row-key="${VENDOR_DOC}"]`).click()
  await page.getByTestId("pill").and(page.locator("[data-active]")).filter({ hasText: VENDOR_DOC }).waitFor()
  const readShare = async () => {
    await page.getByTestId("context-link-button").click()
    await page.getByTestId("context-link").waitFor()
    const out = {
      url: await page.getByTestId("context-link-url").inputValue(),
      carries: (await page.getByTestId("context-link-target").innerText()).replace(/\s+/g, " "),
      note: (await page.getByTestId("context-link").innerText()).replace(/\s+/g, " "),
    }
    return out
  }
  const shareUc0 = await readShare()
  await page.keyboard.press("Escape")
  await page.locator(".brand").click()
  await page.keyboard.press("2")
  await page.getByTestId("stage").and(page.locator('[data-use-case="uc1"]')).waitFor()
  // UC1 is back on its own last context, the pump; its story opens the vendor document from there (RFP 3.2 step 4).
  await page.getByTestId("pill").and(page.locator("[data-active]")).filter({ hasText: PUMP_A }).waitFor({ timeout: 10_000 }).catch(() => {})
  await f.docs.locator(`[data-row-key="${VENDOR_DOC}"]`).click()
  await page.getByTestId("pill").and(page.locator("[data-active]")).filter({ hasText: VENDOR_DOC }).waitFor()
  const shareUc1 = await readShare()
  await shot("15-share-context-uc1-1920.png")
  await page.keyboard.press("Escape")
  await page.locator(".brand").click()
  await page.keyboard.press("1")
  await page.getByTestId("stage").and(page.locator('[data-use-case="uc0"]')).waitFor()
  const params = new URL(shareUc1.url).searchParams
  check(
    "share-uc1",
    `with ${VENDOR_DOC} opened after ${PUMP_A}, UC1's Share context links the use case and the tag whose outstanding CMS items the step is about (uc=uc1&tag=${PUMP_A}), names it above the link and says the document is left out; UC0 links the document itself`,
    params.get("uc") === "uc1" && params.get("tag") === PUMP_A && !params.has("document") && shareUc1.carries.includes(`tag ${PUMP_A}`) && shareUc1.note.includes(`${VENDOR_DOC} is left out`) && new URL(shareUc0.url).searchParams.get("document") === VENDOR_DOC,
    { uc1: shareUc1, uc0: shareUc0 }
  )

  // ---- every mover turns around from where it is: drawer mid-slide, use case mid-move ----------------
  await broadcast(PUMP_A)
  await allAcked(PUMP_A)
  const interrupted = await page.evaluate(async () => {
    const wait = (ms) => new Promise((r) => setTimeout(r, ms))
    const until = async (ok) => {
      for (let i = 0; i < 1000 && !ok(); i++) await wait(10)
    }
    const px = (t) => {
      if (!t || t === "none") return [0, 0]
      const m = new DOMMatrixReadOnly(t)
      return [m.e, m.f]
    }
    const insetOf = (c) => {
      const v = (/inset\(([^)]*)\)/.exec(c ?? "")?.[1] ?? "0").trim().split(/\s+/).map(parseFloat)
      const [t, r = t, b = t, l = r] = v
      return [t, r, b, l]
    }
    // Where a new motion starts: its element's laid-out box, moved and cut by its first keyframe.
    const startOf = (el) => {
      const k = el.getAnimations().at(-1)?.effect.getKeyframes()[0] ?? {}
      const [dx, dy] = px(k.transform)
      const [t, r, b, l] = insetOf(k.clipPath)
      return [el.offsetLeft + dx + l, el.offsetTop + dy + t, el.offsetWidth - l - r, el.offsetHeight - t - b].map(Math.round)
    }
    // Where it is on screen now, relative to the stage.
    const stage = document.querySelector('[data-testid="stage"]').getBoundingClientRect()
    const nowOf = (el) => {
      const r = el.getBoundingClientRect()
      const [t, rt, b, l] = insetOf(getComputedStyle(el).clipPath)
      return [r.x - stage.x + l, r.y - stage.y + t, r.width - l - rt, r.height - t - b].map(Math.round)
    }
    // Each motion is paused part way, so the moment of the change does not depend on how fast
    // this machine draws frames; then the change is made and the new motion read where it starts.
    const pauseAt = (els, ms) => els.flatMap((el) => el.getAnimations()).forEach((a) => ((a.currentTime = ms), a.pause()))
    document.documentElement.dataset.input = "pointer"
    const sheet = document.querySelector(".dsheet")
    const ty = () => px(getComputedStyle(sheet).transform)[1]
    const firstY = () => px(sheet.getAnimations().at(-1)?.effect.getKeyframes()[0].transform)[1]
    const toggle = () => document.querySelector(".dbar > .icon-btn").click()
    const phase = () => document.querySelector('[data-testid="drawer"]').dataset.phase
    toggle()
    await until(() => sheet.getAnimations().length > 0)
    pauseAt([sheet], 60)
    const drawer = { opening: ty() }
    toggle()
    await wait(0)
    drawer.closingFrom = firstY()
    pauseAt([sheet], 40)
    drawer.closing = ty()
    toggle()
    await wait(0)
    drawer.reopeningFrom = firstY()
    pauseAt([sheet], 40)
    drawer.reopening = ty()
    drawer.travel = document.querySelector(".dbody").offsetHeight
    sheet.getAnimations().forEach((a) => a.play())
    // Let it land and close again, so the stage does not change size under the layout move.
    await until(() => phase() === "open")
    toggle()
    await until(() => phase() === "closed")
    await wait(800)
    // The layout: UC0 to UC3, then UC2 before it lands. Each move is read as its layout commits: a
    // switch also sends the use case's context, and the renders its acks cause can outlast a move.
    const onSwitch = (read) =>
      new Promise((resolve) =>
        new MutationObserver((_, o) => (o.disconnect(), resolve(read()))).observe(document.querySelector('[data-testid="stage"]'), { attributes: true, attributeFilter: ["data-use-case"] })
      )
    const panels = [...document.querySelectorAll(".panel")]
    const toUc3 = onSwitch(() => {
      pauseAt(panels, 120)
      return Object.fromEntries(panels.filter((p) => p.getAnimations().length).map((p) => [p.dataset.panel, nowOf(p)]))
    })
    document.querySelector('[data-uc="uc3"]').click()
    const before = await toUc3
    const toUc2 = onSwitch(() => panels
      .filter((p) => before[p.dataset.panel] && p.getAnimations().length && p.getAnimations().at(-1).effect.getKeyframes()[0].transform)
      .map((p) => {
        const [x, y, w, h] = before[p.dataset.panel]
        const [sx, sy, sw, sh] = startOf(p)
        // It starts where it was. A panel that shrinks is laid out at its new, smaller size, so it
        // may start smaller than it was, never larger.
        return { id: p.dataset.panel, from: [x, y, w, h], startsAt: [sx, sy, sw, sh], by: Math.max(Math.abs(sx - x), Math.abs(sy - y), sw - w, sh - h) }
      }))
    document.querySelector('[data-uc="uc2"]').click()
    const jumps = await toUc2
    await wait(800)
    document.querySelector('[data-uc="uc0"]').click()
    await wait(1200)
    return { drawer, jumps }
  })
  await page.getByTestId("stage").and(page.locator('[data-use-case="uc0"]')).waitFor()
  await allAcked(PUMP_A)
  const d = interrupted.drawer
  check(
    "interrupt",
    "toggled mid-slide the drawer turns around from where it is and heads the other way; switched to UC2 mid-move no panel jumps",
    d.opening > 0 && d.opening < d.travel &&
      Math.abs(d.closingFrom - d.opening) < 1 && d.closing > d.closingFrom &&
      Math.abs(d.reopeningFrom - d.closing) < 1 && d.reopening < d.reopeningFrom &&
      interrupted.jumps.length > 0 && interrupted.jumps.every((j) => j.by < 40),
    { drawer: d, layoutJumpsPx: interrupted.jumps }
  )

  // ---- reduced motion: no panel travels, and the chips still go hollow and fill ---------------------
  await page.emulateMedia({ reducedMotion: "reduce" })
  await watchChips()
  await broadcast(PUMP_B)
  const reducedChips = await allAcked(PUMP_B)
  const reducedEvents = await chipHistory()
  await page.locator('[data-uc="uc3"]').click()
  await page.waitForTimeout(40)
  const reducedLayoutMoves = await page.evaluate(() => document.getAnimations().filter((a) => a.effect?.target?.matches?.(".panel") && /translate|inset/.test(JSON.stringify(a.effect.getKeyframes()))).length)
  await page.keyboard.press("1")
  await page.emulateMedia({ reducedMotion: "no-preference" })
  check(
    "reduced-motion",
    "with prefers-reduced-motion no panel travels or is clipped on a use-case change, and every chip still goes hollow and fills with the new tag (colour and opacity only)",
    reducedLayoutMoves === 0 && PANELS.every((a) => reducedChips[a].includes(PUMP_B) && reducedEvents.some((e) => e.id === a && e.state === "waiting" && e.text.includes(PUMP_B))),
    { layoutMoves: reducedLayoutMoves, chips: reducedChips }
  )

  // ---- Share, the drawer tabs, the tray segments and the panel menu are kit primitives the keyboard runs ----
  const active = () => page.evaluate(() => {
    const el = document.activeElement
    return el ? `${el.tagName.toLowerCase()}${el.dataset.testid ? `#${el.dataset.testid}` : ""}${el.dataset.slot ? `[${el.dataset.slot}]` : ""}` : null
  })
  const slot = (testid) => page.getByTestId(testid).getAttribute("data-slot")
  const kit = {}
  // Share: a kit popover; Enter opens it with focus inside, Escape closes it back to the trigger.
  await page.getByTestId("context-link-button").focus()
  await page.keyboard.press("Enter")
  await page.getByTestId("context-link").waitFor()
  kit.share = { trigger: await slot("context-link-button"), content: await slot("context-link"), focusOnOpen: await active(), url: await page.getByTestId("context-link-url").inputValue() }
  await page.keyboard.press("Escape")
  await page.getByTestId("context-link").waitFor({ state: "hidden" })
  kit.share.focusOnClose = await active()
  // Drawer tabs: a kit tablist; Enter opens the drawer on a tab, arrows switch tabs, Enter on the open tab closes it.
  // UC3, where some panels are off stage, so the panel menu's Replace has panels to offer.
  await page.locator(".brand").click()
  await page.keyboard.press("4")
  await page.getByTestId("stage").and(page.locator('[data-use-case="uc3"]')).waitFor()
  await page.getByTestId("drawer-log").focus()
  await page.keyboard.press("Enter")
  await page.locator('[data-testid="drawer"][data-phase="open"]').waitFor()
  const tabsOpen = await page.getByRole("tab", { selected: true }).getAttribute("data-testid")
  await page.keyboard.press("ArrowRight")
  await page.getByTestId("scorecard").waitFor()
  const tabsRight = await page.getByRole("tab", { selected: true }).getAttribute("data-testid")
  await page.keyboard.press("ArrowRight")
  await page.getByTestId("registry").waitFor()
  const registryButtons = await page.getByTestId("registry").locator("button").count()
  await page.getByTestId("drawer-registry").focus()
  await page.keyboard.press("Enter")
  await page.locator('[data-testid="drawer"][data-phase="closed"]').waitFor()
  // The panel menu: a kit menu; Enter opens it, arrows move, Escape closes it back to the trigger.
  await page.getByTestId("panel-menu-pid").focus()
  await page.keyboard.press("Enter")
  await page.getByRole("menu").waitFor()
  const menuItems = await page.getByRole("menuitem").allInnerTexts()
  await page.keyboard.press("ArrowDown")
  const highlighted = await page.locator('[data-slot="menu-item"][data-highlighted], [data-slot="menu-sub-trigger"][data-highlighted]').count()
  await page.keyboard.press("Escape")
  await page.getByRole("menu").waitFor({ state: "detached" })
  kit.panelMenu = { trigger: await slot("panel-menu-pid"), label: await page.getByTestId("panel-menu-pid").getAttribute("aria-label"), items: menuItems.map((t) => t.trim()), highlighted, focusOnClose: await active(), registryButtons }
  kit.tabs = {
    list: await page.getByRole("tablist", { name: "Drawer" }).getAttribute("data-slot"),
    tab: await slot("drawer-log"),
    panels: await page.getByRole("tabpanel", { includeHidden: true }).count(), // the log, kept mounted, and the open one
    openedOn: tabsOpen,
    arrowTo: tabsRight,
    closedByEnter: true,
  }
  // Tray: kit segmented controls; arrows check a source's link; on personas they move without switching.
  await page.getByTestId("command-input").focus()
  await page.keyboard.press("Control+Shift+Period")
  await page.getByTestId("tray").waitFor()
  const trayOrigins = Object.fromEntries(await Promise.all(PANELS.map(async (a) => [a, await page.getByTestId(`tray-origin-${a}`).innerText()])))
  check("tray-origins", "the presenter tray names each app's own origin under its session: five different sites (shot 01)", PANELS.every((a) => trayOrigins[a] === ORIGINS[a].replace(/^https?:\/\//, "")) && new Set(Object.values(trayOrigins)).size === PANELS.length, trayOrigins)
  const popupsBefore = popupCount
  await page.getByTestId("link-falkor-live").focus()
  await page.keyboard.press("ArrowRight")
  const linkDegraded = await page.getByTestId("link-falkor-degraded").getAttribute("aria-checked")
  await page.keyboard.press("ArrowLeft")
  const linkLive = await page.getByTestId("link-falkor-live").getAttribute("aria-checked")
  await page.getByTestId("persona-package-engineer").focus()
  await page.keyboard.press("ArrowRight")
  await page.waitForTimeout(500)
  kit.tray = {
    group: await page.getByTestId("tray").locator('[data-slot="segmented-control"]').first().getAttribute("role"),
    item: await slot("link-falkor-live"),
    linkDegraded,
    linkLive,
    personaArrowPopups: popupCount - popupsBefore,
    howParagraphs: await page.locator(".tray-how").count(),
  }
  await page.keyboard.press("Escape")
  await page.getByTestId("tray").waitFor({ state: "detached" })
  await page.locator(".brand").click()
  await page.keyboard.press("1")
  await page.getByTestId("stage").and(page.locator('[data-use-case="uc0"]')).waitFor()
  check(
    "kit-keyboard",
    "Share is a kit popover (Enter opens it with focus in the link, Escape returns focus to the button); the drawer tabs are a kit tablist (Enter opens, arrows switch, Enter on the open tab closes); each panel's ⋯ is a kit menu (Replace with, Remove from UC3) and the registry drawer has no buttons left; the tray segments are kit radio groups whose arrows check a link and never switch persona",
    kit.share.trigger === "popover-trigger" &&
      kit.share.content === "popover-content" &&
      kit.share.focusOnOpen === "input#context-link-url" &&
      kit.share.url.includes("uc=uc0") &&
      kit.share.focusOnClose?.startsWith("button#context-link-button") &&
      kit.tabs.list === "tabs-list" &&
      kit.tabs.tab === "tabs-tab" &&
      kit.tabs.panels === 2 &&
      kit.tabs.openedOn === "drawer-log" &&
      kit.tabs.arrowTo === "drawer-score" &&
      kit.panelMenu.trigger === "menu-trigger" &&
      kit.panelMenu.label === "Panel actions, SmartPlant P&ID" &&
      kit.panelMenu.items.length === 2 &&
      kit.panelMenu.items[0].startsWith("Replace with") &&
      kit.panelMenu.items[1] === "Remove from UC3" &&
      kit.panelMenu.highlighted === 1 &&
      kit.panelMenu.focusOnClose?.startsWith("button#panel-menu-pid") &&
      kit.panelMenu.registryButtons === 0 &&
      kit.tray.group === "radiogroup" &&
      kit.tray.item === "segmented-control-item" &&
      kit.tray.linkDegraded === "true" &&
      kit.tray.linkLive === "true" &&
      kit.tray.personaArrowPopups === 0,
    kit
  )

  // ---- keys 1 to 5 and "/" pressed inside a panel reach the shell, named, never as key events ------
  const shortcutRows = async () => (await log()).filter((l) => l.includes("shell.shortcut from register"))
  const rowsBefore = (await shortcutRows()).length
  const typed = f.register.getByTestId("filter-tag")
  await typed.fill("")
  await typed.focus()
  await page.keyboard.type("13")
  await page.waitForTimeout(600)
  const whileTyping = { useCase: await page.getByTestId("stage").getAttribute("data-use-case"), field: await typed.inputValue(), messages: (await shortcutRows()).length - rowsBefore }
  await typed.fill("")
  await f.register.getByRole("button").first().focus()
  const focusInFrame = await page.evaluate(() => document.activeElement?.tagName === "IFRAME")
  await page.keyboard.press("3")
  await page.getByTestId("stage").and(page.locator('[data-use-case="uc2"]')).waitFor({ timeout: 10_000 })
  const animatedByFrameKey = await page.evaluate(() => document.getAnimations().filter((a) => a.effect?.target?.matches?.(".panel")).length)
  await f.register.getByRole("button").first().focus()
  await page.keyboard.press("1")
  await page.getByTestId("stage").and(page.locator('[data-use-case="uc0"]')).waitFor({ timeout: 10_000 })
  await f.register.getByRole("button").first().focus()
  await page.keyboard.press("/")
  await page.waitForFunction(() => document.activeElement?.dataset.testid === "command-input", null, { timeout: 10_000 })
  await page.keyboard.press("Escape")
  const named = (await shortcutRows()).slice(-3)
  check(
    "frame-keys",
    "with focus inside the register frame, 3 switches to UC2 and 1 back to UC0 without motion, and / focuses the command bar: the panel sends shell.shortcut naming use-case-3, use-case-1 and command-bar, never the key; typed into the register's own filter field, 1 and 3 stay in the field",
    focusInFrame &&
      whileTyping.useCase === "uc0" &&
      whileTyping.field === "13" &&
      whileTyping.messages === 0 &&
      animatedByFrameKey === 0 &&
      named.length === 3 &&
      named[0].includes('{"shortcut":"use-case-3"}') &&
      named[1].includes('{"shortcut":"use-case-1"}') &&
      named[2].includes('{"shortcut":"command-bar"}') &&
      named.every((r) => !/"key"|"code"/.test(r)),
    { focusInFrame, whileTyping, animatedByFrameKey, named }
  )

  // ---- removed: the dark-mode hotkey, native titles, the tray's how-to text, tw-animate and the unused button ----
  await page.locator(".brand").click()
  await page.keyboard.press("d")
  await page.waitForTimeout(200)
  const removed = {
    darkClass: await page.evaluate(() => document.documentElement.classList.contains("dark")),
    nativeTitles: await page.evaluate(() => [...document.querySelectorAll("[title]")].filter((e) => e.tagName !== "IFRAME").map((e) => e.outerHTML.slice(0, 80))),
    twAnimateRules: await page.evaluate(() => {
      let n = 0
      for (const sheet of document.styleSheets) {
        try {
          for (const rule of sheet.cssRules) if (/@keyframes (enter|exit)\b|\.animate-in\b|--tw-enter/.test(rule.cssText)) n++
        } catch {}
      }
      return n
    }),
    trayHow: kit.tray.howParagraphs,
    buttonFile: existsSync(join(root, "apps/shell/components/ui/button.tsx")),
  }
  check(
    "removed",
    "pressing d no longer puts a dark class on the light-only shell; no native title tooltips remain; the tray has no how-to paragraphs; no tw-animate-css rule is loaded; components/ui/button.tsx is gone",
    !removed.darkClass && removed.nativeTitles.length === 0 && removed.twAnimateRules === 0 && removed.trayHow === 0 && !removed.buttonFile,
    removed
  )

  // ---- a panel that rejoins is sent the held context whole: the attribute too (RFP 3.4) ------------
  const ATTR = "discharge_pressure_barg"
  await broadcast(PUMP_A)
  await allAcked(PUMP_A)
  await f.register.getByTestId("tab-details").click()
  await f.register.getByTestId(`attr-${ATTR}`).locator("dt").click()
  await f.docs.getByTestId(`highlight-${ATTR}`).waitFor({ timeout: 30_000 })
  const picked = (await log()).filter((l) => l.includes("context.select from register")).at(-1) ?? ""
  await page.evaluate(() => document.querySelectorAll('[data-testid="message-log"] li').forEach((li) => (li.dataset.old = "1")))
  const fresh = () => page.evaluate(() => [...document.querySelectorAll('[data-testid="message-log"] li')].filter((li) => !li.dataset.old).map((li) => li.textContent))
  await page.locator(".brand").click()
  await page.keyboard.press("Control+Shift+Period")
  await page.getByTestId("tray").waitFor()
  await page.getByTestId("link-docs-offline").click()
  await page.getByTestId("offline-docs").waitFor()
  await page.getByTestId("link-docs-live").click()
  await page.keyboard.press("Escape")
  await page.getByTestId("tray").waitFor({ state: "detached" })
  await page.waitForFunction(() => [...document.querySelectorAll('[data-testid="message-log"] li')].some((li) => !li.dataset.old && li.textContent.includes("context.select from shell to docs")), null, { timeout: 90_000 })
  const resent = (await fresh()).find((l) => l.includes("context.select from shell to docs")) ?? ""
  const markedAgain = await f.docs.getByTestId(`highlight-${ATTR}`).waitFor({ timeout: 60_000 }).then(() => true, () => false)
  check(
    "rejoin-attribute",
    `the register picks ${PUMP_A}'s discharge pressure (context with attribute ${ATTR}); the DMS goes offline and comes back, and the shell re-sends it the held context whole, attribute included, so the DMS marks the value again`,
    picked.includes(`"attribute":"${ATTR}"`) && resent.includes(`"attribute":"${ATTR}"`) && resent.includes(`"id":"${PUMP_A}"`) && markedAgain,
    { picked, resent, markedAgain }
  )

  // ---- the stage controls (RFP 2, 4: a panel added, removed or replaced without changes to other panels) ----
  // Each change is made on the stage, with the pointer. The proof line in the drawer bar is checked
  // against the broker's own log, and "0 of N other panels reloaded" against the frames themselves.
  await broadcast(PUMP_A)
  await allAcked(PUMP_A)
  await page.mouse.move(1, 1)
  const proofText = async () => (await page.getByTestId("change-proof").innerText()).replace(/\s+/g, " ")
  const stageBoxes = () =>
    page.locator(".panel:not([data-hidden]):not([data-leaving])").evaluateAll((els) => Object.fromEntries(els.map((e) => [e.dataset.panel, [e.offsetLeft, e.offsetTop, e.offsetWidth, e.offsetHeight].join(",")])))
  const iframes = (app) => page.locator(`iframe[src^="${ORIGINS[app]}"]`).count()
  const hellosFrom = async (app) => (await log()).filter((l) => l.includes(`panel.hello from ${app}`)).length
  /** Marks each frame, so one that loads again comes back without its mark. */
  const markFrames = (apps) => Promise.all(apps.map((a) => f[a].locator("body").evaluate((_, m) => (window.__stageMark = m), `mark-${a}`)))
  const marksOf = async (apps) => Object.fromEntries(await Promise.all(apps.map(async (a) => [a, await f[a].locator("body").evaluate(() => window.__stageMark ?? null)])))
  const ms = (clock) => {
    const [h, m, sec] = clock.split(":")
    return ((Number(h) * 60 + Number(m)) * 60 + Number(sec)) * 1000
  }
  /**
   * The proof line's numbers, worked out again: the change's time from the registry's change log
   * (clicking the line opens it), the joining panel's hello and first handled ack from the message log.
   */
  async function fromLog(app) {
    await page.getByTestId("change-proof").click()
    await page.getByTestId("registry").waitFor()
    const opened = await page.getByRole("tab", { selected: true }).getAttribute("data-testid")
    const at = ms((await page.getByTestId("registry-changes").locator("li").first().locator(".mono").innerText()).trim())
    const rows = await log()
    const t = (row) => ms(row.slice(0, 12))
    const hello = rows.find((r) => r.includes(`panel.hello from ${app}`) && t(r) >= at)
    const ack = rows.find((r) => r.includes(`context.ack from ${app}`) && r.includes('"handled":true') && t(r) >= at)
    await page.getByTestId("drawer-registry").click()
    await page.locator('[data-testid="drawer"][data-phase="closed"]').waitFor()
    return { opened, manifest: hello ? `${((t(hello) - at) / 1000).toFixed(2)} s` : null, sync: ack ? `${((t(ack) - at) / 1000).toFixed(2)} s` : null }
  }
  const numbersOf = (proof) => ({ manifest: / manifest ([\d.]+ s)/.exec(proof)?.[1] ?? null, sync: / first sync ([\d.]+ s)/.exec(proof)?.[1] ?? null })
  /** Waits for the joining panel's first sync to land: two decimals, not the ticking tenths. */
  const landed = () => page.locator('[data-testid="proof-sync"][data-landed]').waitFor({ timeout: 120_000 })
  const toastText = async () => (await page.getByTestId("toast").innerText()).replace(/\s+/g, " ").trim()

  // 1. Replace the P&ID with the ECL from the P&ID's ⋯: the ECL loads into the P&ID's rect, its body
  // shows on its own hello, the P&ID's frame leaves the DOM, and no other panel moves.
  const others4 = ["falkor", "twin", "register", "docs"]
  await markFrames(PANELS)
  const before1 = await stageBoxes()
  await page.getByTestId("panel-menu-pid").click()
  await page.getByTestId("replace-pid").click()
  await page.getByTestId("replace-pid-with-ecl").waitFor()
  await page.screenshot({ path: join(evidence, "18-panel-menu-replace-1920.png") })
  const replaceFrames = await sample(
    () => ({ boxes: [...document.querySelectorAll(".panel:not([data-hidden]):not([data-leaving])")].map((e) => `${e.dataset.panel}@${[e.offsetLeft, e.offsetTop, e.offsetWidth, e.offsetHeight]}`), eclBody: document.querySelector('[data-panel="ecl"]')?.hasAttribute("data-awaiting") ?? null }),
    async () => {
      await page.getByTestId("replace-pid-with-ecl").click()
      // The pointer rests on the toast, which holds it, however long the ECL takes to load (forced: mid-entry its list takes the pointer).
      await page.getByTestId("toast").hover({ force: true })
      await page.locator('[data-panel="pid"]').waitFor({ state: "detached" })
      await page.locator('[data-panel="ecl"]:not([data-awaiting])').waitFor({ timeout: 60_000 })
      await page.locator('[data-testid="trust-ecl"]:not([data-trust="waiting"])').waitFor({ timeout: 60_000 }) // its hello
      await page.waitForTimeout(300)
    }
  )
  const replaced = {
    toast: await toastText(),
    eclBox: (await stageBoxes()).ecl,
    pidBox: before1.pid,
    pidFrames: await iframes("pid"),
    bodyWaitedForHello: replaceFrames.some((fr) => fr.eclBody === true),
    othersMoved: others4.filter((a) => replaceFrames.some((fr) => !fr.boxes.includes(`${a}@${before1[a]}`))),
    eclHellos: await hellosFrom("ecl"),
  }
  // 2. Undo: the P&ID loads again into the same rect, is sent the held context and acks it; the ECL's frame goes.
  await page.getByTestId("toast-undo").click()
  await page.locator('[data-panel="ecl"]').waitFor({ state: "detached" })
  await chip("pid").and(page.locator('[data-state="acked"]')).filter({ hasText: PUMP_A }).waitFor({ timeout: 60_000 })
  await landed()
  const undoReplace = { proof: await proofText(), pidBox: (await stageBoxes()).pid, eclFrames: await iframes("ecl"), marks: await marksOf(others4) }
  undoReplace.log = await fromLog("pid")
  check(
    "stage-replace",
    "Replace with ▸ ECL on the P&ID's ⋯ puts the ECL in the P&ID's rect, its body shown on its own hello; the P&ID's frame leaves the DOM; no other panel moves; the toast offers Undo, which brings the P&ID back to the same rect, freshly loaded and acking the held context, and takes the ECL's frame away; the proof line's numbers are the broker log's and no other panel reloaded",
    replaced.toast === "Replaced SmartPlant P&ID with ECL Undo" &&
      replaced.eclBox === replaced.pidBox &&
      replaced.pidFrames === 0 &&
      replaced.bodyWaitedForHello &&
      replaced.othersMoved.length === 0 &&
      replaced.eclHellos >= 1 &&
      undoReplace.pidBox === replaced.pidBox &&
      undoReplace.eclFrames === 0 &&
      undoReplace.proof.startsWith("Replaced ECL with SmartPlant P&ID · manifest ") &&
      undoReplace.proof.endsWith("· 0 of 4 other panels reloaded") &&
      numbersOf(undoReplace.proof).manifest === undoReplace.log.manifest &&
      numbersOf(undoReplace.proof).sync === undoReplace.log.sync &&
      undoReplace.log.opened === "drawer-registry" &&
      others4.every((a) => undoReplace.marks[a] === `mark-${a}`),
    { replaced, undoReplace, samples: replaceFrames.length }
  )

  // 3. + Panel, then ECL: it opens from the seam it shares with the panel that makes room (the
  // largest, which alone changes size); the other panels keep their frames. Held mid-motion for the shot.
  await markFrames(PANELS)
  const hellosBefore = Object.fromEntries(await Promise.all(PANELS.map(async (a) => [a, await hellosFrom(a)])))
  const before3 = await stageBoxes()
  await page.getByTestId("add-panel").click()
  await page.getByTestId("add-ecl").waitFor()
  const addMenu = (await page.getByRole("menu").innerText()).replace(/\s+/g, " ")
  await page.screenshot({ path: join(evidence, "19-add-panel-menu-1920.png") })
  await page.getByTestId("add-ecl").click()
  const entering = await page.evaluate(async () => {
    const el = () => document.querySelector('[data-panel="ecl"]')
    for (let i = 0; i < 200 && !el()?.getAnimations().length; i++) await new Promise((r) => setTimeout(r, 5))
    const anims = document.getAnimations().filter((a) => a.effect?.target?.closest?.(".panel"))
    // 20 ms in: on its ease-out the clip has opened about two fifths of the way from the seam.
    // Paused first, so a motion still pending start holds where it is set.
    anims.forEach((a) => (a.pause(), (a.currentTime = 20)))
    const kf = el()?.getAnimations()[0]?.effect
    return { keyframes: kf?.getKeyframes().map((k) => ({ opacity: k.opacity, clipPath: k.clipPath })), duration: kf?.getTiming().duration, movers: anims.map((a) => a.effect.target.dataset.panel) }
  })
  await page.mouse.move(1, 1) // off every tooltip trigger
  await page.screenshot({ path: join(evidence, "20-add-ecl-midframe-1920.png") })
  // To the end: a resumed motion can wait on a frame that a headless page never draws, its clip left over the ECL's Sign in.
  await page.evaluate(() => document.getAnimations().forEach((a) => a.playState === "paused" && a.finish()))
  // Its hello comes once its page runs, so its Sign in button answers a click.
  await page.locator('[data-testid="trust-ecl"]:not([data-trust="waiting"])').waitFor({ timeout: 60_000 })
  await signIn("ecl", "Package engineer")
  await chip("ecl").and(page.locator('[data-state="acked"]')).filter({ hasText: PUMP_A }).waitFor({ timeout: 60_000 })
  await landed()
  await page.waitForTimeout(500)
  const after3 = await stageBoxes()
  const added = {
    menu: addMenu,
    entering,
    proof: await proofText(),
    log: null,
    resized: Object.keys(before3).filter((a) => before3[a] !== after3[a]),
    marks: await marksOf(PANELS),
    hellosAfter: Object.fromEntries(await Promise.all(PANELS.map(async (a) => [a, await hellosFrom(a)]))),
  }
  await shot("21-ecl-added-1920.png")
  added.log = await fromLog("ecl")
  check(
    "stage-add",
    "+ Panel lists the allowlisted panels not on stage with their origin; adding the ECL opens it from its shared seam (opacity and clip, 200 ms) while the panel that makes room alone changes size; the bar reads 'Added ECL · manifest … · first sync … · 0 of 5 other panels reloaded' with the broker log's numbers, and indeed no other frame reloaded (each keeps its mark, none said hello again)",
    added.menu.includes("ECL") && added.menu.includes(ORIGINS.ecl.replace(/^https?:\/\//, "")) &&
      added.entering.duration === 200 &&
      Number(added.entering.keyframes?.[0]?.opacity) === 0 &&
      /^inset\(/.test(added.entering.keyframes?.[0]?.clipPath ?? "") &&
      added.resized.length === 1 &&
      added.proof.startsWith("Added ECL · manifest ") &&
      added.proof.endsWith("· 0 of 5 other panels reloaded") &&
      numbersOf(added.proof).manifest === added.log.manifest &&
      numbersOf(added.proof).sync === added.log.sync &&
      PANELS.every((a) => added.marks[a] === `mark-${a}` && added.hellosAfter[a] === hellosBefore[a]),
    added
  )

  // 4. Remove the ECL from its ⋯: it fades where it is (150 ms) while its neighbour closes the gap at
  // the same time; its frame leaves the DOM. Held mid-fade for the shot.
  const before4 = await stageBoxes()
  await page.getByTestId("panel-menu-ecl").click()
  await page.getByTestId("remove-ecl").click()
  const leavingFrame = await page.evaluate(async () => {
    for (let i = 0; i < 200 && !document.querySelector('[data-panel="ecl"][data-leaving]')?.getAnimations().length; i++) await new Promise((r) => setTimeout(r, 5))
    const anims = document.getAnimations().filter((a) => a.effect?.target?.closest?.(".panel"))
    anims.forEach((a) => (a.pause(), (a.currentTime = 30)))
    const ghost = document.querySelector('[data-panel="ecl"]')
    return {
      ghostOpacity: Number(getComputedStyle(ghost).opacity),
      ghostDuration: ghost.getAnimations()[0]?.effect.getTiming().duration,
      neighboursMoving: anims.filter((a) => a.effect.target !== ghost && /translate|inset/.test(JSON.stringify(a.effect.getKeyframes()))).map((a) => a.effect.target.dataset.panel),
    }
  })
  // The pointer rests on the toast, which holds it (and its Undo) however long the shot takes.
  await page.getByTestId("toast").hover({ force: true })
  const removedMid = { ...leavingFrame, toast: await toastText() }
  await page.screenshot({ path: join(evidence, "22-remove-ecl-midframe-1920.png") })
  // 5. Undo mid-fade: the ECL turns back from where it is and loads again, in the very rect it had.
  await page.getByTestId("toast-undo").click()
  await page.evaluate(() => document.getAnimations().forEach((a) => a.playState === "paused" && a.play()))
  await chip("ecl").and(page.locator('[data-state="acked"]')).filter({ hasText: PUMP_A }).waitFor({ timeout: 60_000 })
  await landed()
  await page.waitForTimeout(500)
  const restored = { proof: await proofText(), boxes: await stageBoxes(), log: await fromLog("ecl") }
  // And removed for good: the toast left to time out.
  await page.getByTestId("panel-menu-ecl").click()
  await page.getByTestId("remove-ecl").click()
  await page.locator('[data-panel="ecl"]').waitFor({ state: "detached" })
  const gone = { eclFrames: await iframes("ecl"), proof: await proofText(), boxes: await stageBoxes() }
  check(
    "stage-remove-undo",
    "Remove from UC0 on the ECL's ⋯ fades it in 150 ms while its neighbour is already moving into the gap; 'Removed ECL from UC0 · Undo'; Undo mid-fade brings it back to the exact rect it had (same slot and ratio), loaded again and acking, with the broker log's numbers; removed again, its iframe is gone from the DOM and the other five are back where they were",
    removedMid.ghostDuration === 150 &&
      removedMid.ghostOpacity > 0.05 && removedMid.ghostOpacity < 0.95 &&
      removedMid.neighboursMoving.length > 0 &&
      removedMid.toast === "Removed ECL from UC0 Undo" &&
      restored.boxes.ecl === before4.ecl &&
      PANELS.every((a) => restored.boxes[a] === before4[a]) &&
      restored.proof.startsWith("Restored ECL to UC0 · manifest ") &&
      restored.proof.endsWith("· 0 of 5 other panels reloaded") &&
      numbersOf(restored.proof).manifest === restored.log.manifest &&
      numbersOf(restored.proof).sync === restored.log.sync &&
      gone.eclFrames === 0 &&
      gone.proof === "Removed ECL from UC0 · 0 of 5 other panels reloaded" &&
      PANELS.every((a) => gone.boxes[a] === before3[a]),
    { removedMid, restored, gone }
  )

  // 6. Reduced motion: nothing travels or is clipped; the panel leaving and the one arriving only fade, 150 ms.
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.getByTestId("add-panel").click()
  await page.getByTestId("add-ecl").click()
  const reducedAdd = await page.evaluate(async () => {
    for (let i = 0; i < 200 && !document.querySelector('[data-panel="ecl"]')?.getAnimations().length; i++) await new Promise((r) => setTimeout(r, 5))
    return document.getAnimations().filter((a) => a.effect?.target?.closest?.(".panel")).map((a) => ({ id: a.effect.target.dataset.panel, duration: a.effect.getTiming().duration, keys: Object.keys(a.effect.getKeyframes()[0]).filter((k) => !["offset", "easing", "composite", "computedOffset"].includes(k)) }))
  })
  await page.locator('[data-panel="ecl"] iframe').waitFor()
  await page.waitForTimeout(800)
  await page.getByTestId("panel-menu-ecl").click()
  await page.getByTestId("remove-ecl").click()
  const reducedRemove = await page.evaluate(async () => {
    for (let i = 0; i < 200 && !document.querySelector('[data-panel="ecl"][data-leaving]')?.getAnimations().length; i++) await new Promise((r) => setTimeout(r, 5))
    return document.getAnimations().filter((a) => a.effect?.target?.closest?.(".panel")).map((a) => ({ id: a.effect.target.dataset.panel, duration: a.effect.getTiming().duration, moves: /translate|inset/.test(JSON.stringify(a.effect.getKeyframes())) }))
  })
  await page.locator('[data-panel="ecl"]').waitFor({ state: "detached" })
  await page.emulateMedia({ reducedMotion: "no-preference" })
  check(
    "stage-reduced-motion",
    "with prefers-reduced-motion the arriving ECL only fades in (opacity, 150 ms) and the leaving one only fades out (150 ms); no panel is translated or clipped, the rest snap to their rects",
    reducedAdd.length === 1 && reducedAdd[0].id === "ecl" && reducedAdd[0].duration === 150 && reducedAdd[0].keys.join() === "opacity" && reducedRemove.length > 0 && reducedRemove.every((a) => a.id === "ecl" && a.duration === 150 && !a.moves),
    { reducedAdd, reducedRemove }
  )

  // 7. It survives a reload, for this use case only; Reset UC0 to preset brings the preset back, and that survives a reload too.
  await page.getByTestId("add-panel").click()
  await page.getByTestId("add-ecl").click()
  await page.locator('[data-panel="ecl"] iframe').waitFor()
  await page.waitForTimeout(800)
  const changedBoxes = await stageBoxes()
  const reopen = async () => {
    const again = await context.newPage()
    await again.goto(SHELL)
    await again.locator(".split").first().waitFor()
    await again.waitForTimeout(1500)
    const out = {
      stored: await again.evaluate(() => Object.keys(JSON.parse(localStorage.getItem("capitcalc.layouts.v1") ?? "{}"))),
      boxes: await again.locator(".panel:not([data-hidden])").evaluateAll((els) => Object.fromEntries(els.map((e) => [e.dataset.panel, [e.offsetLeft, e.offsetTop, e.offsetWidth, e.offsetHeight].join(",")]))),
      eclFrames: await again.locator(`iframe[src^="${ORIGINS.ecl}"]`).count(),
    }
    await again.close()
    return out
  }
  const reloaded = await reopen()
  await page.getByTestId("add-panel").click()
  const resetRow = await page.getByTestId("reset-layout").innerText()
  await page.getByTestId("reset-layout").click()
  await page.locator('[data-panel="ecl"]').waitFor({ state: "detached" })
  await page.waitForTimeout(800)
  const reset = { row: resetRow, boxes: await stageBoxes(), resetOffered: await page.getByTestId("add-panel").click().then(async () => (await page.getByTestId("reset-layout").count()) > 0) }
  await page.keyboard.press("Escape")
  const reloadedReset = await reopen()
  const presetBoxes = Object.fromEntries(PANELS.map((a) => [a, [boxes[a].x, boxes[a].y - 48, boxes[a].width, boxes[a].height].map(Math.round).join(",")]))
  check(
    "stage-persist",
    "the change applies to UC0 only and survives a reload (the reloaded workspace frames the ECL in the same rect); 'Reset UC0 to preset' restores the RFP preset, offered only while UC0 differs from it, and the preset survives a reload",
    JSON.stringify(reloaded.stored) === '["uc0"]' &&
      reloaded.boxes.ecl === changedBoxes.ecl &&
      reloaded.eclFrames === 1 &&
      resetRow.trim() === "Reset UC0 to preset" &&
      PANELS.every((a) => reset.boxes[a] === presetBoxes[a]) &&
      !reset.boxes.ecl &&
      !reset.resetOffered &&
      reloadedReset.stored.length === 0 &&
      reloadedReset.eclFrames === 0 &&
      PANELS.every((a) => reloadedReset.boxes[a] === presetBoxes[a]),
    { changedBoxes, reloaded, reset, reloadedReset, presetBoxes }
  )

  // ---- UC2 gives every panel its floor at 1920: no app wraps or is cut; at 1440 they scale, intact ----
  await page.locator(".brand").click()
  await page.keyboard.press("3")
  await page.getByTestId("stage").and(page.locator('[data-use-case="uc2"]')).waitFor()
  await signIn("tracking", "Package engineer")
  const uc2Fit = async () => {
    await page.waitForTimeout(2500)
    const panels = Object.fromEntries(
      await Promise.all(
        UC2.map(async (a) => [
          a,
          await page.locator(`[data-panel="${a}"]`).evaluate((el) => ({
            w: Math.round(el.getBoundingClientRect().width),
            scale: el.querySelector("iframe")?.dataset.scale ?? null,
            // the shell header: the persona is never cut, and nothing runs past the panel's edge
            personaCut: [...el.querySelectorAll(".who .name")].some((n) => n.scrollWidth > n.clientWidth + 1),
            headerOverflow: el.querySelector(".phead").scrollWidth > el.querySelector(".phead").clientWidth + 1,
          })),
        ])
      )
    )
    const register = await f.register.locator("h1").first().evaluate((h) => {
      const row = h.parentElement.getBoundingClientRect()
      return { titleH: Math.round(h.getBoundingClientRect().height), rowH: Math.round(row.height), lines: [...h.parentElement.querySelectorAll("button")].map((b) => Math.round(b.getBoundingClientRect().height)) }
    })
    return { panels, register }
  }
  const at1920 = await uc2Fit()
  await shot("16-uc2-1920.png")
  await page.setViewportSize({ width: 1440, height: 900 })
  const at1440 = await uc2Fit()
  await shot("17-uc2-1440.png")
  await page.setViewportSize({ width: 1920, height: 1080 })
  await page.locator(".brand").click()
  await page.keyboard.press("1")
  await page.getByTestId("stage").and(page.locator('[data-use-case="uc0"]')).waitFor()
  const oneLine = (r) => r.titleH <= 34 && r.lines.every((h) => h <= 34)
  check(
    "uc2-widths",
    "UC2 at 1920: twin, tracking, Primavera and the register each get at least their floor (no frame scaled), the register's title row is one line, and no header cuts its persona or overflows; at 1440 the frames scale and the register's title row is still one line",
    UC2.every((a) => at1920.panels[a].scale === null && !at1920.panels[a].personaCut && !at1920.panels[a].headerOverflow) && oneLine(at1920.register) && UC2.some((a) => at1440.panels[a].scale !== null) && UC2.every((a) => !at1440.panels[a].personaCut && !at1440.panels[a].headerOverflow) && oneLine(at1440.register),
    { at1920, at1440 }
  )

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

  // ---- a sub-system pill says sub-system: the contract's one system kind, told apart by its id --------
  const systemPills = {}
  for (const id of ["21-01", "21 Liquid Pumping"]) {
    const opened = await context.newPage()
    await opened.goto(`${SHELL}/?uc=uc1&system=${encodeURIComponent(id)}`)
    const pill = opened.locator('[data-testid="pill"][data-active]')
    await pill.filter({ hasText: id }).waitFor({ timeout: 60_000 })
    systemPills[id] = (await pill.innerText()).replace(/\s+/g, " ")
    await opened.close()
  }
  check("system-pill", "a context of kind system reads 'sub-system 21-01' for a sub-system and 'system 21 Liquid Pumping' for the whole system (shot 18)", systemPills["21-01"] === "sub-system 21-01" && systemPills["21 Liquid Pumping"] === "system 21 Liquid Pumping", systemPills)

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
