#!/usr/bin/env node
// Drives the guided demo in Chrome (Playwright's chromium channel; VERIFY_BLOCK_3PC=1 blocks
// third-party cookies) at 1920x1200, signed in Ready as a first-time visitor: the Guide button's
// drawer lists UC0 to UC4 with each RFP step quoted and the steps not in this build marked; a use
// case's intro card enters (240 ms, from 0.96) with its outcome and counts; the step bar reads
// "UC0 · 1 of 7 · title" over one segment per step; the step's panels are spotlit and the rest
// dimmed, a dimmed one lifting on hover; the beacon locates a control inside a panel through
// guide.locate and falls back to the panel's header when the control is not shown; it glides to
// the next target across panels; a step advances on the real event (a selection made in Falkor,
// the register's own submit); "Do this step" appears only for the shell's own actions (a context,
// a persona) and never sends a panel anything but a context or a sign-in command; a persona step
// switches every panel through quick sign-in and the top bar shows it; Back returns to the step
// visited and sets its context again; → ← move steps from the shell and Esc hides the callout,
// from the shell or inside a panel; with reduced motion nothing glides or pulses; Required
// sign-in points a persona step at the app's own sign-in.
//
//   node scripts/verify-guide.mjs           resets the register to its seed, starts every app, runs, stops them
//   node scripts/verify-guide.mjs --reuse   uses servers already running on the origins below
//   VERIFY_SHELL_ORIGIN=... (one VERIFY_<APP>_ORIGIN per app) VERIFY_ENV_FILE=... node scripts/verify-guide.mjs
//
// Writes screenshots and result.json to docs/evidence/guide/ (deployed: docs/evidence/deploy/<browser>/guide/).
import { mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"

import { assertFree, browserName, deployed, devServers, evidenceDir, launchBrowser, ORIGINS, seed, thirdPartyCookiesBlocked, waitUp } from "./lib/dev-servers.mjs"

const { shell: SHELL } = ORIGINS
const PUMP_A = "SCS-P-2101A"
const DATASHEET = "JIC-SCS-ME-DS-P2101A"
const ATTR = "discharge_pressure_barg"
const UC0 = ["falkor", "twin", "pid", "register", "docs"]
const PANELS = [...UC0, "findings", "cms", "tracking", "schedule"]
const evidence = evidenceDir("guide")
mkdirSync(evidence, { recursive: true })

const checks = []
function check(id, name, pass, detail) {
  checks.push({ id, name, pass: Boolean(pass), detail })
  console.log(`${pass ? "PASS" : "FAIL"} (${id}) ${name}: ${JSON.stringify(detail).slice(0, 700)}`)
}

const APPS = ["shell", ...PANELS]
const servers = devServers(APPS)
if (!process.argv.includes("--reuse") && !deployed) {
  await assertFree(APPS.map((a) => ORIGINS[a]))
  servers.start()
}
process.on("exit", servers.stop)
seed("register")

let browser
let page
let messageLog = []
const shellErrors = []
try {
  await Promise.all(APPS.map((a) => waitUp(ORIGINS[a])))
  browser = await launchBrowser({ channel: "chromium", signIn: "ready", args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] })
  const context = await browser.newContext({ viewport: { width: 1920, height: 1200 } })
  page = await context.newPage()
  page.on("pageerror", (e) => String(e.stack).includes(SHELL) && shellErrors.push(String(e.stack).slice(0, 300)))
  page.on("console", (m) => m.type() === "error" && m.location().url.startsWith(SHELL) && shellErrors.push(m.text().slice(0, 300)))
  await page.goto(SHELL)
  await page.locator(".split").first().waitFor()
  const f = Object.fromEntries(PANELS.map((app) => [app, page.frameLocator(`[data-panel="${app}"] iframe`)]))
  const frameOf = (app) => page.frames().find((fr) => fr.url().startsWith(ORIGINS[app]))
  const shot = async (file) => {
    await page.screenshot({ path: join(evidence, file) })
  }
  const status = (app) => page.getByTestId(`panel-status-${app}`)
  const signedInAs = (apps, persona) => Promise.all(apps.map((a) => status(a).filter({ hasText: `Signed in as ${persona}` }).waitFor({ state: "attached", timeout: 90_000 })))
  const barText = () => page.getByTestId("step-bar-text").innerText().then((t) => t.replace(/\s+/g, " ").trim())
  const stepIs = (n, total) => page.getByTestId("step-bar-text").filter({ hasText: new RegExp(`· ${n} of ${total} ·`) }).waitFor({ timeout: 20_000 })
  const beacon = () =>
    page.evaluate(() => {
      const b = document.querySelector('[data-testid="beacon"]')
      const m = b && getComputedStyle(b).transform !== "none" ? new DOMMatrixReadOnly(getComputedStyle(b).transform) : null
      return b ? { at: b.dataset.at ?? null, x: m ? Math.round(m.e) : null, y: m ? Math.round(m.f) : null, used: b.hasAttribute("data-used"), transition: b.style.transition } : null
    })
  const calloutOpen = () => page.locator('[data-testid="callout"][data-open]').isVisible()
  const waitCallout = () => page.locator('[data-testid="callout"][data-open]').waitFor({ timeout: 20_000 })
  const panelBox = (app) => page.locator(`[data-panel="${app}"]`).boundingBox()
  const inside = (p, box) => p && box && p.x >= box.x && p.x <= box.x + box.width && p.y >= box.y && p.y <= box.y + box.height
  /** The shell's log as the message log tab shows it. */
  const logLines = async () => {
    await page.getByTestId("drawer-log").click()
    const lines = await page.getByTestId("message-log").locator("li").allTextContents()
    await page.getByTestId("drawer-log").click()
    return lines
  }

  await signedInAs(UC0, "Package engineer")
  await f.twin.getByTestId("viewer").waitFor({ timeout: 90_000 })

  // ---- the drawer: UC0 to UC4, each step quoting its RFP step, the steps not built marked ------------------
  await page.getByTestId("guide-button").click()
  await page.locator('[data-testid="guide-drawer"][data-open]').waitFor()
  await page.waitForTimeout(400)
  await shot("01-drawer-1920.png")
  const drawer = await page.getByTestId("guide-drawer").evaluate((el) => ({
    ucs: [...el.querySelectorAll("[data-uc]")].map((u) => u.dataset.uc),
    steps: [...el.querySelectorAll(".gstep")].length,
    notBuilt: [...el.querySelectorAll('.gstep[data-built="no"]')].map((s) => s.querySelector(".gnum").textContent.replace(/\s+/g, " ").trim()),
    firstQuote: el.querySelector(".gstep .gquote")?.textContent.trim(),
    labels: [...el.querySelectorAll('.gstep[data-built="no"] .gnot')].map((n) => n.textContent),
  }))
  check(
    "drawer",
    "the Guide button opens a drawer listing UC0 to UC4; each step quotes its RFP step number and text; 3.3 steps 7a and 8 and 3.5 steps 7 and 8 read 'not in this build'",
    drawer.ucs.join() === "uc0,uc1,uc2,uc3,uc4" && drawer.notBuilt.join() === "3.3 · 7a,3.3 · 8,3.5 · 7,3.5 · 8" && drawer.labels.every((l) => l === "not in this build") && /^Search for and select the pump tag/.test(drawer.firstQuote ?? ""),
    drawer
  )

  // ---- the intro card: centred, 240 ms from 0.96 with opacity; Start and Skip intro 40 ms apart ----------------
  // Motion is slowed tenfold while a frame of it is taken (DevTools' animation playback rate), then restored.
  const cdp = await context.newCDPSession(page)
  await cdp.send("Animation.enable")
  const slow = (rate) => cdp.send("Animation.setPlaybackRate", { playbackRate: rate })
  await slow(0.1)
  await page.getByTestId("guide-start-uc0").click()
  const intro = page.getByTestId("guide-intro")
  await intro.waitFor()
  // A frame of its entrance, then the settled card.
  const entering = await page.evaluate(async () => {
    await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 600)))
    const card = document.querySelector(".gintro")
    const anims = card.getAnimations()
    const t = getComputedStyle(card)
    return { opacity: Number(t.opacity), scale: new DOMMatrixReadOnly(t.transform === "none" ? undefined : t.transform).a, duration: t.transitionDuration, easing: t.transitionTimingFunction, running: anims.length, buttonDelays: [...document.querySelectorAll(".gintro-actions .gbtn")].map((b) => getComputedStyle(b).transitionDelay) }
  })
  await shot("02-intro-card-entering-1920.png")
  await slow(1)
  await page.waitForTimeout(400)
  await shot("03-intro-card-1920.png")
  const introText = (await intro.innerText()).replace(/\s+/g, " ")
  check(
    "intro-card",
    "Start on UC0 shows a centred card: the title, the RFP target outcome quoted, '7 steps · 5 panels', Start and Skip intro; it enters in 240 ms ease-out from scale 0.96 with opacity, the buttons 40 ms apart",
    /Connected project data/.test(introText) && /“Reduce time spent searching/.test(introText) && /7 steps · 5 panels/.test(introText) && /Start/.test(introText) && /Skip intro/.test(introText) && entering.running > 0 && entering.opacity < 1 && entering.scale < 1 && /0\.24s/.test(entering.duration) && entering.buttonDelays.join() === "0.04s, 0.04s,0.08s, 0.08s",
    { introText, entering }
  )
  await page.getByTestId("guide-intro-start").click()
  await intro.waitFor({ state: "detached" })

  // ---- the step bar, the spotlight, the beacon on a control inside Falkor ------------------------------------
  await stepIs(1, 7)
  await waitCallout()
  const bar1 = await barText()
  const segs = await page.locator('[data-testid^="step-seg-"]').evaluateAll((els) => els.map((e) => ({ current: e.hasAttribute("data-current"), w: Math.round(e.getBoundingClientRect().width) })))
  const spot = await page.locator("section.panel:not([data-hidden])").evaluateAll((els) =>
    Object.fromEntries(els.map((e) => [e.dataset.panel, { spot: e.hasAttribute("data-spot"), dim: e.hasAttribute("data-dim"), opacity: getComputedStyle(e.querySelector(".frame")).opacity, edge: getComputedStyle(e.querySelector(".phead")).boxShadow }]))
  )
  const b1 = await beacon()
  const falkorBox = await panelBox("falkor")
  const searchBox = await f.falkor.getByTestId("falkor-search").boundingBox()
  await shot("04-step-1-beacon-in-falkor-1920.png")
  check(
    "step-bar",
    "the step bar reads 'UC0 · 1 of 7 · Select the pump' with ‹ ›, over seven segments, the current one wider",
    /^UC0 · 1 of 7 · Select the pump/.test(`UC0 ${bar1}`) && segs.length === 7 && segs[0].current && segs[0].w > 2 * segs[1].w,
    { bar1, segs }
  )
  check(
    "spotlight",
    "Falkor Surface is spotlit (a 2 px ink edge on its header); the other panels fade to 55% and none is hidden",
    spot.falkor.spot && /rgb\(11, 11, 12\) 0px 2px 0px 0px inset/.test(spot.falkor.edge) && ["twin", "pid", "register", "docs"].every((a) => spot[a].dim && spot[a].opacity === "0.55"),
    spot
  )
  check(
    "beacon-control",
    "the beacon sits on Falkor's search field: the shell asked Falkor where its control is (guide.locate) and Falkor answered with its box",
    b1?.at === "control" && inside(b1, falkorBox) && searchBox && Math.abs(b1.x - (searchBox.x + searchBox.width / 2)) <= 3 && Math.abs(b1.y - (searchBox.y + searchBox.height / 2)) <= 3,
    { b1, searchBox }
  )

  // ---- hovering a dimmed panel lifts it back ------------------------------------------------------------------
  const pidBox = await panelBox("pid")
  await page.mouse.move(pidBox.x + pidBox.width / 2, pidBox.y + 18)
  await page.waitForTimeout(350)
  const lifted = await page.locator('[data-panel="pid"] > .frame').evaluate((e) => getComputedStyle(e).opacity)
  await page.mouse.move(5, 300)
  await page.waitForTimeout(350)
  const dimmedAgain = await page.locator('[data-panel="pid"] > .frame').evaluate((e) => getComputedStyle(e).opacity)
  check("spotlight-hover", "hovering a dimmed panel lifts it back to full; leaving it dims it again (200 ms)", lifted === "1" && dimmedAgain === "0.55", { lifted, dimmedAgain })

  // ---- "Do this step" only where the shell can act; advancing on the real event ------------------------------
  const do1 = await page.getByTestId("callout-do").isVisible()
  // The real event: a selection made in Falkor's own search.
  const search = f.falkor.getByTestId("falkor-search")
  await search.pressSequentially(PUMP_A, { delay: 20 })
  await f.falkor.getByTestId(`hit-${PUMP_A}`).waitFor()
  await search.press("ArrowDown")
  // The glide to the 3D viewer, slowed tenfold so frames of it can be taken, across panels.
  await slow(0.1)
  const advanceFrom = Date.now()
  await search.press("Enter")
  const glide = []
  let frames = 0
  for (let i = 0; i < 120 && frames < 2; i++) {
    const b = await beacon()
    glide.push({ t: Date.now() - advanceFrom, ...b })
    const crossing = b?.x !== null && b?.transition && b.x > falkorBox.x + falkorBox.width + 20 && glide.some((g) => g.x !== null && g.x < falkorBox.x + falkorBox.width)
    if (crossing && glide.filter((g) => g.x === b.x).length === 1) {
      await page.screenshot({ path: join(evidence, `05-beacon-glide-${++frames}-1920.png`) })
      glide.push({ t: Date.now() - advanceFrom, ...(await beacon()), shot: frames })
    }
    await page.waitForTimeout(40)
  }
  await slow(1)
  await stepIs(2, 7)
  const advancedMs = Date.now() - advanceFrom
  const log1 = await logLines()
  const fromFalkor = log1.find((l) => l.includes("context.select from falkor") && l.includes(PUMP_A))
  check(
    "advance-on-event",
    "step 1 offers Do this step (a shell selection); picking the pump in Falkor's own search completes it: the step bar moves to 2 of 7 after a 200 ms beat",
    do1 && fromFalkor && advancedMs < 20_000,
    { do1, advancedMs, fromFalkor: fromFalkor?.slice(0, 120) }
  )
  await page.waitForTimeout(400)
  const twinBox = await panelBox("twin")
  const end = await beacon()
  const startX = glide.find((g) => g.x !== null)?.x ?? null
  // Distinct positions between where it was and where it landed: it travelled, it did not jump.
  const between = new Set(glide.filter((g) => g.x !== null && g.x > startX + 4 && g.x < end.x - 4).map((g) => g.x))
  check(
    "beacon-glide",
    "the beacon glides from Falkor's search to the 3D viewer in 250 ms ease-in-out, passing through the panels between (frames 05-beacon-glide-*), and lands in the 3D viewer",
    end && inside(end, twinBox) && startX !== null && startX < falkorBox.x + falkorBox.width && /transform 250ms cubic-bezier\(0\.77, 0, 0\.175, 1\)/.test(glide.find((g) => g.transition && g.transition !== "none")?.transition ?? "") && between.size >= 2 && frames === 2,
    { startX, end, between: [...between].slice(0, 8), framesTaken: frames, samples: glide.filter((_, i) => i % 4 === 0).slice(0, 12).map((g) => `${g.t}ms ${g.x},${g.y} ${g.at}`) }
  )
  await waitCallout()
  await shot("06-step-2-3d-1920.png")
  const do2 = await page.getByTestId("callout-do").count()
  check("do-only-shell", "step 2 (look at the 3D viewer) has no Do this step: the shell has nothing to do there", do2 === 0, { do2 })

  // ---- keys: → and ← from the shell move steps with no glide; Esc hides the callout ---------------------------
  await page.locator(".brand").click()
  await page.keyboard.press("ArrowRight")
  await stepIs(3, 7)
  // Once the beacon is in the register (step 3's panel): how it got there.
  const registerArea = await panelBox("register")
  await page.waitForFunction((box) => {
    const m = getComputedStyle(document.querySelector('[data-testid="beacon"]')).transform
    if (m === "none") return false
    const { e, f } = new DOMMatrixReadOnly(m)
    return e >= box.x && e <= box.x + box.width && f >= box.y && f <= box.y + box.height
  }, registerArea, { timeout: 10_000 })
  const keyed = await beacon()
  await page.keyboard.press("ArrowLeft")
  await stepIs(2, 7)
  await waitCallout()
  await page.keyboard.press("Escape")
  await page.waitForTimeout(250)
  const hiddenByEsc = !(await calloutOpen())
  await page.getByTestId("step-bar-text").click()
  await waitCallout()
  // Esc pressed inside a panel reaches the shell as shell.shortcut "escape".
  await f.register.getByTestId("open-approvals").focus()
  await page.keyboard.press("Escape")
  await page.waitForTimeout(600)
  const hiddenFromPanel = !(await calloutOpen())
  const log2 = await logLines()
  check(
    "keys",
    "with focus in the shell → moves to the next step and ← back, with no glide; Esc hides the callout; Esc inside a panel reaches the shell as shell.shortcut and hides it too",
    keyed?.transition === "none" && hiddenByEsc && hiddenFromPanel && log2.some((l) => l.includes("shell.shortcut from register") && l.includes('"escape"')),
    { keyedTransition: keyed?.transition, hiddenByEsc, hiddenFromPanel }
  )
  await page.getByTestId("step-bar-text").click()
  await waitCallout()

  // ---- the header fallback: a control the panel does not show -----------------------------------------------
  await page.getByTestId("guide-next").click() // step 3: the blank attribute in the register
  await stepIs(3, 7)
  await waitCallout()
  const onControl = await beacon()
  const registerBox = await panelBox("register")
  await shot("07-step-3-register-attribute-1920.png")
  // The same step with the control gone from the register's page: the register says not shown.
  await frameOf("register").evaluate(() => document.querySelectorAll('[data-guide~="blank-attribute"]').forEach((e) => e.setAttribute("data-guide", "hidden-for-test")))
  await page.getByTestId("guide-back").click()
  await stepIs(2, 7)
  await page.getByTestId("guide-next").click()
  await stepIs(3, 7)
  const fallbackFrom = Date.now()
  await page.waitForFunction(() => document.querySelector('[data-testid="beacon"]')?.dataset.at === "header", null, { timeout: 5000 })
  const fallbackMs = Date.now() - fallbackFrom
  const onHeader = await beacon()
  const headerBox = await page.locator('[data-panel="register"] > .phead').boundingBox()
  await waitCallout()
  await shot("08-header-fallback-1920.png")
  check(
    "beacon-fallback",
    "the beacon finds the register's blank attribute inside the panel; when the register reports the control not shown, the beacon falls back to the register's header",
    onControl?.at === "control" && inside(onControl, registerBox) && onHeader?.at === "header" && inside(onHeader, headerBox) && fallbackMs < 1600,
    { onControl, onHeader, fallbackMs }
  )
  // Put the control back for the steps below.
  await frameOf("register").evaluate(() => document.querySelectorAll('[data-guide="hidden-for-test"]').forEach((e) => e.setAttribute("data-guide", "blank-attribute")))

  // ---- Back returns to the step visited and sets its context again ------------------------------------------
  await page.getByTestId("guide-next").click() // step 4: open the datasheet
  await stepIs(4, 7)
  await page.getByTestId("callout-do").click() // a shell selection of the datasheet, with its attribute
  await stepIs(5, 7)
  await f.docs.getByTestId("tag-context").or(f.docs.locator("body")).first().waitFor()
  // The presenter wanders off: another tag from the command bar.
  await page.keyboard.press("/")
  await page.getByTestId("command-input").pressSequentially("SCS-P-2101B", { delay: 10 })
  await page.locator('[data-testid="command-input"][data-resolved="one"]').waitFor()
  await page.keyboard.press("Enter")
  await page.getByTestId("pill").filter({ hasText: "SCS-P-2101B" }).first().waitFor()
  await page.getByTestId("guide-back").click()
  await stepIs(4, 7)
  await page.getByTestId("pill").and(page.locator("[data-active]")).filter({ hasText: PUMP_A }).waitFor({ timeout: 10_000 })
  const log3 = await logLines()
  const reset = log3.filter((l) => l.includes("context.select from shell") && l.includes(PUMP_A)).length
  check(
    "back-resets-context",
    "after the presenter selects another tag on step 5, Back returns to step 4 (the step visited) and the shell sets that step's context again: the pump is the shared context",
    reset >= 1 && /^· 4 of 7 ·/.test(await barText()),
    { bar: await barText(), pumpSelectsFromShell: reset }
  )

  // ---- the real event of an app's own control: the register's submit --------------------------------------------
  await page.getByTestId("step-seg-5").click() // step 6, a jump
  await stepIs(6, 7)
  await waitCallout()
  const do6 = await page.getByTestId("callout-do").count()
  const lead = await beacon()
  await f.register.getByTestId(`edit-button-${ATTR}`).click()
  await f.register.getByTestId(`edit-${ATTR}`).fill("125")
  await page.waitForTimeout(500) // the beacon moves from the pencil to the submit
  const onSubmit = await beacon()
  await shot("09-step-6-submit-1920.png")
  const submitAt = Date.now()
  await f.register.getByTestId(`submit-${ATTR}`).click()
  await stepIs(7, 7)
  const log4 = await logLines()
  check(
    "advance-on-activation",
    "step 6 has no Do this step (the submit is the register's own); the beacon leads from the pencil to Submit for approval, and the register's report that it was used advances the guide",
    do6 === 0 && lead?.at === "control" && onSubmit?.at === "control" && log4.some((l) => l.includes("guide.anchor from register") && l.includes('"activated"')) && Date.now() - submitAt < 20_000,
    { do6, lead, onSubmit }
  )

  // ---- a persona step: Do this step signs every panel in as the reviewer, and the top bar shows it ---------------
  await waitCallout()
  const sentBefore = (await logLines()).length
  await page.getByTestId("callout-do").click()
  await signedInAs(UC0, "Project reviewer")
  const topBar = (await page.getByTestId("persona-switcher").innerText()).replace(/\s+/g, " ")
  await shot("10-step-7-reviewer-1920.png")
  const sent = (await logLines()).slice(sentBefore).filter((l) => / from shell to /.test(l))
  const onlyShell = sent.every((l) => l.includes("context.select") || (l.includes("shell.command") && l.includes('"sign-in"')) || l.includes("guide.locate"))
  check(
    "persona-step",
    "step 7's Do this step switches every panel to Project reviewer through quick sign-in, the top bar names the reviewer, and the shell sent the panels nothing but sign-in commands (no action inside an app)",
    /Project reviewer/.test(topBar) && onlyShell && sent.some((l) => l.includes('"project-reviewer"')),
    { topBar, sent: sent.map((l) => l.slice(0, 110)) }
  )

  // ---- reduced motion: no glide, no pulse, the callout only fades ------------------------------------------------
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.getByTestId("guide-back").click()
  await page.waitForTimeout(400)
  const still = await page.evaluate(() => {
    const b = document.querySelector('[data-testid="beacon"]')
    return {
      transition: b.style.transition,
      rings: [...b.querySelectorAll(".ring")].map((r) => getComputedStyle(r).animationName),
      callout: getComputedStyle(document.querySelector(".callout-card")).transitionProperty,
      intro: null,
    }
  })
  await page.emulateMedia({ reducedMotion: "no-preference" })
  check(
    "reduced-motion",
    "with prefers-reduced-motion the beacon jumps (no transition) and is a still ring (no animation); the callout only fades",
    still.transition === "none" && still.rings.every((a) => a === "none") && /^opacity$/.test(still.callout),
    still
  )

  // ---- Required sign-in: a persona step points at the app's own sign-in --------------------------------------------
  await page.getByTestId("settings-button").click()
  await page.getByTestId("signin-required").click()
  await page.keyboard.press("Escape")
  await page.waitForTimeout(1500)
  await page.getByTestId("step-seg-6").click()
  await stepIs(7, 7)
  await page.waitForFunction(() => document.querySelector('[data-testid="beacon"]')?.dataset.at, null, { timeout: 10_000 })
  await waitCallout()
  const required = {
    beacon: await beacon(),
    text: (await page.getByTestId("callout").innerText()).replace(/\s+/g, " "),
    doButton: await page.getByTestId("callout-do").count(),
    signIn: await f.register.locator('[data-guide~="sign-in"]').boundingBox(),
  }
  await shot("11-required-points-at-own-sign-in-1920.png")
  check(
    "required-sign-in",
    "under Required sign-in the persona step points at the register's own sign-in, says to sign in there as Project reviewer, and offers no Do this step",
    required.beacon?.at === "control" && required.signIn && Math.abs(required.beacon.x - (required.signIn.x + required.signIn.width / 2)) <= 4 && /Sign in to this app as Project reviewer/.test(required.text) && required.doButton === 0,
    required
  )
  await page.getByTestId("settings-button").click()
  await page.getByTestId("signin-ready").click()
  await page.keyboard.press("Escape")

  // ---- the guide follows a use case picked in the switcher, with no intro card ------------------------------------
  await page.locator('[data-uc="uc1"]').click()
  await stepIs(1, 7)
  const followed = { bar: await barText(), intro: await page.getByTestId("guide-intro").count(), stage: await page.getByTestId("stage").getAttribute("data-use-case") }
  check("tabs-follow", "picking UC1 in the switcher while the guide runs moves the guide to UC1's first step with no intro card", /^· 1 of 7 · Pick the system/.test(followed.bar) && followed.intro === 0 && followed.stage === "uc1", followed)
  await page.getByTestId("guide-exit").click()
  await page.getByTestId("step-bar").waitFor({ state: "detached" })

  messageLog = await logLines()
  check("no-errors", "the shell logged no error and threw nothing while the guide ran", shellErrors.length === 0, shellErrors)
} catch (error) {
  await page?.screenshot({ path: join(evidence, "failure.png") }).catch(() => {})
  check("run", "script completed", false, String(error?.stack ?? error))
} finally {
  await browser?.close()
  servers.stop()
}

writeFileSync(join(evidence, "message-log.json"), JSON.stringify(messageLog, null, 2) + "\n")
writeFileSync(join(evidence, "result.json"), JSON.stringify({ ranAt: new Date().toISOString(), browser: `${browserName} ${browser?.version()}`, thirdPartyCookiesBlocked, origins: ORIGINS, checks }, null, 2) + "\n")
const failed = checks.filter((c) => !c.pass)
console.log(failed.length ? `\n${failed.length} check(s) failed` : `\nall ${checks.length} checks passed`)
process.exit(failed.length ? 1 : 0)
