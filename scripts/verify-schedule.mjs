#!/usr/bin/env node
// Drives Primavera (apps/schedule), the UC2 live source app, framed cross-site in the real shell on
// its UC2 preset beside the 3D model, material tracking and the register, in Chromium. RFP 3.3:
// activities with their baseline, current and what-if dates as the XER exports hold them, activity
// and tag context in and out, the 4D overlay scrubbed over baseline, current and S1, and a progress
// update refused or accepted by the schedule server's own rights.
//
//   node scripts/verify-schedule.mjs           starts shell, twin, register, tracking and schedule, runs, stops them
//   node scripts/verify-schedule.mjs --reuse   uses servers already running on the origins below, starts the rest
//
// Resets the schedule to the seed first. Writes screenshots and result.json to docs/evidence/schedule/.
// Exits 1 if any check fails.
import { execFileSync } from "node:child_process"
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { createServer } from "node:http"
import { join } from "node:path"

import { installsWorkPack } from "../packages/seed/src/xer.ts"
import { assertFree, devServers, evidenceDir, launchBrowser, ORIGINS, root, seed, waitUp } from "./lib/dev-servers.mjs"

const { shell: SHELL, twin: TWIN, register: REGISTER, tracking: TRACKING, schedule: SCHEDULE } = ORIGINS
const MODEL_REPO = process.env.JIC_MODEL_REPO ?? "/home/exedev/projects/chevron-rfp/jic-model"
const COMMIT = JSON.parse(readFileSync(join(root, "packages/seed/data/meta.json"), "utf8")).model.commit.slice(0, 7) // the model commit the seed and the twin's data were built from (docs/MODEL.md)
const SPOOL = "4102-I03" // UC2 B: a rigid spool installation, in the vessel double-booking CF-01
const JUMPER_TAG = "TIE-HVJ-5521" // UC2 B: the HV jumper 5502-I01 installs; S1 moves it
const UPDATE = { actualStart: "2026-12-13", actualFinish: null, percentComplete: 5 }
const LEGEND_DATES = ["2024-08-10", "2026-12-13", "2027-01-20"]
const COMPARE_DATE = "2026-12-22" // inside CF-01
const STRANGER = "http://127.0.0.10:3998"
const evidence = evidenceDir("schedule")
mkdirSync(evidence, { recursive: true })

const checks = []
function check(id, name, pass, detail) {
  checks.push({ id, name, pass: Boolean(pass), detail })
  console.log(`${pass ? "PASS" : "FAIL"} (${id}) ${name}: ${JSON.stringify(detail).slice(0, 700)}`)
}

// ---- the XER exports, read here with their own parser, not the seed's -------------------------------
const show = (file) => execFileSync("git", ["-C", MODEL_REPO, "show", `${COMMIT}:out/${file}`], { encoding: "utf8", maxBuffer: 64 << 20 })
/** The model's elements: every sub-system's stage counts, less its tags without a model object (completions.json). */
const MODEL_ELEMENTS = JSON.parse(show("completions.json")).records.subsystems.reduce((n, s) => n + Object.values(s.stages).reduce((a, b) => a + b, 0) - (s.tags_without_model?.length ?? 0), 0)
function xer(file) {
  const tables = {}
  let rows
  let fields
  for (const line of show(file).split("\n").map((l) => l.replace(/\r$/, ""))) {
    const [kind, ...cells] = line.split("\t")
    if (kind === "%T") tables[cells[0]] = rows = []
    else if (kind === "%F") fields = cells
    else if (kind === "%R") rows.push(Object.fromEntries(fields.map((f, i) => [f, cells[i] ?? ""])))
  }
  const d = (v) => (v ? v.slice(0, 10) : null)
  return Object.fromEntries(
    tables.TASK.map((t) => [
      t.task_code,
      {
        start: d(t.act_start_date) ?? d(t.early_start_date),
        finish: d(t.act_end_date) ?? (t.status_code === "TK_Complete" ? null : d(t.early_end_date)),
        planned: [d(t.target_start_date), d(t.target_end_date)],
        float: t.total_float_hr_cnt === "" ? null : Number(t.total_float_hr_cnt) / 8,
      },
    ])
  )
}
const XER = { current: xer("jic.xer"), baseline: xer("jic-baseline.xer"), S1: xer("jic-scenario-S1.xer") }
const stories = JSON.parse(show("demo-stories.json")).records.filter((s) => s.use_case === "UC2")
const storyActivities = [...new Set(stories.flatMap((s) => s.checks.filter((c) => c.check === "activity").map((c) => c.id)))]
const differsS1 = Object.keys(XER.current).filter((id) => XER.S1[id].start !== XER.current[id].start || XER.S1[id].finish !== XER.current[id].finish).sort()

// The 4D rules, recomputed from the XER dates and the seed's activity links.
const seedRows = (file) => readFileSync(join(root, "packages/seed/data", file), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l))
const activities = seedRows("schedule/schedule_activities.jsonl")
const byId = new Map(activities.map((a) => [a.activityId, a]))
const RANK = { "not-started": 0, "in-progress": 1, complete: 2 }
const stateAt = ({ start, finish }, day) => (finish <= day ? "complete" : start <= day ? "in-progress" : "not-started")
const keyAt = (id, version, day) => {
  const s = stateAt(XER[version][id], day)
  return version !== "baseline" && RANK[s] < RANK[stateAt(XER.baseline[id], day)] ? "late" : s
}
const installs = activities.filter(installsWorkPack)
const linked = new Set(installs.flatMap((a) => a.link.tags))
const modelledTags = seedRows("register/register_objects.jsonl").filter((o) => o.modelStatus === "modelled").map((o) => o.tag)
function expectedLegend(version, day) {
  const out = Object.fromEntries(["not-started", "in-progress", "complete", "late", "none"].map((k) => [k, { tags: new Set(), objects: 0 }]))
  for (const a of installs) {
    const row = out[keyAt(a.activityId, version, day)]
    for (const t of a.link.tags) row.tags.add(t)
    row.objects += a.link.modelObjects
  }
  for (const t of modelledTags) if (!linked.has(t)) out.none.tags.add(t)
  out.none.objects = MODEL_ELEMENTS - installs.reduce((n, a) => n + a.link.modelObjects, 0)
  return Object.fromEntries(Object.entries(out).map(([k, v]) => [k, { tags: v.tags.size, objects: v.objects }]))
}
const expectedDiff = (shown, other, day) => Object.keys(XER.current).filter((id) => stateAt(XER[shown][id], day) !== stateAt(XER[other][id], day)).sort()

const APPS = ["shell", "twin", "register", "tracking", "schedule"]
const serving = (app) => fetch(ORIGINS[app]).then(() => true, () => false)
const reused = process.argv.includes("--reuse") ? (await Promise.all(APPS.map(async (a) => ((await serving(a)) ? a : null)))).filter(Boolean) : []
const servers = devServers(APPS.filter((a) => !reused.includes(a)))
await assertFree(APPS.filter((a) => !reused.includes(a)).map((a) => ORIGINS[a]))
seed("schedule")
servers.start()
process.on("exit", servers.stop)

let browser
let page
const secrets = { codes: [], cookies: [] }
const urls = []
const consoleLines = []
let messageLog = []
try {
  await Promise.all(APPS.map((a) => waitUp(ORIGINS[a])))
  if (servers.log.some((l) => /EADDRINUSE|already in use|is in use/i.test(l))) throw new Error("a port is already serving: another run took it after the check")
  browser = await launchBrowser({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] })
  const context = await browser.newContext({ viewport: { width: 1920, height: 1200 } })
  context.on("request", (r) => {
    urls.push(r.url())
    if (r.url().endsWith("/api/auth/exchange")) secrets.codes.push(JSON.parse(r.postData() ?? "{}").code)
  })
  page = await context.newPage()
  page.on("console", (m) => consoleLines.push(m.text()))

  const ORIGIN = { twin: TWIN, register: REGISTER, tracking: TRACKING, schedule: SCHEDULE }
  await page.goto(SHELL)
  await page.locator(`iframe[src^="${SCHEDULE}"]`).waitFor({ state: "attached", timeout: 30_000 })
  await page.locator('[data-uc="uc2"]').click()
  await page.locator('[data-testid="stage"][data-use-case="uc2"]').waitFor()
  await page.waitForTimeout(600)
  const visible = await page.locator("section.panel[data-panel]:not([data-hidden])").evaluateAll((els) => els.map((e) => e.dataset.panel))
  const f = Object.fromEntries(Object.entries(ORIGIN).map(([app, o]) => [app, page.frameLocator(`iframe[src^="${o}"]`)]))
  const frameOf = (app) => page.frames().find((fr) => fr.url().startsWith(ORIGIN[app]))
  const panelShot = (app, file) => page.locator(`section.panel[data-panel="${app}"]`).screenshot({ path: join(evidence, file) })
  const markLog = () => page.evaluate(() => document.querySelectorAll('[data-testid="message-log"] li').forEach((li) => (li.dataset.old = "1")))
  const newLines = () => page.evaluate(() => [...document.querySelectorAll('[data-testid="message-log"] li')].filter((li) => !li.dataset.old).map((li) => li.textContent))
  const waitNew = (needle) =>
    page.waitForFunction((needle) => [...document.querySelectorAll('[data-testid="message-log"] li')].some((li) => !li.dataset.old && li.textContent.includes(needle)), needle, { timeout: 60_000 })
  check("preset", "UC2 shows four panels: the 3D model and material tracking above, Primavera and the register below", JSON.stringify([...visible].sort()) === JSON.stringify(["register", "schedule", "tracking", "twin"]), { visible })

  async function signIn(app, persona) {
    const fr = f[app]
    await fr.getByRole("button", { name: "Sign in" }).and(fr.locator(":enabled")).waitFor({ timeout: 90_000 })
    const popup = page.waitForEvent("popup")
    await fr.getByRole("button", { name: "Sign in" }).click()
    const p = await popup
    await p.getByRole("button", { name: persona }).and(p.locator(":enabled")).click()
    await fr.getByTestId("auth-state").filter({ hasText: `Signed in as ${persona}` }).waitFor({ timeout: 30_000 })
    await page.getByTestId(`panel-status-${app}`).filter({ hasText: `Signed in as ${persona}` }).waitFor()
    for (const c of await context.cookies(ORIGIN[app])) if (c.name.endsWith("_session")) secrets.cookies.push(c.value)
  }
  async function switchPersona(persona) {
    await f.schedule.getByRole("button", { name: "Sign out" }).click()
    await f.schedule.getByTestId("auth-state").filter({ hasText: "Signed out" }).waitFor()
    await signIn("schedule", persona)
  }
  const s = f.schedule
  const row = (id) => s.locator(`[data-testid="activity-row"][data-activity="${id}"]`)
  const cells = (id) =>
    row(id).evaluate((r) => Object.fromEntries([...r.querySelectorAll("[data-col]")].map((c) => [c.dataset.col, c.dataset.value])))
  const detail = s.getByTestId("activity-detail")
  async function open(id) {
    await s.getByTestId("activity-search").fill(id)
    await row(id).click()
    await s.locator(`[data-testid="activity-detail"][data-activity="${id}"]`).waitFor()
  }
  const post = (app, path, body) =>
    frameOf(app).evaluate(
      async ([path, body]) => {
        const res = await fetch(path, { method: "POST", credentials: "include", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })
        return { status: res.status, body: await res.json().catch(() => null) }
      },
      [path, body]
    )
  const select = (from, target) =>
    frameOf(from).evaluate(
      ([shell, from, target]) => window.parent.postMessage({ protocol: "capitcalc.context", v: 1, id: crypto.randomUUID(), ts: Date.now(), from, topic: "context.select", payload: { target, origin: from } }, shell),
      [SHELL, from, target]
    )

  // ---- cross-site sign-in -------------------------------------------------------------------------
  await signIn("twin", "Planner")
  await signIn("register", "Planner")
  await signIn("tracking", "Planner")
  await signIn("schedule", "Package engineer")
  await row(SPOOL).waitFor({ timeout: 30_000 })
  const cookie = (await context.cookies(SCHEDULE)).find((c) => c.name === "schedule_session")
  const topLevel = await context.newPage()
  await topLevel.goto(SCHEDULE)
  const topLevelAuth = await topLevel.getByTestId("auth-state").textContent()
  await topLevel.close()
  const trust = await page.getByTestId("trust-schedule").getAttribute("data-trust").catch(() => null)
  await panelShot("schedule", "01-signed-in.png")
  check(
    "sign-in",
    "Primavera signs in through its own popup inside the cross-site frame; its session cookie is HttpOnly, Secure, SameSite=None and partitioned under the shell, so the app opened top-level is signed out; the shell shows it as a live source",
    cookie && cookie.httpOnly && cookie.secure && cookie.sameSite === "None" && cookie.partitionKey === `${new URL(SHELL).protocol}//${new URL(SHELL).hostname}` && topLevelAuth === "Signed out" && trust === "live",
    { cookie: cookie && { name: cookie.name, httpOnly: cookie.httpOnly, secure: cookie.secure, sameSite: cookie.sameSite, partitionKey: cookie.partitionKey }, topLevelAuth, trust }
  )

  // ---- the UC2 story's activities: dates equal to the XER exports ---------------------------------
  const story = {}
  for (const id of storyActivities) {
    const c = await cells(id)
    const x = XER.current[id]
    story[id] = { grid: [c.start, c.finish, c["bl-start"], c["bl-finish"], c.float === "" ? null : Number(c.float)], xer: [x.start, x.finish ?? x.start, XER.baseline[id].start, XER.baseline[id].finish, x.float] }
  }
  await s.getByTestId("project-select").selectOption("S1")
  await row("5502-I01").waitFor()
  const s1Cells = await cells("5502-I01")
  const changed = (await s.locator('[data-testid="activity-row"][data-changed="true"]').evaluateAll((els) => els.map((e) => e.dataset.activity))).sort()
  await panelShot("schedule", "02-whatif-s1.png")
  await s.getByTestId("project-select").selectOption("current")
  const storyOk = Object.values(story).every((v) => JSON.stringify(v.grid) === JSON.stringify(v.xer))
  check(
    "story-dates",
    `the ${storyActivities.length} activities the UC2 stories check (the critical path from drive C to first compression, the spool and the three jumpers) show Start, Finish, BL Start, BL Finish and total float equal to jic.xer and jic-baseline.xer; opened as What-if S1, 5502-I01 starts on S1's date and exactly the ${differsS1.length} activities whose dates differ between jic-scenario-S1.xer and jic.xer are marked`,
    storyOk && s1Cells.start === XER.S1["5502-I01"].start && JSON.stringify(changed) === JSON.stringify(differsS1),
    { story: Object.fromEntries(Object.entries(story).filter(([, v]) => JSON.stringify(v.grid) !== JSON.stringify(v.xer))), checked: storyActivities.length, s1: { grid: s1Cells.start, xer: XER.S1["5502-I01"].start }, changed: changed.length, xerDiffers: differsS1.length }
  )

  // ---- sync out: an activity selected in Primavera selects its elements in the 3D model ------------
  await markLog()
  await open(SPOOL)
  await waitNew("context.select from schedule")
  await f.twin.locator(`[data-testid="focus-chip"][data-activity="${SPOOL}"]`).waitFor({ timeout: 90_000 })
  await waitNew("context.ack from twin")
  const outLines = await newLines()
  const sent = outLines.find((l) => l.includes("context.select from schedule")) ?? ""
  const twinAck = outLines.find((l) => l.includes("context.ack from twin")) ?? ""
  const twinChip = (await f.twin.getByTestId("focus-chip").innerText()).replace(/\s+/g, " ")
  await page.waitForTimeout(3000)
  await page.screenshot({ path: join(evidence, "03-activity-synced.png") })
  check(
    "sync-out",
    `clicking ${SPOOL} in Primavera sends context.select kind activity; the 3D model selects the ${byId.get(SPOOL).link.modelObjects} objects of its work pack ${byId.get(SPOOL).workPack}, names it in its chip and acks handled`,
    sent.includes('"kind":"activity"') && sent.includes(SPOOL) && twinAck.includes('"handled":true') && twinChip.includes(SPOOL) && twinChip.includes(`${byId.get(SPOOL).link.modelObjects} objects`),
    { sent, twinAck, twinChip }
  )

  // ---- sync in: a tag from another panel opens its activities; a tag with none says so ------------
  await s.getByTestId("activity-search").fill("")
  await markLog()
  await select("register", { kind: "tag", id: JUMPER_TAG })
  await s.locator('[data-testid="activity-detail"][data-activity="5502-I01"]').waitFor({ timeout: 30_000 })
  await waitNew("context.ack from schedule")
  const inAck = (await newLines()).find((l) => l.includes("context.ack from schedule")) ?? ""
  const filter = await s.getByTestId("context-filter").getAttribute("data-id")
  const filtered = (await s.getByTestId("activity-row").evaluateAll((els) => els.map((e) => e.dataset.activity))).sort()
  const jumperActivities = seedRows("schedule/schedule_tags.jsonl").find((t) => t.tag === JUMPER_TAG).activities.sort()
  await panelShot("schedule", "04-tag-in.png")
  const noActivity = seedRows("backbone/backbone_tags.jsonl").map((t) => t.tag).find((t) => !seedRows("schedule/schedule_tags.jsonl").some((x) => x.tag === t))
  await markLog()
  await select("register", { kind: "tag", id: noActivity })
  await waitNew("context.ack from schedule")
  const missAck = (await newLines()).find((l) => l.includes("context.ack from schedule")) ?? ""
  const notice = (await s.getByTestId("notice").innerText().catch(() => "")).trim()
  check(
    "sync-in",
    `${JUMPER_TAG} selected in the register filters Primavera to its ${jumperActivities.length} linked activities, opens its installation 5502-I01 and acks handled; ${noActivity}, which no activity is linked to, acks handled false with the reason and a notice`,
    inAck.includes('"handled":true') && filter === JUMPER_TAG && JSON.stringify(filtered) === JSON.stringify(jumperActivities) && missAck.includes('"handled":false') && missAck.includes("no activity in the schedule is linked to") && notice.length > 0,
    { inAck, filter, filtered, missAck, notice }
  )
  if (await s.getByTestId("clear-context").count()) await s.getByTestId("clear-context").click()

  // ---- 4D: the overlay scrubbed to three dates paints the counts recomputed from the XER and the seed ----
  const twin = f.twin
  await twin.getByTestId("overlay-schedule").click()
  await twin.getByTestId("scrubber").waitFor({ timeout: 60_000 })
  async function goTo(day) {
    await twin.getByTestId("scrub-input").fill(day)
    await twin.getByTestId("scrub-input").press("Enter")
    await twin.locator(`[data-testid="scrub-date"][data-day="${day}"]`).waitFor({ timeout: 10_000 })
    await page.waitForTimeout(200)
  }
  const legendOf = async () =>
    Object.fromEntries(await twin.getByTestId("legend-row").evaluateAll((els) => els.map((e) => [e.dataset.status, { tags: Number(e.dataset.tags), objects: Number(e.dataset.objects) }])))
  const same = (a, b) => JSON.stringify(Object.entries(a).sort()) === JSON.stringify(Object.entries(b).sort())
  const legends = {}
  for (const [i, day] of LEGEND_DATES.entries()) {
    await goTo(day)
    legends[day] = { legend: await legendOf(), expected: expectedLegend("current", day) }
    await page.waitForTimeout(2500)
    await page.locator(`iframe[src^="${TWIN}"]`).screenshot({ path: join(evidence, `${5 + i}-4d-current-${day}.png`) })
  }
  check("4d-scrub", `scrubbed to ${LEGEND_DATES.join(", ")}, the 4D legend's tags and objects per state (not started, in progress, complete, late against baseline, no installation activity) equal the counts recomputed here from the XER dates and the seed's activity links`, Object.values(legends).every((l) => same(l.legend, l.expected)), legends)

  // ---- 4D: baseline against S1 differs exactly where the XERs differ ------------------------------------
  await goTo(COMPARE_DATE)
  const comparisons = {}
  for (const [shown, other] of [
    ["baseline", "S1"],
    ["current", "S1"],
  ]) {
    await twin.getByTestId(`version-${shown}`).click()
    await twin.locator(`[data-testid="version-${shown}"][aria-pressed="true"]`).waitFor()
    await twin.getByTestId("compare-select").selectOption(other)
    await twin.getByTestId("diff-list").waitFor()
    await page.waitForTimeout(200)
    comparisons[`${shown} vs ${other}`] = { shown: (await twin.getByTestId("diff-activity").evaluateAll((els) => els.map((e) => e.dataset.activity))).sort(), xer: expectedDiff(shown, other, COMPARE_DATE) }
  }
  await page.waitForTimeout(2500)
  await page.locator(`iframe[src^="${TWIN}"]`).screenshot({ path: join(evidence, "08-4d-current-vs-S1.png") })
  check("4d-compare", `at ${COMPARE_DATE} the 4D compare lists name exactly the activities whose state differs between jic-baseline.xer and jic-scenario-S1.xer, and between jic.xer and jic-scenario-S1.xer`, Object.values(comparisons).every((c) => c.shown.length > 0 && JSON.stringify(c.shown) === JSON.stringify(c.xer)), comparisons)
  await twin.getByTestId("version-current").click()
  await twin.getByTestId("compare-select").selectOption("")

  // ---- a native update: the engineer's goes through, the reviewer's is refused by the schedule server ----
  const seedSpool = await cells(SPOOL)
  await open(SPOOL)
  await s.getByTestId("tab-status").click()
  await detail.getByTestId("input-actual-start").fill(UPDATE.actualStart)
  await detail.getByTestId("input-percent").fill(String(UPDATE.percentComplete))
  await detail.getByTestId("save-progress").click()
  await detail.getByTestId("update-message").filter({ hasText: /^(Saved|Refused)/ }).waitFor()
  const savedUi = await detail.getByTestId("update-message").innerText()
  await row(SPOOL).and(s.locator('[data-status="In Progress"]')).waitFor({ timeout: 15_000 })
  const afterSave = await cells(SPOOL)
  await s.getByTestId("tab-log").click()
  const logEntry = (await detail.getByTestId("log-entry").first().innerText().catch(() => "")).replace(/\s+/g, " ")
  await panelShot("schedule", "09-engineer-saved.png")
  check(
    "engineer-update",
    `the package engineer records progress on ${SPOOL} (actual start ${UPDATE.actualStart}, ${UPDATE.percentComplete}%) through Primavera's own server: saved, the row reads In Progress with the actual start, and the log names who changed what`,
    savedUi.startsWith("Saved") && afterSave.status === "In Progress" && afterSave.start === UPDATE.actualStart && Number(afterSave.percent) === UPDATE.percentComplete && /Package engineer/.test(logEntry),
    { savedUi, before: { status: seedSpool.status, start: seedSpool.start }, after: { status: afterSave.status, start: afterSave.start, percent: afterSave.percent }, logEntry }
  )

  await switchPersona("Project reviewer")
  await open("5502-I01")
  await s.getByTestId("tab-status").click()
  await detail.getByTestId("input-actual-start").fill(UPDATE.actualStart)
  await detail.getByTestId("input-percent").fill("5")
  await detail.getByTestId("save-progress").click()
  await detail.getByTestId("update-message").filter({ hasText: /^(Saved|Refused)/ }).waitFor()
  const reviewerUi = await detail.getByTestId("update-message").innerText()
  const reviewerApi = await post("schedule", "/api/activities/5502-I01/progress", UPDATE)
  const jumperAfter = await cells("5502-I01")
  await panelShot("schedule", "10-reviewer-refused.png")
  check(
    "reviewer-403",
    "the project reviewer's progress update is refused by Primavera's server with 403, shown in the panel with the server's reason, and nothing changes",
    reviewerUi.startsWith("Refused") && /read-only/.test(reviewerUi) && reviewerApi.status === 403 && jumperAfter.status === "Not Started",
    { reviewerUi, reviewerApi, status: jumperAfter.status }
  )

  // ---- chaos: "throttle Primavera" is the tray's Degraded link for the schedule panel --------------------
  const tray = page.getByTestId("tray")
  const focusShell = () => page.getByTestId("command-input").focus()
  async function openTray() {
    if (await tray.isVisible()) return
    await focusShell()
    await page.keyboard.press("Control+Shift+Period")
    await tray.waitFor()
  }
  async function closeTray() {
    if (!(await tray.isVisible())) return
    await page.getByRole("button", { name: "Close the presenter tray" }).click()
    await tray.waitFor({ state: "detached" })
  }
  async function broadcast(tag) {
    await focusShell()
    await page.getByTestId("command-input").fill(tag)
    await page.getByTestId("command-input").and(page.locator('[data-resolved="one"]')).waitFor()
    await page.keyboard.press("Enter")
  }
  const chip = page.getByTestId("sync-dot-schedule")
  const ackOf = async (tag) => {
    await broadcast(tag)
    await chip.and(page.locator('[data-state="acked"]')).filter({ hasText: tag }).waitFor({ timeout: 45_000 })
    const text = (await chip.innerText()).replace(/\s+/g, " ")
    return { trust: await page.getByTestId("trust-schedule").getAttribute("data-trust"), chip: text, ms: Number(text.match(/(\d+) ms/)?.[1]) }
  }
  // The same kind of selection before, during and after: the hold is the difference, whatever the machine's load.
  const before = await ackOf("TIE-HVJ-5521")
  await openTray()
  await page.getByTestId("link-schedule-degraded").click()
  await closeTray()
  const degraded = await ackOf("TIE-HVJ-5522C")
  await page.screenshot({ path: join(evidence, "11-throttled.png") })
  await openTray()
  await page.getByTestId("link-schedule-live").click()
  await closeTray()
  const live = await ackOf("TIE-HVJ-5522B")
  const hold = degraded.ms - Math.max(before.ms, live.ms)
  check(
    "throttle",
    "the presenter tray's Degraded link throttles Primavera with no change to the shell: its badge says Degraded and its measured ack carries the 1.2 s hold and is slower than the same kind of selection live before and after (the panel's own handling, about a second on this machine, varies with load); back live, the badge recovers",
    before.trust === "live" && degraded.trust === "degraded" && degraded.ms >= 1200 && hold > 0 && live.trust === "live",
    { before, degraded, live, hold }
  )

  // ---- reset: the tray's reset returns the schedule to its seed through its own server, twice ----------
  async function reset() {
    await openTray()
    await page.getByTestId("reset").click()
    await page.getByTestId("reset-results").waitFor()
    await page.waitForFunction(() => {
      const rows = [...document.querySelectorAll('[data-testid="reset-results"] li')]
      return rows.length > 0 && rows.every((r) => r.dataset.result !== "waiting")
    }, null, { timeout: 120_000 })
    const out = Object.fromEntries(await page.getByTestId("reset-results").locator("li").evaluateAll((els) => els.map((e) => [e.dataset.panel, { result: e.dataset.result, detail: e.querySelector(".detail")?.textContent }])))
    await closeTray()
    return out
  }
  const first = await reset()
  const second = await reset()
  await f.schedule.getByTestId("auth-state").filter({ hasText: "Signed in as" }).waitFor({ state: "attached", timeout: 60_000 })
  const backAtSeed = await frameOf("schedule").evaluate(async (id) => {
    const o = await (await fetch("/api/overview", { credentials: "include" })).json()
    return o.activities.find((a) => a.activityId === id)
  }, SPOOL)
  check(
    "reset",
    `the tray's reset asks Primavera back to its seed through its own server: the engineer's update on ${SPOOL} is undone (Not Started, no actual start); a second reset finds it at seed`,
    /undone/.test(first.schedule?.detail ?? "") && /already at seed/.test(second.schedule?.detail ?? "") && backAtSeed?.status === "Not Started" && backAtSeed.actualStart === null && backAtSeed.percentComplete === 0,
    { first: first.schedule, second: second.schedule, backAtSeed: backAtSeed && { status: backAtSeed.status, actualStart: backAtSeed.actualStart, percent: backAtSeed.percentComplete } }
  )

  // ---- frame-ancestors, anonymous reads and cross-site writes ------------------------------------------
  const csp = {}
  for (const path of ["/", "/signin", "/api/overview", `/api/activities/${SPOOL}`]) csp[path] = (await fetch(`${SCHEDULE}${path}`)).headers.get("content-security-policy")
  const anonymous = {}
  for (const path of ["/api/overview", `/api/activities/${SPOOL}`, `/api/tags/${JUMPER_TAG}`, "/api/version"]) anonymous[path] = (await fetch(`${SCHEDULE}${path}`)).status
  const crossSite = (await fetch(`${SCHEDULE}/api/activities/${SPOOL}/progress`, { method: "POST", headers: { "content-type": "application/json", "sec-fetch-site": "cross-site" }, body: JSON.stringify(UPDATE) })).status
  const stranger = await context.newPage()
  const refusals = []
  stranger.on("console", (m) => refusals.push(m.text()))
  const strangerServer = createServer((_req, res) => res.writeHead(200, { "content-type": "text/html" }).end(`<iframe title="Primavera" src="${SCHEDULE}/" width="900" height="400"></iframe>`))
  await new Promise((resolve) => strangerServer.listen(Number(new URL(STRANGER).port), new URL(STRANGER).hostname, resolve))
  await stranger.goto(`${STRANGER}/`)
  await stranger.waitForTimeout(3000)
  const strangerFramed = (await stranger.frames().find((fr) => fr.url().startsWith(SCHEDULE))?.locator('[data-testid="schedule"]').count().catch(() => 0)) ?? 0
  const refused = refusals.find((l) => l.includes("frame-ancestors")) ?? null
  await stranger.close()
  strangerServer.close()
  check(
    "csp",
    "every Primavera route sends frame-ancestors with the shell origin only; a page on another origin cannot frame it; the data routes refuse an anonymous caller and the progress route refuses a cross-site write",
    Object.values(csp).every((v) => v === `frame-ancestors ${SHELL}`) && strangerFramed === 0 && refused !== null && Object.values(anonymous).every((st) => st === 401) && crossSite === 403,
    { csp, stranger: { rendered: strangerFramed, console: refused }, anonymous, crossSite }
  )

  // ---- nothing secret in messages, URLs, console or server logs --------------------------------------
  messageLog = await page.getByTestId("message-log").locator("li").allTextContents()
  const needles = [...secrets.codes, ...secrets.cookies].filter(Boolean)
  const leaks = []
  for (const [where, items] of Object.entries({ messageLog, urls, console: consoleLines, serverLog: servers.log })) {
    for (const item of items) for (const needle of needles) if (item.includes(needle)) leaks.push({ where, item: item.slice(0, 120) })
  }
  check("no-leak", "no message, URL, console line or server log line carries a sign-in code or a session value", needles.length >= 10 && leaks.length === 0, {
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
