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
  /**
   * The 3D viewer has drawn its final frame. In software WebGL it draws for seconds after a flight;
   * a shot before that catches its frame half drawn: the chips' fills with no text on them (07).
   */
  const twinDrawn = () => frameOf("twin")?.evaluate(() => Promise.race([window.capitcalcTwin?.drawn(), new Promise((r) => setTimeout(r, 30_000))]))
  /**
   * The 3D viewer's dark focus chip as a screenshot shows it: the chip's fill (its left padding),
   * how many of its pixels are text (far from the fill), and the text's contrast with the fill
   * (WCAG ratio, of the brightest tenth of the text pixels).
   */
  const focusChipLook = async () => {
    const iframe = page.locator('[data-panel="twin"] iframe')
    const box = await iframe.boundingBox()
    const scale = await iframe.evaluate((el) => new DOMMatrixReadOnly(getComputedStyle(el).transform === "none" ? undefined : getComputedStyle(el).transform).a)
    const chip = await frameOf("twin").evaluate(() => {
      const r = document.querySelector('[data-testid="focus-chip"]').getBoundingClientRect()
      return { x: r.x, y: r.y, w: r.width, h: r.height }
    })
    const png = await page.screenshot()
    const at = { x: box.x + chip.x * scale, y: box.y + chip.y * scale, w: chip.w * scale, h: chip.h * scale }
    return page.evaluate(
      async ([b64, at]) => {
        const img = new Image()
        img.src = `data:image/png;base64,${b64}`
        await img.decode()
        const g = new OffscreenCanvas(img.width, img.height).getContext("2d")
        g.drawImage(img, 0, 0)
        const lum = ([r, gr, b]) => [r, gr, b].map((v) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0)
        const fill = [...g.getImageData(Math.round(at.x + 3), Math.round(at.y + at.h / 2), 1, 1).data.slice(0, 3)]
        const d = g.getImageData(Math.round(at.x), Math.round(at.y), Math.round(at.w), Math.round(at.h)).data
        const text = []
        for (let i = 0; i < d.length; i += 4) if (Math.abs(d[i] - fill[0]) + Math.abs(d[i + 1] - fill[1]) + Math.abs(d[i + 2] - fill[2]) > 90) text.push(lum([d[i], d[i + 1], d[i + 2]]))
        text.sort((a, b) => b - a)
        const bright = text.length ? text[Math.floor(text.length / 10)] : lum(fill)
        return { fill, textPx: text.length, contrast: +((bright + 0.05) / (lum(fill) + 0.05)).toFixed(2) }
      },
      [png.toString("base64"), at]
    )
  }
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
    ucs: [...el.querySelectorAll("[data-guide-uc]")].map((u) => u.dataset.guideUc),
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
  await page.getByTestId("guide-start-uc0").click()
  const intro = page.getByTestId("guide-intro")
  await intro.waitFor()
  // A frame of its entrance: its running transitions held at 80 ms of 240 (the buttons, 40 ms later, at 40), then let go.
  const entering = await page.evaluate(() => {
    const card = document.querySelector(".gintro")
    const anims = [card, ...document.querySelectorAll(".gintro-actions .gbtn")].flatMap((el) => el.getAnimations())
    for (const a of anims) {
      a.pause()
      a.currentTime = 80
    }
    const t = getComputedStyle(card)
    return { opacity: Number(t.opacity), scale: new DOMMatrixReadOnly(t.transform === "none" ? undefined : t.transform).a, duration: t.transitionDuration, easing: t.transitionTimingFunction, running: anims.length, buttonDelays: [...document.querySelectorAll(".gintro-actions .gbtn")].map((b) => getComputedStyle(b).transitionDelay) }
  })
  await shot("02-intro-card-entering-1920.png")
  await page.evaluate(() => document.querySelectorAll(".gintro, .gintro-actions .gbtn").forEach((el) => el.getAnimations().forEach((a) => a.play())))
  await page.waitForTimeout(400)
  await shot("03-intro-card-1920.png")
  const introText = (await intro.innerText()).replace(/\s+/g, " ")
  check(
    "intro-card",
    "Start on UC0 shows a centred card: the title, the RFP target outcome quoted, '7 steps · 5 panels', Start and Skip intro; it enters in 240 ms ease-out from scale 0.96 with opacity, the buttons 40 ms apart",
    /Connected project data/.test(introText) && /“Reduce time spent searching/.test(introText) && /7 steps · 5 panels/.test(introText) && /Start/.test(introText) && /Skip intro/.test(introText) && entering.running > 0 && entering.opacity < 1 && entering.scale < 1 && /0\.24s/.test(entering.duration) && entering.buttonDelays[0] === "0.04s, 0.04s" && /^0\.08s/.test(entering.buttonDelays[1]),
    { introText, entering }
  )
  await page.getByTestId("guide-intro-start").click()
  await intro.waitFor({ state: "detached" })

  // ---- the step bar, the spotlight, the beacon on a control inside Falkor ------------------------------------
  await stepIs(1, 7)
  await waitCallout()
  await page.mouse.move(60, 24, { steps: 4 }) // over the top bar: no panel is hovered
  await page.waitForFunction(() => [...document.querySelectorAll("section.panel[data-dim]:not([data-hidden]) > .frame")].every((f) => getComputedStyle(f).opacity === "0.55"), null, { timeout: 5000 }).catch(() => {})
  const bar1 = await barText()
  const segs = await page.locator('[data-testid^="step-seg-"]').evaluateAll((els) => els.map((e) => ({ current: e.hasAttribute("data-current"), w: Math.round(e.getBoundingClientRect().width) })))
  const spot = await page.locator("section.panel:not([data-hidden])").evaluateAll((els) =>
    Object.fromEntries(els.map((e) => [e.dataset.panel, { spot: e.hasAttribute("data-spot"), dim: e.hasAttribute("data-dim"), opacity: getComputedStyle(e.querySelector(".frame")).opacity, edge: getComputedStyle(e.querySelector(".phead")).boxShadow }]))
  )
  const b1 = await beacon()
  const falkorBox = await panelBox("falkor")
  // Where the control is on the page: its box inside Falkor's frame, through the frame's scale (the
  // frame is scaled to fit its slot, which Playwright's own boxes for a cross-site frame leave out).
  const centreOf = async (app, selector) => {
    const inner = await frameOf(app).evaluate((sel) => {
      const r = document.querySelector(sel)?.getBoundingClientRect()
      return r ? { x: r.x + r.width / 2, y: r.y + r.height / 2 } : null
    }, selector)
    const frame = await page.locator(`[data-panel="${app}"] iframe`).evaluate((el) => ({ x: el.getBoundingClientRect().x, y: el.getBoundingClientRect().y, scale: el.getBoundingClientRect().width / el.offsetWidth }))
    return inner && { x: frame.x + inner.x * frame.scale, y: frame.y + inner.y * frame.scale, scale: frame.scale }
  }
  const searchBox = await centreOf("falkor", '[data-guide~="search"]')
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
    b1?.at === "control" && inside(b1, falkorBox) && searchBox && Math.abs(b1.x - searchBox.x) <= 3 && Math.abs(b1.y - searchBox.y) <= 3,
    { b1, searchBox }
  )

  // ---- hovering a dimmed panel lifts it back ------------------------------------------------------------------
  // The hover reaches the shell's page a frame or two late while the 3D viewer renders in software here: wait for the state, then read it.
  const pidBox = await panelBox("pid")
  const pidOpacity = (want) => page.waitForFunction((w) => getComputedStyle(document.querySelector('[data-panel="pid"] > .frame')).opacity === w, want, { timeout: 5000 }).then(() => want, () => null)
  await page.mouse.move(pidBox.x + pidBox.width / 2, pidBox.y + 18, { steps: 4 })
  const lifted = await pidOpacity("1")
  await page.mouse.move(60, 24, { steps: 4 })
  const dimmedAgain = await pidOpacity("0.55")
  const fade = await page.locator('[data-panel="pid"] > .frame').evaluate((e) => `${getComputedStyle(e).transitionProperty} ${getComputedStyle(e).transitionDuration}`)
  check("spotlight-hover", "hovering a dimmed panel lifts it back to full; leaving it dims it again, an opacity change of 200 ms", lifted === "1" && dimmedAgain === "0.55" && fade === "opacity 0.2s", { lifted, dimmedAgain, fade })

  // ---- "Do this step" only where the shell can act; advancing on the real event ------------------------------
  const do1 = await page.getByTestId("callout-do").isVisible()
  // The real event: a selection made in Falkor's own search.
  const search = f.falkor.getByTestId("falkor-search")
  await search.pressSequentially(PUMP_A, { delay: 20 })
  await f.falkor.getByTestId(`hit-${PUMP_A}`).waitFor()
  await search.press("ArrowDown")
  // The glide to the 3D viewer: once it starts, held at 40% and 70% of its 250 ms for a frame each, then let go.
  const advanceFrom = Date.now()
  await search.press("Enter")
  await page.waitForFunction(() => document.querySelector('[data-testid="beacon"]').getAnimations().some((a) => a.transitionProperty === "transform"), null, { timeout: 30_000, polling: "raf" })
  const glide = []
  for (const [i, at] of [100, 175].entries()) {
    glide.push(
      await page.evaluate((t) => {
        const b = document.querySelector('[data-testid="beacon"]')
        // The same glide for both frames, even if the beacon is retargeted meanwhile.
        const a = (window.__glide ??= b.getAnimations().find((x) => x.transitionProperty === "transform"))
        if (!a) return null
        a.pause()
        a.currentTime = t
        const m = new DOMMatrixReadOnly(getComputedStyle(b).transform)
        const kf = a.effect.getKeyframes()
        const ends = kf.map((k) => new DOMMatrixReadOnly(k.transform))
        return { t, x: Math.round(m.e), y: Math.round(m.f), from: { x: Math.round(ends[0].e), y: Math.round(ends[0].f) }, to: { x: Math.round(ends.at(-1).e), y: Math.round(ends.at(-1).f) }, duration: a.effect.getTiming().duration, easing: getComputedStyle(b).transitionTimingFunction }
      }, at)
    )
    await page.screenshot({ path: join(evidence, `05-beacon-glide-${i + 1}-1920.png`) })
  }
  await page.evaluate(() => {
    document.querySelector('[data-testid="beacon"]').getAnimations().forEach((a) => a.playState === "paused" && a.play())
  })
  await stepIs(2, 7)
  const advancedMs = Date.now() - advanceFrom
  const log1 = await logLines()
  const fromFalkor = log1.find((l) => l.includes("context.select from falkor") && l.includes(PUMP_A))
  check(
    "advance-on-event",
    "step 1 offers Do this step (a shell selection); picking the pump in Falkor's own search completes it: the step bar moves to 2 of 7 (200 ms after the shell sees Falkor's selection; advancedMs includes the held glide frames)",
    do1 && fromFalkor,
    { do1, advancedMs, fromFalkor: fromFalkor?.slice(0, 120) }
  )
  await page.waitForFunction(() => document.querySelector('[data-testid="beacon"]').getAnimations().length === 0, null, { timeout: 10_000 })
  const twinBox = await panelBox("twin")
  const end = await beacon()
  const [g40, g70] = glide
  const onLine = (g) => g && g.x > Math.min(g.from.x, g.to.x) && g.x < Math.max(g.from.x, g.to.x)
  check(
    "beacon-glide",
    "the beacon glides from Falkor's search to the 3D viewer in 250 ms ease-in-out: held at 40% and 70% it is between the two, out of Falkor at 70% (frames 05-beacon-glide-1 and -2), and it lands in the 3D viewer",
    end && inside(end, twinBox) && g40 && g70 && inside(g40.from, falkorBox) && onLine(g40) && onLine(g70) && g70.x > falkorBox.x + falkorBox.width && g40.duration === 250 && g40.easing === "cubic-bezier(0.77, 0, 0.175, 1)",
    { glide, end }
  )
  await waitCallout()
  await twinDrawn()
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
  const registerBox = await panelBox("register")
  // Once the beacon has landed in the register's body (step 3's control), not on its way there.
  await page
    .waitForFunction(
      (box) => {
        const b = document.querySelector('[data-testid="beacon"]')
        const m = getComputedStyle(b).transform
        if (m === "none" || b.getAnimations().length) return false
        const { e, f } = new DOMMatrixReadOnly(m)
        return b.dataset.at === "control" && e >= box.x && e <= box.x + box.width && f >= box.y + 40 && f <= box.y + box.height
      },
      registerBox,
      { timeout: 10_000 }
    )
    .catch(() => {})
  const onControl = await beacon()
  await twinDrawn()
  await shot("07-step-3-register-attribute-1920.png")
  // ---- a dimmed panel is the same panel at lower emphasis: its dark focus chip fades, its text stays -------------
  const dimLook = await focusChipLook()
  const twinOpacity = () => page.evaluate(() => getComputedStyle(document.querySelector('[data-panel="twin"] > .frame')).opacity)
  const twinHead = await panelBox("twin")
  await page.mouse.move(twinHead.x + twinHead.width / 2, twinHead.y + 12, { steps: 4 }) // its header: hovering lifts it
  await page.waitForFunction(() => getComputedStyle(document.querySelector('[data-panel="twin"] > .frame')).opacity === "1", null, { timeout: 5000 }).catch(() => {})
  const litOpacity = await twinOpacity()
  const litLook = await focusChipLook()
  await page.mouse.move(60, 24, { steps: 4 })
  await page.waitForFunction(() => getComputedStyle(document.querySelector('[data-panel="twin"] > .frame')).opacity === "0.55", null, { timeout: 5000 }).catch(() => {})
  const card = (await page.locator('[data-panel="twin"]').evaluate((el) => getComputedStyle(el).backgroundColor)).match(/\d+/g).map(Number)
  const faded = litLook.fill.map((v, i) => Math.round(0.55 * v + 0.45 * card[i]))
  check(
    "dim-fades",
    "a dimmed panel is the same panel at 55% (shot 07): the 3D viewer's dark focus chip reads as its lit colour faded over the card, not a flat block painted over it, and keeps its text, at a contrast of about 3:1 (2.8 or more)",
    litOpacity === "1" && dimLook.fill.every((v, i) => Math.abs(v - faded[i]) <= 12) && dimLook.textPx >= 0.6 * litLook.textPx && dimLook.contrast >= 2.8,
    { dim: dimLook, lit: litLook, expectedDimFill: faded, litOpacity }
  )
  // The same step with the control gone from the register's page: the register says not shown.
  await frameOf("register").evaluate(() => document.querySelectorAll('[data-guide~="blank-attribute"]').forEach((e) => e.setAttribute("data-guide", "hidden-for-test")))
  await page.getByTestId("guide-back").click()
  await stepIs(2, 7)
  await page.getByTestId("guide-next").click()
  await stepIs(3, 7)
  const fallbackFrom = Date.now()
  await page.waitForFunction(() => document.querySelector('[data-testid="beacon"]')?.dataset.at === "header", null, { timeout: 5000 })
  const fallbackMs = Date.now() - fallbackFrom
  // Once its glide to the header has ended.
  await page.waitForFunction(() => document.querySelector('[data-testid="beacon"]').getAnimations().length === 0, null, { timeout: 5000 })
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
  await page.getByRole("button", { name: "UC1 Completions" }).click()
  await stepIs(1, 7)
  const followed = { bar: await barText(), intro: await page.getByTestId("guide-intro").count(), stage: await page.getByTestId("stage").getAttribute("data-use-case") }
  check("tabs-follow", "picking UC1 in the switcher while the guide runs moves the guide to UC1's first step with no intro card", /^· 1 of 7 · Pick the system/.test(followed.bar) && followed.intro === 0 && followed.stage === "uc1", followed)
  await page.getByTestId("guide-exit").click()
  await page.getByTestId("step-bar").waitFor({ state: "detached" })

  // ---- a use case opens on its own context: its last one, else its story's start; the guide's step 1 the same --------
  const current = () => page.getByTestId("pill").and(page.locator("[data-active]")).innerText().then((t) => t.replace(/\s+/g, " ").trim(), () => "")
  const contextIs = (id) => page.getByTestId("pill").and(page.locator("[data-active]")).filter({ hasText: id }).waitFor({ timeout: 15_000 }).then(() => true, () => false)
  const tab = async (uc) => {
    await page.locator(`[data-uc="${uc}"]`).click()
    await page.getByTestId("stage").and(page.locator(`[data-use-case="${uc}"]`)).waitFor()
  }
  const opening = {}
  await tab("uc3")
  opening.uc3 = (await contextIs("SCS-P-2101B")) && (await current())
  await tab("uc4") // shot 59: UC4 opened on UC3's pump and its pending approval
  opening.uc4 = (await contextIs("SCS-PM-2101R")) && (await current())
  opening.uc4Register = await f.register
    .getByTestId("detail-tag")
    .filter({ hasText: "SCS-PM-2101R" })
    .waitFor({ timeout: 30_000 })
    .then(() => "SCS-PM-2101R", () => f.register.getByTestId("detail-tag").textContent({ timeout: 1000 }).catch(() => null))
  await tab("uc3")
  opening.uc3Again = (await contextIs("SCS-P-2101B")) && (await current())
  await page.getByTestId("guide-button").click()
  await page.getByTestId("guide-start-uc4").click()
  await page.getByTestId("guide-intro-start").click()
  await stepIs(1, 6)
  opening.guideUc4 = (await contextIs("SCS-PM-2101R")) && (await current())
  await page.getByTestId("guide-exit").click()
  await page.getByTestId("step-bar").waitFor({ state: "detached" })
  check(
    "own-context",
    "each use case opens on its own context, sent from the shell as a context.select: UC3 on its story's pump B; UC4 on its replacement motor, in the register too, not on UC3's pump (tour shot 59); UC3 again on its own last context; the guide's UC4 step 1 on the motor, as the switcher",
    /SCS-P-2101B/.test(opening.uc3 || "") && /SCS-PM-2101R/.test(opening.uc4 || "") && opening.uc4Register === "SCS-PM-2101R" && /SCS-P-2101B/.test(opening.uc3Again || "") && /SCS-PM-2101R/.test(opening.guideUc4 || ""),
    opening
  )

  // ---- at 1920 the top bar keeps two Recent pills whole beside a long context, with a guide running ----------------
  await tab("uc1")
  for (const tag of ["SCS-PT-1191A", PUMP_A]) {
    await page.locator(".brand").click()
    await page.keyboard.press("/")
    await page.getByTestId("command-input").pressSequentially(tag, { delay: 10 })
    await page.locator('[data-testid="command-input"][data-resolved="one"]').waitFor()
    await page.keyboard.press("Enter")
    await contextIs(tag)
  }
  await page.getByTestId("guide-button").click()
  await page.getByTestId("guide-start-uc1").click()
  await page.getByTestId("guide-intro-start").click()
  await stepIs(1, 7)
  await page.getByTestId("callout-do").click() // system 21 Liquid Pumping, the longest context of the stories' first steps
  await contextIs("21 Liquid Pumping")
  await page.mouse.move(60, 24)
  await page.waitForTimeout(400)
  const room = await page.evaluate(() => {
    const group = document.querySelector('[data-testid="recent-pills"]').getBoundingClientRect()
    const pills = [...document.querySelectorAll('[data-testid="recent-pills"] [data-testid="pill"]')].map((p) => {
      const r = p.getBoundingClientRect()
      return { text: p.textContent.replace(/\s+/g, " ").trim(), whole: r.top >= group.top - 1 && r.bottom <= group.bottom + 1 && r.right <= group.right + 0.5 }
    })
    const field = document.querySelector('[data-testid="command-input"]')
    const label = document.createRange()
    const button = document.querySelector('[data-testid="guide-button"]')
    label.selectNodeContents([...button.childNodes].find((n) => n.nodeType === 3 && n.textContent.trim()))
    const text = label.getBoundingClientRect()
    const dot = button.querySelector("i")?.getBoundingClientRect()
    // The wording the field's width chose: whole inside the field, and the keycap inside the bar.
    const words = [...document.querySelectorAll('[data-testid="command-placeholder"] > span')].find((s) => s.getClientRects().length)
    const fits = words.getBoundingClientRect().right <= field.getBoundingClientRect().right
    const keycapInside = document.querySelector('[data-testid="command-key"]').getBoundingClientRect().right <= document.querySelector(".cmd").getBoundingClientRect().right
    return { pills, dotClearOfLabel: !!dot && (dot.right <= text.left || dot.left >= text.right || dot.bottom <= text.top || dot.top >= text.bottom), placeholder: words.textContent, placeholderWhole: fits, keycapInside }
  })
  await page.screenshot({ path: join(evidence, "12-top-bar-recent-1920.png"), clip: { x: 0, y: 0, width: 1920, height: 48 } })
  await page.getByTestId("guide-exit").click()
  await page.getByTestId("step-bar").waitFor({ state: "detached" })
  check(
    "top-bar-room",
    "at 1920 in Ready sign-in, with system 21 Liquid Pumping as the context and a guide running, the top bar shows both Recent pills whole (SCS-P-2101A, SCS-PT-1191A), the field's placeholder whole, the shortcut's keycap inside the bar, and the Guide button's running dot clear of its label (shot 12)",
    room.pills.length === 2 && room.pills.every((p) => p.whole) && room.placeholderWhole && room.keycapInside && room.dotClearOfLabel,
    room
  )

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
