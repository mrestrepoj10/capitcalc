#!/usr/bin/env node
// Drives Material tracking (apps/tracking), the UC4 derived panel, framed cross-site in the real
// shell on its UC4 preset beside the 3D model, the register and the DMS, in Chromium. RFP 3.5: a
// material's supply-chain states with their sources and freshness, late and at-risk against the
// need date by stated rules, context in and out, and an escalation decided by the tracking
// server's own rights.
//
//   node scripts/verify-tracking.mjs           starts shell, twin, register, docs and tracking, runs, stops them
//   node scripts/verify-tracking.mjs --reuse   uses servers already running on the origins below, starts the rest
//
// Resets the escalations to the seed first. Writes screenshots and result.json to
// docs/evidence/tracking/. Exits 1 if any check fails.
import { execFileSync } from "node:child_process"
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { createServer } from "node:http"
import { join } from "node:path"

import { assertFree, devServers, launchBrowser, localOrigin, ORIGINS, root, seed, waitUp } from "./lib/dev-servers.mjs"

const { shell: SHELL, twin: TWIN, register: REGISTER, docs: DOCS, tracking: TRACKING } = ORIGINS
const STORY = "SCS-PM-2101R" // UC4 B: the replacement pump motor, fabrication complete, vendor inspection held (RFP 3.5 steps 2 to 6)
const DRIVE = "FCS-VSD-6111C" // UC4 A: shipped, late for its need date
const STRANGER = localOrigin("http://127.0.0.9:3998")
const evidence = join(root, "docs/evidence/tracking")
mkdirSync(evidence, { recursive: true })

const checks = []
function check(id, name, pass, detail) {
  checks.push({ id, name, pass: Boolean(pass), detail })
  console.log(`${pass ? "PASS" : "FAIL"} (${id}) ${name}: ${JSON.stringify(detail).slice(0, 700)}`)
}

// ---- the seed, recomputed here and not by the app or the rules module ----------------------------
const feed = (file) =>
  readFileSync(join(root, "packages/seed/data/feeds", `${file}.jsonl`), "utf8")
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l))
const materials = feed("procurement_materials")
const inspections = feed("procurement_inspections")
const orders = feed("procurement_orders")
const ncrs = feed("procurement_ncrs")
const defs = feed("procurement_milestones")
const feeds = Object.fromEntries(feed("feeds").map((f) => [f.feed, f.asOf]))
const KEYS = defs.map((d) => d.key)
const THRESHOLD = 14
const day = (iso) => Date.parse(`${iso}T00:00:00Z`) / 86_400_000
function seedStatus(m) {
  const ms = m.milestones
  const held = inspections.some((i) => i.po === m.po && i.heldTag === m.tag)
  const missing = KEYS.some((k, i) => !ms[k].actual && KEYS.slice(i + 1).some((later) => ms[later].actual))
  const conflicting = ms.shipped.actual && ms.received.actual && ms.shipped.actual > ms.received.actual
  if (missing || conflicting) return "unknown"
  if (ms.received.actual) return "delivered"
  if (held && ms.fabrication_complete.actual) return "at-risk"
  const float = day(m.requiredOnSite) - day(ms.received.forecast)
  if (float < 0) return "late"
  if (float < THRESHOLD) return "at-risk"
  return "other"
}
const seedCount = { late: 0, "at-risk": 0, unknown: 0 }
for (const m of materials) {
  const s = seedStatus(m)
  if (s in seedCount) seedCount[s]++
}
const story = materials.find((m) => m.tag === STORY)
const storyOrder = orders.find((o) => o.po === story.po)
const storyHold = inspections.find((x) => x.heldTag === STORY)
// The clearance requirements the seed holds for the story: its vendor data book, the held release note, its open NCRs.
const storyRequirements = [storyOrder.vendorDataBook, storyHold.inspection, ...ncrs.filter((n) => n.tag === STORY && n.status === "Open").map((n) => n.ncr)]
const storyDaysLate = Math.round((Date.parse(story.milestones.received.forecast) - Date.parse(story.requiredOnSite)) / 86_400_000)
const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
const fmt = (iso) => (iso ? `${Number(iso.slice(8))} ${months[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}` : "")
const register = readFileSync(join(root, "packages/seed/data/register/register_objects.jsonl"), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l))
// A tag the backbone knows (on a P&ID) that the procurement feed has no material line for.
const noMaterial = readFileSync(join(root, "packages/seed/data/backbone/backbone_tags.jsonl"), "utf8")
  .split("\n")
  .filter(Boolean)
  .map((l) => JSON.parse(l).tag)
  .find((tag) => !materials.some((m) => m.tag === tag))

/** Pixels of a screenshot whose colour, brightness aside, is each target's (ImageMagick reads the PNG). */
function chroma(file, hexes) {
  const ppm = execFileSync("convert", [file, "-depth", "8", "ppm:-"], { maxBuffer: 64 << 20 })
  const header = ppm.subarray(0, 32).toString("latin1").match(/^P6\s+(\d+)\s+(\d+)\s+255\s/)
  const data = ppm.subarray(header[0].length)
  const targets = hexes.map((h) => {
    const c = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16))
    return c.map((v) => v / Math.max(...c))
  })
  const counts = hexes.map(() => 0)
  for (let i = 0; i < data.length; i += 3) {
    const m = Math.max(data[i], data[i + 1], data[i + 2])
    if (m < 64) continue
    const p = [data[i] / m, data[i + 1] / m, data[i + 2] / m]
    targets.forEach((t, k) => {
      if (Math.abs(p[0] - t[0]) + Math.abs(p[1] - t[1]) + Math.abs(p[2] - t[2]) < 0.12) counts[k]++
    })
  }
  return Object.fromEntries(hexes.map((h, k) => [h, counts[k]]))
}

const APPS = ["shell", "twin", "register", "docs", "tracking"]
const serving = (app) => fetch(ORIGINS[app]).then(() => true, () => false)
const reused = process.argv.includes("--reuse") ? (await Promise.all(APPS.map(async (a) => ((await serving(a)) ? a : null)))).filter(Boolean) : []
const servers = devServers(APPS.filter((a) => !reused.includes(a)))
await assertFree(APPS.filter((a) => !reused.includes(a)).map((a) => ORIGINS[a]))
seed("tracking")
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

  const ORIGIN = { twin: TWIN, register: REGISTER, docs: DOCS, tracking: TRACKING }
  await page.goto(SHELL)
  await page.locator(`iframe[src^="${TRACKING}"]`).waitFor({ state: "attached", timeout: 30_000 })
  await page.locator('[data-uc="uc4"]').click()
  await page.locator('[data-testid="stage"][data-use-case="uc4"]').waitFor()
  await page.waitForTimeout(500)
  const visible = await page.locator("section.panel[data-panel]:not([data-hidden])").evaluateAll((els) => els.map((e) => e.dataset.panel))
  const f = Object.fromEntries(Object.entries(ORIGIN).map(([app, o]) => [app, page.frameLocator(`iframe[src^="${o}"]`)]))
  const frameOf = (app) => page.frames().find((fr) => fr.url().startsWith(ORIGIN[app]))
  const panelShot = (file) => page.locator('section.panel[data-panel="tracking"]').screenshot({ path: join(evidence, file) })
  const markLog = () => page.evaluate(() => document.querySelectorAll('[data-testid="message-log"] li').forEach((li) => (li.dataset.old = "1")))
  const newLines = () => page.evaluate(() => [...document.querySelectorAll('[data-testid="message-log"] li')].filter((li) => !li.dataset.old).map((li) => li.textContent))
  const waitNew = (needle) =>
    page.waitForFunction((needle) => [...document.querySelectorAll('[data-testid="message-log"] li')].some((li) => !li.dataset.old && li.textContent.includes(needle)), needle, { timeout: 60_000 })
  check("preset", "UC4 shows four panels: the 3D model and material tracking above, the register and the DMS below", JSON.stringify([...visible].sort()) === JSON.stringify(["docs", "register", "tracking", "twin"]), { visible })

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
    await f.tracking.getByRole("button", { name: "Sign out" }).click()
    await f.tracking.getByTestId("auth-state").filter({ hasText: "Signed out" }).waitFor()
    await signIn("tracking", persona)
  }
  const detail = f.tracking.getByTestId("material-detail")
  async function openFromWatch(tag) {
    if (await detail.count()) await detail.getByTestId("back").click()
    await f.tracking.getByTestId("tab-watch").click()
    if (await f.tracking.getByTestId("clear-context").count()) await f.tracking.getByTestId("clear-context").click()
    // Lines of one order that say the same thing sit in a folded group; open it first.
    const option = f.tracking.locator(`[data-tag="${tag}"][role="option"]`)
    if (!(await option.count())) await f.tracking.getByTestId("watch-group").filter({ hasText: tag }).locator("button[aria-expanded]").click()
    await option.click()
    await f.tracking.locator(`[data-testid="material-detail"][data-tag="${tag}"]`).waitFor()
  }
  const call = (path, body) =>
    frameOf("tracking").evaluate(
      async ([path, body]) => {
        const res = await fetch(path, { method: "POST", credentials: "include", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })
        return { status: res.status, body: await res.json().catch(() => null) }
      },
      [path, body]
    )
  const escalationsNow = () => frameOf("tracking").evaluate(async () => (await fetch("/api/escalations", { credentials: "include" })).json())

  // ---- cross-site sign-in -------------------------------------------------------------------------
  await signIn("twin", "Package engineer")
  await signIn("register", "Package engineer")
  await signIn("docs", "Package engineer")
  await signIn("tracking", "Package engineer")
  // UC4 opens on its story's motor; cleared, tracking shows its whole list, which the counts below read.
  await page.getByTestId("command-bar").getByTestId("clear-context").click()
  await f.tracking.getByTestId("watch-list").waitFor()
  const cookie = (await context.cookies(TRACKING)).find((c) => c.name === "tracking_session")
  const topLevel = await context.newPage()
  await topLevel.goto(TRACKING)
  const topLevelAuth = await topLevel.getByTestId("auth-state").textContent()
  await topLevel.close()
  const trust = await page.getByTestId("trust-tracking").textContent().catch(() => null)
  await panelShot("01-signed-in.png")
  check(
    "sign-in",
    "tracking signs in through its own popup inside the cross-site frame; its session cookie is HttpOnly, Secure, SameSite=None and partitioned under the shell, so the app opened top-level is signed out; the shell shows it as Derived with the feed's as-of date",
    cookie && cookie.httpOnly && cookie.secure && cookie.sameSite === "None" && cookie.partitionKey === `${new URL(SHELL).protocol}//${new URL(SHELL).hostname}` && topLevelAuth === "Signed out" && /derived/i.test(trust ?? ""),
    { cookie: cookie && { name: cookie.name, httpOnly: cookie.httpOnly, secure: cookie.secure, sameSite: cookie.sameSite, partitionKey: cookie.partitionKey }, topLevelAuth, trust }
  )

  // ---- late and at-risk counts against the seed -----------------------------------------------------
  const tile = async (id) => Number((await f.tracking.getByTestId(`tile-${id}`).getByTestId("tile-value").innerText()).replace(/,/g, ""))
  const tiles = { late: await tile("late"), atRisk: await tile("at-risk"), unknown: await tile("unknown") }
  // A folded group counts its lines; an open one lists them as options.
  const listed = await f.tracking.getByTestId("watch-list").evaluate((list) =>
    [...list.children].flatMap((el) => (el.dataset.testid === "watch-group" && !el.querySelector('[role="option"]') ? Array(Number(el.dataset.count)).fill("grouped") : [...(el.matches('[role="option"]') ? [el] : el.querySelectorAll('[role="option"]'))].map((o) => o.dataset.status)))
  )
  const strip = (await f.tracking.getByTestId("feed-strip").innerText()).replace(/\s+/g, " ")
  check(
    "counts",
    `the tiles' late, at-risk and unknown counts equal the counts recomputed here from the seed's ${materials.length} material lines with the stated rules (late: forecast after required-on-site; at risk: held at inspection or under ${THRESHOLD} days of float); the list holds exactly those materials; the strip shows each feed's as-of date`,
    tiles.late === seedCount.late && tiles.atRisk === seedCount["at-risk"] && tiles.unknown === seedCount.unknown && listed.length === seedCount.late + seedCount["at-risk"] + seedCount.unknown && strip.includes("Procurement") && strip.includes(`as of ${fmt(feeds.procurement)}`),
    { tiles, seed: seedCount, listed: listed.length, strip }
  )

  // ---- the watch list reads at a glance: repeated order lines fold into one row, the track sits by the text ----
  {
    const groups = await f.tracking.getByTestId("watch-group").evaluateAll((els) => els.map((e) => ({ po: e.dataset.po, count: Number(e.dataset.count), open: e.querySelectorAll('[role="option"]').length })))
    const big = f.tracking.locator('[data-testid="watch-group"][data-po="PO-4500023"]')
    await big.locator("button[aria-expanded]").click()
    const opened = await big.locator('[role="option"]').count()
    const firstRow = f.tracking.locator('[data-testid="watch-list"] [role="option"]').first()
    const gap = await firstRow.evaluate((row) => {
      const text = row.firstElementChild.getBoundingClientRect()
      const track = row.querySelector('[data-testid="milestone-strip"]').getBoundingClientRect()
      return Math.round(track.left - text.right)
    })
    const caption = (await firstRow.getByTestId("milestone-count").innerText()).trim()
    await panelShot("01b-watch-grouped.png")
    await big.locator("button[aria-expanded]").click()
    const expectedPo = materials.filter((m) => m.po === "PO-4500023" && seedStatus(m) === "late").length
    const pill = await f.tracking.getByTestId("context-tag").count()
    check(
      "watch-readable",
      `lines of one order with the same status and dates fold into one row with their count (PO-4500023: ${expectedPo} late lines) that opens to every line; each line's eight-milestone track sits beside its text with how many are confirmed; no context mark floats in the tab row unless it filters the list`,
      groups.some((g) => g.po === "PO-4500023" && g.count === expectedPo && g.open === 0) && opened === expectedPo && gap >= 0 && gap <= 24 && /^\d of 8$/.test(caption) && pill === 0,
      { groups, opened, expectedPo, gap, caption, pill }
    )
  }

  // ---- the UC4 story: its chain of statuses with sources and freshness; a click syncs every panel ----
  await markLog()
  await openFromWatch(STORY)
  await f.register.getByTestId("detail-tag").filter({ hasText: STORY }).waitFor({ timeout: 30_000 })
  for (const app of ["register", "twin", "docs"]) await waitNew(`context.ack from ${app}`)
  // Whether the translated 3D model holds the story's object: a tag added to the model after its
  // translation has none, and the twin must say so rather than focus something else.
  const inModel = Boolean(await frameOf("twin").evaluate((t) => window.capitcalcTwin.boundsOf(t), STORY))
  if (inModel) await f.twin.getByTestId("focus-tag").filter({ hasText: STORY }).waitFor({ timeout: 60_000 })
  else await f.twin.getByTestId("banner").filter({ hasText: `${STORY} has no model object` }).waitFor({ timeout: 60_000 })
  const lines = await newLines()
  const sent = lines.find((l) => l.includes("context.select from tracking")) ?? ""
  const acks = Object.fromEntries(["register", "twin", "docs"].map((app) => [app, lines.find((l) => l.includes(`context.ack from ${app}`)) ?? ""]))
  const chain = []
  for (const k of KEYS) {
    const row = detail.getByTestId(`milestone-${k}`)
    chain.push({ key: k, status: await row.getAttribute("data-status"), actual: (await row.getByTestId("milestone-actual").innerText()).trim(), source: (await row.getByTestId("milestone-source").innerText()).trim() })
  }
  const expected = KEYS.map((k, i) => {
    const ms = story.milestones[k]
    const held = k === "inspection_released" && inspections.some((x) => x.po === story.po && x.heldTag === STORY)
    const status = ms.actual ? "confirmed" : held ? "held" : KEYS.slice(i + 1).some((l) => story.milestones[l].actual) ? "missing" : "pending"
    const d = defs.find((x) => x.key === k)
    return { key: k, status, actual: fmt(ms.actual), source: `${d.source}, as of ${fmt(feeds[d.feed])}` }
  })
  const facts = {
    risk: await detail.getByTestId("detail-risk").getAttribute("data-status"),
    reason: (await detail.getByTestId("risk-reason").innerText()).replace(/\s+/g, " "),
    action: (await detail.getByTestId("vendor-action").innerText()).trim(),
    ros: (await detail.getByTestId("fact-ros").innerText()).trim(),
    forecast: (await detail.getByTestId("fact-forecast").innerText()).replace(/\s+/g, " ").trim(),
    po: (await detail.getByTestId("fact-po").innerText()).trim(),
    clearance: await detail.getByTestId("clearance").getAttribute("data-clearance"),
    requirements: await detail.getByTestId("requirement").evaluateAll((els) => els.map((e) => e.innerText.replace(/\s+/g, " "))),
    installation: (await detail.getByTestId("installation").innerText()).replace(/\s+/g, " "),
  }
  const heldBy = inspections.find((x) => x.heldTag === STORY)
  /** On screen without scrolling: inside the frame's viewport and every clipping ancestor. */
  const onScreen = (loc) =>
    loc.evaluate((el) => {
      const r = el.getBoundingClientRect()
      if (!r.width || !r.height) return false
      for (let p = el.parentElement; p; p = p.parentElement) {
        const st = getComputedStyle(p)
        if (st.overflowX === "visible" && st.overflowY === "visible") continue
        const c = p.getBoundingClientRect()
        if (r.top < c.top - 0.5 || r.bottom > c.bottom + 0.5) return false
      }
      return r.top >= -0.5 && r.bottom <= innerHeight + 0.5
    })
  const inView = {
    installation: await onScreen(detail.getByTestId("installation")),
    vendorAction: await onScreen(detail.getByTestId("vendor-action")),
    escalate: await onScreen(detail.getByTestId("escalate-jump")),
    risk: (await detail.getByTestId("detail-risk").innerText()).trim(),
    held: (await detail.locator('[data-testid="milestone-inspection_released"] [data-testid="milestone-status"]').innerText()).trim(),
    release: (await detail.getByTestId("inspection-status").innerText()).trim(),
  }
  check(
    "story-in-view",
    `${STORY} opens with its vendor action, the installation activity it is needed for and an Escalate control on screen without scrolling (RFP 3.5 steps 4 and 5), and names its state one way: On hold, delivery at risk as the consequence`,
    inView.installation && inView.vendorAction && inView.escalate && inView.risk === "On hold, delivery at risk" && inView.held === "On hold" && inView.release === "On hold",
    inView
  )
  await page.waitForTimeout(400)
  await page.screenshot({ path: join(evidence, "02-uc4-story-synced.png") })
  await panelShot("03-story-history.png")
  check(
    "story-chain",
    `${STORY}'s eight milestones show the status, actual date, source and as-of date the seed gives (fabrication complete, vendor inspection held, the rest pending); it reads On hold under rule M-03 with the outstanding vendor action, required on site ${fmt(story.requiredOnSite)}, forecast ${fmt(story.milestones.received.forecast)} (+${storyDaysLate} d), clearance outstanding with ${storyRequirements.join(", ")}, and installation ${story.installationActivity}`,
    JSON.stringify(chain) === JSON.stringify(expected) &&
      facts.risk === "On hold" &&
      facts.reason.includes("M-03") &&
      facts.action === heldBy.outstandingVendorAction &&
      facts.ros === fmt(story.requiredOnSite) &&
      facts.forecast === `${fmt(story.milestones.received.forecast)} +${storyDaysLate} d` &&
      facts.po === story.po &&
      facts.clearance === "Outstanding" &&
      facts.requirements.length === storyRequirements.length &&
      storyRequirements.every((id, i) => facts.requirements[i]?.includes(id)) &&
      facts.installation.includes(story.installationActivity),
    { chain, facts }
  )
  const registerVendorTag = register.find((o) => o.tag === STORY)?.vendorTag
  check(
    "sync-out",
    inModel
      ? `clicking ${STORY} sends context.select for the tag; the register, the 3D model and the DMS ack it handled, the register opens the same tag and the model focuses it`
      : `clicking ${STORY} sends context.select for the tag; the register and the DMS ack it, the register opens the same tag, and the 3D model, whose translation has no object for it, acks handled false and says the tag has no model object`,
    sent.includes(`"id":"${STORY}"`) &&
      acks.register.includes('"handled":true') &&
      (inModel ? acks.twin.includes('"handled":true') : acks.twin.includes('"handled":false') && acks.twin.includes("no 3D object")) &&
      acks.docs.includes("context.ack") &&
      registerVendorTag === story.vendorTag,
    { sent, acks, inModel, registerVendorTag, feedVendorTag: story.vendorTag }
  )

  // ---- the 3D model's late / at-risk overlay paints what the same rules say ---------------------------
  const twinFrame = page.locator(`iframe[src^="${TWIN}"]`)
  // The overlay is about the whole model: from Home, not from the motor the camera last flew to.
  await f.twin.getByRole("button", { name: "Home view" }).click()
  await page.waitForTimeout(3000)
  await twinFrame.screenshot({ path: join(evidence, "10-twin-before-overlay.png") })
  await f.twin.getByTestId("overlay-materials").click()
  await f.twin.locator('[data-testid="overlay-legend"][data-overlay="materials"]').waitFor({ timeout: 60_000 })
  await page.waitForTimeout(1500)
  const legendRows = await f.twin.getByTestId("legend-row").evaluateAll((els) => els.map((e) => ({ status: e.dataset.status, colour: e.dataset.colour, tags: Number(e.dataset.tags), objects: Number(e.dataset.objects) })))
  const legendSource = (await f.twin.getByTestId("overlay-legend").innerText()).replace(/\s+/g, " ")
  await twinFrame.screenshot({ path: join(evidence, "11-twin-overlay-late-at-risk.png") })
  const row = (k) => legendRows.find((r) => r.status === k)
  const seen = chroma(join(evidence, "11-twin-overlay-late-at-risk.png"), [row("late")?.colour ?? "#000000", row("at-risk")?.colour ?? "#000000"])
  const before = chroma(join(evidence, "10-twin-before-overlay.png"), [row("late")?.colour ?? "#000000", row("at-risk")?.colour ?? "#000000"])
  const lateColour = row("late")?.colour
  check(
    "overlay",
    `the 3D model's "Late or at-risk material" overlay counts ${seedCount.late} late and ${seedCount["at-risk"]} at-risk tags, the counts recomputed here from the seed, names the feed's as-of date, and paints the late material in its colour (pixels of that colour appear only with the overlay on)`,
    row("late")?.tags === seedCount.late && row("at-risk")?.tags === seedCount["at-risk"] && row("late").objects > 0 && legendSource.includes(`as of ${feeds.procurement}`) && seen[lateColour] > 200 && seen[lateColour] > 10 * (before[lateColour] + 1),
    { legendRows, pixels: { before, after: seen }, source: legendSource.slice(-120) }
  )
  await f.twin.getByTestId("overlay-close").click()

  // ---- a purchase order and a vendor data book go out too ------------------------------------------
  await openFromWatch(DRIVE)
  await markLog()
  await detail.getByTestId("open-document").first().click()
  await f.docs.locator('[data-testid="document-detail"][data-number="JIC-HPS-VDB-6105"]').waitFor({ timeout: 30_000 })
  await waitNew("context.ack from docs")
  const docAck = (await newLines()).find((l) => l.includes("context.ack from docs")) ?? ""
  await markLog()
  await detail.getByTestId("fact-po").click()
  await f.tracking.locator('[data-testid="order-header"][data-po="PO-4500023"]').waitFor()
  await waitNew("context.select from tracking")
  const poSent = (await newLines()).find((l) => l.includes("context.select from tracking")) ?? ""
  await f.tracking.locator('[data-testid="state-table"] tr[data-tag]').first().waitFor()
  const poRows = await f.tracking.locator('[data-testid="state-table"] tr[data-tag]').count()
  await panelShot("04-order-lines.png")
  check(
    "sync-po",
    "a vendor data book outstanding for drive C opens in the DMS (ack handled); clicking its purchase order sends context.select kind order PO-4500023 and lists the order's lines with their eight states",
    docAck.includes('"handled":true') && poSent.includes('"kind":"order"') && poSent.includes("PO-4500023") && poRows === materials.filter((m) => m.po === "PO-4500023").length,
    { docAck, poSent, poRows }
  )

  // ---- a tag chosen in another panel opens its material; one the feed lacks is refused with a reason ----
  await markLog()
  await frameOf("register").evaluate(
    ([shell, tag]) => window.parent.postMessage({ protocol: "capitcalc.context", v: 1, id: crypto.randomUUID(), ts: Date.now(), from: "register", topic: "context.select", payload: { target: { kind: "tag", id: tag }, origin: "register" } }, shell),
    [SHELL, DRIVE]
  )
  await f.tracking.locator(`[data-testid="material-detail"][data-tag="${DRIVE}"]`).waitFor({ timeout: 30_000 })
  await waitNew("context.ack from tracking")
  const inAck = (await newLines()).find((l) => l.includes("context.ack from tracking")) ?? ""
  const inRisk = await detail.getByTestId("detail-risk").getAttribute("data-status")
  await panelShot("05-inbound-drive.png")
  await markLog()
  await frameOf("register").evaluate(
    ([shell, tag]) => window.parent.postMessage({ protocol: "capitcalc.context", v: 1, id: crypto.randomUUID(), ts: Date.now(), from: "register", topic: "context.select", payload: { target: { kind: "tag", id: tag }, origin: "register" } }, shell),
    [SHELL, noMaterial]
  )
  await waitNew("context.ack from tracking")
  const missAck = (await newLines()).find((l) => l.includes("context.ack from tracking")) ?? ""
  const notice = (await f.tracking.getByTestId("notice").innerText().catch(() => "")).trim()
  check(
    "sync-in",
    `selecting ${DRIVE} in the register opens its material in tracking (late for required-on-site) and acks handled; ${noMaterial}, which the feed has no line for, acks handled false with the reason and says its status is unknown, not confirmed`,
    inAck.includes('"handled":true') && inRisk === "Late for required-on-site" && missAck.includes('"handled":false') && missAck.includes("no material record") && notice.includes("unknown, not confirmed"),
    { inAck, inRisk, missAck, notice }
  )

  // ---- an installation activity from the schedule narrows tracking to the material it installs (RFP 3.3) ----
  {
    const ACTIVITY = "4102-I03"
    const expected = materials.filter((m) => m.installationActivity === ACTIVITY).map((m) => m.tag)
    await markLog()
    await frameOf("register").evaluate(
      ([shell, id]) => window.parent.postMessage({ protocol: "capitcalc.context", v: 1, id: crypto.randomUUID(), ts: Date.now(), from: "register", topic: "context.select", payload: { target: { kind: "activity", id }, origin: "register" } }, shell),
      [SHELL, ACTIVITY]
    )
    await waitNew("context.ack from tracking")
    const ack = (await newLines()).find((l) => l.includes("context.ack from tracking")) ?? ""
    await f.tracking.locator(`[data-testid="activity-view"][data-activity="${ACTIVITY}"]`).waitFor({ timeout: 15_000 }).catch(() => {})
    const tags = await f.tracking.locator('[data-testid="activity-view"] [data-testid="state-table"] tr[data-tag]').evaluateAll((rows) => rows.map((r) => r.dataset.tag))
    await panelShot("05b-activity.png")
    await f.tracking.getByTestId("activity-back").click().catch(() => {})
    check(
      "sync-activity",
      `an installation activity selected elsewhere (${ACTIVITY}) narrows tracking to the ${expected.length} material lines it installs, each with its eight states, and acks handled true`,
      ack.includes('"handled":true') && expected.length > 0 && JSON.stringify(tags) === JSON.stringify(expected),
      { ack, tags, expected }
    )
  }

  // ---- a system or sub-system chosen elsewhere opens its materials, read by its code as the DMS reads it ----
  // The CMS sends system 21 as "21 Liquid Pumping"; tracking matched only sub-system ids and refused it.
  {
    const fromRegister = async (id) => {
      await markLog()
      await frameOf("register").evaluate(
        ([shell, id]) => window.parent.postMessage({ protocol: "capitcalc.context", v: 1, id: crypto.randomUUID(), ts: Date.now(), from: "register", topic: "context.select", payload: { target: { kind: "system", id }, origin: "register" } }, shell),
        [SHELL, id]
      )
      await waitNew("context.ack from tracking")
      const ack = (await newLines()).find((l) => l.includes("context.ack from tracking")) ?? ""
      await page.waitForTimeout(1500)
      const tags = await f.tracking.locator('[data-testid="state-table"] tr[data-tag]').evaluateAll((rows) => rows.map((r) => r.dataset.tag).sort())
      const scope = await f.tracking.getByTestId("subsystem-select").evaluate((el) => el.selectedOptions[0]?.textContent ?? null, null, { timeout: 3000 }).catch(() => null)
      return { ack: ack.slice(0, 260), tags, scope }
    }
    const tagsUnder = (prefix) => materials.filter((m) => m.subsystem.startsWith(prefix)).map((m) => m.tag).sort()
    const system = await fromRegister("21 Liquid Pumping")
    await panelShot("05c-system-21.png")
    const code = await fromRegister("21")
    const subsystem = await fromRegister("21-02 Liquid Pump Module B")
    const absent = await fromRegister("99 No Such System")
    const shows = (got, prefix, label) => got.ack.includes('"handled":true') && got.tags.length > 0 && JSON.stringify(got.tags) === JSON.stringify(tagsUnder(prefix)) && got.scope?.startsWith(label)
    check(
      "sync-system",
      `system 21 sent as the CMS sends it (21 Liquid Pumping), or as 21, opens the ${tagsUnder("21-").length} material lines of its sub-systems ${[...new Set(materials.filter((m) => m.subsystem.startsWith("21-")).map((m) => m.subsystem.split(" ")[0]))].sort().join(", ")} under a System scope and acks handled; sub-system 21-02 Liquid Pump Module B opens its own; a system the feed has no line for acks handled false naming it`,
      shows(system, "21-", "System 21 Liquid Pumping") && shows(code, "21-", "System 21") && shows(subsystem, "21-02 ", "21-02 Liquid Pump Module B") && absent.ack.includes('"handled":false') && absent.ack.includes("no system 99 No Such System"),
      { system: { ...system, tags: system.tags.length }, code: { ...code, tags: code.tags.length }, subsystem: { ...subsystem, tags: subsystem.tags.length }, absent: { ack: absent.ack }, expected: { system: tagsUnder("21-").length, subsystem: tagsUnder("21-02 ").length } }
    )
  }

  // ---- the header fits the narrow UC2 panel: feed freshness, persona and rights all whole ----
  {
    const fit = async () =>
      f.tracking.getByTestId("feed-strip").evaluate((strip) => {
        const box = strip.getBoundingClientRect()
        const who = strip.querySelector('[data-testid="who"]').getBoundingClientRect()
        const feeds = strip.querySelector('[data-testid="feeds"]')
        return {
          width: Math.round(box.width),
          whoInside: who.right <= box.right + 0.5 && who.left >= box.left,
          feedsWhole: feeds ? feeds.scrollWidth <= feeds.clientWidth + 1 : false,
          role: strip.querySelector('[data-testid="role"]').textContent,
        }
      })
    const uc4 = await fit()
    const trust = (await page.getByTestId("trust-tracking").innerText()).replace(/\s+/g, " ").trim()
    await page.locator('[data-uc="uc2"]').click()
    await page.locator('[data-testid="stage"][data-use-case="uc2"]').waitFor()
    await page.waitForTimeout(800)
    const uc2 = await fit()
    await panelShot("05c-uc2-header.png")
    await page.locator('[data-uc="uc4"]').click()
    await page.locator('[data-testid="stage"][data-use-case="uc4"]').waitFor()
    check(
      "header-fit",
      `the tracking strip keeps every feed's as-of date, the persona and its rights whole in UC4 and in UC2's narrower panel; the rights read as a permission (Can escalate), and the shell's trust badge carries the short source version (Procurement ${fmt(feeds.procurement)})`,
      [uc4, uc2].every((x) => x.whoInside && x.feedsWhole && x.role === "Can escalate") && uc2.width < uc4.width && trust.includes(`Procurement ${fmt(feeds.procurement)}`),
      { uc4, uc2, trust }
    )
  }

  // ---- escalation: engineer escalates; reviewer refused; approver cannot agree their own; approver agrees ----
  await openFromWatch(STORY)
  await detail.getByTestId("escalate").click()
  await detail.getByTestId("escalation-message").filter({ hasText: "Escalated" }).waitFor()
  const raised = (await escalationsNow()).find((e) => e.tag === STORY && e.status === "open")
  const storyId = story.materialId
  const driveId = materials.find((m) => m.tag === DRIVE).materialId

  await switchPersona("Project reviewer")
  await openFromWatch(STORY)
  await detail.getByTestId("agree").click()
  const reviewerUi = await detail.getByTestId("escalation-message").innerText()
  const reviewerAgree = await call(`/api/escalations/${raised?._id}`, { mitigation: "accelerate-vendor-action" })
  const reviewerEscalate = await call("/api/escalations", { materialId: driveId })
  await panelShot("06-reviewer-refused.png")
  check(
    "reviewer-403",
    "the project reviewer sees the escalation, and the tracking server refuses both agreeing a mitigation and escalating with 403; the refusal shows in the panel",
    raised && raised.constraint === heldBy.outstandingVendorAction && raised.requiredOnSite === story.requiredOnSite && raised.activity === story.installationActivity && reviewerAgree.status === 403 && reviewerEscalate.status === 403 && reviewerUi.startsWith("Refused"),
    { raised: raised && { constraint: raised.constraint.slice(0, 60), ros: raised.requiredOnSite, activity: raised.activity, stakeholders: raised.stakeholders, by: raised.raisedByName }, reviewerUi, reviewerAgree, reviewerEscalate }
  )

  await switchPersona("Approver")
  await openFromWatch(DRIVE)
  await detail.getByTestId("escalate").click()
  await detail.getByTestId("escalation-message").filter({ hasText: "Escalated" }).waitFor()
  await detail.getByTestId("agree").click()
  await detail.getByTestId("escalation-message").filter({ hasText: "Refused" }).waitFor()
  const selfUi = await detail.getByTestId("escalation-message").innerText()
  const own = (await escalationsNow()).find((e) => e.tag === DRIVE && e.status === "open")
  const selfAgree = await call(`/api/escalations/${own?._id}`, { mitigation: "expedite-shipment" })
  await panelShot("07-self-agree-refused.png")
  check(
    "self-agree-403",
    "an approver who escalated drive C cannot agree its mitigation: 403 from the tracking server, shown in the panel, and the escalation stays open",
    own && selfAgree.status === 403 && selfUi.includes("you raised this escalation") && (await escalationsNow()).find((e) => e._id === own._id)?.status === "open",
    { selfUi, selfAgree }
  )

  await openFromWatch(STORY)
  await detail.getByTestId("mitigation").selectOption("accelerate-vendor-action")
  await detail.getByTestId("agree").click()
  await detail.getByTestId("agreed").waitFor()
  const agreed = (await detail.getByTestId("agreed").innerText()).replace(/\s+/g, " ")
  const decided = (await escalationsNow()).find((e) => e._id === raised?._id)
  const riskAfter = await detail.getByTestId("detail-risk").getAttribute("data-status")
  await panelShot("08-mitigation-agreed.png")
  check(
    "agree",
    "the approver agrees a mitigation on the engineer's escalation; the panel shows who raised and who agreed, and no status changed (still On hold: the source records decide that)",
    decided?.status === "agreed" && decided.mitigation === "accelerate-vendor-action" && decided.raisedByName === "Package engineer" && decided.decidedByName === "Approver" && agreed.includes("Accelerate the vendor action") && riskAfter === "On hold",
    { agreed, decided: decided && { status: decided.status, mitigation: decided.mitigation, raisedBy: decided.raisedByName, decidedBy: decided.decidedByName }, riskAfter }
  )

  // ---- a sub-system: every tag with its eight states --------------------------------------------------
  await detail.getByTestId("back").click()
  await f.tracking.getByTestId("tab-subsystems").click()
  await f.tracking.getByTestId("subsystem-select").selectOption(story.subsystem)
  await f.tracking.locator('[data-testid="state-table"] tr[data-tag]').first().waitFor()
  const subRows = await f.tracking.locator('[data-testid="state-table"] tr[data-tag]').evaluateAll((rows) => rows.map((r) => [r.dataset.tag, [...r.querySelectorAll("td[data-milestone]")].map((td) => td.dataset.status).join(",")]))
  const subExpected = materials
    .filter((m) => m.subsystem === story.subsystem)
    .map((m) => [m.tag, KEYS.map((k, i) => (m.milestones[k].actual ? "confirmed" : k === "inspection_released" && inspections.some((x) => x.heldTag === m.tag) ? "held" : KEYS.slice(i + 1).some((l) => m.milestones[l].actual) ? "missing" : "pending")).join(",")])
  await panelShot("09-subsystem-states.png")
  check("subsystem", `sub-system ${story.subsystem} lists every one of its ${subExpected.length} tags with the eight states the seed gives`, JSON.stringify(subRows) === JSON.stringify(subExpected), { rows: subRows.length, expected: subExpected.length })

  // ---- frame-ancestors, anonymous reads and cross-site writes ------------------------------------------
  const csp = {}
  for (const path of ["/", "/signin", "/api/summary", "/api/escalations"]) csp[path] = (await fetch(`${TRACKING}${path}`)).headers.get("content-security-policy")
  const anonymous = {}
  for (const path of ["/api/summary", "/api/escalations", `/api/materials/${STORY}`, `/api/materials?po=${story.po}`]) anonymous[path] = (await fetch(`${TRACKING}${path}`)).status
  const crossSite = (await fetch(`${TRACKING}/api/escalations`, { method: "POST", headers: { "content-type": "application/json", "sec-fetch-site": "cross-site" }, body: JSON.stringify({ materialId: storyId }) })).status
  const stranger = await context.newPage()
  const refusals = []
  stranger.on("console", (m) => refusals.push(m.text()))
  const strangerServer = createServer((_req, res) => res.writeHead(200, { "content-type": "text/html" }).end(`<iframe title="Tracking" src="${TRACKING}/" width="900" height="400"></iframe>`))
  await new Promise((resolve) => strangerServer.listen(Number(new URL(STRANGER).port), new URL(STRANGER).hostname, resolve))
  await stranger.goto(`${STRANGER}/`)
  await stranger.waitForTimeout(3000)
  const strangerFramed = (await stranger.frames().find((fr) => fr.url().startsWith(TRACKING))?.locator('[data-testid="tracking"]').count().catch(() => 0)) ?? 0
  const refused = refusals.find((l) => l.includes("frame-ancestors")) ?? null
  await stranger.close()
  strangerServer.close()
  check(
    "csp",
    "every tracking route sends frame-ancestors with the shell origin only; a page on another origin cannot frame it; the data routes refuse an anonymous caller and the escalation route refuses a cross-site write",
    Object.values(csp).every((v) => v === `frame-ancestors ${SHELL}`) && strangerFramed === 0 && refused !== null && Object.values(anonymous).every((s) => s === 401) && crossSite === 403,
    { csp, stranger: { rendered: strangerFramed, console: refused }, anonymous, crossSite }
  )

  // ---- nothing secret in messages, URLs, console or server logs --------------------------------------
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
writeFileSync(join(evidence, "result.json"), JSON.stringify({ ranAt: new Date().toISOString(), reused, origins: ORIGINS, seed: seedCount, checks }, null, 2) + "\n")
const failed = checks.filter((c) => !c.pass)
console.log(failed.length ? `\n${failed.length} check(s) failed` : `\nall ${checks.length} checks passed`)
process.exit(failed.length ? 1 : 0)
