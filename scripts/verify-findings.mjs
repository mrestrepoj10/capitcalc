#!/usr/bin/env node
// Drives Validation findings (apps/findings), the UC3 derived panel, framed cross-site in the real
// shell on its UC3 preset beside the P&ID, the DMS and the register, in Chromium. RFP 3.4: a
// finding names its source record, revision, attribute, PO and rule; selecting it brings every
// panel to the tag; a proposed validated value is decided in the panel's own server, by its rights.
//
//   node scripts/verify-findings.mjs           starts shell, register, docs, pid, findings and ecl, runs, stops them
//   node scripts/verify-findings.mjs --reuse   uses servers already running on the origins below, starts the rest
//
// Resets the findings, the register and the P&ID to the seed first; the UC3 steps 5 to 7 walk
// ends with the presenter tray's reset. Writes screenshots and result.json to
// docs/evidence/findings/. Exits 1 if any check fails.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { createServer } from "node:http"
import { join } from "node:path"

import { assertFree, devServers, launchBrowser, localOrigin, ORIGINS, root, seed, waitUp } from "./lib/dev-servers.mjs"

const { shell: SHELL, register: REGISTER, docs: DOCS, pid: PID, findings: FINDINGS, ecl: ECL } = ORIGINS
const PUMP_A = "SCS-P-2101A"
const PUMP_B = "SCS-P-2101B"
const STORY = `R-04/${PUMP_B}/discharge_pressure_barg`
const OTHER = `R-02/${PUMP_B}/rated_power_kw`
const STRANGER = localOrigin("http://127.0.0.9:3999") // an origin that is not the shell
const evidence = join(root, "docs/evidence/findings")
mkdirSync(evidence, { recursive: true })

const checks = []
function check(id, name, pass, detail) {
  checks.push({ id, name, pass: Boolean(pass), detail })
  console.log(`${pass ? "PASS" : "FAIL"} (${id}) ${name}: ${JSON.stringify(detail).slice(0, 600)}`)
}

// The ECL is registered one click away, as in production, and joins the layout from the registry.
const APPS = ["shell", "register", "docs", "pid", "findings", "ecl"]
const PANELS = [
  { id: "register", origin: REGISTER },
  { id: "docs", origin: DOCS },
  { id: "pid", origin: PID },
  { id: "findings", origin: FINDINGS },
  { id: "ecl", origin: ECL },
]
const serving = (app) => fetch(ORIGINS[app]).then(() => true, () => false)
const reused = process.argv.includes("--reuse") ? (await Promise.all(APPS.map(async (a) => ((await serving(a)) ? a : null)))).filter(Boolean) : []
const servers = devServers(APPS.filter((a) => !reused.includes(a)))
await assertFree(APPS.filter((a) => !reused.includes(a)).map((a) => ORIGINS[a]))
for (const app of ["findings", "register", "pid"]) seed(app)
servers.start()
process.on("exit", servers.stop)

// What the seed says, computed here and not by the app: completeness of required attributes per class and per system.
const objects = readFileSync(join(root, "packages/seed/data/register/register_objects.jsonl"), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l))
function seedCompleteness(keyOf) {
  const rows = {}
  for (const o of objects) {
    const r = (rows[keyOf(o)] ??= { records: 0, required: 0, filled: 0, na: 0, blank: 0 })
    r.records++
    for (const a of o.attributes.filter((x) => x.required)) {
      r.required++
      if (a.value === "N/A" && a.notApplicable?.confirmed) r.na++
      else if (a.value === null || a.value === "N/A") r.blank++
      else r.filled++
    }
  }
  return rows
}
const run = JSON.parse(readFileSync(join(root, "apps/findings/data/run.json"), "utf8"))

let browser
let page
const secrets = { codes: [], cookies: [] }
const urls = []
const consoleLines = []
let messageLog = []
try {
  await Promise.all(APPS.map((a) => waitUp(ORIGINS[a])))
  // Another run may have taken a port between the check and the start: then the page would drive its servers.
  if (servers.log.some((l) => /EADDRINUSE|already in use|is in use/i.test(l))) throw new Error("a port is already serving: another run took it after the check")
  browser = await launchBrowser()
  const context = await browser.newContext({ viewport: { width: 1920, height: 1200 } })
  context.on("request", (r) => {
    urls.push(r.url())
    if (r.url().endsWith("/api/auth/exchange")) secrets.codes.push(JSON.parse(r.postData() ?? "{}").code)
  })
  page = await context.newPage()
  page.on("console", (m) => consoleLines.push(m.text()))

  // ---- the real shell on UC3: findings, P&ID, DMS and register, four panels ----------------------
  await page.goto(SHELL)
  await page.locator(`iframe[src^="${FINDINGS}"]`).waitFor({ state: "attached", timeout: 30_000 })
  await page.locator('[data-uc="uc3"]').click()
  await page.locator('[data-testid="stage"][data-use-case="uc3"]').waitFor()
  await page.waitForTimeout(500)
  const visible = await page.locator("section.panel[data-panel]:not([data-hidden])").evaluateAll((els) => els.map((e) => e.dataset.panel))
  const f = Object.fromEntries(PANELS.map((p) => [p.id, page.frameLocator(`iframe[src^="${p.origin}"]`)]))
  const frameOf = (origin) => page.frames().find((fr) => fr.url().startsWith(origin))
  const panelShot = (file) => page.locator('section.panel[data-panel="findings"]').screenshot({ path: join(evidence, file) })
  const markLog = () => page.evaluate(() => document.querySelectorAll('[data-testid="message-log"] li').forEach((li) => (li.dataset.old = "1")))
  const newLines = () => page.evaluate(() => [...document.querySelectorAll('[data-testid="message-log"] li')].filter((li) => !li.dataset.old).map((li) => li.textContent))
  const waitNew = (needle) =>
    page.waitForFunction((needle) => [...document.querySelectorAll('[data-testid="message-log"] li')].some((li) => !li.dataset.old && li.textContent.includes(needle)), needle, { timeout: 30_000 })
  check("preset", "UC3 shows four panels, findings beside the P&ID, the DMS and the register", JSON.stringify([...visible].sort()) === JSON.stringify(["docs", "findings", "pid", "register"]), { visible })

  async function signIn(app, persona) {
    const fr = f[app]
    await fr.getByRole("button", { name: "Sign in" }).and(fr.locator(":enabled")).waitFor({ timeout: 60_000 })
    const popup = page.waitForEvent("popup")
    await fr.getByRole("button", { name: "Sign in" }).click()
    const p = await popup
    await p.getByRole("button", { name: persona }).and(p.locator(":enabled")).click()
    await fr.getByTestId("auth-state").filter({ hasText: `Signed in as ${persona}` }).waitFor({ timeout: 30_000 })
    await page.getByTestId(`panel-status-${app}`).filter({ hasText: `Signed in as ${persona}` }).waitFor()
    const origin = PANELS.find((x) => x.id === app).origin
    for (const c of await context.cookies(origin)) if (c.name.endsWith("_session")) secrets.cookies.push(c.value)
  }
  async function switchPersona(persona) {
    await f.findings.getByRole("button", { name: "Sign out" }).click()
    await f.findings.getByTestId("auth-state").filter({ hasText: "Signed out" }).waitFor()
    await signIn("findings", persona)
  }
  async function openFinding(id) {
    const row = f.findings.locator(`[data-finding="${id}"][role="option"]`)
    // A tag selected elsewhere narrows the list to it; the finding is opened from the whole list.
    if (!(await row.count()) && (await f.findings.getByTestId("clear-context-filter").count())) await f.findings.getByTestId("clear-context-filter").click()
    await row.click()
    await f.findings.locator(`[data-testid="finding-detail"][data-finding="${id}"]`).waitFor()
  }
  /** A review call from inside the findings frame, as its own page makes it. */
  const call = (path, body) =>
    frameOf(FINDINGS).evaluate(
      async ([path, body]) => {
        const res = await fetch(path, { method: "POST", credentials: "include", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })
        return { status: res.status, body: await res.json().catch(() => null) }
      },
      [path, body]
    )
  const reviewsNow = () => frameOf(FINDINGS).evaluate(async () => (await fetch("/api/reviews", { credentials: "include" })).json())

  // ---- cross-site sign-in: the popup's code becomes a partitioned session of the findings app's own ----
  await signIn("register", "Package engineer")
  await signIn("docs", "Package engineer")
  await signIn("pid", "Package engineer")
  await signIn("findings", "Package engineer")
  await f.findings.getByTestId("finding-list").waitFor()
  const cookie = (await context.cookies(FINDINGS)).find((c) => c.name === "findings_session")
  const topLevel = await context.newPage()
  await topLevel.goto(FINDINGS)
  const topLevelAuth = await topLevel.getByTestId("auth-state").textContent()
  await topLevel.close()
  const trust = await page.getByTestId("trust-findings").textContent().catch(() => null)
  await panelShot("01-signed-in.png")
  check(
    "sign-in",
    "findings signs in through its own popup inside the cross-site frame; its session cookie is HttpOnly, Secure, SameSite=None and partitioned under the shell, so the app opened top-level is signed out; the shell shows it as Derived",
    cookie && cookie.httpOnly && cookie.secure && cookie.sameSite === "None" && cookie.partitionKey === `${new URL(SHELL).protocol}//${new URL(SHELL).hostname}` && topLevelAuth === "Signed out" && /derived/i.test(trust ?? ""),
    { cookie: cookie && { name: cookie.name, httpOnly: cookie.httpOnly, secure: cookie.secure, sameSite: cookie.sameSite, partitionKey: cookie.partitionKey }, topLevelAuth, trust, panelStatus: await page.getByTestId("panel-status-findings").textContent() }
  )

  // ---- the UC3 finding: blank register, datasheet 125, P&ID 110, required by the ECL; a click syncs every panel ----
  await markLog()
  await openFinding(STORY)
  await f.register.getByTestId("detail-tag").filter({ hasText: PUMP_B }).waitFor({ timeout: 30_000 })
  await f.pid.getByTestId("props-title").filter({ hasText: "P-2101B" }).waitFor({ timeout: 30_000 })
  await f.docs.locator('[data-testid="document-detail"][data-number="JIC-SCS-ME-DS-P2101B"]').waitFor({ timeout: 30_000 })
  await f.pid.locator('svg[data-loaded="true"]').waitFor({ timeout: 30_000 })
  for (const app of ["register", "pid", "docs"]) await waitNew(`context.ack from ${app}`)
  const lines = await newLines()
  const sent = lines.find((l) => l.includes("context.select from findings")) ?? ""
  const acks = Object.fromEntries(["register", "pid", "docs"].map((app) => [app, lines.find((l) => l.includes(`context.ack from ${app}`)) ?? ""]))
  const detail = f.findings.getByTestId("finding-detail")
  const source = async (system) => {
    const row = detail.getByTestId(`source-${system}`)
    return { text: (await row.innerText()).replace(/\s+/g, " "), value: (await row.getByTestId("value").innerText()).trim(), provenance: await row.getByTestId("provenance").getAttribute("data-provenance"), differs: await row.getAttribute("data-differs") }
  }
  const story = {
    rule: (await detail.getByTestId("fact-rule").innerText()).replace(/\s+/g, " "),
    attribute: (await detail.getByTestId("fact-attribute").innerText()).replace(/\s+/g, " "),
    ecl: (await detail.getByTestId("fact-ecl").innerText()).replace(/\s+/g, " "),
    po: (await detail.getByTestId("fact-po").innerText()).trim(),
    register: await source("register"),
    datasheet: await source("datasheet"),
    pid: await source("pid"),
  }
  const panels = {
    register: (await f.register.getByTestId("value-discharge_pressure_barg").textContent())?.trim() || "(blank)",
    pid: (await f.pid.getByTestId("prop-discharge_pressure_barg").textContent())?.trim(),
    docs: (await f.docs.getByTestId("document-number").textContent())?.trim(),
  }
  await page.waitForTimeout(400)
  await page.screenshot({ path: join(evidence, "02-uc3-finding-synced.png") })
  await panelShot("03-finding-detail.png")
  check(
    "uc3-finding",
    `the ${PUMP_B} discharge pressure finding names rule R-04, the attribute, the ECL requirement (required, critical, ECL-SYN 3.2, datasheet of record), PO-4500008, and all three sources with record, revision, value and provenance: register OBJ-101327 blank, datasheet JIC-SCS-ME-DS-P2101B C3 125 barg, P&ID JIC-SCS-PR-PID-2102 C3 110 barg`,
    story.rule.startsWith("R-04 Datasheet equals P&ID") &&
      story.attribute.includes("DischargePressure_barg") &&
      ["Required, critical", "Pump", "ECL-SYN 3.2", "deliverable of record: Equipment datasheet"].every((s) => story.ecl.includes(s)) &&
      story.po === "PO-4500008" &&
      story.register.text.includes("OBJ-101327") && story.register.value === "blank" &&
      story.datasheet.text.includes("JIC-SCS-ME-DS-P2101B") && story.datasheet.text.includes("C3") && story.datasheet.value === "125 barg" && story.datasheet.provenance === "provided" &&
      story.pid.text.includes("JIC-SCS-PR-PID-2102") && story.pid.text.includes("C3") && story.pid.value === "110 barg" &&
      [story.register, story.datasheet, story.pid].every((s) => s.differs === "true"),
    story
  )
  check(
    "sync",
    `clicking the finding sends context.select for ${PUMP_B}; the register, the P&ID and the DMS open it and ack handled true, and their own values agree with the finding (register blank, P&ID 110 barg, DMS on the datasheet)`,
    sent.includes(`"id":"${PUMP_B}"`) && Object.values(acks).every((a) => a.includes('"handled":true')) && panels.register === "(blank)" && panels.pid === "110 barg" && panels.docs === "JIC-SCS-ME-DS-P2101B",
    { sent, acks, panels }
  )

  // ---- RFP 3.4 step 3, side by side in the source panels: the selection carries the attribute, and the
  // P&ID shows its own value of it, marked, at its UC3 slot size (tour shot 33) ----
  {
    const frameBox = await page.locator(`iframe[src^="${PID}"]`).boundingBox()
    const pane = await f.pid.getByTestId("side-pane").boundingBox()
    const marked = f.pid.locator('.kv[data-context="true"]')
    const box = (await marked.count()) === 1 ? await marked.boundingBox() : null
    const inside = (b, o) => Boolean(b && o) && b.x >= o.x && b.y >= o.y && b.x + b.width <= o.x + o.width + 0.5 && b.y + b.height <= o.y + o.height + 0.5
    const hot = await f.pid.getByTestId(`hotspot-${PUMP_B}`).boundingBox()
    const canvas = await f.pid.getByTestId("sheet-canvas").boundingBox()
    const seen = {
      slot: frameBox && { width: Math.round(frameBox.width), height: Math.round(frameBox.height) },
      paneWidth: pane && Math.round(pane.width),
      marked: box ? (await marked.innerText()).replace(/\s+/g, " ") : null,
      markedInPane: inside(box, pane) && inside(box, frameBox),
      hotspotInCanvas: inside(hot, canvas) && inside(hot, frameBox),
    }
    await page.locator(`iframe[src^="${PID}"]`).screenshot({ path: join(evidence, "02a-pid-record-marked.png") })
    check(
      "uc3-pid-side-by-side",
      `the finding's selection carries the attribute; the P&ID, in its UC3 slot, shows Properties beside the drawing with its discharge pressure (110 barg) marked in the context colour and in view, and the pump's hotspot in view`,
      sent.includes('"attribute":"discharge_pressure_barg"') && seen.slot?.width < 700 && seen.paneWidth > 150 && seen.marked === "Discharge pressure 110 barg" && seen.markedInPane && seen.hotspotInCanvas,
      { sent, ...seen }
    )
  }

  // ---- the panel reads on a projector (tour shots 32 to 34) ----
  {
    const strip = (await f.findings.getByTestId("run-strip").innerText()).replace(/\s+/g, " ")
    const role = await f.findings.getByTestId("role").innerText()
    const [refresh] = run.run.refresh.split("; ")
    check(
      "run-strip",
      "the run strip shows the run time, the refresh approach and every source version apart from the findings (RFP 3.4), and the role as a permission, not a button",
      strip.includes("Run 1 · 13 Dec 02:00") && strip.includes(`Refresh ${refresh}`) && ["Register export 2026-12-13", "DMS index 2026-12-13", "P&ID export 2026-12-13", "ECL ECL-SYN 3.2"].every((t) => strip.includes(t)) && role === "Can propose",
      { strip, role }
    )
    const list = f.findings.getByTestId("finding-list")
    const rows = await list.evaluate((box) => {
      const tops = [...box.querySelectorAll('[role="option"]')].map((r) => r.offsetTop)
      return { scrollTop: Math.round(box.scrollTop), wholeTop: tops.some((t) => Math.abs(t - box.scrollTop) < 1) }
    })
    const meta = (await f.findings.locator(`[data-finding="${STORY}"][role="option"]`).getByTestId("attribute").innerText()).trim()
    const listText = await list.innerText()
    const strayPill = await f.findings.getByTestId("context-tag").count()
    check(
      "list-reads",
      "a finding names its attribute and unit, not the property identifier; the list's top row is whole after the open finding scrolled into view; no unlabelled context chip floats in the tab row",
      meta === "Discharge pressure · barg" && !listText.includes("DischargePressure_barg") && rows.wholeTop && strayPill === 0,
      { meta, rows, strayPill }
    )
    const head = await detail.locator(":scope > div").first().innerText()
    const chip = await detail.getByTestId("group-chip").getAttribute("data-group")
    const fit = await detail.evaluate((el) => ({ client: el.clientHeight, scroll: el.scrollHeight }))
    check(
      "detail-reads",
      "the open finding states its class as a marked chip, words its rule as an expectation, and is sized to its content (nothing cut, no empty band)",
      chip === "confirmed" && head.includes("Confirmed") && story.rule.includes("Expected: Datasheet and P&ID database agree") && fit.scroll <= fit.client + 1,
      { chip, rule: story.rule, fit }
    )
  }

  // ---- the ECL joins from the registry with the held context (tour shot 35) ----
  {
    await page.getByTestId("drawer-registry").click()
    await page.locator('[data-testid="drawer"][data-phase="open"]').waitFor()
    await page.getByTestId("add-ecl").click()
    await page.getByRole("button", { name: "Close the drawer" }).click()
    await page.locator('[data-testid="drawer"][data-phase="closed"]').waitFor()
    await signIn("ecl", "Package engineer")
    await f.ecl.getByTestId("context-attribute").waitFor({ timeout: 30_000 })
    await page.waitForTimeout(800) // the layout change
    const eclMark = (await f.ecl.getByTestId("context-attribute").innerText()).trim()
    const eclRow = f.ecl.getByTestId("attr-discharge_pressure_barg")
    const eclBox = await page.locator(`iframe[src^="${ECL}"]`).boundingBox()
    const rowBox = await eclRow.boundingBox()
    const eclRowLines = await f.ecl.locator('[data-testid="attributes"] tbody tr').evaluateAll((trs) => trs.map((tr) => tr.getBoundingClientRect().height))
    const fit = await detail.evaluate((el) => ({ client: el.clientHeight, scroll: el.scrollHeight }))
    const review = await detail.getByTestId("review").boundingBox()
    const findingsBox = await page.locator(`iframe[src^="${FINDINGS}"]`).boundingBox()
    const listSliver = await f.findings.getByTestId("finding-list").evaluate((box) => {
      const row = box.querySelector('[aria-selected="true"]')
      return { height: box.clientHeight, visible: getComputedStyle(box).visibility === "visible", sliver: getComputedStyle(box).visibility === "visible" && row ? box.clientHeight < row.offsetHeight : false }
    })
    await page.screenshot({ path: join(evidence, "02b-uc3-ecl-joined.png") })
    check(
      "ecl-joins",
      "the ECL added from the registry opens class Pump with the attribute in question marked and in view, every attribute row on one line; the findings panel, halved, keeps the open finding whole down to its Review block and shows no sliver of a list row",
      eclMark === "Discharge pressure" && rowBox && eclBox && rowBox.y + rowBox.height <= eclBox.y + eclBox.height && Math.max(...eclRowLines) < 32 && fit.scroll <= fit.client + 1 && review && findingsBox && review.y + review.height <= findingsBox.y + findingsBox.height && !listSliver.sliver,
      { eclMark, eclRowHeights: [...new Set(eclRowLines.map(Math.round))], fit, listSliver }
    )
    await page.getByTestId("drawer-registry").click()
    await page.locator('[data-testid="drawer"][data-phase="open"]').waitFor()
    await page.getByTestId("remove-ecl").click()
    await page.getByRole("button", { name: "Close the drawer" }).click()
    await page.locator('[data-testid="drawer"][data-phase="closed"]').waitFor()
    await page.waitForTimeout(800)
  }

  // ---- a tag chosen in another panel narrows the findings to it -----------------------------------
  await markLog()
  await f.register.getByTestId("filter-tag").fill(PUMP_A)
  await f.register.locator("[data-row-key]").filter({ hasText: PUMP_A }).first().click()
  await waitNew("context.ack from findings")
  const inboundAck = (await newLines()).find((l) => l.includes("context.ack from findings")) ?? ""
  const inboundRows = await f.findings.locator('[role="option"][data-finding]').evaluateAll((els) => els.map((e) => e.dataset.finding))
  const expectA = run.findings.filter((x) => x.tag === PUMP_A).map((x) => x.id)
  await panelShot("04-inbound-pump-a.png")
  check("inbound", `selecting ${PUMP_A} in the register narrows the findings to its ${expectA.length}, opens the first, and acks handled true`, inboundAck.includes('"handled":true') && JSON.stringify(inboundRows) === JSON.stringify(expectA), { inboundAck, inboundRows, expectA })
  await f.findings.getByTestId("clear-context-filter").click()

  // ---- review: engineer proposes; reviewer refused; approver cannot approve their own; approver approves ----
  await openFinding(STORY)
  await detail.getByTestId("propose-datasheet").click()
  await detail.getByTestId("review-message").filter({ hasText: "Proposed" }).waitFor()
  const proposedMark = await detail.getByTestId("review").getByTestId("review-mark").innerText()
  const proposal = (await reviewsNow()).find((r) => r.findingId === STORY && r.status === "proposed")

  await switchPersona("Project reviewer")
  await openFinding(STORY)
  await detail.getByTestId("approve").click()
  const reviewerUi = await detail.getByTestId("review-message").innerText()
  const reviewerApprove = await call(`/api/reviews/${proposal?._id}`, { decision: "approve" })
  const reviewerPropose = await call("/api/reviews", { findingId: OTHER, source: "datasheet" })
  await panelShot("05-reviewer-refused.png")
  check(
    "reviewer-403",
    "the project reviewer sees the proposal and the buttons, and the findings server refuses both an approval and a proposal with 403; the refusal shows in the panel",
    proposal && proposedMark === "Proposed" && reviewerApprove.status === 403 && reviewerPropose.status === 403 && reviewerUi.startsWith("Refused") && reviewerUi.includes("cannot approve"),
    { proposal: proposal && { value: proposal.value, source: proposal.source, record: proposal.record, revision: proposal.revision, by: proposal.proposedByName }, reviewerUi, reviewerApprove, reviewerPropose }
  )

  await switchPersona("Approver")
  await openFinding(OTHER)
  await detail.getByTestId("propose-datasheet").click()
  await detail.getByTestId("review-message").filter({ hasText: "Proposed" }).waitFor()
  await detail.getByTestId("approve").click()
  const selfUi = await detail.getByTestId("review-message").innerText()
  const own = (await reviewsNow()).find((r) => r.findingId === OTHER && r.status === "proposed")
  const selfApprove = await call(`/api/reviews/${own?._id}`, { decision: "approve" })
  await panelShot("06-self-approve-refused.png")
  check("self-approve-403", "an approver who proposed a value cannot approve it: 403 from the findings server, shown in the panel, and the proposal stays open", own && selfApprove.status === 403 && selfUi.includes("you proposed this value") && (await reviewsNow()).find((r) => r._id === own._id)?.status === "proposed", { selfUi, selfApprove, own: own && { value: own.value, by: own.proposedByName } })

  await openFinding(STORY)
  await detail.getByTestId("approve").click()
  await detail.getByTestId("validated").waitFor()
  const validated = (await detail.getByTestId("validated").innerText()).replace(/\s+/g, " ")
  const routes = await detail.locator('[data-testid^="route-"]').evaluateAll((els) => els.map((e) => e.dataset.testid))
  const decided = (await reviewsNow()).find((r) => r._id === proposal?._id)
  const rowMark = await f.findings.locator(`[data-finding="${STORY}"][role="option"]`).getByTestId("review-mark").innerText()
  const registerAfter = (await f.register.getByTestId("value-discharge_pressure_barg").textContent())?.trim() || "(blank)"
  await panelShot("07-approved.png")
  check(
    "approve",
    "the approver approves the engineer's proposal: the finding reads Validated 125 barg from datasheet C3 with who proposed and who approved, routes the correction to the register and the P&ID owners, and no source record changed (the register is still blank)",
    decided?.status === "approved" && decided.decidedByName === "Approver" && decided.proposedByName === "Package engineer" && validated.includes("Validated 125 barg") && validated.includes("JIC-SCS-ME-DS-P2101B rev C3") && JSON.stringify(routes) === JSON.stringify(["route-register", "route-pid"]) && rowMark === "Validated" && registerAfter === "(blank)",
    { validated: validated.slice(0, 300), routes, rowMark, registerAfter, decided: decided && { status: decided.status, proposedBy: decided.proposedByName, decidedBy: decided.decidedByName } }
  )

  // ---- dashboards: every count equals what the seed and the run say -------------------------------
  await f.findings.getByTestId("tab-dashboards").click()
  await f.findings.getByTestId("dashboards").waitFor()
  const readRows = () => f.findings.getByTestId("completeness-row").evaluateAll((els) => els.map((e) => ({ key: e.dataset.key, records: +e.dataset.records, required: +e.dataset.required, filled: +e.dataset.filled, na: +e.dataset.na, blank: +e.dataset.blank, shown: e.innerText.replace(/\s+/g, " ") })))
  const compare = (rendered, expected) => {
    const bad = []
    if (rendered.length !== Object.keys(expected).length) bad.push(`rows ${rendered.length} vs ${Object.keys(expected).length}`)
    for (const r of rendered) {
      const e = expected[r.key]
      const pct = (100 * (e?.filled + e?.na)) / e?.required
      if (!e || ["records", "required", "filled", "na", "blank"].some((k) => r[k] !== e[k]) || !r.shown.includes(`${pct.toFixed(1)}%`)) bad.push(r.key)
    }
    return bad
  }
  const byClass = await readRows()
  await panelShot("08-dashboards-class.png")
  await f.findings.getByTestId("dim-system").click()
  await f.findings.locator('[data-testid="completeness"][data-dimension="system"]').waitFor()
  const bySystem = await readRows()
  await panelShot("09-dashboards-system.png")
  const ruleRows = await f.findings.getByTestId("rule-row").evaluateAll((els) => els.map((e) => ({ rule: e.dataset.rule, total: +e.dataset.total, confirmed: +e.dataset.confirmed, gap: +e.dataset.gap, uncertain: +e.dataset.uncertain, not_assessable: +e.dataset.notAssessable, cleared: +e.dataset.cleared })))
  const ruleBad = ruleRows.filter((r) => {
    const mine = run.findings.filter((x) => x.rule === r.rule)
    return r.total !== mine.length || ["confirmed", "gap", "uncertain", "not_assessable", "cleared"].some((g) => r[g] !== mine.filter((x) => x.group === g).length)
  })
  const tileFindings = Number((await f.findings.getByTestId("tile-findings").getByTestId("tile-value").innerText()).replace(/,/g, ""))
  const tileRequired = Number((await f.findings.getByTestId("tile-required").getByTestId("tile-value").innerText()).replace(/,/g, ""))
  const required = objects.reduce((n, o) => n + o.attributes.filter((a) => a.required).length, 0)
  const classBad = compare(byClass, seedCompleteness((o) => o.equipmentClassName))
  const systemBad = compare(bySystem, seedCompleteness((o) => o.system))
  check(
    "dashboards",
    `completeness by equipment type (${byClass.length} rows) and by system (${bySystem.length} rows) equals the counts recomputed from the seed's ${objects.length} register records and ${required} required values; findings by rule (${ruleRows.length} rules) equal the run's ${run.findings.length} findings per rule and class`,
    classBad.length === 0 && systemBad.length === 0 && ruleRows.length === 10 && ruleBad.length === 0 && tileFindings === run.findings.length && tileRequired === required,
    { classBad, systemBad, ruleBad, tiles: { findings: tileFindings, required }, rules: ruleRows.map((r) => `${r.rule}:${r.total}`).join(" ") }
  )

  // ---- provenance: PROVIDED from a vendor feed, INFERRED from OCR at its own confidence ------------
  await f.findings.getByTestId("tab-provenance").click()
  await f.findings.locator(`[data-testid="provenance"][data-tag="${PUMP_B}"]`).waitFor()
  const pumpChain = (await f.findings.getByTestId("datasheet-chain").innerText()).replace(/\s+/g, " ")
  const pumpValue = await f.findings.getByTestId("value-discharge_pressure_barg").getByTestId("value-provenance").getAttribute("data-provenance")
  const aliasRow = (await f.findings.getByTestId("aliases").innerText()).replace(/\s+/g, " ")
  await panelShot("10-provenance-pump-b.png")
  await markLog()
  await frameOf(REGISTER).evaluate(
    ([shell, tag]) => window.parent.postMessage({ protocol: "capitcalc.context", v: 1, id: crypto.randomUUID(), ts: Date.now(), from: "register", topic: "context.select", payload: { target: { kind: "tag", id: tag }, origin: "register" } }, shell),
    [SHELL, "MOR-HL-8510A"]
  )
  await f.findings.locator('[data-testid="provenance"][data-tag="MOR-HL-8510A"]').waitFor({ timeout: 30_000 })
  const ocr = f.findings.getByTestId("value-mbl_kn").getByTestId("value-provenance")
  const ocrBadge = { kind: await ocr.getAttribute("data-provenance"), text: (await ocr.innerText()).replace(/\s+/g, " ") }
  await panelShot("11-provenance-ocr.png")
  check(
    "provenance",
    `${PUMP_B}'s datasheet values are PROVIDED by the vendor feed, its datasheet link PROVIDED, and its vendor tag alias INFERRED 0.98 as the shell resolves it; MOR-HL-8510A's minimum breaking load was read by OCR and shows INFERRED 0.58`,
    pumpChain.includes("JIC-SCS-ME-DS-P2101B") && pumpChain.includes("Structured vendor data feed") && pumpValue === "provided" && aliasRow.includes("NKS-P-69838 → SCS-P-2101B INFERRED 0.98") && ocrBadge.kind === "inferred" && ocrBadge.text === "INFERRED 0.58",
    { pumpChain, pumpValue, alias: aliasRow.slice(0, 200), ocrBadge }
  )

  // ---- RFP 3.4 steps 5 to 7: the register takes the validated value through its own approval, the
  // engineering company is notified, its correction arrives as P&ID drop 2, and the re-run resolves
  // the finding; then the presenter tray's reset returns every app to the seed ----
  {
    const ATTR = "discharge_pressure_barg"
    const strip = () => f.findings.getByTestId("run-strip").innerText().then((t) => t.replace(/\s+/g, " "))
    await f.findings.getByTestId("tab-findings").click()
    await switchPersona("Package engineer")
    await openFinding(STORY)
    await f.register.getByTestId("detail-tag").filter({ hasText: PUMP_B }).waitFor({ timeout: 30_000 })
    // The validated value is the datasheet's, as the finding shows it.
    const validated = Number((await detail.getByTestId("source-datasheet").getByTestId("value").innerText()).replace(/[^\d.]/g, ""))

    // Step 5: the engineer submits it in the register; the register's approver approves it there.
    await f.register.getByTestId(`edit-button-${ATTR}`).click()
    await f.register.getByTestId(`edit-${ATTR}`).fill(String(validated))
    await f.register.getByTestId(`submit-${ATTR}`).click()
    await f.register.getByTestId("submit-result").waitFor()
    await f.register.getByRole("button", { name: "Sign out" }).click()
    await f.register.getByTestId("signed-out-notice").waitFor()
    await signIn("register", "Approver")
    await f.register.getByTestId("open-approvals").click()
    const decided = page.waitForResponse((r) => r.url().startsWith(`${REGISTER}/api/approvals/`) && r.request().method() === "POST")
    await f.register.getByTestId(`approve-${PUMP_B}-${ATTR}`).click()
    const decision = await decided
    const registerDecision = `${decision.status()} ${(await decision.json()).status}`
    await f.findings.getByTestId("sources-changed").filter({ hasText: "Register changed" }).waitFor({ timeout: 30_000 })
    const afterStep5 = { strip: await strip(), decision: registerDecision }
    await panelShot("12-step5-register-changed.png")

    // Step 6: the reviewer may neither notify nor re-run; the engineer notifies the P&ID's owner.
    await switchPersona("Project reviewer")
    const reviewerNotify = await call("/api/notifications", { findingId: STORY })
    await f.findings.getByTestId("rerun").click()
    const reviewerRerunUi = await f.findings.getByTestId("notice").innerText()
    const reviewerRerun = await call("/api/runs", {})
    await switchPersona("Package engineer")
    await openFinding(STORY)
    await detail.getByTestId("notify").click()
    const notification = detail.getByTestId("notification")
    await notification.waitFor()
    const sent = { status: await notification.getAttribute("data-status"), text: (await notification.innerText()).replace(/\s+/g, " ") }
    await panelShot("13-step6-notified.png")
    check(
      "uc3-notify",
      `step 6: after the register approved ${validated} barg the panel says the register changed; the reviewer's notify and re-run get 403 from the findings server; the engineer's notification names the engineering contractor, ${PUMP_B}, ${validated} barg and the datasheet revision, and awaits the correction`,
      registerDecision === "200 approved" && afterStep5.strip.includes("Register changed") && reviewerNotify.status === 403 && reviewerRerun.status === 403 && reviewerRerunUi.startsWith("Refused") && sent.status === "sent" && [`Notified Engineering contractor`, PUMP_B, `${validated} barg`, "JIC-SCS-ME-DS-P2101B rev C3", "JIC-SCS-PR-PID-2102", "holds 110 barg", "Awaiting correction"].every((t) => sent.text.includes(t)),
      { afterStep5, reviewerNotify: reviewerNotify.status, reviewerRerun: reviewerRerun.status, reviewerRerunUi, sent }
    )

    // Step 7: the engineering company's correction arrives as P&ID drop 2 (a presenter's demo event).
    const staged = f.pid.getByTestId("staged-drop")
    await staged.waitFor({ timeout: 30_000 })
    const stagedText = (await staged.innerText()).replace(/\s+/g, " ")
    await page.locator(`iframe[src^="${PID}"]`).screenshot({ path: join(evidence, "14-step7-drop-staged.png") })
    await f.pid.getByTestId("apply-drop").click()
    await f.pid.getByTestId(`prop-${ATTR}`).filter({ hasText: `${validated} barg` }).waitFor({ timeout: 30_000 })
    const pidRecord = (await f.pid.getByTestId("props-record").innerText()).trim()
    const sheetLabel = await frameOf(PID).evaluate(async ([tag, key]) => {
      const svg = await (await fetch("/api/drawings/JIC-SCS-PR-PID-2102/sheet", { credentials: "include" })).text()
      return new DOMParser().parseFromString(svg, "image/svg+xml").querySelector(`[data-key="${tag}:${key}"]`)?.textContent ?? null
    }, [PUMP_B, ATTR])
    await f.findings.getByTestId("sources-changed").filter({ hasText: "Register and P&ID changed" }).waitFor({ timeout: 30_000 })
    await page.locator(`iframe[src^="${PID}"]`).screenshot({ path: join(evidence, "15-step7-drop-received.png") })

    // The re-run, by the declared refresh approach: on demand after a source change.
    await f.findings.getByTestId("rerun").click()
    await f.findings.getByTestId("notice").filter({ hasText: "Run 2" }).waitFor({ timeout: 60_000 })
    const runNote = await f.findings.getByTestId("notice").innerText()
    const resolved = f.findings.getByTestId("resolved-detail")
    await resolved.waitFor()
    const change = async (system) => ({ before: await resolved.getByTestId(`change-${system}`).getByTestId("before").innerText(), after: await resolved.getByTestId(`change-${system}`).getByTestId("after").innerText(), changed: await resolved.getByTestId(`change-${system}`).getAttribute("data-changed") })
    const lifecycle = {
      summary: (await resolved.getByTestId("resolved-summary").innerText()).replace(/\s+/g, " "),
      register: await change("register"),
      datasheet: await change("datasheet"),
      pid: await change("pid"),
      by: await resolved.getByTestId("resolved-by").innerText(),
      notified: await resolved.getByTestId("resolved-notification").innerText(),
      row: await f.findings.locator(`[data-finding="${STORY}"][role="option"]`).getAttribute("data-resolved"),
    }
    await f.findings.getByTestId("run-number").click()
    const log = await f.findings.getByTestId("run-log").locator("li").evaluateAll((els) => els.map((e) => ({ run: e.dataset.run, text: e.innerText.replace(/\s+/g, " ") })))
    const after = { strip: await strip(), log }
    await panelShot("16-step7-rerun-resolved.png")
    await f.findings.getByTestId("run-number").click()
    const live = await frameOf(FINDINGS).evaluate(async () => (await fetch("/api/run", { credentials: "include" })).json())
    const other = live.findings.find((x) => x.id === OTHER)
    const seedOther = run.findings.find((x) => x.id === OTHER)
    const dms = await frameOf(DOCS).evaluate(async (key) => (await (await fetch("/api/documents/JIC-SCS-ME-DS-P2101B", { credentials: "include" })).json()).preview?.fields.find((x) => x.key === key)?.text ?? null, ATTR)
    const values = {
      register: (await f.register.getByTestId(`value-${ATTR}`).textContent())?.trim(),
      pid: (await f.pid.getByTestId(`prop-${ATTR}`).textContent())?.trim(),
      pidSheet: sheetLabel,
      dms,
    }
    await page.screenshot({ path: join(evidence, "17-step7-sources-agree.png") })
    check(
      "uc3-rerun",
      `step 7: drop 2, labelled a demo of the engineering company's correction, sets ${PUMP_B} 110 to ${validated} barg in the P&ID database (its record and its sheet label say so); the re-run is run 2 with its time and the new register and P&ID versions; the finding is resolved with before and after (register blank to ${validated}, P&ID 110 to ${validated}, datasheet unchanged) and the versions that resolved it; the notification reads corrected; ${run.findings.length - 1} findings remain and the rated power conflict is as it was; the register, the P&ID and the DMS datasheet all read ${validated}`,
      stagedText.includes("Simulates the engineering company's correction") && stagedText.includes(`110 barg → ${validated} barg`) && stagedText.includes("JIC-SCS-ME-DS-P2101B rev C3") &&
        pidRecord.startsWith("Drop 2") && pidRecord.includes("Engineering contractor") && sheetLabel === `${validated} barg` &&
        runNote.includes("Run 2: 1 finding resolved, 0 raised") &&
        after.strip.includes("Run 2 ·") && after.strip.includes("Register export 2026-12-13 + 1 approved change") && after.strip.includes("P&ID drop 2") &&
        log.length === 2 && log[0].run === "2" && log[0].text.includes("On demand, by Package engineer") && log[0].text.includes("1 resolved") && log[1].text.includes("Nightly") &&
        lifecycle.row === "2" && lifecycle.summary.includes(`reads ${validated} barg in every source`) &&
        lifecycle.register.before === "blank" && lifecycle.register.after === `${validated} barg` && lifecycle.pid.before === "110 barg" && lifecycle.pid.after === `${validated} barg` && lifecycle.datasheet.changed === "false" &&
        lifecycle.by.includes("Register export 2026-12-13 + 1 approved change") && lifecycle.by.includes("P&ID database drop 2") && lifecycle.notified.includes("corrected in drop 2, confirmed by run 2") &&
        live.number === 2 && live.findings.length === run.findings.length - 1 && !live.findings.some((x) => x.id === STORY) && JSON.stringify(other?.sources.map((x) => x.value)) === JSON.stringify(seedOther.sources.map((x) => x.value)) &&
        values.register === `${validated} barg` && values.pid === `${validated} barg` && values.dms === String(validated),
      { stagedText, pidRecord, sheetLabel, runNote, after, lifecycle, remaining: live.findings.length, other: other?.summary, values }
    )

    // The presenter tray's reset: the drop undone, the register's value restored, the nightly run current again.
    await page.keyboard.press("Control+Shift+Period")
    await page.getByTestId("reset").click()
    await page.waitForFunction(
      () => ["register", "pid", "findings"].every((id) => {
        const row = document.querySelector(`[data-testid="reset-results"] li[data-panel="${id}"]`)
        return row && row.dataset.result !== "waiting"
      }),
      null,
      { timeout: 120_000 }
    )
    const resets = Object.fromEntries(await page.getByTestId("reset-results").locator("li").evaluateAll((els) => els.filter((e) => ["register", "pid", "findings"].includes(e.dataset.panel)).map((e) => [e.dataset.panel, { result: e.dataset.result, detail: e.querySelector(".detail")?.textContent }])))
    await page.keyboard.press("Escape")
    // The reset puts the workspace back on its first use case; the presenter returns to UC3.
    await page.locator('[data-uc="uc3"]').click()
    await page.locator('[data-testid="stage"][data-use-case="uc3"]').waitFor()
    await f.findings.getByTestId("run-number").filter({ hasText: "Run 1" }).waitFor({ timeout: 30_000 })
    // The reset cleared the shared context too; the finding brings the pump back to every panel.
    await openFinding(STORY)
    await f.pid.getByTestId(`prop-${ATTR}`).filter({ hasText: "110 barg" }).waitFor({ timeout: 30_000 })
    const back = {
      strip: await strip(),
      finding: await detail.getByTestId("source-pid").getByTestId("value").innerText(),
      notifications: (await frameOf(FINDINGS).evaluate(async () => (await fetch("/api/notifications", { credentials: "include" })).json())).length,
      staged: await f.pid.getByTestId("staged-drop").count(),
      register: await frameOf(REGISTER).evaluate(async () => {
        const res = await fetch("/api/objects/OBJ-101327", { credentials: "include" })
        return res.ok ? (await res.json()).object.attributes.find((a) => a.key === "discharge_pressure_barg")?.value : `status ${res.status}`
      }),
    }
    await panelShot("18-reset-seed-run.png")
    check(
      "uc3-reset",
      "the presenter tray's reset returns every app to the seed: the P&ID's drop 2 undone and staged again (110 barg), the register's approved value restored (blank), the runs and the notification removed, and run 1 current with the finding open",
      resets.pid?.result === "changed" && resets.findings?.result === "changed" && resets.register?.result === "changed" && back.strip.includes("Run 1 · 13 Dec 02:00") && back.strip.includes("P&ID export 2026-12-13") && back.finding === "110 barg" && back.notifications === 0 && back.staged === 1 && back.register === null,
      { resets, back }
    )
  }

  // ---- frame-ancestors: only the shell may frame the app; data and writes only for its own signed-in pages ----
  const csp = {}
  for (const path of ["/", "/signin", "/api/run", "/api/reviews"]) csp[path] = (await fetch(`${FINDINGS}${path}`)).headers.get("content-security-policy")
  const anonymous = {}
  for (const path of ["/api/run", "/api/reviews", `/api/tags/${PUMP_B}`, "/api/provenance"]) anonymous[path] = (await fetch(`${FINDINGS}${path}`)).status
  const crossSite = (await fetch(`${FINDINGS}/api/reviews`, { method: "POST", headers: { "content-type": "application/json", "sec-fetch-site": "cross-site" }, body: JSON.stringify({ findingId: STORY, source: "datasheet" }) })).status
  const stranger = await context.newPage()
  const refusals = []
  stranger.on("console", (m) => refusals.push(m.text()))
  const strangerServer = createServer((_req, res) => res.writeHead(200, { "content-type": "text/html" }).end(`<iframe title="Findings" src="${FINDINGS}/" width="900" height="400"></iframe>`))
  await new Promise((resolve) => strangerServer.listen(Number(new URL(STRANGER).port), new URL(STRANGER).hostname, resolve))
  await stranger.goto(`${STRANGER}/`)
  await stranger.waitForTimeout(3000)
  const strangerFramed = (await stranger.frames().find((fr) => fr.url().startsWith(FINDINGS))?.locator('[data-testid="findings"]').count().catch(() => 0)) ?? 0
  const refused = refusals.find((l) => l.includes("frame-ancestors")) ?? null
  await stranger.close()
  strangerServer.close()
  check(
    "csp",
    "every findings route sends frame-ancestors with the shell origin only; a page on another origin cannot frame it; the data routes refuse an anonymous caller and the review route refuses a cross-site write",
    Object.values(csp).every((v) => v === `frame-ancestors ${SHELL}`) && strangerFramed === 0 && refused !== null && Object.values(anonymous).every((s) => s === 401) && crossSite === 403,
    { csp, stranger: { origin: STRANGER, rendered: strangerFramed, console: refused }, anonymous, crossSite }
  )

  // ---- nothing secret in messages, URLs, console or server logs ------------------------------------
  await page.getByTestId("message-log").waitFor({ state: "attached" })
  messageLog = await page.getByTestId("message-log").locator("li").allTextContents()
  const needles = [...secrets.codes, ...secrets.cookies].filter(Boolean)
  const leaks = []
  for (const [where, items] of Object.entries({ messageLog, urls, console: consoleLines, serverLog: servers.log })) {
    for (const item of items) for (const needle of needles) if (item.includes(needle)) leaks.push({ where, item: item.slice(0, 120) })
  }
  check("no-leak", "no message, URL, console line or server log line carries a sign-in code or a session value", needles.length >= 12 && leaks.length === 0, {
    secretsSearchedFor: needles.length,
    searched: { messageLog: messageLog.length, urls: urls.length, console: consoleLines.length, serverLog: servers.log.length },
    leaks,
  })
} catch (error) {
  check("run", "script completed", false, String(error?.stack ?? error))
  await page?.screenshot({ path: join(evidence, "failure.png") }).catch(() => {})
} finally {
  await browser?.close()
  servers.stop()
}

writeFileSync(join(evidence, "message-log.json"), JSON.stringify(messageLog, null, 2) + "\n")
writeFileSync(join(evidence, "result.json"), JSON.stringify({ ranAt: new Date().toISOString(), reused, origins: ORIGINS, checks }, null, 2) + "\n")
const failed = checks.filter((c) => !c.pass)
console.log(failed.length ? `\n${failed.length} check(s) failed` : `\nall ${checks.length} checks passed`)
process.exit(failed.length ? 1 : 0)
