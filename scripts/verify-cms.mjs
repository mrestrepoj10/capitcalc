#!/usr/bin/env node
// Drives RFP 3.2 (UC1, systems completion) through the iPIMS CMS (apps/cms) framed cross-site by
// the shell beside the 3D model, the DMS, the register and Falkor Surface, in Chromium, and checks
// each outcome against the apps, their backend and the JIC model.
//
//   node scripts/verify-cms.mjs           resets the CMS tables to the seed, starts shell, cms, docs,
//                                         twin, register and falkor, runs, stops them
//   node scripts/verify-cms.mjs --reuse   uses servers already running on the origins below, starts the rest
//   VERIFY_SHELL_ORIGIN=... VERIFY_CMS_ORIGIN=... (one per app) node scripts/verify-cms.mjs
//                                         drives deployed apps (see scripts/lib/dev-servers.mjs)
//
// Writes screenshots and result.json to docs/evidence/cms/. Exits 1 if any check fails.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { createServer } from "node:http"
import { join } from "node:path"

import { assertFree, browserName, deployed, deployedServerLog, devServers, evidenceDir, launchBrowser, localOrigin, ORIGINS, root, seed, waitUp } from "./lib/dev-servers.mjs"

const { shell: SHELL, cms: CMS, docs: DOCS, twin: TWIN, register: REGISTER, falkor: FALKOR } = ORIGINS
const PUMP = "SCS-P-2101A" // UC0's pump: its check sheets must agree with Falkor Surface's
const MOTOR = "SCS-PM-2101A" // UC1 thread B: the pump motor whose B check sheets wait for the vendor
const VENDOR_DOC = "JIC-NKS-VM-2101"
const STRANGER = localOrigin("http://127.0.0.9:3999") // an origin that is not the shell
const evidence = evidenceDir("cms")
mkdirSync(evidence, { recursive: true })

const checks = []
function check(id, name, pass, detail) {
  checks.push({ id, name, pass: Boolean(pass), detail })
  console.log(`${pass ? "PASS" : "FAIL"} (${id}) ${name}: ${JSON.stringify(detail).slice(0, 500)}`)
}

// The answer key: the completions records the CMS was seeded from.
const model = JSON.parse(readFileSync(join(root, "../chevron-rfp/jic-model/out/completions.json"), "utf8")).records
const modelOf = (tag) => {
  const itrs = model.itrs.filter((i) => i.tag === tag)
  const punch = model.punch_items.filter((p) => p.tag === tag)
  const of = (t) => itrs.filter((i) => i.type === t)
  return {
    a: `${of("A").filter((i) => i.status === "Complete").length} / ${of("A").length}`,
    b: `${of("B").filter((i) => i.status === "Complete").length} / ${of("B").length}`,
    blocked: String(itrs.filter((i) => i.status === "Blocked").length),
    punch: `${punch.filter((p) => p.category === "A" && p.status === "Open").length} / ${punch.filter((p) => p.category === "B" && p.status === "Open").length}`,
    outstanding: itrs.filter((i) => i.status !== "Complete").map((i) => i.id).sort(),
  }
}

const APPS = ["shell", "cms", "docs", "twin", "register", "falkor"]
const serving = (app) => fetch(ORIGINS[app]).then(() => true, () => false)
const reused = deployed ? APPS : process.argv.includes("--reuse") ? (await Promise.all(APPS.map(async (a) => ((await serving(a)) ? a : null)))).filter(Boolean) : []
const servers = devServers(APPS.filter((a) => !reused.includes(a)))
if (!deployed) {
  await assertFree(APPS.filter((a) => !reused.includes(a)).map((a) => ORIGINS[a]))
  servers.start()
}
process.on("exit", servers.stop)
seed("cms")
const startedAt = new Date().toISOString()

let browser
const secrets = { codes: [], cookies: [] }
const urls = []
const consoleLines = []
const messageLog = []
const windows = []
try {
  await Promise.all(APPS.map((a) => waitUp(ORIGINS[a])))
  browser = await launchBrowser({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] })

  /** One person's browser: its own cookie jar, the shell, and helpers on its frames. */
  async function shellWindow(name, url = SHELL) {
    const context = await browser.newContext({ viewport: { width: 1920, height: 1080 } })
    context.on("request", (r) => {
      urls.push(r.url())
      if (r.url().endsWith("/api/auth/exchange")) secrets.codes.push(JSON.parse(r.postData() ?? "{}").code)
    })
    const page = await context.newPage()
    page.on("console", (m) => consoleLines.push(m.text()))
    await page.goto(url)
    await page.locator(`iframe[src^="${CMS}"]`).waitFor({ state: "attached", timeout: 30_000 })
    const origin = { cms: CMS, docs: DOCS, twin: TWIN, register: REGISTER, falkor: FALKOR }
    const f = Object.fromEntries(Object.entries(origin).map(([app, o]) => [app, page.frameLocator(`iframe[src^="${o}"]`)]))
    const w = {
      name,
      context,
      page,
      ...f,
      frame: (app) => page.frames().find((fr) => fr.url().startsWith(origin[app])),
      shot: (file) => page.screenshot({ path: join(evidence, file) }),
      cmsShot: (file) => page.locator(`iframe[src^="${CMS}"]`).screenshot({ path: join(evidence, file) }),
      async useCase(uc) {
        await page.locator(".brand").click() // keys reach the shell only while focus is in the shell
        await page.keyboard.press(String(Number(uc.slice(2)) + 1))
        await page.locator(`[data-testid="stage"][data-use-case="${uc}"]`).waitFor()
      },
      async signIn(app, persona) {
        const fr = f[app]
        await fr.getByRole("button", { name: "Sign in" }).and(fr.locator(":enabled")).waitFor({ timeout: 90_000 })
        const popup = page.waitForEvent("popup")
        await fr.getByRole("button", { name: "Sign in" }).click()
        const p = await popup
        await p.getByRole("button", { name: persona }).and(p.locator(":enabled")).click()
        await fr.getByTestId("auth-state").filter({ hasText: `Signed in as ${persona}` }).waitFor({ timeout: 30_000 })
        await page.getByTestId(`panel-status-${app}`).filter({ hasText: `Signed in as ${persona}` }).waitFor()
        for (const c of await context.cookies(origin[app])) if (c.name.endsWith("_session")) secrets.cookies.push(c.value)
      },
      /** The shell's tag command bar: type a tag, Enter broadcasts it to every panel. */
      async command(tag) {
        await page.getByTestId("command-input").fill(tag)
        await page.getByTestId("command-option").first().waitFor()
        await page.getByTestId("command-input").press("Enter")
      },
      async markLog() {
        await page.evaluate(() => document.querySelectorAll('[data-testid="message-log"] li').forEach((li) => (li.dataset.old = "1")))
      },
      newLines: () => page.evaluate(() => [...document.querySelectorAll('[data-testid="message-log"] li')].filter((li) => !li.dataset.old).map((li) => li.textContent)),
      waitNew: (needle) =>
        page.waitForFunction((needle) => [...document.querySelectorAll('[data-testid="message-log"] li')].some((li) => !li.dataset.old && li.textContent.includes(needle)), needle, { timeout: 60_000 }),
      log: () => page.getByTestId("message-log").locator("li").allTextContents(),
    }
    windows.push(w)
    return w
  }
  const attached = { state: "attached" }
  const summaryOf = async (cms) =>
    Object.fromEntries(
      await Promise.all(["a", "b", "blocked", "pending", "punch"].map(async (k) => [k, ((await cms.getByTestId(`summary-${k}`).textContent()) ?? "").trim()]))
    )
  const gridIds = (cms, grid) => cms.getByTestId(grid).locator("[data-row-key]").evaluateAll((rows) => rows.map((r) => r.dataset.rowKey))
  /** On screen without scrolling: inside the frame's viewport and not clipped by any scrolling or clipping ancestor. */
  const onScreen = (loc) =>
    loc.evaluate((el) => {
      const r = el.getBoundingClientRect()
      if (!r.width || !r.height) return false
      for (let p = el.parentElement; p; p = p.parentElement) {
        const s = getComputedStyle(p)
        if (s.overflowX === "visible" && s.overflowY === "visible") continue
        const c = p.getBoundingClientRect()
        if (r.left < c.left - 0.5 || r.right > c.right + 0.5 || r.top < c.top - 0.5 || r.bottom > c.bottom + 0.5) return false
      }
      return r.left >= -0.5 && r.top >= -0.5 && r.right <= innerWidth + 0.5 && r.bottom <= innerHeight + 0.5
    })
  const whole = (loc) => loc.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)

  // ---- the engineer: UC0 panels first, then the UC1 preset ------------------------------------
  const engineer = await shellWindow("engineer")
  await engineer.signIn("falkor", "Package engineer")
  await engineer.signIn("register", "Package engineer")
  await engineer.signIn("docs", "Package engineer")
  await engineer.useCase("uc1")
  const visible = await engineer.page.locator(".panel:not([data-hidden])").evaluateAll((els) => els.map((e) => e.dataset.panel))
  await engineer.signIn("cms", "Package engineer")
  await engineer.signIn("twin", "Package engineer")
  const cookie = (await engineer.context.cookies(CMS)).find((c) => c.name === "cms_session")
  const topLevel = await engineer.context.newPage()
  await topLevel.goto(CMS)
  const topLevelAuth = await topLevel.getByTestId("auth-state").textContent()
  await topLevel.close()
  check(
    "sign-in",
    "the UC1 preset frames the CMS beside the 3D model and the DMS (at most four panels); the CMS signs in through its own popup inside the cross-site frame, its session cookie is HttpOnly, Secure, SameSite=None and partitioned under the shell, so the CMS opened top-level is signed out",
    visible.includes("cms") && visible.includes("twin") && visible.includes("docs") && visible.length <= 4 &&
      cookie && cookie.httpOnly && cookie.secure && cookie.sameSite === "None" && cookie.partitionKey === `${new URL(SHELL).protocol}//${new URL(SHELL).hostname}` && topLevelAuth === "Signed out",
    { visible, cookie: cookie && { name: cookie.name, httpOnly: cookie.httpOnly, secure: cookie.secure, sameSite: cookie.sameSite, partitionKey: cookie.partitionKey }, topLevelAuth }
  )
  await engineer.twin.locator('[data-model-state="ready"]').waitFor({ timeout: 180_000 })
  await engineer.shot("01-uc1-signed-in.png")

  // ---- UC1 steps 1 and 2: the engineer picks the system in the CMS; its sub-systems colour by stage and the one behind for RFC stands out ----
  const cms = engineer.cms
  const SYSTEM = "21 Liquid Pumping"
  await cms.getByTestId("subsystem-grid").waitFor()
  const before = { detailOpen: await cms.locator('section[aria-label="Details"]').count(), bHeader: await onScreen(cms.getByRole("columnheader", { name: "B ITRs" })) }
  await engineer.markLog()
  await cms.getByTestId("system-select").selectOption(SYSTEM)
  await engineer.waitNew("context.ack from twin")
  await engineer.twin.locator(`[data-testid="overlay-legend"][data-scope="${SYSTEM}"]`).waitFor({ timeout: 60_000 }).catch(() => {})
  await engineer.page.waitForTimeout(2000)
  {
    const lines = await engineer.newLines()
    const sent = lines.find((l) => l.includes("context.select from cms")) ?? ""
    const ack = lines.find((l) => l.includes("context.ack from twin")) ?? ""
    const listed = await gridIds(cms, "subsystem-grid")
    const late = cms.locator('[data-row-key="21-01"] [data-testid="rfc-forecast"]')
    const lateText = (await late.innerText()).replace(/\s+/g, " ").trim()
    const onPlan = (await cms.locator('[data-row-key="21-02"] [data-testid="rfc-forecast"]').getAttribute("data-late")) ?? ""
    const behind = (await cms.getByTestId("summary-behind").innerText()).replace(/\s+/g, " ").trim()
    const legend = await engineer.twin.getByTestId("legend-row").evaluateAll((rows) => rows.map((r) => ({ status: r.dataset.status, objects: Number(r.dataset.objects) })).filter((r) => r.objects))
    // The system's sub-systems as the model's completions records hold them.
    const subs = model.subsystems.filter((x) => x.system === SYSTEM).sort((a, b) => a.subsystem.localeCompare(b.subsystem))
    const stagesWant = [...new Set(subs.map((x) => x.stage))].sort()
    const storySub = subs.find((x) => x.subsystem === "21-01")
    const dotted = (iso) => iso.split("-").reverse().join(".")
    const behindWant = subs.filter((x) => !x.rfc.actual && x.rfc_slip_days > 0).sort((a, b) => b.rfc_slip_days - a.rfc_slip_days).map((x) => `${x.subsystem} (${x.rfc_slip_days} days late)`)
    const shown = {
      detailOpen: await cms.locator('section[aria-label="Details"]').count(),
      lateOnScreen: await onScreen(late),
      bHeaderOnScreen: await onScreen(cms.getByRole("columnheader", { name: "B ITRs" })),
    }
    await engineer.shot("02s-system-21-in-cms-and-model.png")
    await engineer.cmsShot("02t-system-21.png")
    check(
      "uc1-system",
      `the CMS's own System picker selects ${SYSTEM}: it sends context.select of kind system, the 3D model acks it and colours its sub-systems by stage, one legend row per stage (${stagesWant.join(", ")}); the CMS lists ${subs.map((x) => x.subsystem).join(", ")} with the details pane folded away so every count column shows, 21-01's RFC forecast reads ${storySub.rfc_slip_days} days late on screen, 21-02's is on plan, and the summary names every sub-system behind for RFC, worst first (${behindWant.join(", ")})`,
      before.detailOpen === 0 && before.bHeader &&
        sent.includes('"kind":"system"') && sent.includes(SYSTEM) && ack.includes('"handled":true') && JSON.stringify(legend.map((r) => r.status).sort()) === JSON.stringify(stagesWant) &&
        JSON.stringify(listed) === JSON.stringify(subs.map((x) => x.subsystem)) && shown.detailOpen === 0 && shown.bHeaderOnScreen && shown.lateOnScreen &&
        lateText.includes(dotted(storySub.rfc.forecast)) && lateText.includes(`+${storySub.rfc_slip_days} d`) && onPlan === "false" && /behind for RFC/i.test(behind) && behind.includes(behindWant.join(", ")),
      { before, sent, ack, legend, stagesWant, listed, lateText, onPlan, behind, behindWant, shown }
    )
  }

  // ---- UC1 steps 2 to 4: the pump module behind for RFC, two B check sheets wait for the vendor ----
  await cms.getByTestId("filter-subsystem").fill("21-01")
  await engineer.markLog()
  await cms.locator('[data-row-key="21-01"]').click()
  {
    // UC1 (RFP 3.2): the sub-system picked in the CMS colours by stage in the 3D model, each stage in the CMS's own colour.
    await engineer.waitNew("context.ack from twin")
    await engineer.twin.locator('[data-testid="overlay-legend"][data-scope="21-01"]').waitFor({ timeout: 60_000 })
    const twinFrame = engineer.frame("twin")
    let settled = []
    for (let wait = 0; wait < 40 && !settled.length; wait++) {
      await engineer.page.waitForTimeout(250)
      settled = await twinFrame.evaluate(() => performance.getEntriesByType("measure").filter((m) => m.name === "twin:select-to-settled" && m.detail?.system))
    }
    await engineer.page.waitForTimeout(2000)
    await engineer.shot("02a-subsystem-21-01-in-model.png")
    const lines = await engineer.newLines()
    const sent = lines.find((l) => l.includes("context.select from cms")) ?? ""
    const ack = lines.find((l) => l.includes("context.ack from twin")) ?? ""
    const legend = await engineer.twin.getByTestId("legend-row").evaluateAll((rows) => rows.map((r) => ({ status: r.dataset.status, colour: r.dataset.colour, objects: Number(r.dataset.objects), tags: Number(r.dataset.tags) })))
    const { statuses } = await engineer.frame("cms").evaluate(async () => (await fetch("/api/overview", { credentials: "include" })).json())
    const cmsColour = Object.fromEntries(statuses.map((s) => [s.stage, s.colour.toLowerCase()]))
    const swatch = (await cms.locator('[data-row-key="21-01"] [data-colour]').getAttribute("data-colour")).toLowerCase()
    const stage = statuses.find((s) => s.colour.toLowerCase() === swatch)?.stage
    // The legend counts the whole system, 21-01 at full colour and its sibling sub-systems muted (DECISIONS, tour review: 3D Model).
    const inScope = legend.filter((r) => r.objects || r.tags)
    const disagree = legend.filter((r) => r.status !== "none" && cmsColour[r.status] !== r.colour.toLowerCase())
    const scopeLine = (await engineer.twin.getByTestId("overlay-legend").innerText()).replace(/\s+/g, " ")
    const systemStages = [...new Set(model.subsystems.filter((x) => x.system === "21 Liquid Pumping").map((x) => x.stage))].sort()
    check(
      "uc1-system-to-model",
      `picking sub-system 21-01 in the CMS sends context.select of kind system; the 3D model acks it, colours 21-01 at full colour by its stage within its system (stages ${systemStages.join(", ")}), and every stage in the legend has the CMS's own swatch colour`,
      sent.includes('"kind":"system"') && sent.includes('"21-01"') && ack.includes('"handled":true') && inScope.some((r) => r.status === stage && r.colour.toLowerCase() === swatch) &&
        JSON.stringify(inScope.map((r) => r.status).sort()) === JSON.stringify(systemStages) && scopeLine.includes("21-01 at full colour") && legend.length > 1 && disagree.length === 0,
      { sent, ack, cmsSwatch: { stage, colour: swatch }, inScope, systemStages, scopeLine: scopeLine.slice(0, 120), disagree, legendRows: legend.length }
    )
  }
  const rfcForecast = (await cms.getByTestId("forecast-rfc").textContent()).trim()
  const hold = (await cms.getByTestId("vendor-hold").textContent()).trim()
  await engineer.cmsShot("02-subsystem-21-01.png")
  {
    // With the system still in scope the strip names the late sub-system; with one sub-system it gives its RFC.
    const strip = cms.locator('[data-testid="summary-rfc"], [data-testid="summary-behind"]').first()
    const seen = {
      stripRfc: (await strip.innerText()).replace(/\s+/g, " ").trim(),
      stripOnScreen: await onScreen(strip),
      detailRfcOnScreen: await onScreen(cms.getByTestId("subsystem-rfc")),
      detailRfc: (await cms.getByTestId("subsystem-rfc").innerText()).trim(),
      titleWhole: await whole(cms.getByTestId("subsystem-title")),
    }
    check(
      "uc1-rfc-in-view",
      "with sub-system 21-01 open in the CMS, its RFC lateness is on screen without scrolling, in the summary above the grid and under the detail's title, and the title is whole",
      seen.stripRfc.includes("14 days late") && seen.stripOnScreen && seen.detailRfcOnScreen && seen.detailRfc.includes("14.02.2027, 14 days late") && seen.titleWhole,
      seen
    )
  }
  await cms.getByTestId("open-subsystem-checksheets").click()
  await cms.getByTestId("filter-tag").fill(MOTOR)
  await cms.locator(`[data-row-key="ITR-${MOTOR}-B01"]`).waitFor()
  await engineer.markLog()
  await cms.locator(`[data-row-key="ITR-${MOTOR}-B01"]`).click()
  await engineer.waitNew("context.ack from register")
  await engineer.waitNew("context.ack from falkor")
  await engineer.twin.getByTestId("focus-tag").filter({ hasText: MOTOR }).waitFor({ timeout: 30_000 }).catch(() => {})
  await engineer.waitNew("context.ack from twin").catch(() => {})
  const blockedRows = await cms.getByTestId("checksheet-grid").locator("[data-row-key]").filter({ hasText: "Blocked" }).evaluateAll((rows) => rows.map((r) => r.dataset.rowKey))
  const reason = (await cms.getByTestId("blocked-reason").textContent()).trim()
  const outLines = await engineer.newLines()
  const sent = outLines.find((l) => l.includes("context.select from cms")) ?? ""
  const acks = Object.fromEntries(["register", "falkor", "twin", "docs"].map((a) => [a, outLines.find((l) => l.includes(`context.ack from ${a}`)) ?? "(none)"]))
  await engineer.page.waitForTimeout(600)
  await engineer.shot("03-uc1-blocked-b-checksheets.png")
  await engineer.cmsShot("04-cms-blocked-detail.png")
  {
    const detail = cms.getByTestId("checksheet-detail")
    const emptyCells = await detail.locator("dd").evaluateAll((dds) =>
      dds.filter((dd) => !dd.textContent.trim()).map((dd) => ({ dd: Math.round(dd.getBoundingClientRect().height), row: Math.round(dd.parentElement.getBoundingClientRect().height) }))
    )
    const seen = {
      stripOnScreen: await onScreen(cms.getByTestId("summary-rfc")),
      milestoneOnScreen: await onScreen(cms.getByTestId("checksheet-rfc")),
      titleWhole: await whole(cms.getByTestId("detail-subtitle")),
      // The Title cell's text ends inside the grid's visible width, not under the detail pane.
      gridTitlesWhole: await cms.getByTestId("checksheet-grid").locator(`[data-row-key="ITR-${MOTOR}-B01"], [data-row-key="ITR-${MOTOR}-B02"]`).locator('[role="cell"]:nth-child(4)').evaluateAll((cells) =>
        cells.map((c) => {
          const range = document.createRange()
          range.selectNodeContents(c)
          return range.getBoundingClientRect().right <= c.closest('[role="table"]').getBoundingClientRect().right && c.scrollWidth <= c.clientWidth + 1
        })
      ),
      emptyCells,
    }
    check(
      "uc1-blocked-in-view",
      `the blocked ${MOTOR} B01 shows its RFC impact on screen (summary and the milestone it counts toward), its title whole in the detail header and the two blocked titles whole in the grid, and an empty value's divider runs the full row height`,
      seen.stripOnScreen && seen.milestoneOnScreen && seen.titleWhole && seen.gridTitlesWhole.length === 2 && seen.gridTitlesWhole.every(Boolean) &&
        seen.emptyCells.length > 0 && seen.emptyCells.every((c) => Math.abs(c.dd - c.row) <= 1),
      seen
    )
  }
  check(
    "uc1-story",
    `sub-system 21-01 is late for RFC (forecast 14.02.2027, 14 days late) under a vendor hold; ${MOTOR} has two blocked B check sheets awaiting ${VENDOR_DOC}`,
    rfcForecast.includes("14.02.2027") && rfcForecast.includes("14 days late") && hold.includes(VENDOR_DOC) &&
      JSON.stringify(blockedRows) === JSON.stringify([`ITR-${MOTOR}-B01`, `ITR-${MOTOR}-B02`]) && reason.includes("vendor information") && reason.includes(VENDOR_DOC),
    { rfcForecast, hold, blockedRows, reason }
  )
  check(
    "sync-out",
    `choosing a check sheet in the CMS sends context.select for ${MOTOR}; the register, Falkor Surface and the 3D model ack handled true`,
    sent.includes(`"id":"${MOTOR}"`) && ["register", "falkor", "twin"].every((a) => acks[a].includes('"handled":true')),
    { sent, acks }
  )

  // The vendor document opens in the DMS (RFP 3.2: supporting documents in iPIMS DMS).
  await engineer.markLog()
  await cms.getByTestId("awaiting-document").click()
  await engineer.waitNew("context.ack from docs")
  await engineer.docs.getByTestId("document-number").filter({ hasText: VENDOR_DOC }).waitFor({ timeout: 20_000 })
  const docAck = (await engineer.newLines()).find((l) => l.includes("context.ack from docs")) ?? ""
  await engineer.page.waitForTimeout(400)
  await engineer.shot("05-vendor-document-in-dms.png")
  check("dms", `the awaited ${VENDOR_DOC} opens in the DMS panel from the blocked check sheet`, docAck.includes('"handled":true'), { docAck })

  // ---- back: the register selects the UC0 pump, the CMS follows; counts agree with Falkor and the model ----
  await engineer.useCase("uc0")
  await engineer.markLog()
  await engineer.register.getByTestId("filter-tag").fill(PUMP)
  await engineer.register.locator("[data-row-key]").filter({ hasText: PUMP }).first().click()
  await engineer.waitNew("context.ack from cms")
  await cms.locator(`[data-testid="tag-summary"][data-tag="${PUMP}"]`).waitFor(attached)
  await engineer.falkor.getByTestId("work-table").filter({ hasText: PUMP }).waitFor(attached)
  const inLines = await engineer.newLines()
  const cmsAck = inLines.find((l) => l.includes("context.ack from cms")) ?? ""
  const counts = await summaryOf(cms)
  const cmsOutstanding = (await gridIds(cms, "checksheet-grid")).sort()
  const falkorWork = (await engineer.falkor.getByTestId("work-table").locator("td.font-mono").allTextContents()).map((s) => s.trim()).sort()
  const answer = modelOf(PUMP)
  await engineer.shot("06-uc0-register-to-cms.png")
  check("sync-in", `selecting ${PUMP} in the register reaches the CMS, which acks handled true and opens the tag`, cmsAck.includes('"handled":true') && inLines.some((l) => l.includes("context.select from register") && l.includes(PUMP)), { cmsAck })
  check(
    "counts",
    `${PUMP} in the CMS: A ${answer.a}, B ${answer.b}, blocked ${answer.blocked}, open punch A/B ${answer.punch}, as in the completions records; its ${answer.outstanding.length} outstanding check sheets are exactly the ones Falkor Surface lists`,
    counts.a === answer.a && counts.b === answer.b && counts.blocked === answer.blocked && counts.punch === answer.punch && counts.pending === "0" &&
      JSON.stringify(cmsOutstanding) === JSON.stringify(answer.outstanding) && JSON.stringify(falkorWork) === JSON.stringify(answer.outstanding),
    { cms: counts, model: { a: answer.a, b: answer.b, blocked: answer.blocked, punch: answer.punch }, cmsOutstanding, falkorWork }
  )

  // ---- native updates: the engineer completes a B check sheet (pending) and raises a punch item ----
  await engineer.useCase("uc1")
  const B01 = `ITR-${PUMP}-B01`
  await cms.locator(`[data-row-key="${B01}"]`).click()
  await cms.getByTestId("submit-completion").waitFor()
  await cms.getByTestId("complete-comment").fill("Interlock trip and reset witnessed")
  const submitted = engineer.page.waitForResponse((r) => r.url() === `${CMS}/api/checksheets/${B01}/complete` && r.request().method() === "POST")
  await cms.getByTestId("submit-completion").click()
  const submitStatus = (await submitted).status()
  await cms.getByTestId("pending-completion").waitFor()
  await cms.getByTestId(`grid-pending-${B01}`).waitFor()
  await cms.getByTestId("summary-pending").filter({ hasText: "1" }).waitFor()
  const afterSubmit = await summaryOf(cms)
  const engineerApprove = await engineer.frame("cms").evaluate(async () => {
    const queue = await (await fetch("/api/approvals", { credentials: "include" })).json()
    const r = await fetch(`/api/approvals/${queue.pending[0]._id}`, { method: "POST", credentials: "include", headers: { "content-type": "application/json" }, body: JSON.stringify({ decision: "approve" }) })
    return { status: r.status, body: await r.json() }
  })
  await engineer.cmsShot("07-engineer-completion-pending.png")
  check(
    "complete-pending",
    `the engineer submits ${B01} as Pass: 200, shown pending approval in the grid and the detail, and B stays ${answer.b} until an approver accepts it`,
    submitStatus === 200 && afterSubmit.b === answer.b && afterSubmit.pending === "1",
    { status: submitStatus, summary: afterSubmit }
  )

  await cms.getByTestId("view-punch").click()
  await cms.getByTestId("raise-punch-button").click()
  await cms.getByTestId("category-B").check()
  await cms.getByTestId("punch-description").fill("Coupling guard fixing bolt missing")
  const raised = engineer.page.waitForResponse((r) => r.url() === `${CMS}/api/punch` && r.request().method() === "POST")
  await cms.getByTestId("submit-punch").click()
  const raiseStatus = (await raised).status()
  await cms.locator(`[data-row-key="PL-${PUMP}-B1"]`).waitFor()
  await cms.getByTestId("summary-punch").filter({ hasText: "0 / 1" }).waitFor()
  const punchDetail = (await cms.getByTestId("punch-detail").innerText()).replace(/\s+/g, " ")
  await engineer.cmsShot("08-engineer-punch-raised.png")
  check(
    "punch",
    `the engineer raises a category B punch item on ${PUMP}: open at once as PL-${PUMP}-B1, counted in the tag's open punch items, raised by the engineer`,
    raiseStatus === 200 && punchDetail.includes("Coupling guard fixing bolt missing") && punchDetail.includes("Package engineer") && punchDetail.includes("Punch raised"),
    { status: raiseStatus, punchDetail: punchDetail.slice(0, 300) }
  )

  // ---- the approver: cannot approve their own completion, approves the engineer's ----------------
  const approver = await shellWindow("approver")
  await approver.useCase("uc1")
  await approver.signIn("cms", "Approver")
  await approver.command(PUMP)
  await approver.cms.locator(`[data-testid="tag-summary"][data-tag="${PUMP}"]`).waitFor()
  const B03 = `ITR-${PUMP}-B03`
  await approver.cms.locator(`[data-row-key="${B03}"]`).click()
  await approver.cms.getByTestId("submit-completion").click()
  await approver.cms.getByTestId("pending-completion").waitFor()
  await approver.cms.getByTestId("view-approvals").click()
  await approver.cms.getByTestId(`approve-${B03}`).waitFor()
  const ownDecision = approver.page.waitForResponse((r) => r.url().startsWith(`${CMS}/api/approvals/`) && r.request().method() === "POST")
  await approver.cms.getByTestId(`approve-${B03}`).click()
  const ownStatus = (await ownDecision).status()
  const ownMessage = (await approver.cms.getByTestId("decision-result").textContent()).trim()
  await approver.cmsShot("09-approver-own-refused.png")
  check(
    "self-approve-403",
    "no one approves their own completion: the approver's approval of the completion they submitted is refused with 403 by the CMS's server, and so is the engineer's approve call",
    ownStatus === 403 && /cannot approve a completion you submitted/.test(ownMessage) && engineerApprove.status === 403,
    { approverOwn: { status: ownStatus, message: ownMessage }, engineer: engineerApprove }
  )

  const decided = approver.page.waitForResponse((r) => r.url().startsWith(`${CMS}/api/approvals/`) && r.request().method() === "POST")
  await approver.cms.getByTestId(`approve-${B01}`).click()
  const approveStatus = (await decided).status()
  await approver.cms.getByTestId("decision-result").filter({ hasText: "approved" }).waitFor()
  await approver.cmsShot("10-approver-approved.png")
  {
    const edges = await approver.cms.getByTestId("approvals-view").locator("table").evaluateAll((tables) =>
      tables.map((t) => [...t.querySelectorAll("th")].map((th) => `${th.textContent}@${Math.round(th.getBoundingClientRect().left)}`))
    )
    check("approvals-grid", "the approvals queue and the recently decided list share one column grid: the same headers at the same positions", edges.length === 2 && JSON.stringify(edges[0]) === JSON.stringify(edges[1]), { edges })
  }
  // The engineer's window follows the CMS's log on its own.
  await cms.getByTestId("view-checksheets").click()
  await cms.getByTestId("include-completed").check()
  await cms.getByTestId("summary-b").filter({ hasText: "1 / 4" }).waitFor({ timeout: 15_000 })
  await cms.locator(`[data-row-key="${B01}"]`).click()
  await cms.getByTestId("tab-journal").click()
  const journal = await cms.getByTestId("journal").locator("tbody tr").allInnerTexts()
  const subsystem = await engineer.frame("cms").evaluate(async () => (await (await fetch("/api/overview", { credentials: "include" })).json()).subsystems.find((s) => s.subsystem === "21-01").counts)
  const seeded = model.subsystems.find((s) => s.subsystem === "21-01")
  await engineer.cmsShot("11-engineer-sees-approval.png")
  check(
    "approve",
    `the approver approves the engineer's ${B01} in a second window: 200; the engineer's CMS shows it complete, B 1 / 4, the journal has the submission and the approval, and sub-system 21-01 counts one more B check sheet and one more open B punch item`,
    approveStatus === 200 && journal.length === 2 && /Approver/.test(journal[0]) && /Approved/.test(journal[0]) && /Package engineer/.test(journal[1]) && /Submitted for approval/.test(journal[1]) &&
      subsystem.itrBComplete === seeded.itr_b_complete + 1 && subsystem.punchBOpen === seeded.punch_b_open + 1,
    { status: approveStatus, journal, counts: subsystem, seeded: { itrBComplete: seeded.itr_b_complete, punchBOpen: seeded.punch_b_open } }
  )

  // ---- the reviewer keeps read-only access ------------------------------------------------------
  const reviewer = await shellWindow("reviewer")
  await reviewer.useCase("uc1")
  await reviewer.signIn("cms", "Project reviewer")
  await reviewer.command(PUMP)
  await reviewer.cms.locator(`[data-testid="tag-summary"][data-tag="${PUMP}"]`).waitFor()
  await reviewer.cms.locator(`[data-row-key="ITR-${PUMP}-B02"]`).click()
  const refused = reviewer.page.waitForResponse((r) => r.url() === `${CMS}/api/checksheets/ITR-${PUMP}-B02/complete` && r.request().method() === "POST")
  await reviewer.cms.getByTestId("submit-completion").click()
  const refusedStatus = (await refused).status()
  const refusal = (await reviewer.cms.getByTestId("complete-result").textContent()).trim()
  const direct = await reviewer.frame("cms").evaluate(async (tag) => {
    const r = await fetch("/api/punch", { method: "POST", credentials: "include", headers: { "content-type": "application/json" }, body: JSON.stringify({ tag, category: "A", description: "should not be raised" }) })
    return { status: r.status, body: await r.json() }
  }, PUMP)
  await reviewer.cmsShot("12-reviewer-403.png")
  check(
    "reviewer-403",
    "the reviewer's completion is refused with 403 by the CMS's server through the UI, and a direct punch call is refused too",
    refusedStatus === 403 && /read-only/.test(refusal) && direct.status === 403,
    { ui: { status: refusedStatus, refusal }, direct }
  )

  // ---- the context link: the engineer shares the UC1 context; another person opens it -------------
  await engineer.command(MOTOR)
  await cms.locator(`[data-testid="tag-summary"][data-tag="${MOTOR}"]`).waitFor()
  await engineer.page.getByTestId("context-link-button").click()
  const link = await engineer.page.getByTestId("context-link-url").inputValue()
  await engineer.page.waitForTimeout(300)
  await engineer.shot("13-context-link.png")
  await engineer.page.keyboard.press("Escape")
  const params = [...new URL(link).searchParams.entries()]
  const recipient = await shellWindow("recipient", link)
  await recipient.page.locator('[data-testid="stage"][data-use-case="uc1"]').waitFor()
  await recipient.page.locator('[data-testid="pill"][data-active]').filter({ hasText: MOTOR }).waitFor({ timeout: 60_000 })
  const restored = {
    useCase: await recipient.page.getByTestId("stage").getAttribute("data-use-case"),
    pill: (await recipient.page.locator('[data-testid="pill"][data-active]').textContent()).trim(),
    addressBar: recipient.page.url(),
    cmsBeforeSignIn: (await recipient.cms.getByTestId("auth-state").textContent()).trim(),
  }
  await recipient.signIn("cms", "Project reviewer")
  await recipient.cms.locator(`[data-testid="tag-summary"][data-tag="${MOTOR}"]`).waitFor({ timeout: 30_000 })
  restored.cmsScope = (await recipient.cms.getByTestId("scope-label").textContent()).trim()
  restored.cmsBlocked = (await recipient.cms.getByTestId("summary-blocked").textContent()).trim()
  await recipient.page.waitForTimeout(500)
  await recipient.shot("14-context-link-opened.png")
  const needles = () => [...secrets.codes, ...secrets.cookies].filter(Boolean)
  check(
    "context-link",
    `the shell's context link carries only the use case and the tag (uc=uc1, tag=${MOTOR}), no token; a fresh browser opening it lands on UC1 with ${MOTOR} as context, the CMS asks for its own sign-in and then shows ${MOTOR}'s outstanding check sheets`,
    JSON.stringify(params) === JSON.stringify([["uc", "uc1"], ["tag", MOTOR]]) && needles().every((n) => !link.includes(n)) &&
      restored.useCase === "uc1" && restored.pill.includes(MOTOR) && restored.addressBar === `${SHELL}/` && restored.cmsBeforeSignIn === "Signed out" && restored.cmsScope === `Tag ${MOTOR}` && restored.cmsBlocked === "2",
    { link, params, restored }
  )

  // RFP 3.2 step 5: the CMS's own link to the outstanding items says what they wait for and what they delay.
  await recipient.cms.getByTestId("copy-link").click()
  const tagLink = await recipient.cms.getByTestId("cms-link").inputValue()
  const tagLinkSays = (await recipient.cms.getByTestId("cms-link-summary").innerText()).replace(/\s+/g, " ").trim()
  await recipient.cmsShot("14b-cms-link-outstanding.png")
  check(
    "cms-link-outstanding",
    `the CMS's own link on ${MOTOR} opens its outstanding check sheets and says so: the two blocked ones, the awaited ${VENDOR_DOC}, and the RFC forecast 14 days late`,
    tagLink === `${CMS}/tag/${MOTOR}` && tagLinkSays.includes("2 blocked") && tagLinkSays.includes(VENDOR_DOC) && tagLinkSays.includes("14 days late"),
    { tagLink, tagLinkSays }
  )

  // The CMS's own deep link to a check sheet, for the recipient's CMS.
  await recipient.cms.locator(`[data-row-key="ITR-${MOTOR}-B01"]`).click()
  await recipient.cms.getByTestId("copy-link").click()
  const cmsLink = await recipient.cms.getByTestId("cms-link").inputValue()
  const solo = await recipient.context.newPage()
  await solo.goto(cmsLink)
  const soloPopup = solo.waitForEvent("popup")
  await solo.getByRole("button", { name: "Sign in" }).and(solo.locator(":enabled")).click()
  const sp = await soloPopup
  await sp.getByRole("button", { name: "Project reviewer" }).and(sp.locator(":enabled")).click()
  await solo.locator(`[data-testid="checksheet-detail"][data-itr="ITR-${MOTOR}-B01"]`).waitFor({ timeout: 30_000 })
  await solo.setViewportSize({ width: 1600, height: 900 })
  await solo.waitForTimeout(400)
  await solo.screenshot({ path: join(evidence, "15-cms-deep-link-full.png") })
  for (const c of await recipient.context.cookies()) if (c.name.endsWith("_session")) secrets.cookies.push(c.value)
  await solo.close()
  check("cms-link", "the CMS's own link to a check sheet is its address and the ITR number only; opened top-level it signs in natively and opens that check sheet", cmsLink === `${CMS}/itr/ITR-${MOTOR}-B01`, { cmsLink })

  // ---- frame-ancestors: only the shell may frame the CMS; data only for a signed-in caller --------
  const csp = {}
  for (const path of ["/", "/signin", `/tag/${PUMP}`, `/itr/ITR-${MOTOR}-B01`, "/api/overview"]) csp[path] = (await fetch(`${CMS}${path}`)).headers.get("content-security-policy")
  const anonymous = {}
  for (const path of ["/api/overview", `/api/records?tag=${PUMP}`, `/api/checksheets/ITR-${MOTOR}-B01`, "/api/approvals"]) anonymous[path] = (await fetch(`${CMS}${path}`)).status
  const crossSite = (await fetch(`${CMS}/api/punch`, { method: "POST", headers: { "content-type": "application/json", "sec-fetch-site": "cross-site" }, body: "{}" })).status
  let framed = 0
  let refusedLine = null
  if (!deployed) {
    const stranger = await engineer.context.newPage()
    const refusals = []
    stranger.on("console", (m) => refusals.push(m.text()))
    const strangerServer = createServer((_req, res) => res.writeHead(200, { "content-type": "text/html" }).end(`<iframe title="CMS" src="${CMS}/" width="900" height="400"></iframe>`))
    await new Promise((resolve) => strangerServer.listen(Number(new URL(STRANGER).port), new URL(STRANGER).hostname, resolve))
    await stranger.goto(`${STRANGER}/`)
    await stranger.waitForTimeout(3000)
    framed = (await stranger.frames().find((fr) => fr.url().startsWith(CMS))?.locator('[data-testid="cms"]').count().catch(() => 0)) ?? 0
    refusedLine = refusals.find((l) => l.includes("frame-ancestors")) ?? null
    await stranger.close()
    strangerServer.close()
  }
  check(
    "csp",
    "every CMS route sends frame-ancestors with the shell origin only; a page on another origin cannot frame it; data routes refuse an anonymous caller and writes refuse a cross-site one",
    Object.values(csp).every((v) => v === `frame-ancestors ${SHELL}`) && Object.values(anonymous).every((s) => s === 401) && crossSite === 403 && framed === 0 && (deployed || refusedLine !== null),
    { csp, anonymous, crossSitePost: crossSite, stranger: deployed ? "skipped on deployed apps" : { origin: STRANGER, rendered: framed, console: refusedLine } }
  )

  // ---- nothing secret in messages, URLs, the context link, console or server logs ----------------
  for (const w of windows) messageLog.push(...(await w.log()))
  if (deployed) await new Promise((r) => setTimeout(r, 15_000)) // let Vercel ingest the run's log lines
  const serverLog = deployed ? deployedServerLog(startedAt) : servers.log
  const leaks = []
  for (const [where, items] of Object.entries({ messageLog, urls, contextLink: [link, cmsLink], console: consoleLines, serverLog })) {
    for (const item of items) for (const needle of needles()) if (item.includes(needle)) leaks.push({ where, item: item.slice(0, 120) })
  }
  check("no-leak", "no message, URL, context link, console line or server log line carries a sign-in code or a session value", needles().length >= 10 && leaks.length === 0, {
    secretsSearchedFor: needles().length,
    searched: { messageLog: messageLog.length, urls: urls.length, console: consoleLines.length, serverLog: serverLog.length },
    leaks,
  })
} catch (error) {
  check("run", "script completed", false, String(error?.stack ?? error))
  await windows.at(-1)?.page.screenshot({ path: join(evidence, "failure.png") }).catch(() => {})
} finally {
  await browser?.close()
  servers.stop()
}

writeFileSync(join(evidence, "message-log.json"), JSON.stringify(messageLog, null, 2) + "\n")
writeFileSync(join(evidence, "result.json"), JSON.stringify({ ranAt: new Date().toISOString(), browser: `${browserName} ${browser?.version()}`, reused, origins: ORIGINS, checks }, null, 2) + "\n")
const failed = checks.filter((c) => !c.pass)
console.log(failed.length ? `\n${failed.length} check(s) failed` : `\nall ${checks.length} checks passed`)
process.exit(failed.length ? 1 : 0)
