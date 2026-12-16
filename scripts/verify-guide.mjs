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
// Then the two ways it runs. Hands-on: the ask, a beacon that moves only where a click is wanted, no
// strong button on an action step, a wrong selection named and put back, a hint after 20 s, and the
// app's own control pressed through guide.perform (UC4's late-material overlay). Autoplay: every use
// case played with nobody at the machine, with no write request leaving for any source app; each
// turn moving on by itself as skipped; and what pauses, holds and engages it.
//
//   node scripts/verify-guide.mjs           resets the register to its seed, starts every app, runs, stops them
//   node scripts/verify-guide.mjs --reuse   uses servers already running on the origins below
//   VERIFY_SHOTS_DIR=...                    also keeps a screenshot of every step Autoplay plays, 37 of them, there
//   VERIFY_SHELL_ORIGIN=... (one VERIFY_<APP>_ORIGIN per app) VERIFY_ENV_FILE=... node scripts/verify-guide.mjs
//
// Writes screenshots and result.json to docs/evidence/guide/ (deployed: docs/evidence/deploy/<browser>/guide/).
import { mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"

import { GUIDE, runnable } from "../apps/shell/lib/guide.ts"
import { planOf } from "../apps/shell/lib/play.ts"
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
  // The search index's first answer is a failure, as a deployed one was once: the shell asks again by itself.
  let indexAsked = 0
  await page.route("**/api/backbone", (route) => (++indexAsked === 1 ? route.fulfill({ status: 502, json: { error: "the backbone is unavailable" } }) : route.continue()))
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
  /** A box inside an app's frame, on the page: through the frame's scale, which Playwright leaves out. */
  const boxIn = async (app, selector) => {
    const b = await frameOf(app).evaluate((sel) => {
      const r = document.querySelector(sel)?.getBoundingClientRect()
      return r && r.width ? { x: r.x, y: r.y, w: r.width, h: r.height } : null
    }, selector)
    const frame = await page.locator(`[data-panel="${app}"] iframe`).evaluate((el) => ({ x: el.getBoundingClientRect().x, y: el.getBoundingClientRect().y, k: el.getBoundingClientRect().width / el.offsetWidth }))
    return b && { left: frame.x + b.x * frame.k, top: frame.y + b.y * frame.k, right: frame.x + (b.x + b.w) * frame.k, bottom: frame.y + (b.y + b.h) * frame.k }
  }
  const boxOf = (selector) => page.locator(selector).first().evaluate((el) => { const r = el.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom } })
  const covers = (a, b) => !!a && !!b && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom
  const ringBox = (b) => ({ left: b.x - 11, top: b.y - 11, right: b.x + 11, bottom: b.y + 11 })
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
  await page.getByTestId("command-input").fill(PUMP_A)
  const found = await page.locator('[data-testid="command-input"][data-resolved="one"]').waitFor({ timeout: 20_000 }).then(() => true, () => false)
  await page.getByTestId("command-input").fill("")
  check("search-retries", "when the first answer for the search index is a 502, the shell asks again by itself and the command bar finds a tag with no reload", found && indexAsked >= 2, { found, indexAsked })
  shellErrors.splice(0, shellErrors.length, ...shellErrors.filter((e) => !/502/.test(e)))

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

  // ---- "Do it for me" only where the guide can act; advancing on the real event ------------------------------
  const do1 = await page.getByTestId("callout-do").isVisible()
  // The real event: a selection made in Falkor's own search.
  const search = f.falkor.getByTestId("falkor-search")
  await search.pressSequentially(PUMP_A, { delay: 20 })
  await f.falkor.getByTestId(`hit-${PUMP_A}`).waitFor()
  const hits = { hit: await boxIn("falkor", `[data-testid="hit-${PUMP_A}"]`), callout: await boxOf(".callout-card") }
  await shot("28-step-1-search-result-clear-1920.png")
  check("callout-clear-of-matches", "Falkor's matches open under its search field with the callout beside the field, not over them", hits.hit && !covers(hits.hit, hits.callout), hits)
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
    "step 1 offers Do it for me (a shell selection); picking the pump in Falkor's own search completes it: the step bar moves to 2 of 7 (200 ms after the shell sees Falkor's selection; advancedMs includes the held glide frames)",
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
  check("do-only-shell", "step 2 (look at the 3D viewer) has no Do it for me: there is nothing to do there", do2 === 0, { do2 })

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
  await f.docs.getByTestId(`highlight-${ATTR}`).waitFor()
  await waitCallout()
  await page.waitForTimeout(600) // the beacon's glide
  const value = { mark: await boxIn("docs", `[data-testid="highlight-${ATTR}"]`), ring: await beacon() }
  await shot("29-step-5-value-readable-1920.png")
  check("look-ring-beside", "on the datasheet's value the ring stands beside the marked value, not over it", value.ring?.at === "control" && !covers(value.mark, ringBox(value.ring)), value)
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
  // As high as most screens: the register shows three attributes, and no pencil whole once it has answered.
  await page.setViewportSize({ width: 1920, height: 1080 })
  await page.waitForTimeout(800)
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
  const answerShown = f.register.getByTestId("submit-result").filter({ hasText: "Submitted for approval" })
  await answerShown.waitFor()
  await page.getByTestId("callout-ask").filter({ hasText: "See what iPIMS Asset Register answered" }).waitFor()
  await page.waitForTimeout(3000) // long past the 200 ms a step used to move on after
  const wait = { bar: await barText(), next: await page.getByTestId("callout-next").innerText(), answer: await boxIn("register", '[data-testid="submit-result"]'), callout: await boxOf(".callout-card"), ring: await beacon() }
  await shot("30-step-6-answer-stays-1920.png")
  check(
    "write-answer-stays",
    "after Submit for approval the guide stays on step 6 until Next: its callout says to see what the register answered, beside the register's own 'Submitted for approval', and neither it nor the ring covers any of it",
    /^· 6 of 7/.test(wait.bar) && wait.next === "Next" && wait.answer && !covers(wait.answer, wait.callout) && wait.ring?.at === "control" && !covers(wait.answer, ringBox(wait.ring)),
    wait
  )
  await page.getByTestId("callout-next").click()
  await stepIs(7, 7)
  await waitCallout()
  await page.waitForTimeout(800)
  const kept = { before: wait.answer, now: await boxIn("register", '[data-testid="submit-result"]') }
  const list = await frameOf("register").evaluate(() => {
    let el = document.querySelector('[data-testid="submit-result"]')
    const r = el.getBoundingClientRect()
    while ((el = el.parentElement) && !(el.scrollHeight > el.clientHeight && /auto|scroll/.test(getComputedStyle(el).overflowY)));
    const p = el.getBoundingClientRect()
    return { h: Math.round(r.height), seen: Math.round(Math.min(r.bottom, p.bottom) - Math.max(r.top, p.top)) }
  })
  check("answer-not-scrolled-away", "at 1920x1080 step 7 points at the pencil nearest to what is in view: the register scrolls by no more than that takes, and at least two thirds of its 'Submitted for approval' stays on screen", list.seen >= (2 / 3) * list.h, { ...kept, list })
  const log4 = await logLines()
  check(
    "advance-on-activation",
    "step 6 has no Do it for me (the submit is a write, the person's own); the beacon leads from the pencil to Submit for approval, and the register's report that it was used completes the step",
    do6 === 0 && lead?.at === "control" && onSubmit?.at === "control" && log4.some((l) => l.includes("guide.anchor from register") && l.includes('"activated"')) && Date.now() - submitAt < 40_000,
    { do6, lead, onSubmit }
  )

  // ---- a persona step: Switch to Project reviewer signs every panel in, and the top bar shows it ---------------
  await waitCallout()
  const sentBefore = (await logLines()).length
  const switchTo = await page.getByTestId("callout-persona").innerText()
  const cardBox = await boxOf(".callout-card")
  const spill = await page.locator(".callout-card button").evaluateAll((els, c) => els.map((e) => ({ text: e.textContent, right: e.getBoundingClientRect().right })).filter((b) => b.right > c.right - 8), cardBox)
  await shot("31-step-7-buttons-inside-1920.png")
  check("callout-buttons-inside", "with Switch to Project reviewer shown every button of the callout is inside its card", spill.length === 0, { spill, cardBox })
  await page.getByTestId("callout-persona").click()
  await signedInAs(UC0, "Project reviewer")
  const topBar = (await page.getByTestId("persona-switcher").innerText()).replace(/\s+/g, " ")
  await shot("10-step-7-reviewer-1920.png")
  const sent = (await logLines()).slice(sentBefore).filter((l) => / from shell to /.test(l))
  const onlyShell = sent.every((l) => l.includes("context.select") || (l.includes("shell.command") && l.includes('"sign-in"')) || l.includes("guide.locate"))
  check(
    "persona-step",
    "step 7 offers Switch to Project reviewer, which signs every panel in as them through quick sign-in; the top bar names the reviewer, and the shell sent the panels nothing but sign-in commands (no action inside an app)",
    switchTo === "Switch to Project reviewer" && /Project reviewer/.test(topBar) && onlyShell && sent.some((l) => l.includes('"project-reviewer"')),
    { switchTo, topBar, sent: sent.map((l) => l.slice(0, 110)) }
  )

  await page.setViewportSize({ width: 1920, height: 1200 })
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
    doButton: (await page.getByTestId("callout-do").count()) + (await page.getByTestId("callout-persona").count()),
    signIn: await f.register.locator('[data-guide~="sign-in"]').boundingBox(),
  }
  await shot("11-required-points-at-own-sign-in-1920.png")
  check(
    "required-sign-in",
    "under Required sign-in the persona step points at the register's own sign-in, says to sign in there as Project reviewer, and offers no button that would do it",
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

  // ================ the two ways it runs ======================================================================
  const text = async (id) => ((await page.getByTestId(id).count()) ? (await page.getByTestId(id).first().innerText()).replace(/\s+/g, " ").trim() : null)
  const startGuide = async (uc) => {
    if (await page.getByTestId("step-bar").count()) await page.getByTestId("guide-exit").click()
    await page.getByTestId("guide-button").click()
    await page.getByTestId(`guide-start-${uc}`).click()
    await page.getByTestId("guide-intro").waitFor()
  }
  const begin = async (uc, mode) => {
    await startGuide(uc)
    await page.getByTestId(`guide-intro-${mode}`).click()
    await page.getByTestId("guide-intro-start").click()
    await waitCallout()
  }
  const askIs = (re) => page.getByTestId("callout-ask").filter({ hasText: re }).waitFor({ timeout: 20_000 })
  const statusIs = (word, timeout = 15_000) => page.getByTestId("guide-status").filter({ hasText: word }).waitFor({ timeout }).then(() => true, () => false)
  const buttons = () => page.locator(".callout-actions .gbtn").evaluateAll((els) => els.map((e) => `${e.textContent}${e.classList.contains("strong") ? "*" : ""}`))
  const rings = () => page.locator('[data-testid="beacon"] .ring').evaluateAll((els) => els.map((e) => getComputedStyle(e).animationName))
  /** How full the current segment is, 0 to 1. */
  const filled = () => page.getByTestId("step-fill").evaluate((e) => new DOMMatrixReadOnly(getComputedStyle(e).transform).a)
  const secondsLeft = async () => Number(/moves on in (\d+) s/.exec((await text("callout-turn")) ?? "")?.[1] ?? NaN)
  /** Stands still for `ms`. */
  const frozen = async (ms = 1200) => {
    const from = await filled()
    await page.waitForTimeout(ms)
    const to = await filled()
    return { from: +from.toFixed(4), to: +to.toFixed(4), still: Math.abs(to - from) < 0.002 }
  }
  /** The callout where it stays: a panel still drawing can move its control, and the callout with it. */
  const settledCard = async () => {
    for (let last = null, same = 0; same < 6; ) {
      const box = await page.locator(".callout-card").boundingBox()
      same = last && box && Math.abs(box.x - last.x) < 1 && Math.abs(box.y - last.y) < 1 ? same + 1 : 0
      last = box
      if (same >= 6) return box
      await page.waitForTimeout(100)
    }
  }
  /** The clock runs on: the segment moves within 5 s, the panels' answers waited for included. */
  const runsOn = async () => {
    const from = await filled()
    return page.waitForFunction((f) => Math.abs(new DOMMatrixReadOnly(getComputedStyle(document.querySelector('[data-testid="step-fill"]')).transform).a - f) > 0.01, from, { timeout: 5000 }).then(() => true, () => false)
  }
  const away = () => page.mouse.move(60, 24, { steps: 4 }) // over the brand: no panel, no guide
  const pickInBar = async (tag) => {
    await page.keyboard.press("/")
    await page.getByTestId("command-input").pressSequentially(tag, { delay: 10 })
    await page.locator('[data-testid="command-input"][data-resolved="one"]').waitFor()
    await page.keyboard.press("Enter")
    await contextIs(tag)
  }
  /** Every request that could change something in a source app. Sign-in is each app's own and changes no record. */
  const writes = []
  page.on("request", (r) => {
    const origin = new URL(r.url()).origin
    const app = PANELS.find((a) => ORIGINS[a] === origin)
    if (app && !["GET", "HEAD", "OPTIONS"].includes(r.method()) && !new URL(r.url()).pathname.startsWith("/api/auth/")) writes.push(`${r.method()} ${app}${new URL(r.url()).pathname}`)
  })

  // ---- Hands-on: the ask, the beacon, the buttons -------------------------------------------------------------
  await begin("uc0", "hands-on")
  await askIs(/Type SCS-P-2101A in Falkor's search and pick it/)
  const action = { buttons: await buttons(), rings: await rings(), ring: await page.getByTestId("beacon").getAttribute("data-ring"), say: await page.locator(".callout-say").evaluate((e) => `${getComputedStyle(e).fontSize} ${getComputedStyle(e).color}`), ask: await page.getByTestId("callout-ask").evaluate((e) => `${getComputedStyle(e).fontSize} ${getComputedStyle(e).fontWeight}`) }
  await shot("13-hands-on-type-1920.png")
  await page.getByTestId("guide-next").click()
  await stepIs(2, 7)
  await waitCallout()
  const looks = { ask: await text("callout-ask"), buttons: await buttons(), rings: await rings(), ring: await page.getByTestId("beacon").getAttribute("data-ring") }
  await shot("14-hands-on-look-1920.png")
  check("ask-line", "Hands-on leads the callout with what to do, 13 px at 600, over the reason at 12 px in muted ink", action.ask === "13px 600" && action.say === "12px rgb(92, 92, 102)" && looks.ask === "Look at the pump in the 3D viewer", { action, looks })
  check("look-beacon-still", "the beacon pulses where a click is wanted and stands still, one ring, where there is only something to look at", action.ring === "ask" && action.rings.every((r) => r !== "none") && looks.ring === "look" && looks.rings.every((r) => r === "none"), { action: action.rings, look: looks.rings })
  check("no-strong-on-action", "an action step offers Back, Do it for me and Skip with none strong; a look offers Back and a strong Next", action.buttons.join() === "Back,Do it for me,Skip" && looks.buttons.join() === "Back,Next*", { action: action.buttons, look: looks.buttons })

  // ---- Hands-on: a selection the step is not about --------------------------------------------------------------
  await pickInBar("SCS-P-2101B")
  await page.getByTestId("callout-wrong").waitFor()
  const wrong = await text("callout-wrong")
  await page.waitForTimeout(250)
  await shot("15-hands-on-wrong-selection-1920.png")
  await page.getByTestId("callout-put-back").click()
  const restored = await contextIs(PUMP_A)
  const cleared = await page.getByTestId("callout-wrong").waitFor({ state: "detached", timeout: 5000 }).then(() => true, () => false)
  check("wrong-selection", "selecting another tag on a step says which tag the step is about and offers Put it back, which sets the step's context again and clears the line; the step stays", /That selected SCS-P-2101B\. This step is about SCS-P-2101A\. ?Put it back/.test(wrong) && restored && cleared && /^· 2 of 7/.test(await barText()), { wrong, restored, cleared })

  // ---- Hands-on: nothing for 20 s ---------------------------------------------------------------------------------
  await page.getByTestId("guide-back").click()
  await stepIs(1, 7)
  await waitCallout()
  await page.locator(".brand").click()
  await page.keyboard.press("Escape")
  await page.waitForTimeout(300)
  const gone = !(await calloutOpen())
  await page.getByTestId("callout-idle").waitFor({ timeout: 25_000 })
  await waitCallout()
  check("idle-hint", "an action step with nothing done for 20 s brings its hidden callout back with a hint", gone && (await text("callout-idle")) === "Stuck? Do it for me does this step.", { gone, hint: await text("callout-idle") })

  // ---- UC4 step 1 from the guide: the 3D viewer switches its own late-material overlay on -------------------------------
  const overlayOn = () => frameOf("twin").evaluate(() => ({ pressed: document.querySelector('[data-testid="overlay-materials"]').getAttribute("aria-pressed"), legend: document.querySelector('[data-testid="overlay-legend"]')?.innerText.split("\n")[0] ?? null }))
  await begin("uc4", "hands-on")
  const overlayBefore = await overlayOn()
  await page.getByTestId("callout-do").click()
  await stepIs(2, 6)
  await f.twin.getByTestId("overlay-legend").waitFor({ timeout: 30_000 })
  const overlayAfter = await overlayOn()
  await twinDrawn()
  await shot("16-uc4-late-material-by-the-guide-1920.png")
  const performLog = (await logLines()).filter((l) => /guide\.perform|"activated"/.test(l)).slice(-3)
  // Asked again with it on: it stays on.
  await page.getByTestId("guide-back").click()
  await stepIs(1, 6)
  await waitCallout()
  await page.getByTestId("callout-do").click()
  await stepIs(2, 6)
  await page.waitForTimeout(1500)
  const overlayAgain = await overlayOn()
  check(
    "late-material-from-the-guide",
    "UC4 step 1's Do it for me switches the late-material overlay on: the shell sends the 3D viewer guide.perform, the viewer presses its own button and answers activated, and the step completes; asked again with it on, it stays on",
    overlayBefore.pressed === "false" && overlayAfter.pressed === "true" && /late/i.test(overlayAfter.legend ?? "") && overlayAgain.pressed === "true" && performLog.some((l) => l.includes("guide.perform from shell to twin")) && performLog.some((l) => l.includes("guide.anchor from twin") && l.includes('"activated"')),
    { overlayBefore, overlayAfter, overlayAgain, performLog: performLog.map((l) => l.slice(0, 130)) }
  )

  // ---- a step whose control is not on screen points at the way to it ---------------------------------------------------
  /** The beacon comes to rest on it, to 4 px: the conflict's mark is 3 px high. */
  const beaconOn = async (locator) => {
    for (const until = Date.now() + 15_000; Date.now() < until; await page.waitForTimeout(200)) {
      const b = await beacon()
      const box = (await locator.count()) ? await locator.boundingBox() : null
      if (b?.at === "control" && box && inside(b, { x: box.x - 4, y: box.y - 4, width: box.width + 8, height: box.height + 8 })) return true
    }
    return false
  }
  // UC4 opens on the motor, so tracking shows its history and not the watch list the step asks for.
  await waitCallout()
  const toList = await beaconOn(f.tracking.getByTestId("back"))
  await f.tracking.getByTestId("back").click()
  // Back goes to the tab tracking was on, here Sub-systems, left by UC1's system.
  const toTab = await beaconOn(f.tracking.getByTestId("tab-watch"))
  await f.tracking.getByTestId("tab-watch").click()
  const listed = await beaconOn(f.tracking.locator('[data-testid="watch-list"] [data-tag="SCS-PM-2101R"]'))
  await shot("27-hands-on-watch-list-1920.png")
  const stayed = /· 2 of 6 ·/.test(await barText())
  await f.tracking.locator('[data-tag="SCS-PM-2101R"]').first().click()
  await stepIs(3, 6)
  // UC2: the look-ahead has played to its end, where no conflict is listed.
  await begin("uc2", "hands-on")
  await page.getByTestId("callout-do").click()
  await stepIs(2, 7)
  await waitCallout()
  await page.getByTestId("callout-do").click()
  await stepIs(3, 7)
  await f.twin.locator('[data-testid="scrub-play"][aria-pressed="false"]').waitFor({ timeout: 120_000 })
  const noneListed = (await f.twin.getByTestId("conflict").count()) === 0
  const mark = f.twin.getByTestId("scrub-conflict").first()
  const toMark = await beaconOn(mark)
  await twinDrawn()
  await shot("25-hands-on-conflict-on-the-timeline-1920.png")
  await mark.click({ force: true })
  await f.twin.getByTestId("conflict-open").first().waitFor({ timeout: 30_000 })
  const toConflict = await beaconOn(f.twin.getByTestId("conflict-open").first())
  await f.twin.getByTestId("conflict-open").first().click()
  await stepIs(4, 7)
  check(
    "way-to-the-control",
    "Hands-on points at the way to a control that is not on screen: at UC4 step 2 tracking's List link, then its Late and at risk tab, then the motor's row in the watch list (shot 27), where picking it completes the step; at UC2 step 3 the conflict's mark on the timeline, then the conflict itself (shot 25)",
    toList && toTab && listed && stayed && noneListed && toMark && toConflict,
    { toList, toTab, listed, stayed, noneListed, toMark, toConflict }
  )

  // ---- a panel moved and a seam dragged while the guide plays ------------------------------------------------------------
  await begin("uc0", "autoplay")
  await page.getByTestId("guide-status").filter({ hasText: "Playing" }).waitFor({ timeout: 15_000 })
  const shown = () => page.evaluate(() => [".beacon", ".callout"].map((s) => getComputedStyle(document.querySelector(s)).visibility))
  const grip = await page.getByTestId("grab-pid").boundingBox()
  const docsBox = await panelBox("docs")
  await page.mouse.move(grip.x + 20, grip.y + 12)
  await page.mouse.down()
  await page.mouse.move(docsBox.x + docsBox.width / 2, docsBox.y + docsBox.height / 2, { steps: 12 })
  await page.waitForTimeout(300)
  const carried = { guide: await shown(), status: await text("guide-status"), drop: await text("drop") }
  await shot("26-panel-moved-while-the-guide-runs-1920.png")
  await page.keyboard.press("Escape")
  await page.mouse.up()
  const put = { guide: await shown(), status: await text("guide-status"), running: (await page.getByTestId("step-bar").count()) === 1, callout: await calloutOpen() }
  await page.getByTestId("callout-resume").click()
  await statusIs("Playing")
  const divider = await page.getByRole("separator").first().boundingBox()
  await page.mouse.move(divider.x + divider.width / 2, divider.y + divider.height / 2)
  await page.mouse.down()
  await page.waitForTimeout(200)
  const seamPressed = await text("guide-status")
  await page.mouse.up()
  await page.getByTestId("guide-bar-hands-on").click() // as the checks before this left it
  check(
    "guide-and-stage",
    "a panel picked up by its header, or a seam pressed, pauses Autoplay; while the panel is carried the beacon and the callout are hidden, so no place to drop it is covered; Escape ends the drag and not the guide (shot 26)",
    carried.guide.every((v) => v === "hidden") && /Paused/.test(carried.status) && /Swap with iPIMS DMS/.test(carried.drop) && put.guide.every((v) => v === "visible") && put.running && put.callout && /Paused/.test(seamPressed),
    { carried, put, seamPressed }
  )

  // ---- the switch, and what this browser keeps -----------------------------------------------------------------------
  await startGuide("uc0")
  const group = page.getByTestId("guide-mode-intro")
  const choice = async () => ({ role: await group.getAttribute("role"), label: await group.getAttribute("aria-label"), on: await group.locator('[role="radio"][aria-checked="true"]').innerText(), line: await text("guide-mode-line"), kept: await page.evaluate(() => localStorage.getItem("capitcalc.guide.mode")), h: await page.locator(".gintro").evaluate((e) => e.offsetHeight) })
  const before = await choice()
  await page.getByTestId("guide-intro-autoplay").click()
  const after = await choice()
  await page.waitForTimeout(250)
  await shot("17-intro-autoplay-1920.png")
  check("mode-switch", "the intro card's switch is a radio group, 'How the guide runs', Hands-on and Autoplay; its line says what each does and the card keeps its height", before.role === "radiogroup" && before.label === "How the guide runs" && before.on === "Hands-on" && after.on === "Autoplay" && before.line !== after.line && before.h === after.h, { before, after })
  seed("register") // step 6 above left a change pending: the story starts from the blank again
  await page.reload()
  await page.locator(".split").first().waitFor()
  await signedInAs(UC0, "Package engineer")
  await f.twin.getByTestId("viewer").waitFor({ timeout: 90_000 })
  await startGuide("uc0")
  const remembered = await choice()
  await page.keyboard.press("Escape")
  check("mode-remembered", "after a reload the intro card opens on Autoplay, kept in this browser", remembered.on === "Autoplay" && remembered.kept === "autoplay", remembered)

  // ---- Autoplay with nobody at the machine, through every use case ---------------------------------------------------------
  // A recorder in the shell's page: the step, its status, and where the step bar's controls are, ten times a second.
  await page.evaluate(() => {
    const q = (id) => document.querySelector(`[data-testid="${id}"]`)
    const t = (id) => q(id)?.textContent.replace(/\s+/g, " ").trim() ?? null
    window.__seen = []
    setInterval(() => {
      const bar = q("step-bar")
      if (!bar) return
      const s = { bar: t("step-bar-text"), status: t("guide-status"), ask: t("callout-ask"), need: t("callout-turn")?.replace(/\d+ s/, "N s") ?? null, paused: t("callout-paused"), live: t("guide-live"), at: ["guide-back", "guide-next", "guide-status", "guide-play", "guide-mode-bar", "guide-exit"].map((id) => (q(id) ? Math.round(q(id).getBoundingClientRect().x * 10) / 10 : null)).join(" ") }
      const key = JSON.stringify(s)
      if (window.__last !== key) window.__seen.push({ ms: Math.round(performance.now()), ...s })
      window.__last = key
    }, 100)
  })
  /** The step's control as it shows on the page: its box in the panel, cut to the panel's body. */
  const controlBox = async (step) => {
    if ("shell" in step.target) return page.locator(`[data-guide="${step.target.shell}"]`).first().boundingBox()
    const { panel, anchor } = step.target
    const inner = await frameOf(panel).evaluate((a) => {
      const el = document.querySelector(`[data-guide~="${a}"]:not([data-guide-lead])`) ?? document.querySelector(`[data-guide~="${a}"]`)
      const r = el?.getBoundingClientRect()
      return r && r.width ? { x: r.x, y: r.y, w: r.width, h: r.height } : null
    }, anchor)
    if (!inner) return null
    return page.locator(`[data-panel="${panel}"] iframe`).evaluate((el, i) => {
      const r = el.getBoundingClientRect()
      const k = r.width / el.offsetWidth
      const body = el.closest(".frame").getBoundingClientRect()
      const x = Math.max(body.left, r.x + i.x * k)
      const y = Math.max(body.top, r.y + i.y * k)
      return { x, y, width: Math.min(body.right, r.x + (i.x + i.w) * k) - x, height: Math.min(body.bottom, r.y + (i.y + i.h) * k) - y }
    }, inner)
  }
  const overlap = (a, b) => Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y))
  const covered = []
  const untouched = {}
  writes.length = 0
  for (const g of GUIDE) {
    const steps = runnable(g)
    if (await page.getByTestId("step-bar").count()) await page.getByTestId("guide-exit").click()
    await page.evaluate(() => {
      window.__seen = []
      window.__last = null
    })
    await begin(g.uc, "autoplay")
    await away()
    const from = Date.now()
    for (let i = 0; i < steps.length; i++) {
      await page.getByTestId("step-bar-text").filter({ hasText: new RegExp(`· ${i + 1} of ${steps.length} ·`) }).waitFor({ timeout: 60_000 })
      await waitCallout()
      await page.waitForTimeout(900)
      // Judged once the beacon has reached the control: one that has just come up in a panel moves the beacon and
      // then the callout, a second late here while the 3D viewer repaints in software.
      for (const until = Date.now() + 3000; Date.now() < until; await page.waitForTimeout(250)) {
        const control = await controlBox(steps[i])
        if (!control) break
        const { card, ring, open } = await page.evaluate(() => {
          const c = document.querySelector(".callout-card").getBoundingClientRect()
          const m = new DOMMatrixReadOnly(getComputedStyle(document.querySelector('[data-testid="beacon"]')).transform)
          return { card: { x: c.x, y: c.y, width: c.width, height: c.height }, ring: { x: m.e, y: m.f }, open: document.querySelector('[data-testid="callout"]').hasAttribute("data-open") }
        })
        const there = open && inside(ring, control)
        const px = Math.round(overlap(control, card))
        if (!there || (px && Date.now() < until - 500)) continue
        covered.push({ step: `${g.uc} ${i + 1}`, control: `${Math.round(control.width)}x${Math.round(control.height)}`, px })
        break
      }
      if (process.env.VERIFY_SHOTS_DIR) await page.screenshot({ path: join(process.env.VERIFY_SHOTS_DIR, `${g.uc}-${i + 1}-1920.png`) })
    }
    await page.locator('[data-testid="step-bar"][data-finished]').waitFor({ timeout: 60_000 })
    const tookS = Math.round((Date.now() - from) / 1000)
    const done = await barText()
    await page.waitForTimeout(g.uc === "uc0" ? 6000 : 400)
    const turns = steps.filter((s) => s.auto.kind === "turn").length
    const seen = await page.evaluate(() => window.__seen)
    const log = await logLines()
    const asked = log.filter((l) => l.includes("guide.perform from shell to twin")).map((l) => /"anchor":"([a-z-]+)"/.exec(l)[1])
    // What the viewer itself shows for it, read inside its frame.
    const twin = await frameOf("twin").evaluate(() => {
      const q = (id) => document.querySelector(`[data-testid="${id}"]`)
      return { lookAhead: q("range-month")?.getAttribute("aria-pressed") ?? null, day: q("scrub-date")?.dataset.day ?? null, compare: q("compare-select")?.value ?? null, conflict: document.querySelector('[data-testid="conflict"][data-open="true"]')?.dataset.conflict ?? null, lateMaterial: q("overlay-materials")?.getAttribute("aria-pressed") ?? null }
    })
    untouched[g.uc] = {
      tookS,
      done,
      expected: `· done · ${g.title} · ${steps.length - turns} of ${steps.length} steps done, ${turns} skipped`,
      still: (await barText()) === done && (await page.getByTestId("stage").getAttribute("data-use-case")) === g.uc,
      buttons: await page.locator(".stepbar .gbtn").evaluateAll((els) => els.map((e) => e.textContent.trim())),
      paused: seen.filter((s) => s.status === "Paused" || s.paused).length,
      // How long each turn stood there before the guide moved on, from the step bar alone.
      waitedMs: steps.flatMap((s, i) => {
        if (s.auto.kind !== "turn") return []
        const of = (n) => seen.find((x) => x.bar?.startsWith(`· ${n} of ${steps.length}`))?.ms
        const until = i + 1 < steps.length ? of(i + 2) : seen.find((x) => x.bar?.startsWith("· done"))?.ms
        const p = planOf(s)
        return [{ step: i + 1, ms: until - of(i + 1), clock: p.read + 8000 }]
      }),
      performed: steps.filter((s) => s.auto.kind === "perform").map((s) => ({ anchor: s.target.anchor, said: seen.some((x) => x.bar?.includes(s.title) && x.ask === "The 3D viewer did it itself") })),
      selected: steps.filter((s) => s.auto.kind === "select").map((s) => seen.some((x) => x.bar?.includes(s.title) && x.ask === "Selected from the shell")),
      named: steps.map((s, i) => (s.auto.kind === "turn" ? seen.some((x) => x.status === "Your turn" && x.bar?.startsWith(`· ${i + 1} of`)) : true)),
      // Per step, the places its controls stood in: one each, whatever the status said.
      moved: steps.map((s, i) => new Set(seen.filter((x) => x.bar?.startsWith(`· ${i + 1} of ${steps.length}`)).map((x) => x.at)).size).filter((n) => n !== 1).length,
      statuses: [...new Set(seen.map((x) => x.status).filter(Boolean))],
      asked,
      twin,
      spoke: seen.some((x) => /moves on in|\d+ s\b.*moves/.test(x.live ?? "")),
    }
  }
  const all = Object.values(untouched)
  const slim = (pick) => Object.fromEntries(Object.entries(untouched).map(([uc, u]) => [uc, pick(u)]))
  check("turn-at-write", "with nobody at the machine Autoplay plays all five use cases through, and not one write request leaves for any source app", writes.length === 0 && all.every((u) => u.done === u.expected), { writes, done: slim((u) => `${u.tookS} s ${u.done}`) })
  check("turn-moves-on", "each turn says 'Your turn', and with nobody there Autoplay moves on by itself after its reading time plus 8 s and counts the step as skipped, never as done", all.every((u) => u.named.every(Boolean) && u.waitedMs.every((w) => w.ms >= w.clock - 100 && w.ms <= w.clock + 12_000)), slim((u) => u.waitedMs))
  check("autoplay-look", "a look plays for its reading time and 1.5 s and counts as done", all.every((u) => u.done === u.expected), slim((u) => u.done))
  check("autoplay-select", "each of the shell's selections is played, and said to come from the shell", all.every((u) => u.selected.every(Boolean)), slim((u) => u.selected))
  check("autoplay-perform", "each harmless control is pressed by the 3D viewer itself when the guide asks, and the viewer shows it: the 1-month look-ahead, the schedule played off its data date, conflict CF-01 open, compared with S1, and the late-material overlay on", all.every((u) => u.performed.every((p) => p.said && u.asked.includes(p.anchor))) && untouched.uc2.twin.lookAhead === "true" && untouched.uc2.twin.day === "2026-12-21" && untouched.uc2.twin.conflict === "CF-01" && untouched.uc2.twin.compare === "S1" && untouched.uc4.twin.lateMaterial === "true", { uc2: { ...untouched.uc2.twin, performed: untouched.uc2.performed }, uc4: { ...untouched.uc4.twin, performed: untouched.uc4.performed } })
  const session = await page.evaluate(() => ({ down: [...document.querySelectorAll("section.panel")].filter((p) => /Source down|Unreachable/.test(p.querySelector(".phead")?.textContent ?? "")).map((p) => p.dataset.panel), messages: /(\d+) messages/.exec(document.body.innerText)?.[1] ?? null }))
  check("long-session", "after more messages than the log keeps, every panel still reads as connected", session.down.length === 0 && Number(session.messages) >= 500, session)
  check("nothing-trips-the-pause", "quick sign-in, the persona switches and guide.perform never read as a person in a panel: nothing paused in any untouched run", all.every((u) => u.paused === 0), slim((u) => u.paused))
  check("no-chain", "a finished use case stays: the bar offers Replay and the next use case, and nothing starts by itself", untouched.uc0.still && untouched.uc0.buttons.join() === "Replay,Next: UC1 Completions" && untouched.uc4.buttons.join() === "Replay", slim((u) => u.buttons))
  check("step-bar-steady", "within a step no control of the step bar moves, whatever its status says", all.every((u) => u.moved === 0), slim((u) => ({ movedSteps: u.moved, statuses: u.statuses })))
  check("callout-clear", "on every step the callout stands clear of the control the beacon points at", covered.length >= 24 && covered.every((c) => c.px === 0), covered.filter((c) => c.px > 0).concat({ steps: covered.length }))
  check("countdown-quiet", "the countdown is never in the live region", all.every((u) => !u.spoke), null)

  // ---- what pauses it: the shell, a panel, Space; Play goes on with what was left -----------------------------------------------
  await begin("uc0", "autoplay")
  await away()
  await page.waitForTimeout(1200)
  await page.locator(".brand").click()
  const byShell = { paused: await statusIs("Paused"), why: await text("callout-paused"), frozen: await frozen() }
  await shot("18-autoplay-paused-1920.png")
  await page.getByTestId("guide-play").click()
  await away()
  const ranOn = { playing: await statusIs("Playing"), moves: await runsOn() }
  check("pause-shell-click", "a click in the workspace pauses it and says why, the segment stands still, and Play goes on from there", byShell.paused && byShell.why === "Paused: you used the workspace." && byShell.frozen.still && ranOn.playing && ranOn.moves, { byShell, ranOn })
  const pidAt = await panelBox("pid")
  await page.mouse.click(pidAt.x + pidAt.width / 2, pidAt.y + pidAt.height - 30)
  const byPanel = { paused: await statusIs("Paused"), why: await text("callout-paused") }
  await page.getByTestId("callout-resume").click()
  await away()
  byPanel.resumed = await statusIs("Playing")
  check("pause-panel-click", "a click inside a cross-site panel pauses it, seen as the frame taking the focus", byPanel.paused && byPanel.why === "Paused: you clicked in a panel." && byPanel.resumed, byPanel)
  await page.evaluate(() => document.activeElement?.blur())
  await page.keyboard.press("Space")
  const bySpace = { paused: await statusIs("Paused"), label: await page.getByTestId("guide-play").getAttribute("aria-label") }
  await page.keyboard.press("Space")
  bySpace.resumed = await statusIs("Playing")
  await page.keyboard.press("ArrowRight")
  await stepIs(2, 7)
  bySpace.arrowKeepsPlaying = await statusIs("Playing")
  check("pause-space", "Space pauses and plays from the keyboard; an arrow moves a step and keeps playing", bySpace.paused && bySpace.label === "Resume autoplay" && bySpace.resumed && bySpace.arrowKeepsPlaying, bySpace)

  // ---- what holds it: a pointer on the callout, a hidden tab; it runs on by itself --------------------------------------------------
  await waitCallout()
  const cardAt = await settledCard()
  await page.mouse.move(cardAt.x + 100, cardAt.y + 30, { steps: 5 })
  await page.waitForTimeout(300)
  const hover = { held: await frozen(), status: await text("guide-status") }
  await away()
  await page.waitForTimeout(300)
  hover.runs = await runsOn()
  check("hold-hover", "a pointer on the callout holds the clock, and it runs on by itself once the pointer leaves", hover.held.still && hover.status !== "Paused" && hover.runs, hover)
  const visibility = (v) => page.evaluate((value) => Object.defineProperty(document, "visibilityState", { configurable: true, get: () => value }), v)
  await visibility("hidden")
  await page.waitForTimeout(300)
  const hiddenTab = { held: await frozen() }
  await visibility("visible")
  await page.waitForTimeout(300)
  hiddenTab.runs = await runsOn()
  check("hold-hidden", "a hidden tab (its visibility state set by the test) holds the clock until it shows again", hiddenTab.held.still && hiddenTab.runs, hiddenTab)

  // ---- the person does a step themselves while it plays --------------------------------------------------------------------------------
  await begin("uc0", "autoplay")
  await away()
  await search.click()
  await search.fill("")
  await search.pressSequentially(PUMP_A, { delay: 20 })
  const helping = await statusIs("Paused")
  await f.falkor.getByTestId(`hit-${PUMP_A}`).waitFor()
  await search.press("ArrowDown")
  await search.press("Enter")
  await askIs(/Done by you/)
  await stepIs(2, 7)
  check("person-helps", "a person who does the step in the app while it plays pauses it with their click, and their selection sets it going again without Play", helping && (await statusIs("Playing")), { helping })

  // ---- your turn: the first sign of a person stops the clock for good; their write goes on -------------------------------------------------
  await page.getByTestId("step-seg-5").click()
  await stepIs(6, 7)
  await waitCallout()
  await away()
  await page.waitForTimeout(600)
  const counting = { first: await secondsLeft(), fill: await filled() }
  await shot("19-your-turn-counting-1920.png")
  await page.waitForTimeout(2000)
  counting.then = await secondsLeft()
  counting.fillThen = await filled()
  await f.register.getByTestId(`edit-button-${ATTR}`).click()
  await page.getByTestId("callout-turn").filter({ hasText: "Autoplay continues after your click." }).waitFor({ timeout: 5000 })
  await f.register.getByTestId(`edit-${ATTR}`).fill("125")
  const clockMs = planOf(runnable(GUIDE[0])[5]).read + 8000
  await page.waitForTimeout(clockMs + 1500) // longer than the whole countdown
  const engaged = { bar: await barText(), turn: await text("callout-turn"), fill: await filled(), typed: await f.register.getByTestId(`edit-${ATTR}`).inputValue() }
  await shot("20-your-turn-engaged-1920.png")
  writes.length = 0
  await f.register.getByTestId(`submit-${ATTR}`).click()
  await askIs(/Done by you/)
  const clickedAt = Date.now()
  await shot("21-done-by-you-1920.png")
  await stepIs(7, 7)
  const result = { movedOnMs: Date.now() - clickedAt, writes: [...writes], ticked: await page.getByTestId("step-seg-5").getAttribute("data-done") }
  check("turn-continues", "the person's own submit completes the step: 'Done by you', then Autoplay goes on about 2.5 s later, the step ticked; the recorder that saw no write above sees this one", result.movedOnMs > 1500 && result.movedOnMs < 5000 && result.writes.some((w) => /register/.test(w)) && result.ticked !== null, result)
  // The register still has the focus: a click in it moves nothing the shell can see, so the register says it.
  await waitCallout()
  await signedInAs(["register"], "Project reviewer")
  await page.waitForTimeout(1500)
  const focusStays = await page.evaluate(() => document.activeElement?.closest("[data-panel]")?.dataset.panel ?? null)
  const stillCounting = await secondsLeft()
  await f.register.getByTestId("detail-tag").click()
  await page.getByTestId("callout-turn").filter({ hasText: "Autoplay continues after your click." }).waitFor({ timeout: 5000 })
  await page.waitForTimeout(planOf(runnable(GUIDE[0])[6]).read + 9500)
  const sameFrame = { focusStays, stillCounting, bar: await barText(), log: (await logLines()).filter((l) => l.includes('"engaged"')).slice(-1).map((l) => l.slice(0, 140)) }
  check(
    "turn-waits-once-engaged",
    "a turn counts down in the callout and in its segment; a click in the panel stops the count for good, so someone typing is never cut off, however long they take; so does a second click in a panel that already had the focus, which the panel reports",
    counting.first > counting.then && counting.fillThen < counting.fill && /^· 6 of 7/.test(engaged.bar) && engaged.typed === "125" && engaged.fill === 0 && sameFrame.focusStays === "register" && sameFrame.stillCounting > 0 && /^· 7 of 7/.test(sameFrame.bar) && sameFrame.log.length === 1,
    { counting, engaged, sameFrame }
  )
  const engagedBy = {}
  for (const [by, act] of [
    ["key", () => page.locator(".brand").evaluate(() => document.activeElement?.blur()).then(() => page.keyboard.press("Shift"))],
    ["pointer on the step bar", async () => { const b = await page.getByTestId("step-bar-text").boundingBox(); await page.mouse.move(b.x + 20, b.y + 8, { steps: 3 }) }],
    ["focus", () => page.getByTestId("guide-exit").focus().then(() => page.keyboard.press("Tab")).then(() => page.keyboard.press("Shift+Tab"))],
  ]) {
    await page.getByTestId("step-seg-5").click()
    await stepIs(6, 7)
    await waitCallout()
    await away()
    await page.waitForTimeout(500)
    const was = await secondsLeft()
    await act()
    engagedBy[by] = { was, stopped: await page.getByTestId("callout-turn").filter({ hasText: "continues after your click" }).waitFor({ timeout: 3000 }).then(() => true, () => false) }
    await away()
  }
  check("turn-engaged-in-the-shell", "a key in the shell, the pointer on the step bar and the focus in it each stop the count too", Object.values(engagedBy).every((e) => e.was > 0 && e.stopped), engagedBy)

  // ---- a control the app has not marked is never pressed --------------------------------------------------------------------------------------
  await frameOf("twin").evaluate(() => {
    const strip = () => document.querySelectorAll('[data-testid="overlay-materials"][data-guide-auto]').forEach((e) => e.removeAttribute("data-guide-auto"))
    strip()
    window.__strip = setInterval(strip, 50)
  })
  await begin("uc4", "autoplay")
  await away()
  const declinedTurn = await page.getByTestId("callout-turn").filter({ hasText: "Autoplay could not press this." }).waitFor({ timeout: 60_000 }).then(() => true, () => false)
  const declined = { ask: await text("callout-ask"), status: await text("guide-status"), overlay: await overlayOn(), log: (await logLines()).filter((l) => l.includes('"declined"')).slice(-1).map((l) => l.slice(0, 160)) }
  await shot("22-app-declined-1920.png")
  await frameOf("twin").evaluate(() => clearInterval(window.__strip))
  await f.twin.getByTestId("overlay-materials").click()
  const wentOn = await stepIs(2, 6).then(() => true, () => false)
  check("perform-declined", "asked for a control it has not marked, the 3D viewer presses nothing and says so; the step becomes the person's turn with its click, and goes on after it", declinedTurn && declined.status === "Your turn" && declined.overlay.pressed === "false" && declined.log.some((l) => l.includes("not-allowed")) && wentOn, { declinedTurn, ...declined, wentOn })

  // ---- reduced motion: no fill, no press; the seconds in words -----------------------------------------------------------------------------------
  await page.emulateMedia({ reducedMotion: "reduce" })
  await begin("uc0", "autoplay")
  await away()
  await page.waitForTimeout(400)
  const calm = { first: await text("guide-status"), animations: await page.evaluate(() => [document.querySelector('[data-testid="step-fill"]'), ...document.querySelectorAll('[data-testid="beacon"], [data-testid="beacon"] .ring')].flatMap((e) => e.getAnimations()).length) }
  await page.waitForTimeout(2200)
  calm.then = await text("guide-status")
  await shot("23-autoplay-reduced-motion-1920.png")
  await page.emulateMedia({ reducedMotion: "no-preference" })
  const s = (t) => Number(/Playing · (\d+) s/.exec(t ?? "")?.[1] ?? NaN)
  check("autoplay-reduced-motion", "with prefers-reduced-motion nothing fills, presses or glides and the status counts the seconds in words", calm.animations === 0 && s(calm.first) > s(calm.then), calm)

  // ---- Required sign-in: each step waits for the app's own sign-in --------------------------------------------------------------------------------
  await page.getByTestId("settings-button").click()
  await page.getByTestId("signin-required").click()
  await page.keyboard.press("Escape")
  await status("falkor").filter({ hasNotText: "Signed in as" }).waitFor({ state: "attached", timeout: 30_000 })
  await begin("uc0", "autoplay")
  await away()
  const ownButton = await page.waitForFunction(() => document.querySelector('[data-testid="beacon"]')?.dataset.at === "control", null, { timeout: 10_000 }).then(() => true, () => false)
  await settledCard()
  const own = { status: await statusIs("Your turn"), beaconOnItsSignIn: ownButton, band: await text("callout-band"), ask: await text("callout-ask") }
  await shot("24-autoplay-required-sign-in-1920.png")
  await page.getByTestId("settings-button").click()
  await page.getByTestId("signin-ready").click()
  await page.keyboard.press("Escape")
  own.thenPlays = await askIs(/The guide selects/).then(() => true, () => false)
  check("autoplay-required-sign-in", "under Required sign-in the step is the person's turn to sign in to the app in its own window; once the app reports the session, the step plays", own.status && own.beaconOnItsSignIn && own.band === "Your turn · sign in as Package engineer" && own.ask === "Sign in to Falkor Surface in its own window" && own.thenPlays, own)
  await page.getByTestId("guide-exit").click()

  messageLog = await logLines()
  check("no-errors", "the shell logged no error and threw nothing while the guide ran", shellErrors.length === 0, shellErrors)
} catch (error) {
  await page?.screenshot({ path: join(evidence, "failure.png") }).catch(() => {})
  check("run", "script completed", false, String(error?.stack ?? error))
} finally {
  await browser?.close()
  servers.stop()
  seed("register") // the submits above
}

writeFileSync(join(evidence, "message-log.json"), JSON.stringify(messageLog, null, 2) + "\n")
writeFileSync(join(evidence, "result.json"), JSON.stringify({ ranAt: new Date().toISOString(), browser: `${browserName} ${browser?.version()}`, thirdPartyCookiesBlocked, origins: ORIGINS, checks }, null, 2) + "\n")
const failed = checks.filter((c) => !c.pass)
console.log(failed.length ? `\n${failed.length} check(s) failed` : `\nall ${checks.length} checks passed`)
process.exit(failed.length ? 1 : 0)
