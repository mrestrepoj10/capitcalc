#!/usr/bin/env node
// Drives the shell's shared context being cleared, and the search field it is cleared from, in
// Chrome (Playwright's chromium channel; VERIFY_BLOCK_3PC=1 blocks third-party cookies), signed in
// Ready with every app framed. The yellow pill's x sends context.clear: each of the ten panels is
// read inside its own frame before and after (it showed the tag, it shows none), beside its ack.
// The pill waits first under Recent and one click there holds it again; a panel that rejoins is
// sent nothing; a use case left cleared is cleared when it comes back; a late ack and a selection
// still being looked up change nothing; a new session does not bring the tag back; the 3D camera
// stays, the overlay a system context opened goes and the 4D timeline stays. Backspace in the empty
// field clears, held down it does not. Cmd+K, Ctrl+K and / reach the field from the shell and from
// inside a panel; Falkor Surface keeps its own Ctrl+K. Esc leaves the context. The keycap names this
// machine's keys from the first paint and reads Esc while the field has focus.
//
//   node scripts/verify-clear.mjs           starts every app, runs, stops them
//   node scripts/verify-clear.mjs --reuse   uses servers already running on the origins below
//   VERIFY_SHELL_ORIGIN=... (one VERIFY_<APP>_ORIGIN per app) VERIFY_ENV_FILE=... node scripts/verify-clear.mjs
//
// Writes screenshots and clear-result.json to docs/evidence/shell/ (deployed: docs/evidence/deploy/<browser>/shell/).
import { mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"

import { assertFree, browserName, deployed, devServers, evidenceDir, launchBrowser, ORIGINS, thirdPartyCookiesBlocked, waitUp } from "./lib/dev-servers.mjs"

const { shell: SHELL } = ORIGINS
const PUMP_A = "SCS-P-2101A"
const PUMP_B = "SCS-P-2101B"
const SYSTEM = "21 Liquid Pumping"
const UC0 = ["falkor", "twin", "pid", "register", "docs"]
const UC3 = ["findings", "pid", "docs", "register"]
// The ECL is on no preset: it joins UC0 through + Panel.
const PANELS = [...UC0, "ecl", "findings", "cms", "tracking", "schedule"]
const evidence = evidenceDir("shell")
mkdirSync(evidence, { recursive: true })

const checks = []
function check(id, name, pass, detail) {
  checks.push({ id, name, pass: Boolean(pass), detail })
  console.log(`${pass ? "PASS" : "FAIL"} (${id}) ${name}: ${JSON.stringify(detail).slice(0, 900)}`)
}

const APPS = ["shell", ...PANELS]
const servers = devServers(APPS)
if (!process.argv.includes("--reuse") && !deployed) {
  await assertFree(APPS.map((a) => ORIGINS[a]))
  servers.start()
}
process.on("exit", servers.stop)

/**
 * What each app shows of the shared context, read in its own frame: the marks it draws for a
 * selection, and what stands in their place when nothing is selected.
 */
const SHOWS = {
  falkor: { held: ['[data-testid="card-tag"]', '[data-testid="pin"]'], none: '[data-testid="asset-card-empty"]' },
  twin: { held: ['[data-testid="focus-chip"]', '[data-testid="banner"]'], none: '[data-testid="viewer"]' },
  pid: { held: ['[data-context="true"]', '[data-testid="sheet-canvas"]'], none: '[data-testid="drawing-list"]' },
  register: { held: ['[data-testid="detail-tag"]', '[aria-label="Object details"]'], none: '[data-testid="object-grid"]' },
  docs: { held: ['[data-testid="tag-context"]', '[data-testid="group-context"]', '[aria-label="Document details"]'], none: '[data-testid="document-grid"]' },
  ecl: { held: ['[data-testid="context-strip"]', '[data-testid="class-title"]'], none: "dl" },
  findings: { held: ['[data-testid="clear-context-filter"]', ".ctx-row", '[data-testid="finding-detail"]'], none: '[data-testid="finding-list"]' },
  cms: { held: ['[data-testid="scope-label"]', '[data-testid="tag-summary"]'], none: '[data-testid="system-select"]' },
  tracking: { held: ['[data-testid="material-detail"]', '[data-testid="clear-context"]'], none: '[data-testid="watch-list"], [data-testid="subsystem-list"]' },
  schedule: { held: ['[data-testid="context-filter"]', ".ctx-chip", '[data-testid="activity-detail"][data-activity]'], none: '[data-testid="gantt"]' },
}

let browser
let page
let messageLog = []
const shellErrors = []
try {
  await Promise.all(APPS.map((a) => waitUp(ORIGINS[a])))
  browser = await launchBrowser({ channel: "chromium", signIn: "ready", args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] })
  const context = await browser.newContext({ viewport: { width: 1920, height: 1080 } })
  page = await context.newPage()
  page.on("pageerror", (e) => String(e.stack).includes(SHELL) && shellErrors.push(String(e.stack).slice(0, 300)))
  page.on("console", (m) => m.type() === "error" && m.location().url.startsWith(SHELL) && shellErrors.push(m.text().slice(0, 300)))
  await page.goto(SHELL)
  await page.locator(".split").first().waitFor()
  const f = Object.fromEntries(PANELS.map((app) => [app, page.frameLocator(`[data-panel="${app}"] iframe`)]))
  const frameOf = (app) => page.frames().find((fr) => fr.url().startsWith(ORIGINS[app]))
  const input = page.getByTestId("command-input")
  const x = page.getByTestId("command-bar").getByTestId("clear-context")
  const activePill = page.locator('[data-testid="pill"][data-active]')
  const recents = () => page.locator('[data-testid="recent-pills"] .v').allTextContents()
  const log = () => page.getByTestId("message-log").locator("li").allTextContents()
  const count = async (text) => (await log()).filter((l) => l.includes(text)).length
  const clears = () => count("context.clear from shell")
  const away = () => page.mouse.move(1, 1)
  const shot = (file, options = {}) => page.screenshot({ path: join(evidence, file), timeout: 90_000, ...options })
  const signedIn = (apps, persona = "Package engineer") => Promise.all(apps.map((a) => page.getByTestId(`panel-status-${a}`).filter({ hasText: `Signed in as ${persona}` }).waitFor({ state: "attached", timeout: 120_000 })))
  /** Focuses the field, types and presses Enter, the way a person does. */
  async function broadcast(text) {
    if (!(await input.evaluate((el) => el === document.activeElement))) {
      await page.locator(".brand").click()
      await page.keyboard.press("/")
    }
    await input.fill("")
    await input.pressSequentially(text, { delay: 15 })
    await page.locator('[data-testid="command-input"][data-resolved="one"]').waitFor()
    await page.keyboard.press("Enter")
    await activePill.filter({ hasText: text }).waitFor()
  }
  /** The marks of a selection each app shows, read in its own frame: [] when it shows none. */
  const marks = (app) =>
    frameOf(app).evaluate(({ held, none }) => {
      const seen = (sel) => [...document.querySelectorAll(sel)].filter((e) => e.getClientRects().length)
      return { held: held.filter((sel) => seen(sel).length), none: seen(none).length > 0, names: document.body.innerText }
    }, SHOWS[app])
  async function panelsShow(apps, want, timeout = 60_000) {
    const out = {}
    const until = Date.now() + timeout
    for (const app of apps) {
      for (;;) {
        const m = await marks(app)
        out[app] = { marks: m.held, unselected: m.none }
        if (want === "none" ? m.held.length === 0 && m.none : m.held.length > 0 && (want === "any" || m.names.includes(want))) break
        if (Date.now() > until) {
          out[app].timedOut = true
          break
        }
        await page.waitForTimeout(100)
      }
    }
    return { panels: out, ok: apps.every((a) => !out[a].timedOut) }
  }
  /** Every panel acked the latest clear: from the shell's log, by that message's id. */
  async function clearAcked(apps) {
    await page.waitForFunction(
      (ids) => {
        const dots = ids.map((id) => document.querySelector(`[data-testid="sync-dot-${id}"]`)).filter(Boolean)
        return dots.length > 0 && dots.every((d) => d.dataset.state === "idle" && /cleared in \d+ ms/.test(d.textContent))
      },
      apps,
      { timeout: 45_000 }
    )
    const rows = await page.getByTestId("message-log").locator("li").evaluateAll((els) => els.map((li) => li.textContent))
    const at = rows.findLastIndex((r) => r.includes("context.clear from shell"))
    return { clear: rows[at].slice(0, 160), acks: PANELS.filter((a) => rows.slice(at + 1).some((r) => r.includes(`context.ack from ${a}`) && r.includes('"handled":true'))) }
  }
  const dots = () => page.locator('[data-testid^="sync-dot-"]').evaluateAll((els) => Object.fromEntries(els.map((e) => [e.dataset.testid.slice(9), e.dataset.state])))
  const useCase = async (key) => {
    await page.locator(".brand").click()
    await page.keyboard.press(String(key + 1))
    await page.getByTestId("stage").and(page.locator(`[data-use-case="uc${key}"]`)).waitFor()
  }
  const focusIsField = () => input.evaluate((el) => el === document.activeElement)
  const bar = { x: 0, y: 0, width: 1920, height: 48 }

  await signedIn(UC0)
  await f.twin.locator('[data-model-state="ready"]').waitFor({ timeout: 240_000 })
  await page.getByTestId("add-panel").click()
  await page.getByTestId("add-ecl").click()
  await page.locator('[data-panel="ecl"] iframe').waitFor()
  await signedIn(PANELS.filter((a) => a !== "ecl"))
  await page.getByTestId("panel-status-ecl").filter({ hasText: "Signed in as" }).waitFor({ state: "attached", timeout: 120_000 })
  await page.waitForTimeout(2000)

  // ---- the keycap: this machine's keys from the first paint, Esc while the field has focus ---------------
  const key = page.getByTestId("command-key")
  const keycap = async () => ({ text: (await key.innerText()).trim(), box: await key.boundingBox() })
  await page.locator(".brand").click()
  const resting = await keycap()
  const placeholder = (await page.getByTestId("command-placeholder").innerText()).trim()
  await page.keyboard.press("Control+k")
  const focused = await keycap()
  await page.keyboard.press("Escape")
  const left = await keycap()
  await key.click()
  const byClick = await focusIsField()
  await key.click()
  const closedByClick = !(await focusIsField())
  await away()
  await key.hover()
  await page.locator(".tip[data-open], .tip:popover-open").filter({ hasText: "Search from anywhere" }).waitFor({ timeout: 5000 })
  const keyTip = (await page.locator(".tip:popover-open").innerText()).replace(/\s+/g, " ")
  await away()
  // The same page on a Mac: the label is right from the first paint, so it is never seen to change.
  const mac = await browser.newContext({ viewport: { width: 1920, height: 1080 } })
  await mac.addInitScript(() => {
    if (window.top !== window) return
    Object.defineProperty(navigator, "platform", { get: () => "MacIntel" })
    window.__labels = []
    const look = () => {
      const el = document.querySelector('[data-testid="command-key"]')
      const label = el && `${el.innerText.trim()} @${Math.round(el.getBoundingClientRect().width)}`
      if (label && window.__labels.at(-1) !== label) window.__labels.push(label)
      requestAnimationFrame(look)
    }
    look()
  })
  const macPage = await mac.newPage()
  const macErrors = []
  macPage.on("console", (m) => m.type() === "error" && /hydrat|did not match/i.test(m.text()) && macErrors.push(m.text().slice(0, 200)))
  await macPage.goto(SHELL)
  await macPage.locator(".split").first().waitFor()
  await macPage.waitForTimeout(1500)
  const macLabels = await macPage.evaluate(() => window.__labels)
  await macPage.screenshot({ path: join(evidence, "30-search-mac-1920.png"), clip: bar })
  await macPage.keyboard.press("Meta+k")
  const macFocus = await macPage.evaluate(() => document.activeElement?.dataset.testid)
  await mac.close()
  const same = (a, b) => a && b && Math.abs(a.x - b.x) < 0.5 && Math.abs(a.width - b.width) < 0.5
  check(
    "keycap",
    "the field reads 'Search tag or alias' with a search glyph and one keycap, 'Ctrl K' here and '⌘ K' on a Mac, right from the first paint with no hydration error; focused it reads 'Esc' in the same box; a click on it opens and closes the search; its tooltip names / too",
    resting.text === "Ctrl K" && placeholder === "Search tag or alias" && focused.text === "Esc" && left.text === "Ctrl K" && same(resting.box, focused.box) && byClick && closedByClick && /Ctrl K/.test(keyTip) && /\//.test(keyTip) && macLabels.length === 1 && macLabels[0].startsWith("⌘ K") && macErrors.length === 0 && macFocus === "command-input",
    { resting, focused, left, placeholder, byClick, closedByClick, keyTip, macLabels, macErrors, macFocus }
  )

  // ---- the x: a segment of the token, always there, 24 px to hit, reached and ringed by the keyboard --------
  await broadcast(PUMP_B)
  await broadcast(PUMP_A)
  await page.keyboard.press("Escape")
  const before = await panelsShow(PANELS, PUMP_A)
  const camera = async () => JSON.stringify(await frameOf("twin").evaluate(async () => (await Promise.race([window.capitcalcTwin.drawn(), new Promise((r) => setTimeout(r, 20_000))]), window.capitcalcTwin.camera())))
  const cameraHeld = await camera()
  await away()
  await page.waitForTimeout(500)
  await shot("31-tag-1920.png")
  const look = await x.evaluate((el) => {
    const s = getComputedStyle(el)
    const r = el.getBoundingClientRect()
    const pill = el.closest(".pill")
    return { w: r.width, h: r.height, color: s.color, hairline: `${s.borderLeftWidth} ${s.borderLeftColor}`, on: getComputedStyle(pill).backgroundColor, opacity: s.opacity, name: el.getAttribute("aria-label"), last: [...pill.children].filter((c) => !c.matches(".tip")).at(-1) === el }
  })
  await x.hover()
  await page.locator(".tip:popover-open").filter({ hasText: "Clear from every panel" }).waitFor({ timeout: 5000 })
  const xTip = (await page.locator(".tip:popover-open").innerText()).replace(/\s+/g, " ")
  await page.waitForTimeout(250)
  await shot("32-x-hovered-1920.png", { clip: { x: 0, y: 0, width: 1920, height: 110 } })
  await away()
  await page.locator('[data-testid="pill"][data-active] .v').focus()
  await page.keyboard.press("Tab")
  const ring = await x.evaluate((el) => ({ focused: el === document.activeElement, outline: `${getComputedStyle(el).outlineWidth} ${getComputedStyle(el).outlineStyle} ${getComputedStyle(el).outlineColor}`, offset: getComputedStyle(el).outlineOffset }))
  await page.waitForTimeout(500)
  await shot("33-x-focused-1920.png", { clip: { x: 0, y: 0, width: 1920, height: 110 } })
  await page.locator(".brand").click()
  check(
    "x-segment",
    `the yellow pill ends in an x, its last segment past a hairline: ink on yellow, always visible, at least 24 by 24 px, named 'Clear ${PUMP_A}', with a tooltip that says every panel is cleared and a focus ring for the keyboard`,
    look.w >= 24 && look.h >= 24 && look.color === "rgb(11, 11, 12)" && look.on === "rgb(255, 230, 0)" && look.opacity === "1" && look.hairline.startsWith("1px") && look.last && look.name === `Clear ${PUMP_A}` && /every panel/.test(xTip) && ring.focused && ring.outline.startsWith("2px solid"),
    { look, xTip, ring }
  )

  // ---- a click on the x: one context.clear, and every panel lets go, read inside its own frame ---------------
  const atClear = await clears()
  // The motion it starts, held part way to be read: the pill's ghost fades, what stood after it closes the gap.
  await page.evaluate(() => {
    window.__move = new Promise((resolve) => {
      const t = setInterval(() => {
        const ghost = document.querySelector(".pill.ghost")
        if (!ghost?.getAnimations().length || document.querySelector('[data-testid="pill"][data-active]')) return
        clearInterval(t)
        const anims = document.querySelector('[data-testid="command-bar"]').getAnimations({ subtree: true }).filter((a) => !(a instanceof CSSTransition))
        anims.forEach((a) => (a.pause(), (a.currentTime = 40)))
        resolve(anims.map((a) => ({ el: a.effect.target.className, ms: a.effect.getTiming().duration, props: [...new Set(a.effect.getKeyframes().flatMap((k) => Object.keys(k)))].filter((k) => !["offset", "easing", "composite", "computedOffset"].includes(k)) })))
      }, 4)
    })
  })
  await x.click()
  const moved = await page.evaluate(() => window.__move)
  await shot("34-clearing-midframe-1920.png", { clip: bar })
  // To the end: a resumed motion can wait on a frame that a headless page never draws.
  await page.evaluate(() => document.getAnimations().forEach((a) => a.playState === "paused" && a.finish()))
  const focusAfter = await focusIsField()
  const acked = await clearAcked(PANELS)
  const after = await panelsShow(PANELS, "none")
  const state = { pill: await activePill.count(), recents: await recents(), dots: await dots(), clears: (await clears()) - atClear, ghosts: await page.locator(".pill.ghost").count() }
  const cameraAfter = await camera()
  const bottomBar = (await page.locator(".dbar .last").innerText()).replace(/\s+/g, " ")
  await away()
  await page.waitForTimeout(1500)
  await shot("35-cleared-1920.png")
  check(
    "x-clears-every-panel",
    `${PUMP_A} is the context in all ten panels; a click on the x sends one context.clear, every panel acks it, and each, read inside its own frame, shows no selection any more but what it opens on; the bar holds no yellow pill, every dot is idle, focus is in the search field and the 3D camera has not moved`,
    before.ok && after.ok && acked.acks.length === PANELS.length && state.pill === 0 && state.clears === 1 && Object.values(state.dots).every((d) => d === "idle") && focusAfter && cameraHeld === cameraAfter && /context\.clear shell → 10 panels acked in \d+ ms/.test(bottomBar),
    { before: before.panels, after: after.panels, acked, state, focusAfter, cameraStayed: cameraHeld === cameraAfter, bottomBar }
  )
  check(
    "clear-motion",
    "cleared with the pointer the pill fades where it was in 140 ms while the dots and the field slide into its place with it; only opacity and transform change, and the faded pill is gone from the page after",
    moved.length === 3 && moved.some((m) => /ghost/.test(m.el)) && moved.every((m) => m.ms === 140 && m.props.every((p) => p === "opacity" || p === "transform")) && state.ghosts === 0,
    moved
  )

  // ---- Share context carries the use case alone --------------------------------------------------------
  await page.getByTestId("context-link-button").click()
  await page.getByTestId("context-link").waitFor()
  const url = await page.getByTestId("context-link-url").inputValue()
  const carries = (await page.getByTestId("context-link-target").innerText()).replace(/\s+/g, " ")
  await page.keyboard.press("Escape")
  check("share-use-case-only", "with the context cleared, Share context links the use case and no tag, recent ones included", new URL(url).search === "?uc=uc0" && /no selection/.test(carries), { url, carries })

  // ---- the discarded tag is one click away -------------------------------------------------------------
  const first = state.recents[0]
  await page.locator('[data-testid="recent-pills"] [data-testid="pill"]').first().locator(".v").click()
  await activePill.filter({ hasText: PUMP_A }).waitFor()
  const restored = await panelsShow(PANELS, PUMP_A)
  check("one-click-back", `the cleared ${PUMP_A} waits first under Recent, and one click there makes it the context of every panel again`, first === PUMP_A && restored.ok && !(await recents()).includes(PUMP_A), { recentsAfterClear: state.recents, restored: restored.panels })

  // ---- a panel that rejoins after a clear is sent nothing -----------------------------------------------
  await page.locator(".brand").click()
  await x.click()
  await clearAcked(PANELS)
  await page.locator(".brand").click()
  await page.keyboard.press("Control+Shift+Period")
  await page.getByTestId("tray").waitFor()
  const hellos = await count("panel.hello from docs")
  const toDocs = await count("context.select from shell to docs")
  await page.getByTestId("link-docs-offline").click()
  await page.getByTestId("offline-docs").waitFor()
  const heldNote = await page.getByTestId("offline-docs").innerText()
  await page.getByTestId("link-docs-live").click()
  await page.keyboard.press("Escape")
  await page.getByTestId("tray").waitFor({ state: "detached" })
  await page.waitForFunction((n) => [...document.querySelectorAll('[data-testid="message-log"] li')].filter((li) => li.textContent.includes("panel.hello from docs")).length > n, hellos, { timeout: 90_000 })
  await signedIn(["docs"])
  await page.waitForTimeout(2500)
  const rejoined = await panelsShow(["docs"], "none")
  check("rejoin-nothing", "the DMS goes offline and comes back with no context held: it says hello, the shell sends it no selection, and inside it nothing is selected", rejoined.ok && (await count("context.select from shell to docs")) === toDocs && !heldNote.includes(PUMP_A), { panels: rejoined.panels, heldNote })

  // ---- a use case left cleared comes back cleared --------------------------------------------------------
  await useCase(3)
  await activePill.filter({ hasText: PUMP_B }).waitFor()
  const uc3 = await panelsShow(UC3, PUMP_B)
  const atBack = await clears()
  await useCase(0)
  await page.waitForFunction(() => !document.querySelector('[data-testid="pill"][data-active]'))
  await clearAcked(UC0)
  const back = await panelsShow(PANELS, "none")
  await useCase(3)
  await activePill.filter({ hasText: PUMP_B }).waitFor()
  await useCase(0)
  await page.waitForFunction(() => !document.querySelector('[data-testid="pill"][data-active]'))
  check("switch-stays-clear", `UC0 was cleared: UC3 opens on its own ${PUMP_B}, and back on UC0 the shell sends a context.clear, so no panel keeps ${PUMP_B}; the same a second time`, uc3.ok && back.ok && (await clears()) - atBack === 2, { uc3: uc3.panels, back: back.panels, clearsSent: (await clears()) - atBack })

  // ---- a late ack, and a selection still being looked up, change nothing -----------------------------------
  await page.keyboard.press("Control+Shift+Period")
  await page.getByTestId("tray").waitFor()
  await page.getByTestId("link-register-degraded").click()
  await page.keyboard.press("Escape")
  await page.getByTestId("tray").waitFor({ state: "detached" })
  const lateAcks = await count("context.ack from register")
  await broadcast(PUMP_A)
  await page.keyboard.press("Backspace") // at once, before the slow panel's ack and the apps' own look-ups
  await page.waitForFunction((n) => [...document.querySelectorAll('[data-testid="message-log"] li')].filter((li) => li.textContent.includes("context.ack from register")).length >= n, lateAcks + 2, { timeout: 30_000 })
  await clearAcked(UC0)
  await page.waitForTimeout(3000)
  const late = { pill: await activePill.count(), dots: await dots(), panels: (await panelsShow(PANELS, "none")).panels }
  await page.locator(".brand").click()
  await page.keyboard.press("Control+Shift+Period")
  await page.getByTestId("link-register-live").click()
  await page.keyboard.press("Escape")
  check("late-changes-nothing", `${PUMP_A} sent and cleared at once, the register's answers slowed: its ack of the selection lands after the clear and no pill or dot comes back; no app's late look-up puts the tag back`, late.pill === 0 && Object.values(late.dots).every((d) => d === "idle") && Object.values(late.panels).every((p) => !p.timedOut), late)

  // ---- a new session does not bring a cleared tag back -------------------------------------------------------
  await broadcast(PUMP_A)
  await panelsShow(PANELS, PUMP_A)
  await page.keyboard.press("Backspace")
  await clearAcked(PANELS)
  for (const mode of ["required", "ready"]) {
    await page.getByTestId("settings-button").click()
    await page.getByTestId(`signin-${mode}`).click()
    await page.keyboard.press("Escape")
    if (mode === "required") for (const a of PANELS) await f[a].getByTestId("auth-state").filter({ hasText: "Signed out" }).waitFor({ state: "attached", timeout: 60_000 })
  }
  await signedIn(PANELS)
  await f.twin.locator('[data-model-state="ready"]').waitFor({ timeout: 240_000 })
  await page.waitForTimeout(3000)
  const session = await panelsShow(PANELS, "none")
  check("session-stays-clear", "every app signed out and in again after a clear: none reopens the cleared tag, the register, the DMS, the 3D viewer and the ECL included, which reopen the context they held", session.ok, session.panels)

  // ---- Backspace: the token nearest the caret; held down to delete text it stops at the empty field ------------
  await broadcast(PUMP_B)
  await broadcast(PUMP_A)
  const atBackspace = { clears: await clears(), recents: await recents() }
  await input.pressSequentially("AB", { delay: 15 })
  for (let i = 0; i < 8; i++) await page.keyboard.down("Backspace") // the same key down again is a repeat
  await page.keyboard.up("Backspace")
  const held = { text: await input.inputValue(), pill: await activePill.count(), clears: (await clears()) - atBackspace.clears, recents: await recents() }
  await page.keyboard.press("Backspace")
  await page.waitForFunction(() => !document.querySelector('[data-testid="pill"][data-active]'))
  const keyMotion = await page.evaluate(() => document.querySelector('[data-testid="command-bar"]').getAnimations({ subtree: true }).filter((a) => !(a instanceof CSSTransition)).length)
  const pressed = { clears: (await clears()) - atBackspace.clears, recents: await recents(), ghosts: await page.locator(".pill.ghost").count(), motion: keyMotion, field: await focusIsField() }
  await page.keyboard.press("Backspace")
  await page.waitForTimeout(200)
  const again = { clears: (await clears()) - atBackspace.clears, recents: await recents() }
  check(
    "backspace",
    "Backspace in the empty field clears the context at once, with no motion, and leaves the Recent pills alone but for the cleared one now first; held down to delete text it clears nothing; with no context it does nothing",
    held.text === "" && held.pill === 1 && held.clears === 0 && JSON.stringify(held.recents) === JSON.stringify(atBackspace.recents) && pressed.clears === 1 && pressed.recents[0] === PUMP_A && pressed.recents[1] === PUMP_B && pressed.motion === 0 && pressed.ghosts === 0 && pressed.field && again.clears === 1 && JSON.stringify(again.recents) === JSON.stringify(pressed.recents),
    { atBackspace, held, pressed, again }
  )

  // ---- Esc closes the search and never touches the context; Enter on the x clears without motion -----------------
  await broadcast(PUMP_A)
  const atEsc = await clears()
  await input.pressSequentially("SCS-P", { delay: 15 })
  await page.keyboard.press("Escape")
  await page.waitForTimeout(300)
  const esc = { field: await focusIsField(), text: await input.inputValue(), pill: await activePill.innerText(), clears: (await clears()) - atEsc, open: await page.getByTestId("command-results").isVisible() }
  await x.focus()
  await page.keyboard.press("Enter")
  await page.waitForFunction(() => !document.querySelector('[data-testid="pill"][data-active]'))
  const enter = { ghosts: await page.locator(".pill.ghost").count(), field: await focusIsField(), clears: (await clears()) - atEsc }
  check("esc-keeps-context", "Esc empties and leaves the field and the context stays; the x pressed with Enter clears it with no fade and puts focus in the field", !esc.field && esc.text === "" && esc.pill.includes(PUMP_A) && esc.clears === 0 && !esc.open && enter.ghosts === 0 && enter.field && enter.clears === 1, { esc, enter })

  // ---- reduced motion: the pill is simply gone -----------------------------------------------------------------
  await broadcast(PUMP_A)
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.evaluate(() => {
    window.__seen = 0
    window.__watch = setInterval(() => (window.__seen += document.querySelectorAll(".pill.ghost").length + document.querySelector('[data-testid="command-bar"]').getAnimations({ subtree: true }).filter((a) => !(a instanceof CSSTransition)).length), 4)
  })
  await x.click()
  await page.waitForFunction(() => !document.querySelector('[data-testid="pill"][data-active]'))
  await page.waitForTimeout(250)
  const reduced = await page.evaluate(() => (clearInterval(window.__watch), window.__seen))
  await page.emulateMedia({ reducedMotion: "no-preference" })
  check("reduced-motion", "with prefers-reduced-motion a click on the x removes the pill at once: nothing fades or slides", reduced === 0, { animationsSeen: reduced })

  // ---- the shortcut: from the shell, from a field, from inside a panel -----------------------------------------
  const keys = {}
  for (const chord of ["Meta+k", "Control+k", "/"]) {
    await page.locator(".brand").click()
    await page.keyboard.press(chord)
    keys[`shell ${chord}`] = await focusIsField()
  }
  await input.fill("SCS-P")
  await page.evaluate(() => addEventListener("keydown", (e) => (window.__prevented = e.defaultPrevented)))
  await page.keyboard.press("Control+k")
  keys.selected = await input.evaluate((el) => el.selectionStart === 0 && el.selectionEnd === el.value.length && el.value === "SCS-P")
  keys.prevented = await page.evaluate(() => window.__prevented)
  await page.keyboard.press("Escape")
  const atForward = await count('{"shortcut":"command-bar"}')
  await frameOf("register").evaluate(() => addEventListener("keydown", (e) => setTimeout(() => (window.__prevented = e.defaultPrevented))))
  for (const [name, target, chord] of [
    ["register Meta+k", f.register.getByRole("button").first(), "Meta+k"],
    ["register Control+k", f.register.getByRole("button").first(), "Control+k"],
    ["register /", f.register.getByRole("button").first(), "/"],
    ["register field Control+k", f.register.getByTestId("filter-tag"), "Control+k"],
  ]) {
    await target.focus()
    const outside = !(await focusIsField())
    await page.keyboard.press(chord)
    keys[name] = outside && (await page.waitForFunction(() => document.activeElement?.dataset.testid === "command-input", null, { timeout: 5000 }).then(() => true, () => false))
    if (chord !== "/") keys[`${name} prevented`] = await frameOf("register").evaluate(() => window.__prevented)
    await page.keyboard.press("Escape")
  }
  keys.forwarded = (await count('{"shortcut":"command-bar"}')) - atForward
  await f.falkor.getByTestId("view-field").focus()
  await page.keyboard.press("Control+k")
  await page.waitForTimeout(600)
  const falkor = { own: await f.falkor.getByTestId("falkor-search").evaluate((el) => el === document.activeElement || el.contains(document.activeElement)), shellField: await focusIsField(), forwarded: (await count('{"shortcut":"command-bar"}')) - atForward - keys.forwarded }
  check(
    "shortcut",
    "⌘K, Ctrl+K and / focus the search from the shell and from inside the register (its own filter field too, for the two chords), the text in it selected and the browser's own use of the key stopped; the panel names the shortcut, never the key; Falkor Surface keeps its own Ctrl K",
    Object.entries(keys).every(([k, v]) => (k === "forwarded" ? v === 4 : v === true)) && falkor.own && !falkor.shellField && falkor.forwarded === 0,
    { keys, falkor }
  )

  // ---- the 3D viewer: the overlay a system context opened goes, the 4D timeline stays --------------------------
  await useCase(1)
  await f.cms.getByTestId("system-select").selectOption(SYSTEM)
  await activePill.filter({ hasText: SYSTEM }).waitFor()
  const legend = f.twin.getByTestId("overlay-legend")
  await legend.waitFor({ timeout: 60_000 })
  await x.click()
  await clearAcked(["twin", "cms", "schedule", "docs"])
  const overlayGone = await legend.waitFor({ state: "detached", timeout: 30_000 }).then(() => true, () => false)
  const uc1 = await panelsShow(PANELS, "none")
  await f.twin.getByTestId("overlay-schedule").click()
  await f.twin.getByTestId("scrubber").waitFor({ timeout: 60_000 })
  const day = await f.twin.getByTestId("scrub-date").getAttribute("data-day")
  await broadcast(PUMP_A)
  await f.twin.getByTestId("focus-chip").waitFor({ timeout: 60_000 })
  await page.keyboard.press("Backspace")
  await clearAcked(["twin", "cms", "schedule", "docs"])
  await f.twin.getByTestId("focus-chip").waitFor({ state: "detached", timeout: 30_000 })
  await page.waitForTimeout(1500)
  const timeline = { shown: await f.twin.getByTestId("scrubber").isVisible(), day: await f.twin.getByTestId("scrub-date").getAttribute("data-day") }
  await f.twin.getByTestId("overlay-schedule").click()
  check("viewer-overlays", `system ${SYSTEM} from the CMS colours the 3D model by completion stage; cleared, that overlay is off and no panel keeps the system; the 4D timeline opened by hand stays at its date when a tag is cleared, the highlight and its chip gone`, overlayGone && uc1.ok && timeline.shown && timeline.day === day, { overlayGone, uc1: uc1.panels, day, timeline })

  // ---- the guide runs on through a clear: its next step sets the context as it always does -----------------------
  await page.getByTestId("guide-button").click()
  await page.getByTestId("guide-start-uc3").click()
  await page.getByTestId("guide-intro-start").click()
  await activePill.filter({ hasText: PUMP_B }).waitFor({ timeout: 20_000 })
  const step = () => page.getByTestId("step-bar-text").innerText().then((t) => t.replace(/\s+/g, " ").trim())
  const stepBefore = await step()
  await x.click()
  await clearAcked(UC3)
  const guided = { stepBefore, stepAfter: await step(), panels: await panelsShow(UC3, "none") }
  await page.locator(".brand").click()
  await page.keyboard.press("ArrowRight")
  guided.next = await step()
  guided.contextOnNext = await activePill.filter({ hasText: PUMP_B }).waitFor({ timeout: 20_000 }).then(() => true, () => false)
  await page.getByTestId("guide-exit").click()
  check("guide-runs-on", "a context cleared while the guide runs leaves its step as it was; the next step sets its own context again", guided.stepBefore === guided.stepAfter && guided.panels.ok && guided.next !== guided.stepBefore && guided.contextOnNext, guided)

  // ---- 1440: the bar holds its parts whole, with a tag, hovered, focused and cleared ------------------------------
  await useCase(0)
  await broadcast(PUMP_A)
  await page.keyboard.press("Escape")
  await page.setViewportSize({ width: 1440, height: 900 })
  await panelsShow(UC0, PUMP_A)
  await away()
  await page.waitForTimeout(3000)
  /** Every part of the bar whole and inside it: nothing past its edge, the placeholder's words not cut. */
  const whole = () =>
    page.evaluate(() => {
      const box = document.querySelector(".cmd").getBoundingClientRect()
      const parts = [...document.querySelectorAll(".cmd > *:not(.tip)")].filter((e) => e.getClientRects().length).map((e) => [e.className, e.getBoundingClientRect()])
      const words = [...document.querySelectorAll(".cmd-placeholder > span")].find((s) => s.getClientRects().length)
      return { inside: parts.every(([, r]) => r.left >= box.left && r.right <= box.right), words: words.textContent, wordsWhole: words.getBoundingClientRect().right <= document.querySelector(".cmd-field").getBoundingClientRect().right + 0.5 }
    })
  const at1440 = { tag: await whole() }
  await shot("36-tag-1440.png")
  const strip = { clip: { x: 0, y: 0, width: 1440, height: 110 } }
  await x.hover()
  await page.waitForTimeout(800)
  await shot("37-x-hovered-1440.png", strip)
  await away()
  await page.locator(".brand").click()
  await page.keyboard.press("Control+k")
  await page.waitForTimeout(300)
  await shot("38-search-focused-1440.png", strip)
  await page.keyboard.press("Backspace")
  await clearAcked(UC0)
  await panelsShow(UC0, "none")
  await page.keyboard.press("Escape")
  await page.waitForTimeout(1500)
  at1440.cleared = await whole()
  await shot("39-cleared-1440.png")
  await page.setViewportSize({ width: 1920, height: 1080 })
  await broadcast(PUMP_A)
  await page.waitForTimeout(400)
  const at1920 = await whole()
  await shot("40-search-focused-1920.png", { clip: { x: 0, y: 0, width: 1920, height: 110 } })
  check("bar-whole", "at 1920 and 1440, with a tag and cleared, every part of the bar is inside it and the placeholder is whole", [at1440.tag, at1440.cleared, at1920].every((w) => w.inside && w.wordsWhole), { at1440, at1920 })

  messageLog = await log()
  check("no-errors", "the shell logged no error and threw nothing, and the broker refused no message", shellErrors.length === 0 && !messageLog.some((l) => l.includes(" refused ")), { shellErrors, refused: messageLog.filter((l) => l.includes(" refused ")).slice(0, 5) })
} catch (error) {
  await page?.screenshot({ path: join(evidence, "clear-failure.png") }).catch(() => {})
  check("run", "script completed", false, String(error?.stack ?? error))
} finally {
  await browser?.close()
  servers.stop()
}

writeFileSync(join(evidence, "clear-result.json"), JSON.stringify({ ranAt: new Date().toISOString(), browser: `${browserName} ${browser?.version()}`, thirdPartyCookiesBlocked, origins: ORIGINS, checks }, null, 2) + "\n")
const failed = checks.filter((c) => !c.pass)
console.log(failed.length ? `\n${failed.length} check(s) failed` : `\nall ${checks.length} checks passed`)
process.exit(failed.length ? 1 : 0)
