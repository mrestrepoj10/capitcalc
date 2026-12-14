#!/usr/bin/env node
// Drives RFP 3.1 steps 3 to 7 through the two iPIMS source apps framed by the shell, in
// Chromium, and checks each outcome against the real apps and their backend. Also the iPIMS
// pieces other use cases lean on: the attribute in context (RFP 3.4), a sub-system's
// documents (RFP 3.2), previews for the documents the demo stories open, and a framed app
// that keeps its own app bar in view and its context across a change of session.
//
//   node scripts/verify-uc0.mjs           resets the register to its seed, starts shell, register
//                                         and docs dev servers, runs, stops them
//   node scripts/verify-uc0.mjs --reuse   uses servers already running on the origins below
//   VERIFY_SHELL_ORIGIN=... VERIFY_REGISTER_ORIGIN=... VERIFY_DOCS_ORIGIN=... node scripts/verify-uc0.mjs
//                                         drives deployed apps (see scripts/lib/dev-servers.mjs)
//
// Writes screenshots and result.json to docs/evidence/uc0-apps/. Exits 1 if any check fails.
import { execFileSync } from "node:child_process"
import { mkdirSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import { join } from "node:path"
import { pathToFileURL } from "node:url"

import {
  appEnv,
  assertFree,
  browserName,
  deployed,
  deployedServerLog,
  devServers,
  evidenceDir,
  launchBrowser,
  ORIGINS,
  root,
  seed,
  thirdPartyCookiesBlocked,
  waitUp,
} from "./lib/dev-servers.mjs"

const { shell: SHELL, register: REGISTER, docs: DOCS } = ORIGINS
const TAG = "SCS-P-2101A"
const DATASHEET = "JIC-SCS-ME-DS-P2101A"
const ATTR = "discharge_pressure_barg"
/** Documents the tour lands on: the no-model tag, UC1's motor and its awaited vendor manual, UC4's replacement motor. */
const STORY_DOCUMENTS = ["JIC-SCS-IC-DS-PT1191A", "JIC-SCS-EL-DS-PM2101A", "JIC-NKS-VM-2101", "JIC-SCS-EL-DS-PM2101R", "JIC-SCS-ME-DS-K1101B"]
const evidence = evidenceDir("uc0-apps")
mkdirSync(evidence, { recursive: true })

const checks = []
function check(id, name, pass, detail) {
  checks.push({ id, name, pass: Boolean(pass), detail })
  console.log(`${pass ? "PASS" : "FAIL"} (${id}) ${name}: ${JSON.stringify(detail).slice(0, 400)}`)
}

const servers = devServers(["shell", "register", "docs"])
if (!process.argv.includes("--reuse") && !deployed) {
  await assertFree([SHELL, REGISTER, DOCS])
  servers.start()
}
process.on("exit", servers.stop)
seed("register")
const startedAt = new Date().toISOString()

let browser
const secrets = { codes: [], cookies: [] }
const urls = []
const messageLog = []
try {
  await Promise.all([waitUp(SHELL), waitUp(REGISTER), waitUp(DOCS)])
  browser = await launchBrowser()

  async function shellWindow(name) {
    const context = await browser.newContext({ viewport: { width: 2200, height: 1150 } })
    context.on("request", (r) => {
      urls.push(r.url())
      if (r.url().endsWith("/api/auth/exchange")) secrets.codes.push(JSON.parse(r.postData() ?? "{}").code)
    })
    const page = await context.newPage()
    await page.goto(SHELL)
    const frames = {
      register: page.frameLocator('[data-panel="register"] iframe'),
      docs: page.frameLocator('[data-panel="docs"] iframe'),
    }
    const origin = { register: REGISTER, docs: DOCS }
    return {
      name,
      context,
      page,
      ...frames,
      frame: (app) => page.frames().find((f) => f.url().startsWith(origin[app])),
      shot: (file) => page.screenshot({ path: join(evidence, file) }),
      async signIn(app, persona) {
        const frame = frames[app]
        await frame.getByRole("button", { name: "Sign in" }).and(frame.locator(":enabled")).waitFor({ timeout: 60_000 })
        const popup = page.waitForEvent("popup")
        await frame.getByRole("button", { name: "Sign in" }).click()
        const p = await popup
        await p.getByRole("button", { name: persona }).and(p.locator(":enabled")).click()
        await frame.getByTestId("auth-state").filter({ hasText: `Signed in as ${persona}` }).waitFor({ timeout: 30_000 })
        await page.getByTestId(`panel-status-${app}`).filter({ hasText: `Signed in as ${persona}` }).waitFor()
        for (const c of await context.cookies(origin[app])) if (c.name.endsWith("_session")) secrets.cookies.push(c.value)
      },
      async openTag(tag) {
        await frames.register.getByTestId("filter-tag").fill(tag)
        await frames.register.locator("[data-row-key]").filter({ hasText: tag }).first().click()
        await frames.register.getByTestId("detail-tag").filter({ hasText: tag }).waitFor()
      },
      async log() {
        return page.getByTestId("message-log").locator("li").allTextContents()
      },
    }
  }

  // ---- context sync: register -> docs and docs -> register --------------------
  const engineer = await shellWindow("engineer")
  await engineer.signIn("register", "Package engineer")
  await engineer.signIn("docs", "Package engineer")
  await engineer.shot("01-shell-both-signed-in.png")

  await engineer.openTag(TAG)
  await engineer.docs.getByTestId("document-number").filter({ hasText: DATASHEET }).waitFor({ timeout: 15_000 })
  const docsSelected = await engineer.docs.locator('[role="row"][aria-selected="true"]').getAttribute("data-row-key")
  const tagContext = await engineer.docs.getByTestId("tag-context").textContent()
  let log = await engineer.log()
  check("sync-tag", `selecting ${TAG} in the register selects its datasheet in the DMS`, docsSelected === DATASHEET && log.some((l) => l.includes("context.select from register to docs") && l.includes(TAG)) && log.some((l) => l.includes("context.ack from docs") && l.includes('"handled":true')), {
    docsSelectedRow: docsSelected,
    tagContext,
    messages: log.filter((l) => l.includes("context.")).slice(-2),
  })
  await engineer.shot("02-sync-register-to-dms.png")

  await engineer.docs.getByTestId("tag-context").getByRole("button").click()
  await engineer.docs.getByTestId("filter-number").fill("JIC-SCS-ME-DS-P2101B")
  await engineer.docs.locator('[data-row-key="JIC-SCS-ME-DS-P2101B"]').click()
  await engineer.register.getByTestId("detail-tag").filter({ hasText: "SCS-P-2101B" }).waitFor({ timeout: 15_000 })
  const registerSelected = await engineer.register.locator('[role="row"][aria-selected="true"]').textContent()
  log = await engineer.log()
  check("sync-document", "selecting the datasheet of SCS-P-2101B in the DMS selects SCS-P-2101B in the register", registerSelected.includes("SCS-P-2101B") && log.some((l) => l.includes("context.select from docs to register") && l.includes("JIC-SCS-ME-DS-P2101B")), {
    registerSelectedRow: registerSelected,
    messages: log.filter((l) => l.includes("context.")).slice(-2),
  })
  await engineer.shot("03-sync-dms-to-register.png")
  await engineer.docs.getByTestId("filter-number").fill("")

  // ---- step 3 and 6: blank in the register, engineer submits 125 barg ----------
  await engineer.openTag(TAG)
  const blankBefore = (await engineer.register.getByTestId(`value-${ATTR}`).textContent()).trim()
  await engineer.register.getByTestId(`edit-button-${ATTR}`).click()
  await engineer.register.getByTestId(`edit-${ATTR}`).fill("125")
  const submitted = engineer.page.waitForResponse((r) => r.url() === `${REGISTER}/api/changes` && r.request().method() === "POST")
  await engineer.register.getByTestId(`submit-${ATTR}`).click()
  const submitStatus = (await submitted).status()
  await engineer.register.getByTestId(`pending-${ATTR}`).waitFor()
  await engineer.register.getByTestId(`grid-pending-${TAG}`).waitFor()
  const pendingBadge = await engineer.register.getByTestId(`pending-${ATTR}`).textContent()
  const valueWhilePending = (await engineer.register.getByTestId(`value-${ATTR}`).textContent()).trim()
  check("submit", "engineer submits 125 barg: 200, shown pending in grid and detail, value still blank", blankBefore === "" && submitStatus === 200 && valueWhilePending === "" && pendingBadge.includes("125 barg"), {
    before: blankBefore || "(blank)",
    status: submitStatus,
    pendingBadge,
    currentWhilePending: valueWhilePending || "(blank)",
  })
  await engineer.shot("04-engineer-submitted-pending.png")

  // The engineer cannot approve their own change: the server refuses.
  const selfApprove = await engineer.frame("register").evaluate(async () => {
    const queue = await (await fetch("/api/approvals", { credentials: "include" })).json()
    const id = queue.pending[0]._id
    const r = await fetch(`/api/approvals/${id}`, { method: "POST", credentials: "include", headers: { "content-type": "application/json" }, body: JSON.stringify({ decision: "approve" }) })
    return { status: r.status, body: await r.json() }
  })
  check("self-approve", "the engineer's own approve call is refused with 403", selfApprove.status === 403, selfApprove)

  // ---- approver in a second window approves ------------------------------------
  const approver = await shellWindow("approver")
  await approver.signIn("register", "Approver")
  await approver.register.getByTestId("open-approvals").click()
  await approver.register.getByTestId(`approve-${TAG}-${ATTR}`).waitFor()
  await approver.shot("05-approver-queue.png")
  const decided = approver.page.waitForResponse((r) => r.url().startsWith(`${REGISTER}/api/approvals/`) && r.request().method() === "POST")
  await approver.register.getByTestId(`approve-${TAG}-${ATTR}`).click()
  const decideStatus = (await decided).status()
  await approver.register.getByTestId("decision-result").waitFor()
  const decision = await approver.register.getByTestId("decision-result").textContent()
  await approver.shot("06-approver-approved.png")

  // The engineer's window picks the change up by itself.
  await engineer.register.getByTestId(`value-${ATTR}`).filter({ hasText: "125 barg" }).waitFor({ timeout: 20_000 })
  await engineer.register.getByTestId(`grid-pending-${TAG}`).waitFor({ state: "detached" })
  const staleNotice = await engineer.register.getByTestId("submit-result").count()
  await engineer.register.getByTestId("tab-log").click()
  const entries = await engineer.register.getByTestId("log-entries").locator("tbody tr").allTextContents()
  check("approve", "approver approves in a second window: register shows 125 barg current and the log entries", decideStatus === 200 && staleNotice === 0 && entries.length === 2 && entries[0].includes("Approver") && entries[0].includes("Approved") && entries[0].includes("(blank)") && entries[0].includes("125 barg") && entries[1].includes("Package engineer") && entries[1].includes("Submitted for approval"), {
    status: decideStatus,
    decision,
    submitNoticeGoneOnceDecided: staleNotice === 0,
    logEntries: entries,
  })
  await engineer.shot("07-register-current-and-log.png")

  // ---- step 7: the reviewer cannot submit ---------------------------------------
  const reviewer = await shellWindow("reviewer")
  await reviewer.signIn("register", "Project reviewer")
  await reviewer.openTag(TAG)
  await reviewer.register.getByTestId(`edit-button-${ATTR}`).click()
  await reviewer.register.getByTestId(`edit-${ATTR}`).fill("130")
  const refused = reviewer.page.waitForResponse((r) => r.url() === `${REGISTER}/api/changes` && r.request().method() === "POST")
  await reviewer.register.getByTestId(`submit-${ATTR}`).click()
  const refusedStatus = (await refused).status()
  await reviewer.register.getByTestId("submit-result").waitFor()
  const refusal = await reviewer.register.getByTestId("submit-result").textContent()
  // The answer stands at the field: edit mode left, the stored value back, both in view.
  const atField = await reviewer.register.getByTestId(`attr-${ATTR}`).getByTestId("submit-result").count()
  const stillEditing = await reviewer.register.getByTestId(`edit-${ATTR}`).count()
  const storedAfter = (await reviewer.register.getByTestId(`value-${ATTR}`).textContent()).trim()
  const inView = await reviewer.register.getByTestId("submit-result").evaluate((el) => {
    const r = el.getBoundingClientRect()
    return r.top >= 0 && r.bottom <= innerHeight
  })
  const direct = await reviewer.frame("register").evaluate(async (tag) => {
    const objects = await (await fetch("/api/objects", { credentials: "include" })).json()
    const objectId = objects.find((o) => o.tag === tag).objectId
    const r = await fetch("/api/changes", { method: "POST", credentials: "include", headers: { "content-type": "application/json" }, body: JSON.stringify({ objectId, attribute: "discharge_pressure_barg", value: "130" }) })
    return { status: r.status, body: await r.json() }
  }, TAG)
  check("reviewer-403", "the reviewer's submit is refused with 403 by the server, through the UI and a direct call; the UI shows it at the field, out of edit mode, with the stored value", refusedStatus === 403 && direct.status === 403 && /read-only/.test(refusal) && /403/.test(refusal) && atField === 1 && stillEditing === 0 && storedAfter === "125 barg" && inView, {
    viaUi: { status: refusedStatus, shown: refusal, atField: atField === 1, editModeLeft: stillEditing === 0, storedAfter, inView },
    directFetch: direct,
  })
  await reviewer.shot("08-reviewer-403.png")

  // ---- RFP 3.4: the attribute in context, picked in the register, pointed at in the DMS ----
  await engineer.register.getByTestId("tab-details").click()
  await engineer.register.getByTestId(`attr-${ATTR}`).locator("dt").click()
  const mark = engineer.docs.getByTestId(`highlight-${ATTR}`)
  await mark.waitFor({ timeout: 15_000 })
  await engineer.page.waitForTimeout(800) // the pane scrolls to the value once the page is laid out
  const markBox = await mark.boundingBox()
  const docsFrameBox = await engineer.page.locator(`iframe[src^="${DOCS}"]`).boundingBox()
  const markCrop = join(evidence, "15-dms-value-in-context.png")
  await engineer.page.screenshot({ path: markCrop, clip: { x: markBox.x + 3, y: markBox.y + 2, width: markBox.width - 6, height: markBox.height - 4 } }) // the recorded box, inside the hairline
  const markUp = join(evidence, "15-dms-value-in-context-x4.png")
  execFileSync("convert", [markCrop, "-resize", "400%", markUp])
  const markOcr = execFileSync("tesseract", [markUp, "-", "--psm", "7"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim()
  const marked = await engineer.register.getByTestId(`attr-${ATTR}`).getAttribute("data-marked")
  const listHidden = await engineer.docs.getByTestId("toggle-list").getAttribute("aria-pressed")
  log = await engineer.log()
  const carried = log.some((l) => l.includes("context.select from register") && l.includes(`"attribute":"${ATTR}"`))
  const markInFrame = markBox.y >= docsFrameBox.y && markBox.y + markBox.height <= docsFrameBox.y + docsFrameBox.height && markBox.x >= docsFrameBox.x && markBox.x + markBox.width <= docsFrameBox.x + docsFrameBox.width
  check("attribute-context", "picking discharge pressure in the register carries the attribute; the DMS marks the datasheet's value in view, at least 16 px tall, and it reads 125 (OCR)", marked === "true" && carried && listHidden === "true" && markInFrame && markBox.height >= 16 && markOcr === "125", {
    registerRowMarked: marked,
    messageCarriesAttribute: carried,
    dmsListGivesWay: listHidden,
    mark: { ...markBox, inDmsFrame: markInFrame },
    ocr: markOcr,
  })
  await engineer.shot("14-attribute-in-context.png")

  // ---- a change of session keeps the context the shell holds -------------------------
  for (const [app, persona, visible] of [
    ["register", "Package engineer", () => engineer.register.getByTestId("detail-tag").filter({ hasText: TAG })],
    ["docs", "Package engineer", () => engineer.docs.getByTestId("document-number").filter({ hasText: DATASHEET })],
  ]) {
    await engineer[app].getByRole("button", { name: "Sign out" }).click()
    await engineer[app].getByTestId("signed-out-notice").waitFor()
    await engineer.signIn(app, persona)
  }
  const kept = {
    register: await engineer.register.getByTestId("detail-tag").filter({ hasText: TAG }).waitFor({ timeout: 15_000 }).then(() => true, () => false),
    docs: await engineer.docs.getByTestId("document-number").filter({ hasText: DATASHEET }).waitFor({ timeout: 15_000 }).then(() => true, () => false),
  }
  check("session-keeps-context", "after each app signs out and in again, the register shows the tag and the DMS its datasheet: a handled ack still holds", kept.register && kept.docs, kept)

  // ---- RFP 3.2: a sub-system's documents (the CMS sends sub-systems; sent here as the contract carries it) ----
  await engineer.frame("register").evaluate(() => {
    const payload = { target: { kind: "system", id: "21-01" }, origin: "register" }
    window.parent.postMessage({ protocol: "capitcalc.context", v: 1, id: crypto.randomUUID(), ts: Date.now(), from: "register", topic: "context.select", payload }, "*")
  })
  await engineer.docs.getByTestId("group-context").filter({ hasText: "21-01" }).waitFor({ timeout: 15_000 })
  const groupRows = await engineer.docs.locator("[data-row-key]").count()
  const groupSelected = await engineer.docs.locator('[role="row"][aria-selected="true"]').count()
  const expectedGroup = await engineer.frame("docs").evaluate(async () => (await (await fetch("/api/documents", { credentials: "include" })).json()).filter((d) => d.subsystem.startsWith("21-01 ")).length)
  check("subsystem-documents", "a sub-system selection lists the sub-system's documents in the DMS and chooses none", groupRows === expectedGroup && groupRows > 0 && groupSelected === 0, { rows: groupRows, expected: expectedGroup, selected: groupSelected })
  await engineer.shot("16-dms-subsystem.png")

  // ---- RFP 3.2: a system as the CMS's picker sends it, code and name, over the datasheet of the tag before ----
  const fromRegister = (target) =>
    engineer.frame("register").evaluate((target) => {
      const payload = { target, origin: "register" }
      window.parent.postMessage({ protocol: "capitcalc.context", v: 1, id: crypto.randomUUID(), ts: Date.now(), from: "register", topic: "context.select", payload }, "*")
    }, target)
  const dmsShows = async () => ({
    group: (await engineer.docs.getByTestId("group-context").textContent().catch(() => null))?.replace(/×/g, "").trim() ?? null,
    rows: await engineer.docs.locator("[data-row-key]").count(),
    selected: await engineer.docs.locator('[role="row"][aria-selected="true"]').count(),
    document: await engineer.docs.getByTestId("document-number").count(),
    note: (await engineer.docs.getByTestId("context-note").textContent().catch(() => null))?.trim() ?? null,
  })
  await fromRegister({ kind: "tag", id: TAG })
  await engineer.docs.getByTestId("document-number").filter({ hasText: DATASHEET }).waitFor({ timeout: 15_000 })
  await fromRegister({ kind: "system", id: "21 Liquid Pumping" })
  await engineer.docs.getByTestId("group-context").or(engineer.docs.getByTestId("context-note")).first().waitFor({ timeout: 15_000 })
  const system = await dmsShows()
  const expectedSystem = await engineer.frame("docs").evaluate(async () => (await (await fetch("/api/documents", { credentials: "include" })).json()).filter((d) => d.subsystem.startsWith("21-")).length)
  await engineer.shot("16b-dms-system.png")
  await fromRegister({ kind: "tag", id: TAG })
  await engineer.docs.getByTestId("document-number").filter({ hasText: DATASHEET }).waitFor({ timeout: 15_000 })
  await fromRegister({ kind: "system", id: "99 No Such System" })
  await engineer.docs.getByTestId("context-note").filter({ hasText: "99" }).waitFor({ timeout: 15_000 })
  const absent = await dmsShows()
  check(
    "system-documents",
    "system 21 sent as the CMS sends it (21 Liquid Pumping) lists every document of its sub-systems in the DMS under a System chip and chooses none, in place of the datasheet shown before; a system with no document says so, naming it a system, and shows no earlier document under the note",
    system.group === "System 21 Liquid Pumping" && system.rows === expectedSystem && system.rows > 0 && system.selected === 0 && system.document === 0 && system.note === null &&
      absent.note === "The Document Register holds no document for system 99 No Such System." && absent.document === 0 && absent.group === null,
    { system, expected: expectedSystem, absent }
  )

  // ---- previews for the documents the demo stories open --------------------------------
  const previews = await engineer.frame("docs").evaluate(async (numbers) => {
    const out = {}
    for (const n of numbers) {
      const detail = await (await fetch(`/api/documents/${n}`, { credentials: "include" })).json()
      const img = detail.preview ? await fetch(`/api/preview/${n}/1`, { credentials: "include" }) : null
      out[n] = { preview: Boolean(detail.preview), image: img ? `${img.status} ${img.headers.get("content-type")}` : null }
    }
    return out
  }, STORY_DOCUMENTS)
  check("story-previews", "every document the tour lands on has a generated preview, served as an image", Object.values(previews).every((p) => p.preview && p.image === "200 image/png"), previews)

  // ---- step 5: the datasheet shows 125 at its recorded box ------------------------
  const preview = await engineer.frame("docs").evaluate(async (number) => {
    const detail = await (await fetch(`/api/documents/${number}`, { credentials: "include" })).json()
    const field = detail.preview.fields.find((f) => f.key === "discharge_pressure_barg")
    const page = detail.preview.pages.find((p) => p.page === field.page)
    const res = await fetch(`/api/preview/${number}/${field.page}`, { credentials: "include" })
    const bytes = new Uint8Array(await res.arrayBuffer())
    let binary = ""
    for (const b of bytes) binary += String.fromCharCode(b)
    return { field, page, status: res.status, type: res.headers.get("content-type"), png: btoa(binary) }
  }, DATASHEET)
  const servedPng = join(evidence, "09-datasheet-served.png")
  writeFileSync(servedPng, Buffer.from(preview.png, "base64"))
  const { x, y, width, height } = preview.field.box
  const crop = join(evidence, "10-datasheet-box-crop.png")
  execFileSync("convert", [servedPng, "-crop", `${width}x${height}+${x}+${y}`, "+repage", "-resize", "400%", crop])
  const ocr = execFileSync("tesseract", [crop, "-", "--psm", "7"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim()
  const anonymous = await fetch(`${DOCS}/api/preview/${DATASHEET}/1`)
  check("datasheet-box", "the served datasheet image reads 125 inside the recorded box (OCR), for a signed-in session only", preview.status === 200 && preview.type === "image/png" && ocr === "125" && preview.field.text === "125" && anonymous.status === 401, {
    box: preview.field.box,
    page: { width: preview.page.width, height: preview.page.height },
    ocr,
    servedStatus: preview.status,
    anonymousStatus: anonymous.status,
  })

  // ---- deep links, top level, and the full-width views for visual comparison -----
  const solo = await browser.newContext({ viewport: { width: 1600, height: 900 } })
  solo.on("request", (r) => {
    urls.push(r.url())
    if (r.url().endsWith("/api/auth/exchange")) secrets.codes.push(JSON.parse(r.postData() ?? "{}").code)
  })
  const top = await solo.newPage()
  async function topSignIn(url, persona) {
    await top.goto(url)
    await top.getByRole("button", { name: "Sign in" }).and(top.locator(":enabled")).waitFor({ timeout: 60_000 })
    const popup = top.waitForEvent("popup")
    await top.getByRole("button", { name: "Sign in" }).click()
    const p = await popup
    await p.getByRole("button", { name: persona }).and(p.locator(":enabled")).click()
    await top.getByTestId("auth-state").filter({ hasText: persona }).waitFor()
  }
  await topSignIn(`${REGISTER}/tag/${TAG}`, "Package engineer")
  await top.getByTestId("detail-tag").filter({ hasText: TAG }).waitFor()
  await top.screenshot({ path: join(evidence, "11-register-full.png") })
  // At a UC0 panel's size, the selected row scrolls into view inside the grid, never the app itself.
  await top.setViewportSize({ width: 960, height: 550 })
  await top.goto(`${REGISTER}/tag/SCS-PT-2102A`)
  await top.getByTestId("detail-tag").filter({ hasText: "SCS-PT-2102A" }).waitFor()
  await top.waitForTimeout(500)
  const framing = await top.evaluate(() => {
    const row = document.querySelector('[role="row"][aria-selected="true"]').getBoundingClientRect()
    const grid = document.querySelector('[data-testid="object-grid"] [role="table"]').getBoundingClientRect()
    return { documentScrollTop: document.scrollingElement.scrollTop, appBarTop: document.querySelector("header").getBoundingClientRect().top, rowInGrid: row.top >= grid.top && row.bottom <= grid.bottom }
  })
  await top.screenshot({ path: join(evidence, "17-register-panel-size.png") })
  check("frame-scroll", "at a panel's size an outside selection scrolls the grid to the row and leaves the app bar in place", framing.documentScrollTop === 0 && framing.appBarTop === 0 && framing.rowInGrid, framing)
  await top.setViewportSize({ width: 1600, height: 900 })
  await top.goto(`${REGISTER}/document/JIC-SCS-ME-DS-P2101B`)
  await top.getByTestId("detail-tag").filter({ hasText: "SCS-P-2101B" }).waitFor()
  await topSignIn(`${DOCS}/document/${DATASHEET}?highlight=${ATTR}`, "Package engineer")
  await top.getByTestId("document-number").filter({ hasText: DATASHEET }).waitFor()
  await top.getByTestId(`highlight-${ATTR}`).waitFor()
  await top.locator(`[data-testid="preview-page-1"] img`).evaluate((img) => img.decode())
  await top.screenshot({ path: join(evidence, "12-dms-full.png") })
  await top.getByTestId(`highlight-${ATTR}`).scrollIntoViewIfNeeded()
  await top.getByTestId("preview-page-1").screenshot({ path: join(evidence, "13-datasheet-highlight.png") })
  await top.goto(`${DOCS}/tag/SCS-P-2101B`)
  await top.getByTestId("document-number").filter({ hasText: "JIC-SCS-ME-DS-P2101B" }).waitFor()
  await top.goto(`${DOCS}/document/JIC-SCS-ST-GA-LM2100A`)
  await top.getByTestId("preview-missing").waitFor()
  check("deep-links", "deep links select by URL in both apps; a document without a generated preview says so", true, {
    register: [`/tag/${TAG}`, "/document/JIC-SCS-ME-DS-P2101B"],
    docs: [`/document/${DATASHEET}?highlight=${ATTR}`, "/tag/SCS-P-2101B", "/document/JIC-SCS-ST-GA-LM2100A (preview not generated)"],
  })
  for (const c of await solo.cookies()) if (c.name.endsWith("_session")) secrets.cookies.push(c.value)

  // ---- frame-ancestors from env ----------------------------------------------------
  const csp = {}
  for (const [app, origin] of Object.entries({ register: REGISTER, docs: DOCS })) {
    csp[app] = (await fetch(`${origin}/`)).headers.get("content-security-policy")
  }
  check("csp", "both apps send frame-ancestors with the shell origin only", Object.values(csp).every((v) => v === `frame-ancestors ${SHELL}`), csp)

  // ---- one-time codes are single-use across server instances ------------------------
  const require = createRequire(join(root, "packages/backend/package.json"))
  const convexBrowser = await import(pathToFileURL(require.resolve("convex/browser")).href)
  const ConvexHttpClient = convexBrowser.ConvexHttpClient ?? convexBrowser.default.ConvexHttpClient
  const env = appEnv("register")
  const instances = [new ConvexHttpClient(env.CONVEX_URL, { logger: false }), new ConvexHttpClient(env.CONVEX_URL, { logger: false })]
  const code = await instances[0].mutation("auth:mintCode", { app: "register", key: env.REGISTER_SERVER_KEY, persona: "project-reviewer" })
  const race = await Promise.allSettled(instances.map((c) => c.mutation("auth:redeemCode", { app: "register", key: env.REGISTER_SERVER_KEY, code })))
  const won = race.filter((r) => r.status === "fulfilled")
  for (const r of won) await instances[0].mutation("auth:endSession", { app: "register", key: env.REGISTER_SERVER_KEY, session: r.value.token })
  check("single-use-code", "one code redeemed by two server instances at once yields exactly one session", won.length === 1, {
    outcomes: race.map((r) => (r.status === "fulfilled" ? "session" : String(r.reason?.data?.message ?? r.reason))),
  })

  // ---- nothing secret in messages, URLs or server logs ------------------------------
  for (const w of [engineer, approver, reviewer]) messageLog.push(...(await w.log()))
  const needles = [...secrets.codes, ...secrets.cookies].filter(Boolean)
  if (deployed) await new Promise((r) => setTimeout(r, 15_000)) // let Vercel ingest the run's log lines
  const serverLog = deployed ? deployedServerLog(startedAt) : servers.log
  const leaks = []
  for (const [where, items] of Object.entries({ messageLog, urls, serverLog })) {
    for (const item of items) for (const needle of needles) if (item.includes(needle)) leaks.push({ where, item: item.slice(0, 120) })
  }
  check("no-leak", "no message, URL or server log line carries a sign-in code or session value", needles.length >= 8 && leaks.length === 0, {
    secretsSearchedFor: needles.length,
    searched: { messageLog: messageLog.length, urls: urls.length, serverLog: serverLog.length },
    leaks,
  })
} catch (error) {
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
