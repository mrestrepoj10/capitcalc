#!/usr/bin/env node
// Resizing and moving the stage's panels (RFP 2 and 4), over the five real UC0 apps: the seams, the
// headers, the "⋯" menus, the keyboard, Undo and Reset, and that no app loads again for any of it.
// "No reload" is the apps' own evidence: a mark set inside each frame's window that a load would
// lose, and the count of panel.hello in the broker log, read after every change, the 3D viewer's too.
//
//   node scripts/verify-layout.mjs           starts shell, register, docs, pid, twin, falkor, runs, stops them
//   node scripts/verify-layout.mjs --reuse   uses servers already running
//   VERIFY_BROWSER=firefox|webkit            runs the drag checks only
//
// Writes screenshots and result.json to docs/evidence/layout/ (result-<browser>.json for the others).
import { mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"

import { assertFree, browserName, deployed, devServers, evidenceDir, launchBrowser, ORIGINS, thirdPartyCookiesBlocked, waitUp } from "./lib/dev-servers.mjs"

const PANELS = ["register", "docs", "pid", "twin", "falkor"]
const TITLES = { register: "iPIMS Asset Register", docs: "iPIMS DMS", pid: "SmartPlant P&ID", twin: "3D viewer", falkor: "Falkor Surface" }
/** 40% of the width each app is built for, never under 280 px; 36 px of header and 40% of 400 px. */
const MIN_W = { register: 336, docs: 288, pid: 280, twin: 280, falkor: 320 }
const MIN_H = 196
const KEY = "capitcalc.layouts.v1"
const full = browserName === "chromium"
const evidence = evidenceDir("layout")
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

const near = (a, b, by = 1) => Math.abs(a - b) <= by
const sameRect = (a, b, by = 1) => !!a && !!b && ["x", "y", "w", "h"].every((k) => near(a[k], b[k], by))
let browser
let page
try {
  await Promise.all(APPS.map((a) => waitUp(ORIGINS[a])))
  browser = await launchBrowser({ signIn: "ready", ...(full ? { args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] } : {}) })
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  page = await context.newPage()
  // Every animation a panel is given, and every pointer move the shell hears.
  await page.addInitScript(() => {
    if (window.top !== window) return
    window.__animated = []
    window.__moves = 0
    const animate = Element.prototype.animate
    Element.prototype.animate = function (...args) {
      if (this.matches(".panel, .panel *")) window.__animated.push({ panel: this.closest(".panel").dataset.panel, ms: args[1]?.duration })
      return animate.apply(this, args)
    }
    document.addEventListener("pointermove", () => window.__moves++, true)
    window.__said = []
    new MutationObserver((records) => {
      for (const r of records) {
        const el = r.target.nodeType === 1 ? r.target : r.target.parentElement
        if (el?.closest("[data-ui-sdk-announcer]") && el.textContent) window.__said.push(el.textContent)
      }
    }).observe(document, { subtree: true, childList: true, characterData: true })
  })
  const errors = []
  page.on("pageerror", (e) => errors.push(e.message))

  const signedIn = () => Promise.all(PANELS.map((id) => page.locator(`[data-testid="panel-status-${id}"][data-auth="signed-in"]`).waitFor({ state: "attached", timeout: 120_000 })))
  const frameOf = (id) => page.frames().find((f) => f.url().startsWith(ORIGINS[id]))
  await page.goto(ORIGINS.shell, { waitUntil: "domcontentloaded", timeout: 120_000 })
  await page.locator(".split").first().waitFor({ timeout: 60_000 })
  await signedIn()
  // The running model is what a reload would cost most; Playwright's headless Firefox has no WebGL here.
  const model = await frameOf("twin")
    .locator('[data-model-state="ready"], [data-model-state="failed"], [data-model-state="error"]')
    .first()
    .waitFor({ timeout: full ? 180_000 : 60_000 })
    .then(() => frameOf("twin").locator("[data-model-state]").getAttribute("data-model-state"))
    .catch(() => "not ready")

  // ---- what the checks read ----
  /** For the next frames to be drawn. Firefox and WebKit share theirs with the 3D viewer here, and can be late. */
  const frames = () => page.waitForTimeout(full ? 150 : 700)
  const boxes = () =>
    page.evaluate(() => {
      const stage = document.querySelector(".stage").getBoundingClientRect()
      return Object.fromEntries([...document.querySelectorAll(".panel:not([data-hidden]):not([data-leaving])")].map((p) => [p.dataset.panel, { x: p.offsetLeft, y: p.offsetTop, w: p.offsetWidth, h: p.offsetHeight, top: stage.top }]))
    })
  const stored = () => page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? "{}"), KEY)
  const animated = () => page.evaluate(() => window.__animated.splice(0))
  const dragging = () => page.evaluate(() => document.querySelector(".stage").dataset.dragging ?? null)
  /** The kit's live region has said `text` since this was last asked. It clears itself after 7 s, less than a mouse move can take over the 3D model in software WebGL, so each text is kept as it is said. */
  const hears = (text) =>
    page
      .waitForFunction((t) => window.__said.includes(t), text, { timeout: 6000, polling: 50 })
      .then(() => true)
      .catch(() => false)
      .finally(() => page.evaluate(() => void window.__said.splice(0)))
  const settled = async () => {
    await page.waitForTimeout(60)
    await page.waitForFunction(() => !document.querySelector(".stage[data-moving]") && ![...document.querySelectorAll(".panel")].some((p) => p.getAnimations().length), null, { polling: 50 })
  }
  const seam = (first, second) => page.getByRole("separator", { name: `Resize ${first} and ${second}`, exact: true })
  const FALKOR_TWIN = [TITLES.falkor, TITLES.twin]
  const ROWS = [`${TITLES.falkor} and 2 more`, `${TITLES.register} and 1 more`]
  const aria = (s) => s.evaluate((el) => Object.fromEntries(["valuenow", "valuemin", "valuemax", "valuetext", "controls", "orientation"].map((a) => [a, el.getAttribute(`aria-${a}`)])))
  const center = async (s, along = 0.5) => {
    const b = await s.boundingBox()
    return b.width < b.height ? [b.x + 3.5, b.y + b.height * along] : [b.x + b.width * along, b.y + 2.5]
  }
  const pressSeam = async (s, along) => {
    const [x, y] = await center(s, along)
    await page.mouse.move(x, y)
    await page.mouse.down()
    return [x, y]
  }
  const grab = async (id) => {
    const b = await page.getByTestId(`grab-${id}`).boundingBox()
    await page.mouse.move(b.x + 20, b.y + 12)
    await page.mouse.down()
  }
  const over = async (id, fx, fy) => {
    const b = (await boxes())[id]
    await page.mouse.move(b.x + b.w * fx, b.top + b.y + b.h * fy, { steps: 12 })
    await frames()
  }
  const overlay = (testid) =>
    page.getByTestId(testid).evaluate((el) => {
      if (el.dataset.on === undefined) return null
      const m = new DOMMatrixReadOnly(getComputedStyle(el).transform)
      return { x: m.e, y: m.f, w: el.offsetWidth, h: el.offsetHeight, text: [...el.querySelectorAll("b, span")].map((e) => e.textContent).filter(Boolean) }
    })
  /** Read with the pointer on it, which keeps it: its 6 s would run out between two slow steps. */
  const toastText = async () => {
    await page.getByTestId("toast").hover()
    return page.getByTestId("toast").locator(".toast-title").innerText()
  }
  const proof = async () => (await page.getByTestId("change-proof").innerText()).replace(/\s+/g, " ")
  const undo = async () => {
    await page.getByTestId("toast-undo").click()
    await settled()
  }
  const menu = async (id, ...path) => {
    await page.getByTestId(`panel-menu-${id}`).click()
    for (const item of path) await page.getByTestId(item).click()
  }
  const closeMenus = async () => {
    for (let i = 0; i < 4 && (await page.locator(".menu").count()); i++) {
      await page.keyboard.press("Escape")
      await page.waitForTimeout(150)
    }
  }
  const reset = async () => {
    await menu("falkor", "reset-falkor")
    await settled()
  }
  const shot = (file) => (full ? page.screenshot({ path: join(evidence, file), timeout: 90_000 }) : null)

  // ---- no app loads again: each frame's own mark, its place in the DOM, and the broker's count of hellos ----
  const helloCount = async () => {
    const counts = Object.fromEntries(PANELS.map((id) => [id, 0]))
    for (const line of await page.getByTestId("message-log").locator("li").allTextContents()) {
      const from = /panel\.hello from (\w+)/.exec(line)?.[1]
      if (from in counts) counts[from]++
    }
    return counts
  }
  const domOrder = () => page.evaluate(() => [...document.querySelectorAll(".panel")].map((p) => p.dataset.panel).join(" "))
  let mark
  let hellos
  let order
  const markFrames = async () => {
    mark = `m${Date.now()}`
    for (const id of PANELS) await frameOf(id).evaluate((m) => void (window.__mark = m), mark)
    hellos = await helloCount()
    order = await domOrder()
  }
  const kept = []
  const keeps = async (what) => {
    const lost = []
    for (const id of PANELS) if ((await frameOf(id).evaluate(() => window.__mark).catch(() => null)) !== mark) lost.push(id)
    const now = await helloCount()
    const again = PANELS.filter((id) => now[id] !== hellos[id])
    kept.push({ what, lost, saidHelloAgain: again, sameDomOrder: (await domOrder()) === order })
  }
  await markFrames()
  const preset = await boxes()
  await animated()

  // ---- you can see that panels resize and move ---------------------------------------------------
  const handles = await page.evaluate(() => {
    const seams = [...document.querySelectorAll('[data-testid="seam"]')].map((s) => {
      const r = s.getBoundingClientRect()
      const g = s.querySelector(".grip")?.getBoundingClientRect()
      const v = s.getAttribute("aria-orientation") === "vertical"
      const mid = v ? r.top + r.height * 0.3 : r.left + r.width * 0.3
      const hit = (d) => (v ? document.elementFromPoint(r.left + d, mid) : document.elementFromPoint(mid, r.top + d))
      return { v, grip: g && [Math.round(g.width), Math.round(g.height)], color: s.querySelector(".grip") && getComputedStyle(s.querySelector(".grip")).backgroundColor, thick: v ? r.width : r.height, hits: [0.5, 8.5].every((d) => hit(d)?.closest('[data-testid="seam"]') === s) }
    })
    const grips = [...document.querySelectorAll(".panel:not([data-hidden]) .phead")].map((h) => {
      const g = h.querySelector(".grip-dots")?.getBoundingClientRect()
      return !!g && g.width === 10 && g.height === 14 && getComputedStyle(h.querySelector(".pgrab")).cursor === "grab"
    })
    return { seams, grips }
  })
  check(
    "handles",
    "at rest every seam shows a grey 5 by 32 px grip and takes the pointer over 9 px, and every header shows a six-dot grip with a grab cursor",
    handles.seams.length === 4 && handles.seams.every((s) => s.grip.join() === (s.v ? "5,32" : "32,5") && s.color === "rgb(207, 207, 214)" && s.thick === 9 && s.hits) && handles.grips.length === 5 && handles.grips.every(Boolean),
    handles
  )
  await page.mouse.move(700, 20)
  await shot("01-rest-1440.png")

  // ---- a seam follows the pointer ------------------------------------------------------------------
  const s1 = seam(...FALKOR_TWIN)
  {
    const [x, y] = await pressSeam(s1, 0.3)
    const steps = []
    for (const by of [30, 60, 90, 120]) {
      await page.mouse.move(x + by, y + by / 3, { steps: 3 })
      // A frame can be late on a busy machine; a drag that lost the pointer never gets there.
      await page.waitForFunction((w) => document.querySelector("#panel-falkor").offsetWidth === w, preset.falkor.w + by, { timeout: 3000, polling: 30 }).catch(() => {})
      const b = await boxes()
      steps.push({ by, falkor: b.falkor.w - preset.falkor.w, twin: preset.twin.w - b.twin.w, pid: b.pid.w - preset.pid.w })
    }
    const chips = [await page.getByTestId("size-first").innerText(), await page.getByTestId("size-second").innerText()]
    const b = await boxes()
    await shot("02-seam-drag-1440.png")
    await page.mouse.up()
    const left = await page.locator(".size-chip").count()
    check(
      "seam-drag",
      "a seam dragged over the 3D viewer moves its two panels 1:1 with the pointer and no other, shows both widths while it moves, and animates nothing",
      steps.every((s) => near(s.falkor, s.by) && near(s.twin, s.by) && s.pid === 0) && chips[0] === `${b.falkor.w} px` && chips[1] === `${b.twin.w} px` && left === 0 && (await animated()).length === 0,
      { steps, chips }
    )
    await keeps("seam drag")
  }

  // ---- the least sizes -------------------------------------------------------------------------------
  {
    const ends = {}
    for (const [name, to] of [["left", 4], ["right", 1400]]) {
      const [, y] = await pressSeam(s1, 0.3)
      await page.mouse.move(to, y, { steps: 10 })
      await frames()
      const b = await boxes()
      ends[name] = { falkor: b.falkor.w, twin: b.twin.w, chips: [await page.getByTestId("size-first").innerText(), await page.getByTestId("size-second").innerText()] }
      if (name === "left") await shot("03-seam-at-least-1440.png")
      await page.mouse.up()
    }
    const rows = seam(...ROWS)
    for (const [name, to] of [["up", 60], ["down", 850]]) {
      const [x] = await pressSeam(rows, 0.2)
      await page.mouse.move(x, to, { steps: 10 })
      await frames()
      const b = await boxes()
      ends[name] = { falkor: b.falkor.h, register: b.register.h }
      await page.mouse.up()
    }
    check(
      "minimums",
      "a seam stops where a panel reaches its least size (40% of the width its app is built for, 196 px high) and the chip says so",
      ends.left.falkor === MIN_W.falkor && ends.left.chips[0] === `${MIN_W.falkor} px min` && near(ends.right.twin, MIN_W.twin) && /min$/.test(ends.right.chips[1]) && ends.up.falkor === MIN_H && near(ends.down.register, MIN_H),
      ends
    )
    await keeps("seams to their limits")
  }

  // ---- double-click gives the preset split back --------------------------------------------------------
  {
    await animated()
    await page.mouse.dblclick(...(await center(seam(...ROWS), 0.2)))
    await page.waitForTimeout(60)
    const moved = await animated()
    await settled()
    await page.mouse.dblclick(...(await center(s1, 0.3)))
    await settled()
    const b = await boxes()
    const atPreset = PANELS.every((id) => sameRect(b[id], preset[id]))
    check("double-click", "a double-click on each seam gives its preset split back, in one 280 ms move, and the stage is its preset again (nothing stored)", atPreset && moved.length > 0 && moved.every((a) => a.ms === 280) && !("uc0" in (await stored())), { atPreset, moved, stored: await stored() })
    await keeps("double-click reset")
  }

  // ---- Escape, with an app's frame focused before the press -----------------------------------------------
  {
    const focusApp = () => frameOf("register").locator("body").click({ position: { x: 300, y: 20 } })
    await focusApp()
    const from = await page.evaluate(() => document.activeElement.tagName)
    await grab("falkor")
    const armed = await dragging()
    await page.evaluate(() => (window.__moves = 0))
    await over("twin", 0.5, 0.5)
    await over("docs", 0.5, 0.5)
    const heard = await page.evaluate(() => window.__moves)
    const shown = await overlay("drop")
    await page.keyboard.press("Escape")
    await frames()
    const after = { dragging: await dragging(), drop: await overlay("drop"), held: await overlay("held"), announced: await hears("Move cancelled") }
    await page.mouse.up()
    const b1 = await boxes()
    // The same header again, after another click in the app: Firefox can leave the keyboard in the frame, whose app then names the key to the shell.
    await focusApp()
    await grab("falkor")
    await over("docs", 0.5, 0.5)
    const shownAgain = (await overlay("drop")) !== null
    await page.keyboard.press("Escape")
    await frames()
    const again = { shown: shownAgain, dragging: await dragging() }
    await page.mouse.up()
    await frames()
    const b1b = await boxes()
    await focusApp()
    const [x, y] = await pressSeam(s1, 0.3)
    await page.mouse.move(x + 90, y, { steps: 5 })
    await frames()
    const during = (await boxes()).falkor.w
    await page.keyboard.press("Escape")
    await frames()
    await page.mouse.move(x + 150, y, { steps: 3 })
    await frames()
    const b2 = await boxes()
    const announced = await hears("Resize cancelled")
    const stuck = await s1.evaluate((el) => el.matches(":focus-visible"))
    await page.mouse.up()
    check(
      "escape",
      "with an app's frame focused before the press, Escape cancels a move and a seam drag: everything is as it was, and it is announced; the shell hears every move across the 3D viewer",
      from === "IFRAME" && armed === "arm" && heard === 24 && shown?.text[1] === "Swap with iPIMS DMS" && after.dragging === null && !after.drop && !after.held && after.announced && PANELS.every((id) => sameRect(b1[id], preset[id], 0) && sameRect(b1b[id], preset[id], 0) && sameRect(b2[id], preset[id], 0)) && again.shown && again.dragging === null && during === preset.falkor.w + 90 && announced && !stuck,
      { from, armed, heard, shown, after, again, during, announced, stuck }
    )
    await keeps("Escape in a move and in a seam drag")
  }

  // ---- a drop on a panel's middle swaps ---------------------------------------------------------------------
  {
    await animated()
    await grab("twin")
    await over("falkor", 0.5, 0.5)
    const [drop, back] = [await overlay("drop"), await overlay("drop-back")]
    const lifted = await page.locator("#panel-twin").evaluate((el) => ({ lifted: el.hasAttribute("data-lifted"), body: getComputedStyle(el.querySelector(".frame")).opacity, box: [el.offsetLeft, el.offsetTop] }))
    const clones = await page.locator("iframe").count()
    await shot("04-swap-over-falkor-1440.png")
    await page.mouse.up()
    await page.waitForTimeout(60)
    const moved = await animated()
    await settled()
    const b = await boxes()
    check(
      "swap",
      "dropped on another panel's middle, the two trade places and sizes; both new places were drawn where they land; the dragged panel stayed put, at 40%, with no second frame",
      sameRect(b.twin, preset.falkor) && sameRect(b.falkor, preset.twin) && sameRect(b.twin, drop, 0) && sameRect(b.falkor, back, 0) && drop.text.join("|") === "3D viewer|Swap with Falkor Surface" && back.text.join() === "Falkor Surface" && lifted.lifted && lifted.body === "0.4" && lifted.box.join() === `${preset.twin.x},${preset.twin.y}` && clones === (await page.locator("iframe").count()) && moved.every((a) => a.ms === 280) && moved.map((a) => a.panel).sort().join() === "falkor,twin",
      { drop, back, lifted, moved, toast: await toastText() }
    )
    check("feedback", "a move says what it did with Undo, and the drawer bar says from the broker log that 0 of 5 panels reloaded", (await toastText()) === "Swapped 3D viewer and Falkor Surface" && (await proof()) === "Moved 3D viewer · 0 of 5 panels reloaded", { toast: await toastText(), proof: await proof() })
    await shot("05-swapped-1440.png")
    await keeps("swap (3D viewer moved)")
    await undo()
    const u = await boxes()
    check("undo", "Undo puts the exact layout back", PANELS.every((id) => sameRect(u[id], preset[id], 0)) && !("uc0" in (await stored())) && (await hears("Layout restored")), { proof: await proof() })
    await keeps("Undo of the swap")
  }

  // ---- an edge inserts ------------------------------------------------------------------------------------------
  {
    await grab("twin")
    await over("falkor", 0.5, 0.95)
    const [drop, back] = [await overlay("drop"), await overlay("drop-back")]
    await shot("06-edge-below-falkor-1440.png")
    await page.mouse.up()
    await settled()
    const b = await boxes()
    check(
      "edge-insert",
      "dropped on a panel's bottom edge it sits below it, in half its room; while dragging only its own future place is drawn",
      sameRect(b.twin, drop, 0) && back === null && drop.text.join("|") === "3D viewer|Below Falkor Surface" && b.twin.x === b.falkor.x && b.twin.w === b.falkor.w && b.twin.y === b.falkor.y + b.falkor.h + 1 && (await toastText()) === "Moved 3D viewer below Falkor Surface",
      { drop, back, twin: b.twin, falkor: b.falkor, toast: await toastText() }
    )
    await keeps("edge insert (3D viewer moved)")
    await undo()
    await keeps("Undo of the edge insert")
  }
  {
    await grab("pid")
    const b0 = await boxes()
    await page.mouse.move(8, b0.register.top + b0.register.y + 200, { steps: 15 })
    await frames()
    const drop = await overlay("drop")
    await shot("07-stage-left-edge-1440.png")
    await page.mouse.up()
    await settled()
    const b = await boxes()
    check("stage-edge-insert", "dropped on the stage's left edge it takes a third, full height", sameRect(b.pid, drop, 0) && b.pid.x === 0 && b.pid.h === 816 && near(b.pid.w, 1439 / 3) && drop.text[1] === "Full height, at the left" && (await toastText()) === "Moved SmartPlant P&ID to the left edge", { drop, pid: b.pid, toast: await toastText() })
    await keeps("stage-edge insert")
  }

  // ---- Reset, from a panel's own menu -----------------------------------------------------------------------------
  {
    const was = await stored()
    await reset()
    const b = await boxes()
    await page.getByTestId("panel-menu-falkor").click()
    const disabled = await page.getByTestId("reset-falkor").getAttribute("aria-disabled")
    await closeMenus()
    check("reset", "Reset UC0 to preset, last in every ⋯ menu, puts the preset back and is off while there", "uc0" in was && !("uc0" in (await stored())) && PANELS.every((id) => sameRect(b[id], preset[id], 0)) && disabled === "true", { disabled })
    await keeps("Reset")
  }

  // ---- a drop that would change nothing -----------------------------------------------------------------------------
  {
    const toasts = await page.getByTestId("toast").count()
    await animated()
    await grab("twin")
    const own = await (async () => (await over("twin", 0.5, 0.6), overlay("drop")))()
    await over("pid", 0.04, 0.5)
    const beside = await overlay("drop")
    await page.mouse.up()
    await page.waitForTimeout(150)
    const b = await boxes()
    check("no-op-drop", "over itself, or on the near edge of its own neighbour, nothing is drawn and letting go changes nothing", own === null && beside === null && PANELS.every((id) => sameRect(b[id], preset[id], 0)) && (await animated()).length === 0 && (await page.getByTestId("toast").count()) === toasts && (await dragging()) === null, { own, beside })
  }

  // ---- a drag across the 3D viewer and back ----------------------------------------------------------------------------
  {
    await page.evaluate(() => (window.__moves = 0))
    await grab("docs")
    for (const at of [[0.2, 0.3], [0.8, 0.7], [0.3, 0.8], [0.7, 0.2]]) await over("twin", ...at)
    const heard = await page.evaluate(() => window.__moves)
    const drop = await overlay("drop")
    await page.keyboard.press("Escape")
    await page.mouse.up()
    check("across-viewer", "the shell hears every move of a drag that crosses the 3D viewer four times", heard >= 48 && drop !== null, { heard, drop, model })
  }

  if (full) {
    // ---- the keyboard on a seam ------------------------------------------------------------------------------------------
    {
      await page.keyboard.press("Shift") // the last input is a key
      await animated()
      await s1.focus()
      const read = async () => ({ w: (await boxes()).falkor.w, ...(await aria(s1)) })
      const start = await read()
      const steps = {}
      for (const key of ["ArrowRight", "Shift+ArrowRight", "ArrowLeft", "ArrowUp", "Home", "End", "Enter"]) {
        await page.keyboard.press(key)
        steps[key] = await read()
      }
      await page.keyboard.press("ArrowRight")
      const chips = await page.locator(".size-chip").count()
      const tips = await page.locator(".tip:visible").count()
      const focus = await s1.evaluate((el) => document.activeElement === el)
      const transition = await s1.evaluate((el) => [getComputedStyle(el, "::after").transitionDuration, getComputedStyle(el.querySelector(".grip")).transitionDuration])
      await shot("08-seam-keyboard-1440.png")
      await page.keyboard.press("Enter")
      await page.keyboard.press("Tab")
      const pair = preset.falkor.w + preset.twin.w
      const percent = (w) => String(Math.round((w / pair) * 100))
      check(
        "seam-keyboard",
        "a focused seam steps 16 px, 64 with Shift, goes to each limit with Home and End and to the preset split with Enter; it keeps focus, shows both sizes until it loses it, and nothing animates",
        steps.ArrowRight.w === start.w + 16 && steps["Shift+ArrowRight"].w === start.w + 80 && steps.ArrowLeft.w === start.w + 64 && steps.ArrowUp.w === start.w + 64 && steps.Home.w === MIN_W.falkor && near(steps.End.w, pair - MIN_W.twin) && steps.Enter.w === start.w && focus && chips === 2 && tips === 0 && (await page.locator(".size-chip").count()) === 0 && (await animated()).length === 0 && transition.every((t) => /^0s(, 0s)*$/.test(t)),
        { start: start.w, steps: Object.fromEntries(Object.entries(steps).map(([k, v]) => [k, v.w])), focus, chips, tips, transition }
      )
      check(
        "seam-aria",
        "each seam is a named separator that controls a panel and gives its value, its limits and both sizes in words, true to what is on screen",
        start.orientation === "vertical" && start.controls === "panel-falkor" && (await page.locator("#panel-falkor").count()) === 1 && start.valuenow === percent(start.w) && start.valuemin === percent(MIN_W.falkor) && start.valuemax === percent(pair - MIN_W.twin) && start.valuetext === `Falkor Surface ${preset.falkor.w} pixels, 3D viewer ${preset.twin.w} pixels` && steps.Home.valuenow === steps.Home.valuemin && steps.End.valuenow === steps.End.valuemax,
        { start, home: steps.Home, end: steps.End }
      )
      await keeps("seam keys")
    }

    // ---- Size, by clicks alone --------------------------------------------------------------------------------------------
    {
      await animated()
      await menu("twin", "size-twin")
      const widths = [(await boxes()).twin.w]
      for (let i = 0; i < 2; i++) {
        await page.getByTestId("size-twin-wider").click()
        widths.push((await boxes()).twin.w)
      }
      const announced = await hears(`3D viewer ${widths[2]} pixels wide`)
      await shot("09-size-menu-1440.png")
      await page.getByTestId("size-twin-narrower").click()
      widths.push((await boxes()).twin.w)
      await page.getByTestId("size-twin-taller").click()
      const tall = (await boxes()).twin.h
      let clicks = 0
      while ((await page.getByTestId("size-twin-wider").getAttribute("aria-disabled")) !== "true" && clicks++ < 12) await page.getByTestId("size-twin-wider").click()
      const widest = await boxes()
      await closeMenus()
      check(
        "size-menu",
        "⋯, Size steps the panel 64 px a click and stays open; an item is off at the limit; nothing animates; the size is announced",
        near(widths[1] - widths[0], 64) && near(widths[2] - widths[1], 64) && near(widths[3] - widths[2], -64) && tall === preset.twin.h + 64 && near(widest.pid.w, MIN_W.pid) && announced && (await animated()).length === 0,
        { widths, tall, clicks, pidLeast: widest.pid.w, announced }
      )
      await keeps("Size menu")
      await reset()
    }

    // ---- Move, by the menu: the pointer, then the keyboard ----------------------------------------------------------------------
    {
      await menu("twin", "move-twin", "move-twin-bottom")
      const items = await page.locator('[data-testid^="move-twin-bottom-"]').evaluateAll((els) => els.map((e) => e.textContent))
      await page.getByTestId("move-twin-bottom-register").hover()
      await page.waitForTimeout(200)
      const drop = await overlay("drop")
      await shot("10-move-menu-1440.png")
      await page.getByTestId("move-twin-bottom-register").click()
      await settled()
      const b = await boxes()
      const gone = await overlay("drop")
      check(
        "move-menu",
        "⋯, Move, Below lists the whole stage and every other panel; pointing at one draws where the panel would go, and choosing it puts it there",
        items.join() === "Everything,Falkor Surface,SmartPlant P&ID,iPIMS Asset Register,iPIMS DMS" && sameRect(b.twin, drop, 0) && gone === null && (await toastText()) === "Moved 3D viewer below iPIMS Asset Register" && b.twin.x === b.register.x && b.twin.y > b.register.y,
        { items, drop, twin: b.twin, toast: await toastText() }
      )
      await keeps("menu move (3D viewer moved)")
      await undo()

      await menu("twin", "move-twin", "move-twin-left")
      const off = await page.locator('[data-testid^="move-twin-left-"]').evaluateAll((els) => els.filter((e) => e.getAttribute("aria-disabled") === "true").map((e) => e.textContent))
      await closeMenus()
      check("move-menu-no-op", "a place it already has is off in the menu: Left of SmartPlant P&ID for the 3D viewer", off.join() === "SmartPlant P&ID", { off })

      await animated()
      await page.getByTestId("panel-menu-docs").focus()
      for (const key of ["Enter", "Enter", "Enter", "Enter"]) {
        await page.keyboard.press(key)
        await page.waitForTimeout(250)
      }
      await page.waitForTimeout(200)
      const k = await boxes()
      const focus = await page.evaluate(() => document.activeElement?.dataset.testid)
      check("move-keyboard", "the same menu from the keyboard (Move, Swap with, Falkor Surface): the panels are there at once, nothing animates, and focus is back on the panel's ⋯", sameRect(k.docs, preset.falkor) && sameRect(k.falkor, preset.docs) && (await animated()).length === 0 && focus === "panel-menu-docs", { toast: await toastText(), focus })
      await keeps("menu move by keyboard")
      await reset()
      await keeps("Reset after a menu move")
    }

    // ---- a use case switched by key in the middle of a drag -----------------------------------------------------------------------
    {
      const out = {}
      for (const kind of ["move", "seam"]) {
        if (kind === "move") {
          await grab("twin")
          await over("register", 0.5, 0.5)
        } else {
          const [x, y] = await pressSeam(s1, 0.3)
          await page.mouse.move(x + 50, y, { steps: 4 })
          await page.waitForTimeout(80)
        }
        await page.keyboard.press("2")
        await page.waitForTimeout(150)
        const uc1 = await boxes()
        const state = { dragging: await dragging(), drop: await overlay("drop"), held: await overlay("held"), chips: await page.locator(".size-chip").count() }
        await page.mouse.move(500, 500, { steps: 5 })
        await page.mouse.up()
        await page.waitForTimeout(150)
        const still = await boxes()
        out[kind] = { ...state, uc: await page.getByTestId("stage").getAttribute("data-use-case"), panels: Object.keys(uc1), unchanged: Object.keys(uc1).every((id) => sameRect(uc1[id], still[id], 0)), stored: Object.keys(await stored()) }
        await page.keyboard.press("1")
        await page.waitForTimeout(400)
      }
      const b = await boxes()
      check(
        "switch-mid-drag",
        "key 2 in the middle of a move or a seam drag ends it: UC1 shows its own preset, the pointer moves nothing more, and UC1's layout is not written",
        ["move", "seam"].every((k) => out[k].uc === "uc1" && out[k].dragging === null && !out[k].drop && !out[k].held && out[k].chips === 0 && out[k].unchanged && !out[k].stored.includes("uc1")) && sameRect(b.twin, { ...preset.twin, x: preset.twin.x + 50, w: preset.twin.w - 50 }),
        out
      )
      await keeps("use-case switch mid-drag")
      await reset()
    }

    // ---- reduced motion --------------------------------------------------------------------------------------------------------------
    {
      await page.emulateMedia({ reducedMotion: "reduce" })
      await animated()
      await grab("twin")
      await over("falkor", 0.5, 0.5)
      await page.mouse.up()
      await page.waitForTimeout(40)
      const b = await boxes()
      const moved = await animated()
      const styles = await page.evaluate(() => {
        const s = document.querySelector('[data-testid="seam"]')
        return { seam: getComputedStyle(s, "::after").transitionDuration, drop: getComputedStyle(document.querySelector(".drop")).transitionProperty }
      })
      check("reduced-motion", "with reduced motion a drop snaps the panels into place, the seams change at once, and only the preview's opacity fades", sameRect(b.twin, preset.falkor) && moved.length === 0 && /^0s/.test(styles.seam) && styles.drop === "opacity", { moved, styles })
      await undo()
      await page.emulateMedia({ reducedMotion: null })
      await keeps("drop with reduced motion")
    }

    // ---- the narrow, stacked view -------------------------------------------------------------------------------------------------------
    {
      await page.setViewportSize({ width: 700, height: 900 })
      await page.locator(".stage[data-stacked]").waitFor()
      await frames()
      const down = (b) => Object.entries(b).sort(([, a], [, z]) => a.y - z.y).map(([id]) => id)
      const was = down(await boxes())
      const quiet = await page.evaluate(() => ({ focusable: document.querySelectorAll(".split[tabindex], [role=separator].split").length, grips: document.querySelectorAll(".pgrab").length, dragging: document.querySelector(".stage").dataset.dragging ?? null }))
      const h = await page.locator("#panel-falkor .phead").boundingBox()
      await page.mouse.move(h.x + 40, h.y + 18)
      await page.mouse.down()
      await page.mouse.move(h.x + 60, h.y + 300, { steps: 6 })
      const noDrag = (await dragging()) === null
      await page.mouse.up()
      await page.getByTestId("panel-menu-falkor").click()
      const sizeOff = await page.getByTestId("size-falkor").getAttribute("aria-disabled")
      await page.getByTestId("move-falkor").click()
      const items = await page.locator('[data-testid^="move-falkor-"]').evaluateAll((els) => els.map((e) => `${e.textContent}${e.getAttribute("aria-disabled") === "true" ? " (off)" : ""}`))
      await shot("11-stacked-700.png")
      await page.getByTestId("move-falkor-down").click()
      await settled()
      const now = down(await boxes())
      check("stacked", "in the stacked view the seams are no tab stops, the headers do not drag, Size is off, and Move offers Up and Down, which trade a panel with its neighbour", quiet.focusable === 0 && quiet.grips === 0 && noDrag && sizeOff === "true" && items.join() === "Up (off),Down" && now[0] === was[1] && now[1] === was[0] && now.slice(2).join() === was.slice(2).join(), { was, now, items, sizeOff, quiet })
      await keeps("stacked Move down")
      await page.setViewportSize({ width: 1440, height: 900 })
      await page.locator(".stage:not([data-stacked])").waitFor()
      await frames()
      await reset()
    }

    // ---- ink and greys only ----------------------------------------------------------------------------------------------------------------
    {
      const colours = []
      const read = () =>
        page.evaluate(() =>
          [...document.querySelectorAll(".split, .split .grip, .drop, .drop .what, .held, .size-chip, .panel[data-lifted], .pgrab")].flatMap((el) =>
            [undefined, "::before", "::after"].flatMap((p) => {
              const s = getComputedStyle(el, p)
              return [s.backgroundColor, s.borderColor, s.boxShadow, s.outlineColor, s.color]
            })
          )
        )
      await grab("twin")
      await over("docs", 0.5, 0.5)
      colours.push(...(await read()))
      await page.keyboard.press("Escape")
      await page.mouse.up()
      const [x, y] = await pressSeam(s1, 0.3)
      await page.mouse.move(x + 20, y, { steps: 3 })
      await page.waitForTimeout(150)
      colours.push(...(await read()))
      await page.keyboard.press("Escape")
      await page.mouse.up()
      const rgb = [...new Set(colours.flatMap((c) => c.match(/rgba?\([^)]+\)/g) ?? []))]
      const tinted = rgb.filter((c) => {
        const [r, g, b] = c.match(/[\d.]+/g).map(Number)
        return Math.max(r, g, b) - Math.min(r, g, b) > 16
      })
      check("no-yellow", "handles, drop zones and chips are ink, white and greys: never the selection's yellow", rgb.length > 3 && tinted.length === 0, { rgb, tinted })
    }

    // ---- at 1920 -----------------------------------------------------------------------------------------------------------------------------------
    {
      await page.setViewportSize({ width: 1920, height: 1080 })
      await page.waitForTimeout(4000) // the 3D model draws at its new size seconds later in software WebGL
      await page.mouse.move(700, 20)
      await shot("12-rest-1920.png")
      await grab("docs")
      await over("twin", 0.5, 0.5)
      await shot("13-swap-over-viewer-1920.png")
      await over("falkor", 0.95, 0.5)
      await shot("14-edge-right-of-falkor-1920.png")
      await page.keyboard.press("Escape")
      await page.mouse.up()
      await page.setViewportSize({ width: 1440, height: 900 })
      await page.waitForTimeout(300)
      await keeps("window resized to 1920 and back")
    }
  }

  check(
    "no-reload",
    `no app loaded again in any of it, the 3D viewer included: every frame keeps the mark set in its own window, the broker log has no new panel.hello, and the panels keep their DOM order`,
    kept.length >= 9 && kept.every((k) => k.lost.length === 0 && k.saidHelloAgain.length === 0 && k.sameDomOrder),
    { model, hellosAtStart: hellos, after: kept }
  )

  // ---- kept in this browser -----------------------------------------------------------------------------------------------------------------------------
  if (full) {
    await grab("twin")
    await over("register", 0.96, 0.5)
    await page.mouse.up()
    await settled()
    const [x, y] = await pressSeam(seam(...ROWS.with(0, `${TITLES.falkor} and 1 more`).with(1, `${TITLES.register} and 2 more`)), 0.2)
    await page.mouse.move(x, y + 60, { steps: 5 })
    await page.waitForTimeout(80)
    await page.mouse.up()
    const before = await boxes()
    await page.reload({ waitUntil: "domcontentloaded" })
    await page.locator(".split").first().waitFor({ timeout: 60_000 })
    await page.waitForTimeout(300)
    const after = await boxes()
    check("persisted", "a moved and resized stage is the same after the page is loaded again", PANELS.every((id) => sameRect(before[id], after[id], 0)) && !sameRect(after.twin, preset.twin), { before, after })
    await page.evaluate((key) => localStorage.removeItem(key), KEY)
  }
  check("no-errors", "the shell threw no error", errors.length === 0, errors)
} catch (error) {
  check("run", "the run finished", false, String(error?.stack ?? error))
  await page?.screenshot({ path: join(evidence, "failure.png") }).catch(() => {})
} finally {
  await browser?.close()
  servers.stop()
}
const result = { browser: browserName, thirdPartyCookiesBlocked, at: new Date().toISOString(), checks }
writeFileSync(join(evidence, full ? "result.json" : `result-${browserName}.json`), `${JSON.stringify(result, null, 2)}\n`)
const failed = checks.filter((c) => !c.pass)
console.log(`${checks.length - failed.length} of ${checks.length} checks pass (${browserName})`)
process.exit(failed.length ? 1 : 0)
