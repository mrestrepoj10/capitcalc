#!/usr/bin/env node
// Drives the workspace shell (apps/shell) with every built UC0 panel, in Chromium with
// software WebGL, at the demo size 1920x1080: the tag command bar, the sync chips, the seam
// travel, the use-case switcher, the drawer and its message log. Proves how the three movers
// behave together (Emil review pass 1): the drawer moves alone, a layout change never scales a
// panel, each seam's band holds until its neighbours ack, a picked pill stays where it is, the
// kit primitives answer the keyboard, a focused panel forwards the shell's keys, and what was
// removed is gone. Takes the evidence screenshots at 1920, 1440 and 390 wide.
//
//   node scripts/verify-shell.mjs           starts shell, register, docs, pid, twin and falkor, runs, stops them
//   node scripts/verify-shell.mjs --reuse   uses servers already running on the origins below
//
// Writes screenshots and result.json to docs/evidence/shell/. Exits 1 if any check fails.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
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
let popupCount = 0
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
  context.on("page", () => popupCount++)
  await page.goto(SHELL)
  await page.locator(".split").first().waitFor()
  const f = Object.fromEntries(PANELS.map((app) => [app, page.frameLocator(`iframe[title="${TITLES[app]}"]`)]))
  const input = page.getByTestId("command-input")
  const chip = (app) => page.getByTestId(`sync-chip-${app}`)
  const shot = async (file) => {
    await page.mouse.move(1, 1) // off every tooltip trigger
    await page.screenshot({ path: join(evidence, file) })
  }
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

  // ---- a picked pill stays where it is: only the yellow moves -------------------------------------
  const pillBoxes = () => page.getByTestId("pill").evaluateAll((els) => els.map((e) => ({ text: e.querySelector(".v")?.textContent, active: e.hasAttribute("data-active"), x: Math.round(e.getBoundingClientRect().x * 10) / 10, w: Math.round(e.getBoundingClientRect().width * 10) / 10 })))
  const pillsBeforePick = await pillBoxes()
  const target = pillsBeforePick.find((p) => !p.active && p.text === PUMP_B)
  await page.getByTestId("pill").filter({ hasText: PUMP_B }).locator(".v").click()
  await page.getByTestId("pill").and(page.locator("[data-active]")).filter({ hasText: PUMP_B }).waitFor()
  const pillsAfterPick = await pillBoxes()
  await allAcked(PUMP_B)
  check(
    "pill-in-place",
    `clicking the ${PUMP_B} pill makes it the context, and every pill, the clicked one included, keeps its x position and width`,
    !!target && pillsAfterPick.length === pillsBeforePick.length && pillsAfterPick.every((p, i) => p.text === pillsBeforePick[i].text && Math.abs(p.x - pillsBeforePick[i].x) < 0.5 && Math.abs(p.w - pillsBeforePick[i].w) < 0.5) && pillsAfterPick.find((p) => p.text === PUMP_B)?.active,
    { before: pillsBeforePick, after: pillsAfterPick }
  )

  // ---- each seam's band holds until the panels on either side have acked (cap 1.5 s) --------------
  const CAP = 1500
  await type(PUMP_A)
  await page.getByTestId("command-input").and(page.locator('[data-resolved="one"]')).waitFor()
  // The growth is finished at once (as a machine fast enough to draw it would have it), so what is
  // judged is the hold: when each band starts to fade, from the shell's own state, against when
  // its neighbours acked. Frames on a loaded machine cannot then decide the outcome.
  const travelFrames = await sample(
    () => ({
      bands: [...document.querySelectorAll(".stage > .split")].map((s) => {
        const band = s.firstElementChild
        const anims = band.getAnimations()
        const fading = anims.some((a) => a.effect.getKeyframes().some((k) => Number(k.opacity) === 0))
        return { seam: s.dataset.neighbours, shown: anims.length > 0 && !fading && Number(getComputedStyle(band).opacity) > 0.999, fading, idle: anims.length === 0 }
      }),
      chips: Object.fromEntries([...document.querySelectorAll('[data-testid^="sync-chip-"]')].map((c) => [c.dataset.testid.slice(10), `${c.dataset.state}:${c.textContent}`])),
    }),
    async () => {
      await page.keyboard.press("Enter")
      await page.waitForFunction(() => {
        const bands = [...document.querySelectorAll(".stage > .split > [data-seam]")]
        if (!bands.every((b) => b.getAnimations().length)) return false
        bands.forEach((b) => b.getAnimations().forEach((a) => a.finish()))
        return true
      }, null, { polling: 10 })
      await allAcked(PUMP_A)
      await page.waitForTimeout(CAP + 800)
    }
  )
  const acked = (chip) => /^(acked|origin|not-shown):/.test(chip ?? "") && chip.includes(PUMP_A)
  const syncAt = travelFrames.find((fr) => Object.values(fr.chips).some((c) => c.includes(PUMP_A)))?.t ?? null
  const seamsHeld = (travelFrames[0]?.bands ?? []).map(({ seam }, i) => {
    const neighbours = seam.split(" ").filter(Boolean)
    const ackAt = Object.fromEntries(neighbours.map((n) => [n, travelFrames.find((fr) => acked(fr.chips[n]))?.t ?? null]))
    const lastAck = neighbours.every((n) => ackAt[n] !== null) ? Math.max(...neighbours.map((n) => ackAt[n])) : Infinity
    const release = Math.min(lastAck, (syncAt ?? 0) + CAP)
    const shownAt = travelFrames.find((fr) => fr.bands[i].shown)?.t ?? null
    const fadeAt = travelFrames.find((fr) => fr.bands[i].fading)?.t ?? null
    const holding = travelFrames.filter((fr) => shownAt !== null && fr.t >= shownAt && fr.t < release - 50)
    const shownWhileWaiting = holding.every((fr) => fr.bands[i].shown)
    const gone = travelFrames.at(-1).bands[i].idle
    return {
      seam,
      ackAt,
      lastAck: Number.isFinite(lastAck) ? lastAck : null,
      shownAt,
      holdingSamples: holding.length,
      fadeAt,
      pass: shownAt !== null && shownWhileWaiting && fadeAt !== null && fadeAt >= release - 50 && fadeAt <= release + 400 && gone,
    }
  })
  check(
    "travel-holds",
    "after Enter each seam's band grows, stays fully shown until the last of the panels on either side of it has acked (or 1.5 s), and only then fades",
    syncAt !== null && seamsHeld.length === 4 && seamsHeld.every((h) => h.pass) && seamsHeld.every((h) => h.holdingSamples > 0),
    { samples: travelFrames.length, syncAt, capMs: CAP, seams: seamsHeld }
  )

  // ---- every mover turns around from where it is: drawer mid-slide, use case mid-move, sync mid-travel ----
  await page.evaluate(([a, b]) => ((window.__pumpA = a), (window.__pumpB = b)), [PUMP_A, PUMP_B])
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
    // The layout: UC0 to UC3, then UC2 before it lands.
    document.querySelector('[data-uc="uc3"]').click()
    const panels = [...document.querySelectorAll(".panel")]
    await until(() => panels.some((p) => p.getAnimations().length))
    pauseAt(panels, 120)
    const before = Object.fromEntries(panels.filter((p) => p.getAnimations().length).map((p) => [p.dataset.panel, nowOf(p)]))
    document.querySelector('[data-uc="uc2"]').click()
    await wait(0)
    const jumps = panels
      .filter((p) => before[p.dataset.panel] && p.getAnimations().length && p.getAnimations().at(-1).effect.getKeyframes()[0].transform)
      .map((p) => {
        const [x, y, w, h] = before[p.dataset.panel]
        const [sx, sy, sw, sh] = startOf(p)
        // It starts where it was. A panel that shrinks is laid out at its new, smaller size, so it
        // may start smaller than it was, never larger.
        return { id: p.dataset.panel, from: [x, y, w, h], startsAt: [sx, sy, sw, sh], by: Math.max(Math.abs(sx - x), Math.abs(sy - y), sw - w, sh - h) }
      })
    await wait(800)
    document.querySelector('[data-uc="uc0"]').click()
    await wait(1200)
    // The travel: a second context, picked from a pill, while the first one's bands are still growing.
    const bandEls = [...document.querySelectorAll(".stage > .split > [data-seam]")]
    const scaleOf = (band) => {
      const style = getComputedStyle(band)
      if (Number(style.opacity) === 0) return 0
      const m = new DOMMatrixReadOnly(style.transform === "none" ? undefined : style.transform)
      return band.parentElement.classList.contains("v") ? m.d : m.a
    }
    const firstScale = (band) => {
      const t = band.getAnimations().at(-1)?.effect.getKeyframes()[0].transform ?? ""
      return Number(/scale[XY]\(([\d.e-]+)\)/.exec(t)?.[1] ?? NaN)
    }
    const pick = (text) => [...document.querySelectorAll('[data-testid="pill"]')].find((p) => p.querySelector(".v")?.textContent === text)?.querySelector(".v").click()
    pick(window.__pumpB)
    await until(() => bandEls.every((b) => b.getAnimations().length))
    pauseAt(bandEls, 120)
    const growing = bandEls.map(scaleOf)
    pick(window.__pumpA)
    await wait(0)
    const resumedAt = bandEls.map(firstScale)
    await wait(2500)
    return { drawer, jumps, travel: { growing, resumedAt } }
  })
  await page.getByTestId("stage").and(page.locator('[data-use-case="uc0"]')).waitFor()
  await allAcked(PUMP_A)
  const { growing, resumedAt } = interrupted.travel
  const bandDrops = growing.map((v, i) => v - resumedAt[i])
  const d = interrupted.drawer
  check(
    "interrupt",
    "toggled mid-slide the drawer turns around from where it is and heads the other way; switched to UC2 mid-move no panel jumps; a second context mid-travel grows each band on from where it is, never from nothing",
    d.opening > 0 && d.opening < d.travel &&
      Math.abs(d.closingFrom - d.opening) < 1 && d.closing > d.closingFrom &&
      Math.abs(d.reopeningFrom - d.closing) < 1 && d.reopening < d.reopeningFrom &&
      interrupted.jumps.length > 0 && interrupted.jumps.every((j) => j.by < 40) &&
      growing.some((v) => v > 0.2 && v < 0.999) && resumedAt.every((v) => v > 0) && bandDrops.every((v) => v < 0.05),
    { drawer: d, layoutJumpsPx: interrupted.jumps, travel: { scalesWhenSecondPicked: growing, secondStartsFrom: resumedAt, drops: bandDrops } }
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

  // ---- Share, the drawer tabs, the tray segments and Replace are kit primitives the keyboard runs ----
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
  // UC3, where some panels are off stage, so Replace has panels to offer.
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
  // Replace: a kit menu; Enter opens it, arrows move, Escape closes it back to the trigger.
  await page.getByTestId("replace-pid").focus()
  await page.keyboard.press("Enter")
  await page.getByRole("menu").waitFor()
  const menuItems = await page.getByRole("menuitem").allInnerTexts()
  await page.keyboard.press("ArrowDown")
  const highlighted = await page.locator('[data-slot="menu-item"][data-highlighted]').count()
  await page.keyboard.press("Escape")
  await page.getByRole("menu").waitFor({ state: "detached" })
  kit.replace = { trigger: await slot("replace-pid"), items: menuItems, highlighted, focusOnClose: await active() }
  await page.getByTestId("drawer-registry").focus()
  await page.keyboard.press("Enter")
  await page.locator('[data-testid="drawer"][data-phase="closed"]').waitFor()
  kit.tabs = {
    list: await page.getByRole("tablist", { name: "Drawer" }).getAttribute("data-slot"),
    tab: await slot("drawer-log"),
    panels: await page.getByRole("tabpanel", { includeHidden: true }).count(), // the log, kept mounted, and the open one
    openedOn: tabsOpen,
    arrowTo: tabsRight,
    closedByEnter: true,
  }
  // Tray: kit segmented controls; arrows check the sync travel; on personas they move without switching.
  await page.getByTestId("command-input").focus()
  await page.keyboard.press("Control+Shift+Period")
  await page.getByTestId("tray").waitFor()
  const popupsBefore = popupCount
  await page.getByTestId("travel-300").focus()
  await page.keyboard.press("ArrowRight")
  const travel450 = await page.getByTestId("travel-450").getAttribute("aria-checked")
  await page.keyboard.press("ArrowLeft")
  const travel300 = await page.getByTestId("travel-300").getAttribute("aria-checked")
  await page.getByTestId("persona-package-engineer").focus()
  await page.keyboard.press("ArrowRight")
  await page.waitForTimeout(500)
  kit.tray = {
    group: await page.getByTestId("tray").locator('[data-slot="segmented-control"]').first().getAttribute("role"),
    item: await slot("travel-300"),
    travel450,
    travel300,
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
    "Share is a kit popover (Enter opens it with focus in the link, Escape returns focus to the button); the drawer tabs are a kit tablist (Enter opens, arrows switch, Enter on the open tab closes); Replace is a kit menu; the tray segments are kit radio groups whose arrows check the travel and never switch persona",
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
      kit.replace.trigger === "menu-trigger" &&
      kit.replace.items.length > 0 &&
      kit.replace.highlighted === 1 &&
      kit.replace.focusOnClose?.startsWith("button#replace-pid") &&
      kit.tray.group === "radiogroup" &&
      kit.tray.item === "segmented-control-item" &&
      kit.tray.travel450 === "true" &&
      kit.tray.travel300 === "true" &&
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
