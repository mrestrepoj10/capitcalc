#!/usr/bin/env node
// Show sources (RFP 4: one URL, each application in its own panel, separate from the others): the
// presenter tray's switch puts the address of each panel's website in its header, over the real
// apps. The switch changes headers only. "No reload" and "no resize" are the apps' own evidence: a
// mark and a resize counter set inside each frame's window, and the count of panel.hello in the log.
//
//   node scripts/verify-sources.mjs           starts the shell and the nine apps the use cases place, runs, stops them
//   node scripts/verify-sources.mjs --reuse   uses servers already running
//
// Writes screenshots and result.json to docs/evidence/sources/.
import { mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"

import { assertFree, browserName, deployed, devServers, evidenceDir, launchBrowser, ORIGINS, thirdPartyCookiesBlocked, waitUp } from "./lib/dev-servers.mjs"

const PANELS = ["register", "docs", "pid", "twin", "falkor", "findings", "cms", "tracking", "schedule"]
const TITLES = { register: "iPIMS Asset Register", docs: "iPIMS DMS", pid: "SmartPlant P&ID", twin: "3D viewer", falkor: "Falkor Surface", findings: "Validation findings", cms: "iPIMS CMS", tracking: "Material tracking", schedule: "Primavera" }
/** The longest host a deployed panel has (scripts/vercel-projects.mjs). Local hosts are loopback addresses, so the fit checks write this one into the header. */
const LONGEST = "capitcalc-completions.vercel.app"
const SHORTCUT = "Control+Shift+Period"
const evidence = evidenceDir("sources")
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

let browser
let page
try {
  await Promise.all(APPS.map((a) => waitUp(ORIGINS[a])))
  browser = await launchBrowser({ signIn: "ready", args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] })
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  page = await context.newPage()
  const errors = []
  page.on("pageerror", (e) => errors.push(e.message))
  const opened = []
  context.on("page", (p) => p !== page && opened.push(p))

  const status = (id) => page.getByTestId(`panel-status-${id}`)
  const signedIn = (ids = PANELS) => Promise.all(ids.map((id) => page.locator(`[data-testid="panel-status-${id}"][data-auth="signed-in"]`).waitFor({ state: "attached", timeout: 180_000 })))
  const frameOf = (id) => page.frames().find((f) => f.url().startsWith(ORIGINS[id]))
  await page.goto(ORIGINS.shell, { waitUntil: "domcontentloaded", timeout: 120_000 })
  await page.locator(".split").first().waitFor({ timeout: 120_000 })
  await signedIn()
  // The running model is what a reload would cost most, and what the screenshots show.
  await frameOf("twin").locator('[data-model-state="ready"], [data-model-state="failed"], [data-model-state="error"]').first().waitFor({ timeout: 180_000 }).catch(() => {})

  // ---- what the checks read ----
  const tray = page.getByTestId("tray")
  const toggle = page.getByTestId("sources-switch")
  /** Focus in the shell and on no field, so the shell's keys are heard. */
  const focusShell = () =>
    page.evaluate(() => {
      window.focus()
      document.activeElement?.blur()
    })
  /** The pointer where nothing has a tip or a hover state. */
  const rest = () => page.mouse.move(4, 4)
  async function openTray() {
    if (await tray.isVisible()) return
    await page.getByTestId("command-input").focus()
    await page.keyboard.press(SHORTCUT)
    await tray.waitFor()
  }
  async function closeTray() {
    if (!(await tray.isVisible())) return
    await page.getByRole("button", { name: "Close the presenter tray" }).click()
    await tray.waitFor({ state: "detached" })
    await rest()
  }
  const isOn = async () => (await openTray(), (await toggle.getAttribute("aria-checked")) === "true")
  async function setSources(on) {
    if ((await isOn()) !== on) await toggle.click()
    await page.waitForFunction((want) => !!document.querySelector(".phead[data-src]") === want, on)
  }
  const useCase = async (n) => {
    await focusShell()
    await page.keyboard.press(String(n + 1))
    await page.locator(`.stage[data-use-case="uc${n}"]`).waitFor()
    await page.waitForTimeout(150)
  }
  const onStage = () => page.locator(".panel:not([data-hidden]):not([data-leaving])").evaluateAll((els) => els.map((e) => e.dataset.panel))
  const shot = (file) => page.screenshot({ path: join(evidence, file), timeout: 90_000 })
  /** Every header on the stage: its markup, without the ids a tooltip gives and the minutes a derived panel counts, and where each of its elements is. */
  const headers = () =>
    page.evaluate(() =>
      Object.fromEntries(
        [...document.querySelectorAll(".panel:not([data-hidden]) > .phead")].map((h) => {
          const clean = h.cloneNode(true)
          for (const el of [clean, ...clean.querySelectorAll("*")]) for (const a of [...el.attributes]) if (/^(id|aria-describedby|aria-controls|aria-labelledby)$/.test(a.name)) el.removeAttribute(a.name)
          const box = (el) => {
            const r = el.getBoundingClientRect()
            return [r.left, r.top, r.width, r.height].map((n) => Math.round(n * 100) / 100).join(" ")
          }
          return [h.parentElement.dataset.panel, { html: clean.outerHTML.replace(/synced [^<]*/g, "synced"), boxes: [h, ...h.querySelectorAll("*")].map(box).join("|") }]
        })
      )
    )
  const helloCount = async () => {
    const counts = Object.fromEntries(PANELS.map((id) => [id, 0]))
    for (const line of await page.getByTestId("message-log").locator("li").allTextContents()) {
      const from = /panel\.hello from (\w+)/.exec(line)?.[1]
      if (from in counts) counts[from]++
    }
    return counts
  }
  /** Each iframe as the shell sized it, and as it is on screen. */
  const frameSizes = () =>
    page.locator(".panel iframe").evaluateAll((els) =>
      Object.fromEntries(
        els.map((f) => {
          const r = f.getBoundingClientRect()
          return [f.closest(".panel").dataset.panel, [f.style.width, f.style.height, f.style.transform, f.getAttribute("src"), r.left, r.top, r.width, r.height].join(" ")]
        })
      )
    )

  // ---- off by default ---------------------------------------------------------------------------------
  await rest()
  const off = await page.evaluate(() => ({ addresses: document.querySelectorAll(".addr").length, marked: document.querySelectorAll(".phead[data-src], .prest").length }))
  const before = await headers()
  await shot("01-off-1440.png")
  await openTray()
  const row = await page.evaluate(() => {
    const label = document.querySelector(".tray-sources")
    const s = label.querySelector('[role="switch"]')
    return { label: label.textContent.trim(), checked: s.getAttribute("aria-checked"), hint: document.getElementById(s.getAttribute("aria-describedby"))?.textContent }
  })
  check(
    "off-by-default",
    "the tray's Show sources switch is off when the page loads, described by its hint, and no header carries an address",
    off.addresses === 0 && off.marked === 0 && row.label === "Show sources" && row.checked === "false" && row.hint === "Each panel's header shows the address of the website it frames." && Object.keys(before).length === 5,
    { ...off, ...row }
  )

  // ---- the switch touches no frame ------------------------------------------------------------------
  const mark = `m${Date.now()}`
  for (const id of PANELS) {
    await frameOf(id).evaluate((m) => {
      window.__mark = m
      window.__resizes = 0
      addEventListener("resize", () => window.__resizes++)
    }, mark)
  }
  const hellos = await helloCount()
  const sizes = await frameSizes()
  const touched = []
  const untouched = async (what) => {
    await page.waitForTimeout(400) // a resize event comes a frame or two after the size changes
    const inside = {}
    for (const id of PANELS) inside[id] = await frameOf(id).evaluate(() => ({ mark: window.__mark, resizes: window.__resizes })).catch(() => null)
    const now = await helloCount()
    const sized = await frameSizes()
    touched.push({
      what,
      reloaded: PANELS.filter((id) => inside[id]?.mark !== mark || now[id] !== hellos[id]),
      resized: PANELS.filter((id) => inside[id]?.resizes !== 0),
      sizeChanged: PANELS.filter((id) => sized[id] !== sizes[id]),
    })
  }
  await setSources(true)
  await untouched("on")
  await shot("02-tray-switch-on-1440.png")
  await setSources(false)
  await untouched("off again")
  await closeTray()
  const after = await headers()
  const differs = Object.keys(before).filter((id) => before[id].html !== after[id]?.html || before[id].boxes !== after[id]?.boxes)
  check("off-again", "switched on and off again, every header's markup and the place of every element in it are what they were", differs.length === 0 && Object.keys(after).length === 5, { headers: Object.keys(after), differs })
  await setSources(true)
  await untouched("on again")
  await closeTray()
  check(
    "no-frame-touched",
    "switching it on, off and on reloads none of the nine frames (each keeps the mark set in its own window; the log has no new panel.hello), fires no resize event inside any app, and leaves every iframe its size, place and src",
    touched.length === 3 && touched.every((t) => t.reloaded.length === 0 && t.resized.length === 0 && t.sizeChanged.length === 0),
    { frames: Object.keys(sizes).length, hellos, touched }
  )
  await shot("03-on-uc0-1440.png")

  // ---- each address is its frame's real origin, on every use case ------------------------------------------
  const addresses = async () => {
    const out = {}
    for (const id of await onStage()) {
      const link = page.getByTestId(`address-${id}`)
      const frame = await (await page.locator(`#panel-${id} iframe`).elementHandle()).contentFrame()
      const real = new URL(frame.url())
      out[id] = { shown: (await link.innerText()).trim(), href: await link.getAttribute("href"), frame: real.origin, same: (await link.innerText()).trim() === real.host && new URL(await link.getAttribute("href")).origin === real.origin && real.origin === ORIGINS[id] }
    }
    return out
  }
  const perUseCase = {}
  for (let n = 0; n < 5; n++) {
    await useCase(n)
    perUseCase[`uc${n}`] = await addresses()
  }
  const seen = new Set(Object.values(perUseCase).flatMap((uc) => Object.keys(uc)))
  await useCase(0)
  const link = await page.getByTestId("address-pid").evaluate((a) => ({ tag: a.tagName, target: a.target, rel: a.rel, glyphs: a.querySelectorAll("svg").length, afterTitle: [...a.parentElement.children].filter((e) => !e.matches(".tip")).indexOf(a) === 1, tip: a.getAttribute("aria-describedby") }))
  await page.getByTestId("address-pid").hover()
  const shownTip = page.locator(`[id="${link.tip}"]`)
  await shownTip.waitFor({ state: "visible", timeout: 5000 }).catch(() => {})
  await page.waitForTimeout(250)
  const tip = await shownTip.innerText().catch(() => null)
  const tipBox = (await shownTip.boundingBox().catch(() => null)) ?? { x: 0, width: 9999 }
  await rest()
  check(
    "addresses",
    "on each of the five use cases every panel's address reads its frame's real host and links to its origin; it is a plain link after the title, with no glyph on an http origin, and its tip names the website",
    Object.values(perUseCase).every((uc) => Object.keys(uc).length >= 4 && Object.values(uc).every((a) => a.same)) && seen.size === PANELS.length && link.tag === "A" && link.target === "_blank" && link.rel === "noopener noreferrer" && link.glyphs === 0 && link.afterTitle && tip === `${TITLES.pid} is its own website: ${ORIGINS.pid}. Click to open it on its own.` && tipBox.width <= 320 && tipBox.x + tipBox.width <= 1440,
    { perUseCase: Object.fromEntries(Object.entries(perUseCase).map(([uc, a]) => [uc, Object.fromEntries(Object.entries(a).map(([id, v]) => [id, `${v.shown} = ${v.frame}${v.same ? "" : " DIFFERS"}`]))])), link, tip, tipBox }
  )

  // ---- a header, the address aside, still drags its panel ---------------------------------------------------------
  const dragging = () => page.evaluate(() => document.querySelector(".stage").dataset.dragging ?? null)
  const press = async (testid, dy) => {
    const b = await page.getByTestId(testid).boundingBox()
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2)
    await page.mouse.down()
    const armed = await dragging()
    await page.mouse.move(b.x + b.width / 2 + 30, b.y + b.height / 2 + dy, { steps: 8 })
    await page.waitForTimeout(150)
    const moved = await dragging()
    await page.keyboard.press("Escape")
    await page.mouse.up()
    await page.waitForTimeout(150)
    return { armed, moved }
  }
  const boxesBefore = await page.locator(".panel:not([data-hidden])").evaluateAll((els) => els.map((e) => [e.dataset.panel, e.offsetLeft, e.offsetTop, e.offsetWidth, e.offsetHeight].join(" ")).join("|"))
  const byTitle = await press("grab-docs", 120)
  const byAddress = await press("address-docs", 120)
  const boxesAfter = await page.locator(".panel:not([data-hidden])").evaluateAll((els) => els.map((e) => [e.dataset.panel, e.offsetLeft, e.offsetTop, e.offsetWidth, e.offsetHeight].join(" ")).join("|"))
  check(
    "drag",
    "with the addresses shown a press on a header's title still lifts its panel, and a press on the address that then moves lifts nothing and opens nothing",
    byTitle.moved === "move" && byAddress.armed === null && byAddress.moved === null && opened.length === 0 && boxesBefore === boxesAfter,
    { byTitle, byAddress, opened: opened.length }
  )

  // ---- the link opens the website on its own ------------------------------------------------------------------------
  {
    const [own] = await Promise.all([context.waitForEvent("page"), page.getByTestId("address-register").click()])
    await own.waitForLoadState("domcontentloaded")
    const state = own.getByTestId("auth-state")
    await state.waitFor({ timeout: 60_000 })
    const landed = { url: own.url(), topLevel: await own.evaluate(() => window.top === window), opener: await own.evaluate(() => window.opener === null), session: (await state.innerText()).trim() }
    await own.screenshot({ path: join(evidence, "07-opened-on-its-own.png") })
    // The website alone, with its own sign-in: a person signs in there as they would anywhere.
    const popup = own.waitForEvent("popup")
    await own.getByRole("button", { name: "Sign in" }).first().click()
    const signIn = await popup
    await signIn.getByRole("button", { name: "Project reviewer" }).click()
    await signIn.waitForEvent("close", { timeout: 30_000 }).catch(() => {})
    const signed = await state.filter({ hasText: "Signed in as Project reviewer" }).waitFor({ timeout: 30_000 }).then(() => true, () => false)
    await page.waitForTimeout(500)
    const shell = { url: page.url(), on: await page.locator(".panel:not([data-hidden]) > .phead[data-src]").count(), framed: (await status("register").textContent())?.trim(), mark: await frameOf("register").evaluate(() => window.__mark) }
    await own.close()
    check(
      "opens-on-its-own",
      "a click on the register's address opens the register's origin as a separate top-level page with no opener; the shell stays as it was, the framed register is not loaded again, and a person can sign in on the opened page through the register's own sign-in",
      new URL(landed.url).origin === ORIGINS.register && landed.topLevel && landed.opener && new URL(shell.url).origin === ORIGINS.shell && shell.on === 5 && shell.mark === mark && signed,
      { landed, signedInThere: signed, shell, cookiesPartitioned: thirdPartyCookiesBlocked }
    )
  }

  // ---- nothing overflows and the address is whole, from 280 px up, with the longest deployed host ------------------------
  /**
   * Each header on the stage, given the longest host, at every width from 280 px: what shows, what is
   * cut, and whether anything leaves the header. The widths are set on the panel; the header's own
   * container queries do the rest, as they do when a seam is dragged.
   */
  const sweep = () =>
    page.evaluate((host) => {
      const out = {}
      for (const sec of document.querySelectorAll(".panel:not([data-hidden])")) {
        const head = sec.querySelector(".phead")
        const addr = head.querySelector(".addr")
        const kept = [...addr.childNodes]
        const width = sec.style.width
        const dot = host.indexOf(".")
        addr.innerHTML = `<svg width="11" height="11" viewBox="0 0 24 24"></svg><span class="host"><b>${host.slice(0, dot)}</b>${host.slice(dot)}</span>`
        const natural = addr.getBoundingClientRect().width
        const q = (s) => head.querySelector(s)
        const seen = (el) => !!el && el.getClientRects().length > 0
        const rows = []
        for (let w = 900; w >= 280; w -= 2) {
          sec.style.width = `${w}px`
          const hr = head.getBoundingClientRect()
          const ar = addr.getBoundingClientRect()
          const title = q(".ptitle")
          const prest = q(".prest")
          const items = [q(".pgrab") ?? title, addr, ...prest.children].filter((el) => seen(el) && !el.matches(".sr-only")).map((el) => el.getBoundingClientRect())
          const inside = (el, box) => {
            const r = el.getBoundingClientRect()
            const b = box.getBoundingClientRect()
            return r.left >= b.left - 0.5 && r.right <= b.right + 0.5
          }
          rows.push({
            w,
            overflow: head.scrollWidth > head.clientWidth || items.some((r) => r.left < hr.left - 0.5 || r.right > hr.right + 0.5),
            overlap: items.some((r, i) => i > 0 && r.left < items[i - 1].right - 0.5),
            addressWhole: Math.abs(ar.width - natural) < 0.5 && addr.scrollWidth <= addr.clientWidth && ar.left >= hr.left && ar.right <= hr.right,
            cut: [".trust b", ".who .name", ".who .av", ".psync .word", ".grip-dots"].filter((s) => seen(q(s)) && (!inside(q(s), q(s).parentElement) || q(s).scrollWidth > q(s).clientWidth + 1)),
            title: !seen(title) || title.clientWidth < 2 ? "none" : title.scrollWidth > title.clientWidth ? "cut" : "whole",
            trustWord: seen(q(".trust b")),
            trustDot: seen(q(".trust i")),
            name: q(".who") ? seen(q(".who .name")) : null,
            avatar: q(".who .av") ? seen(q(".who .av")) : null,
            word: q(".psync .word") ? seen(q(".psync .word")) : null,
            sync: seen(q(".psync i")),
            menu: seen(q(".pmenu")),
          })
        }
        sec.style.width = width
        addr.replaceChildren(...kept)
        const bad = rows.filter((r) => r.overflow || r.overlap || !r.addressWhole || r.cut.length || !r.sync || !r.menu)
        // The order things give way in: the trust badge's words, the persona's name, the title, and only with no title left the rest.
        const order = rows.filter((r) => (r.name === false && r.trustWord) || (r.title !== "whole" && (r.trustWord || r.name)) || (r.title !== "none" && (r.word === false || r.avatar === false || !r.trustDot)))
        const least = (test) => rows.findLast((r) => test(r))?.w ?? null
        out[sec.dataset.panel] = {
          trust: q(".trust")?.dataset.trust,
          who: q(".who")?.textContent ?? null,
          word: q(".psync .word")?.textContent ?? null,
          address: Math.round(natural),
          bad: bad.map((r) => r.w),
          outOfOrder: order.map((r) => r.w),
          wholeFrom: { trustWord: least((r) => r.trustWord), name: least((r) => r.name), title: least((r) => r.title === "whole"), anyTitle: least((r) => r.title !== "none"), word: least((r) => r.word), avatar: least((r) => r.avatar), trustDot: least((r) => r.trustDot) },
          at280: rows.at(-1),
        }
      }
      return out
    }, LONGEST)
  const fits = (s) => Object.values(s).every((p) => p.bad.length === 0 && p.outOfOrder.length === 0 && p.at280.addressWhole && p.address > 200)

  await useCase(3)
  // One panel signed out in its own app while the top bar's persona stands, and one signed in as someone else.
  await frameOf("register").getByRole("button", { name: "Sign out" }).click()
  await page.locator('[data-testid="panel-status-register"][data-auth="signed-out"]').waitFor({ state: "attached", timeout: 30_000 })
  await openTray()
  await page.getByTestId("link-pid-degraded").click()
  await page.getByTestId("quick-persona-docs").click()
  await page.getByTestId("quick-persona-docs-project-reviewer").click()
  await status("docs").filter({ hasText: "Project reviewer" }).waitFor({ timeout: 30_000 })
  await closeTray()
  const mixed = await sweep()
  await shot("04-on-uc3-degraded-derived-signed-out-1440.png")
  const kinds = Object.fromEntries(Object.entries(mixed).map(([id, p]) => [id, [p.trust, p.who, p.word].filter(Boolean).join(", ")]))
  // Every panel signed out, each header saying so beside its avatar.
  await openTray()
  await page.getByTestId("quick-sign-out-all").click()
  await Promise.all(["findings", "pid", "docs", "register"].map((id) => status(id).filter({ hasText: "Signed out" }).waitFor({ timeout: 30_000 })))
  await closeTray()
  const signedOut = await sweep()
  // The stacked view, under 760 px: a header there has no grip, only its title.
  await page.setViewportSize({ width: 700, height: 900 })
  await page.locator(".stage[data-stacked]").waitFor()
  const stacked = await sweep()
  const bare = await page.locator(".panel:not([data-hidden]) > .phead > .ptitle").count()
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.locator(".stage:not([data-stacked])").waitFor()
  check(
    "fits",
    `given ${LONGEST}, no header overflows, nothing in it overlaps or is cut, and the address is whole at every width from 900 down to 280 px: a Degraded, a Derived and a Live panel, one signed out in its app, one naming another persona, then all four signed out, side by side and in the stacked view; the trust badge's words go first, then the persona's name, then the title, and the avatar and the trust dot only once no title is left`,
    fits(mixed) && fits(signedOut) && fits(stacked) && bare === 4 && kinds.pid.includes("degraded") && kinds.findings.includes("derived") && kinds.register.includes("signed out") && kinds.docs.includes("Project reviewer") && Object.values(signedOut).every((p) => p.who?.includes("Signed out")),
    { kinds, mixed, ...Object.fromEntries(Object.entries({ signedOut, stacked }).map(([pass, panels]) => [pass, Object.fromEntries(Object.entries(panels).map(([id, p]) => [id, { who: p.who, bad: p.bad, outOfOrder: p.outOfOrder, wholeFrom: p.wholeFrom }]))])) }
  )
  await openTray()
  await page.getByTestId("link-pid-live").click()
  await page.getByTestId("quick-persona-docs").click()
  await page.getByTestId("quick-persona-docs-package-engineer").click()
  await page.getByTestId("quick-sign-in-all").click()
  await closeTray()
  await signedIn(["findings", "pid", "docs", "register"])

  // ---- the same on the stage itself: a seam dragged until a panel is 280 px wide ------------------------------------
  await useCase(0)
  {
    const seam = page.getByRole("separator", { name: `Resize ${TITLES.falkor} and ${TITLES.twin}`, exact: true })
    const b = await seam.boundingBox()
    await page.mouse.move(b.x + 3.5, b.y + b.height * 0.3)
    await page.mouse.down()
    await page.mouse.move(1400, b.y + b.height * 0.3, { steps: 12 })
    await page.mouse.up()
    await page.waitForTimeout(200)
    const narrow = () =>
      page.evaluate(() => {
        const head = document.querySelector("#panel-twin .phead")
        const a = head.querySelector(".addr").getBoundingClientRect()
        const h = head.getBoundingClientRect()
        return { panel: head.parentElement.offsetWidth, overflow: head.scrollWidth - head.clientWidth, address: Math.round(a.width), inside: a.left >= h.left && a.right <= h.right, shows: [...head.querySelectorAll(".grip-dots, .ptitle, .addr, .trust, .psync, .who, .pmenu")].filter((e) => e.getClientRects().length && e.clientWidth > 1).map((e) => e.classList[0]) }
      })
    const own = await narrow()
    // The host the widest deployed panel would show here.
    await page.evaluate((host) => {
      const addr = document.querySelector("#panel-twin .addr")
      window.__kept = [...addr.childNodes]
      addr.innerHTML = `<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round"><rect width="18" height="11" x="3" y="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg><span class="host"><b>${host.slice(0, host.indexOf("."))}</b>${host.slice(host.indexOf("."))}</span>`
    }, LONGEST)
    const longest = await narrow()
    await rest()
    await shot("05-narrowest-280-longest-host-1440.png")
    await page.locator("#panel-twin .phead").screenshot({ path: join(evidence, "06-narrowest-header-closeup.png") })
    await page.evaluate(() => document.querySelector("#panel-twin .addr").replaceChildren(...window.__kept))
    check(
      "narrowest",
      `the 3D viewer dragged by its seam to its least width, 280 px: its header does not overflow with its own address, and with ${LONGEST} it holds the whole address, the sync dot and the menu`,
      own.panel === 280 && own.overflow <= 0 && own.inside && longest.overflow <= 0 && longest.inside && longest.address > 200 && ["addr", "psync", "pmenu"].every((c) => longest.shows.includes(c)),
      { own, longest }
    )
    await rest()
    await page.getByTestId("panel-menu-falkor").click()
    await page.getByTestId("reset-falkor").click()
    await page.waitForTimeout(500)
  }

  // ---- at 1920 ----------------------------------------------------------------------------------------------------------
  await page.setViewportSize({ width: 1920, height: 1080 })
  await page.waitForTimeout(4000) // the 3D model draws at its new size seconds later in software WebGL
  await rest()
  await shot("08-on-uc0-1920.png")
  await useCase(3)
  await page.waitForTimeout(1500)
  await shot("09-on-uc3-1920.png")
  const wide = await page.locator(".panel:not([data-hidden]) > .phead").evaluateAll((els) => els.map((h) => ({ panel: h.parentElement.dataset.panel, w: h.clientWidth, overflow: h.scrollWidth - h.clientWidth, title: h.querySelector(".ptitle").scrollWidth <= h.querySelector(".ptitle").clientWidth })))
  await useCase(0)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.waitForTimeout(500)
  check("at-1920", "at 1920 by 1080 no header of UC3 overflows and every title is whole beside its address", wide.length === 4 && wide.every((h) => h.overflow <= 0 && h.title), wide)

  // ---- Reset to seed keeps the switch ---------------------------------------------------------------------------------------
  await openTray()
  await page.getByTestId("reset").click()
  await page.getByTestId("reset-progress").filter({ hasText: "9 of 9" }).waitFor({ timeout: 180_000 })
  await signedIn(["register", "docs", "pid", "twin", "falkor"])
  const kept = { checked: await toggle.getAttribute("aria-checked"), addresses: await page.locator(".panel:not([data-hidden]) .addr").count(), reloaded: (await frameOf("register").evaluate(() => window.__mark).catch(() => null)) !== mark }
  await closeTray()
  check("reset-keeps", "Reset to seed starts a fresh workspace, every frame loaded again, and the switch is still on with an address in each of the five headers", kept.checked === "true" && kept.addresses === 5 && kept.reloaded, kept)

  // A reload starts with it off: nothing is stored.
  await page.reload({ waitUntil: "domcontentloaded" })
  await page.locator(".split").first().waitFor({ timeout: 60_000 })
  await page.waitForTimeout(500)
  const reloaded = { addresses: await page.locator(".addr").count(), stored: await page.evaluate(() => Object.keys(localStorage).filter((k) => /source/i.test(k))) }
  check("not-stored", "a reload starts with the switch off, and nothing about it is kept in this browser", reloaded.addresses === 0 && reloaded.stored.length === 0, reloaded)

  check("no-errors", "the shell threw no error", errors.length === 0, errors)
} catch (error) {
  check("run", "the run finished", false, String(error?.stack ?? error))
  await page?.screenshot({ path: join(evidence, "failure.png") }).catch(() => {})
} finally {
  await browser?.close()
  servers.stop()
}
const result = { browser: browserName, thirdPartyCookiesBlocked, at: new Date().toISOString(), checks }
writeFileSync(join(evidence, "result.json"), `${JSON.stringify(result, null, 2)}\n`)
const failed = checks.filter((c) => !c.pass)
console.log(`${checks.length - failed.length} of ${checks.length} checks pass (${browserName})`)
process.exit(failed.length ? 1 : 0)
