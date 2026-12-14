#!/usr/bin/env node
// Drives the deployed workspace like a presenter through RFP 3.1 to 3.5 and saves a numbered,
// captioned screenshot per moment a presenter would show, with a gallery page and a README.
//
//   pnpm tour                           production (https://capitcalc.vercel.app and its panels)
//   VERIFY_SHELL_ORIGIN=... VERIFY_<APP>_ORIGIN=... pnpm tour
//                                       other deployments (see scripts/lib/dev-servers.mjs)
//
// Runs in Chrome (Playwright's "chromium" channel, not the headless shell, so every cross-site
// frame gets its own renderer as in a presenter's browser); VERIFY_BLOCK_3PC=1 blocks third-party
// cookies. Signs every app in through the presenter tray (one popup per app), as the persona each
// story needs. It writes through each app's own server (register changes, a CMS completion, a
// validated finding, a notification, P&ID drop 2 and a re-run, an escalation and its mitigation, a
// Primavera progress update), then ends with the tray's reset, which returns every app to its seed;
// the run fails if any app does not report it. Every context.ack the message log shows is read
// after each shot, for the README's ack times. Writes docs/tour/NN-ucX-name.png,
// docs/tour/index.html and docs/tour/README.md. Exits 1 if any shot failed.
import { execFileSync } from "node:child_process"
import { mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"

const PRODUCTION = {
  shell: "https://capitcalc.vercel.app",
  register: "https://capitcalc-register.vercel.app",
  docs: "https://capitcalc-docs.vercel.app",
  pid: "https://capitcalc-pid.vercel.app",
  twin: "https://capitcalc-twin.vercel.app",
  falkor: "https://capitcalc-falkor.vercel.app",
  ecl: "https://capitcalc-ecl.vercel.app",
  findings: "https://capitcalc-findings.vercel.app",
  cms: "https://capitcalc-completions.vercel.app",
  tracking: "https://capitcalc-tracking.vercel.app",
  schedule: "https://capitcalc-schedule.vercel.app",
}
for (const [app, origin] of Object.entries(PRODUCTION)) process.env[`VERIFY_${app.toUpperCase()}_ORIGIN`] ??= origin
const { launchBrowser, ORIGINS, root, thirdPartyCookiesBlocked } = await import("./lib/dev-servers.mjs")

const PUMP_A = "SCS-P-2101A"
const PUMP_B = "SCS-P-2101B"
const ATTR = "discharge_pressure_barg"
const DATASHEET = "JIC-SCS-ME-DS-P2101A"
const NO_MODEL = "SCS-PT-1191A" // in the register, no model object
const SYSTEM = "21 Liquid Pumping" // UC1 step 1: the system the commissioning engineer picks
const SUBSYSTEM = "21-01" // UC1: the liquid pump module, late for RFC
const MOTOR = "SCS-PM-2101A" // UC1: two B check sheets wait for vendor information
const VENDOR_DOC = "JIC-NKS-VM-2101"
const SPOOL = "4102-I03" // UC2: a rigid spool installation inside derived conflict CF-01
const FOUR_D_DATES = ["2024-08-10", "2026-12-13", "2027-01-20"]
const COMPARE_DATE = "2026-12-22" // inside CF-01, which S1 resolves
const FINDING = `R-04/${PUMP_B}/${ATTR}` // UC3: register blank, datasheet 125, P&ID 110
const VALIDATED = "125"
const MATERIAL = "SCS-PM-2101R" // UC4: the replacement pump motor, fabrication complete, vendor inspection held
const MITIGATION = "accelerate-vendor-action"
const PERSONA = { engineer: ["package-engineer", "Package engineer"], reviewer: ["project-reviewer", "Project reviewer"], approver: ["approver", "Approver"], planner: ["planner", "Planner"] }
const SECTION = { shell: "Shell", uc0: "UC0 Connected project data (RFP 3.1)", uc1: "UC1 Systems completion (RFP 3.2)", uc2: "UC2 Critical path, 4D (RFP 3.3)", uc3: "UC3 Data validation (RFP 3.4)", uc4: "UC4 Material tracking (RFP 3.5)" }

const out = join(root, "docs/tour")
mkdirSync(out, { recursive: true })
const shots = []
for (const f of readdirSync(out)) if (f.endsWith(".png")) rmSync(join(out, f))
const failures = []

/** RFP steps the tour cannot show because the app does not build them; listed in the README. */
const NOT_BUILT = [
  ["RFP 3.3 step 7 (first half)", "Record the identified risk and proposed mitigation with links to the affected activities and model context for stakeholder review. Nothing in Primavera or the 3D Model records a risk; only the second half, the planner's progress update through Primavera's own server, is built (shot 37)."],
  ["RFP 3.3 step 8", "Refresh the derived 4D view from the updated source schedule. The 4D overlay reads the dates of Primavera's exports built into the 3D Model app, not the live schedule server, so a progress update does not repaint it."],
  ["RFP 3.4 step 1 (in UC3)", "Select the separator in the 3D model to review its consolidated information. UC3's preset has no 3D Model panel and the story starts at the finding; the 3D selection and its context card are shown in UC0 (shots 06 and 09)."],
  ["RFP 3.5 steps 7 and 8", "Monitor the motor through inspection release, shipment, receipt, receiving inspection and installation, then confirm the constraint resolved. Tracking states come from the feeds as of their fixed dates; agreeing a mitigation changes no status, and no control moves a material on."],
]

const browser = await launchBrowser({ channel: "chromium", args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] })
const browserVersion = browser.version()
const context = await browser.newContext({ viewport: { width: 1920, height: 1200 }, deviceScaleFactor: 1 })
const page = await context.newPage()
const pageErrors = []
page.on("pageerror", (e) => pageErrors.push(String(e.message).slice(0, 200)))

const frame = (app) => page.frameLocator(`iframe[src^="${ORIGINS[app]}"]`)
const frameOf = (app) => page.frames().find((fr) => fr.url().startsWith(ORIGINS[app]))
const f = Object.fromEntries(Object.keys(PRODUCTION).filter((a) => a !== "shell").map((a) => [a, frame(a)]))
const panel = (app) => page.locator(`section.panel[data-panel="${app}"]`)
const tray = page.getByTestId("tray")
const input = page.getByTestId("command-input")
const chip = (app) => page.getByTestId(`sync-dot-${app}`)

/** Panel and drawer motion has finished; `ms` more for the frames (the 3D model draws for seconds in software WebGL). */
async function settle(ms = 800) {
  await page.mouse.move(960, 1199) // off every tooltip trigger and hover state
  await page.waitForTimeout(100)
  await page.waitForFunction(() => document.getAnimations().filter((a) => a.playState === "running" && a.effect?.target?.closest?.(".panel, .drawer, .tray")).length === 0, null, { timeout: 15_000 }).catch(() => {})
  await page.waitForTimeout(ms)
}
const drawn = () => settle(5000)

/**
 * One moment of the tour: `run` brings the workspace there (and may take the shot itself through
 * `take`); a failure is recorded with a picture of what was on screen and the tour moves on.
 */
async function moment(n, uc, name, caption, rfp, run, { target, wait = 800 } = {}) {
  const nn = String(n).padStart(2, "0")
  const file = `${nn}-${uc}-${name}.png`
  const take = async (locator = target) => {
    await settle(wait)
    await (locator ? (typeof locator === "string" ? panel(locator) : locator) : page).screenshot({ path: join(out, file) })
  }
  // What the run read off the screen, appended to the caption so it says what the picture shows.
  const notes = []
  const started = Date.now()
  try {
    const took = await run(take, (text) => notes.push(text))
    if (took !== "taken") await take()
    shots.push({ n: nn, uc, file, caption: [caption, ...notes].join(" "), rfp })
    console.log(`shot ${file} (${Math.round((Date.now() - started) / 1000)} s)`)
  } catch (error) {
    failures.push({ file, error: String(error?.message ?? error).split("\n")[0] })
    await page.screenshot({ path: join(out, `failed-${file}`) }).catch(() => {})
    console.log(`FAILED ${file}: ${String(error?.message ?? error).split("\n")[0]}`)
  }
  await harvest(file)
}
/** A step with no shot of its own, for state the next moments need. */
async function setup(name, run) {
  try {
    await run()
  } catch (error) {
    failures.push({ file: `(setup) ${name}`, error: String(error?.message ?? error).split("\n")[0] })
    console.log(`FAILED setup ${name}: ${String(error?.message ?? error).split("\n")[0]}`)
  }
  await harvest(`(${name})`)
}

// ---- ack times, as the shell's message log shows them -----------------------------------------------
// The broker keeps the last 500 entries, so the log is read after every step. An ack's ms is the
// log's own: its arrival less its selection's. Acks group by the selection they answer; a group is
// named after the context.select row before its first ack, and the step it first appeared in; an
// ack counts as on stage if its panel was on the stage when the group was first seen.
const ackGroups = new Map() // selection id -> { step, select, onStage, acks: Map<panel, { ms, handled, onStage }> }
const seenRows = new Set()
async function harvest(step) {
  const rows = await page
    .locator('[data-testid="message-log"] li[data-kind="relayed"]:is([data-topic="context.select"], [data-topic="context.ack"])')
    .evaluateAll((els) =>
      els.map((li) => ({
        topic: li.dataset.topic,
        text: li.textContent,
        from: /from (\S+)/.exec(li.textContent)?.[1] ?? "",
        payload: li.querySelector('[data-field="envelope"]')?.textContent ?? "{}",
        ms: li.querySelector(".ms")?.textContent ?? "",
      }))
    )
    .catch(() => [])
  // Panels on the stage now; the others are framed off stage and still receive every selection.
  const onStage = new Set(await page.locator("section.panel[data-panel]:not([data-hidden]):not([data-leaving])").evaluateAll((els) => els.map((e) => e.dataset.panel)).catch(() => []))
  let lastSelect = null
  for (const row of rows) {
    if (row.topic === "context.select") {
      const target = JSON.parse(row.payload).target
      lastSelect = `${row.from} → ${target?.kind ?? "?"} ${target?.id ?? "(none)"}`
      continue
    }
    if (seenRows.has(row.text)) continue
    seenRows.add(row.text)
    const ack = JSON.parse(row.payload)
    const ms = Number.parseInt(row.ms, 10)
    if (!ack.selection || Number.isNaN(ms)) continue
    // The stage is read once, when the group is first seen: the stage of the step that made the selection.
    if (!ackGroups.has(ack.selection)) ackGroups.set(ack.selection, { step, select: lastSelect ?? "(select not in the log)", onStage, acks: new Map() })
    const group = ackGroups.get(ack.selection)
    const panel = ack.panel ?? row.from
    group.acks.set(panel, { ms, handled: ack.handled, onStage: group.onStage.has(panel) })
  }
}

// ---- presenter controls -----------------------------------------------------------------------
const focusShell = () => input.focus()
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
/**
 * Every panel signs in as `who` through the tray's quick sign-in: each app mints and redeems its
 * own one-time code inside its own frame, with no window per panel.
 */
async function persona(who, { keepOpen = false } = {}) {
  const [key, label] = PERSONA[who]
  await openTray()
  if ((await page.getByTestId("quick-switch").getAttribute("aria-checked")) !== "true") await page.getByTestId("quick-switch").click()
  await page.getByTestId("quick-controls").waitFor()
  const allIn = (label) => {
    const s = [...document.querySelectorAll('[data-testid^="panel-status-"]')]
    return s.length > 0 && s.every((el) => el.textContent.includes(`Signed in as ${label}`))
  }
  if (!(await page.evaluate(allIn, label))) {
    // Every panel has said hello and reported its session, so the command reaches all of them.
    await page.waitForFunction(() => [...document.querySelectorAll('[data-testid^="panel-status-"]')].every((el) => /Signed (in|out)/.test(el.textContent)), null, { timeout: 90_000 })
    await page.getByTestId("quick-persona").click()
    await page.getByTestId(`quick-persona-${key}`).click()
    await page.getByTestId(`quick-persona-${key}`).waitFor({ state: "hidden" })
    for (let attempt = 0; ; attempt++) {
      await page.getByTestId("quick-sign-in-all").click()
      const done = await page.waitForFunction(allIn, label, { timeout: 60_000 }).then(() => true, () => false)
      if (done) break
      if (attempt === 2) throw new Error(`not every panel signed in as ${label}`)
    }
  }
  if (!keepOpen) await closeTray()
}
async function useCase(uc) {
  await page.locator(`[data-uc="${uc}"]`).click()
  await page.locator(`[data-testid="stage"][data-use-case="${uc}"]`).waitFor()
  await settle(1500) // the framed apps reflow to their new size
}
async function type(text) {
  await focusShell()
  await input.fill("")
  await input.pressSequentially(text, { delay: 20 })
  await page.locator('[data-testid="command-input"]:is([data-resolved="one"], [data-resolved="many"], [data-resolved="none"])').waitFor().catch(() => {})
}
async function broadcast(tag) {
  await type(tag)
  await page.getByTestId("command-input").and(page.locator('[data-resolved="one"]')).waitFor()
  await page.keyboard.press("Enter")
}
async function acked(tag, apps) {
  for (const app of apps) await chip(app).and(page.locator('[data-state="acked"], [data-state="origin"]')).filter({ hasText: tag }).waitFor({ timeout: 60_000 })
}
async function drawerTab(tab) {
  // A tab opens the drawer on itself; the open drawer's own tab closes it.
  const open = (await page.getByTestId("drawer").getAttribute("data-phase")) === "open"
  if (!(open && (await page.getByTestId(`drawer-${tab}`).getAttribute("aria-selected")) === "true")) await page.getByTestId(`drawer-${tab}`).click()
  await page.locator('[data-testid="drawer"][data-phase="open"]').waitFor()
}
async function closeDrawer() {
  if ((await page.getByTestId("drawer").getAttribute("data-phase")) === "closed") return
  await page.getByRole("button", { name: "Close the drawer" }).click()
  await page.locator('[data-testid="drawer"][data-phase="closed"]').waitFor()
}
const modelReady = () => f.twin.locator('[data-model-state="ready"]').waitFor({ timeout: 180_000 })

// ---- panel helpers ------------------------------------------------------------------------------
async function openInRegister(tag) {
  await f.register.getByTestId("filter-tag").fill(tag)
  await f.register.locator("[data-row-key]").filter({ hasText: tag }).first().click()
  await f.register.getByTestId("detail-tag").filter({ hasText: tag }).waitFor()
}
/** A point where a click lands on `tag` in the 3D Model panel, not under a splitter. */
async function modelPoint(tag) {
  const box = await page.locator(`iframe[src^="${ORIGINS.twin}"]`).boundingBox()
  for (const p of await frameOf("twin").evaluate((t) => window.capitcalcTwin.pointsOf(t), tag)) {
    const at = { x: box.x + p.x, y: box.y + p.y }
    if (await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.tagName === "IFRAME", at)) return at
  }
  return null
}
/** Right-clicks `tag` in the 3D Model panel (from the Home view if not in sight) and waits for its card. */
async function rightClickInModel(tag, { orNull = false } = {}) {
  let at = await modelPoint(tag)
  if (!at && !orNull) {
    await f.twin.getByRole("button", { name: "Home view" }).click()
    await drawn()
    at = await modelPoint(tag)
  }
  if (!at) {
    if (orNull) return null
    throw new Error(`${tag} is not visible in the 3D Model panel`)
  }
  await page.mouse.click(at.x, at.y, { button: "right" })
  await f.twin.getByTestId("context-card").waitFor({ timeout: 30_000 })
  return at
}
const s = () => f.schedule
async function openActivity(id) {
  if (await s().getByTestId("clear-context").count()) await s().getByTestId("clear-context").click()
  await s().getByTestId("activity-search").fill(id)
  await s().locator(`[data-testid="activity-row"][data-activity="${id}"]`).click()
  await s().locator(`[data-testid="activity-detail"][data-activity="${id}"]`).waitFor()
}
async function saveProgress() {
  const detail = s().getByTestId("activity-detail")
  await s().getByTestId("tab-status").click()
  await detail.getByTestId("input-actual-start").fill("2026-12-13")
  await detail.getByTestId("input-percent").fill("5")
  await detail.getByTestId("save-progress").click()
  await detail.getByTestId("update-message").filter({ hasText: /^(Saved|Refused)/ }).waitFor({ timeout: 30_000 })
  const message = await detail.getByTestId("update-message").innerText()
  // The panel re-renders once its server answers; scroll the settled message into view.
  await page.waitForTimeout(1000)
  await detail.getByTestId("update-message").scrollIntoViewIfNeeded().catch(() => detail.getByTestId("update-message").scrollIntoViewIfNeeded())
  return message
}
async function scrubTo(day) {
  await f.twin.getByTestId("scrub-input").fill(day)
  await f.twin.getByTestId("scrub-input").press("Enter")
  await f.twin.locator(`[data-testid="scrub-date"][data-day="${day}"]`).waitFor({ timeout: 15_000 })
}
const findingDetail = () => f.findings.getByTestId("finding-detail")
async function openFinding(id) {
  const row = f.findings.locator(`[data-finding="${id}"][role="option"]`)
  const open = f.findings.locator(`[data-testid="finding-detail"][data-finding="${id}"]`)
  if (await f.findings.getByTestId("tab-findings").count()) await f.findings.getByTestId("tab-findings").click()
  if (await open.isVisible()) return
  // In a narrow panel an open finding takes the list's place.
  if (await findingDetail().isVisible()) await f.findings.getByRole("button", { name: "Close finding" }).click()
  // A tag selected elsewhere narrows the list to it; the finding is opened from the whole list.
  if (!(await row.count()) && (await f.findings.getByTestId("clear-context-filter").count())) await f.findings.getByTestId("clear-context-filter").click()
  await row.click()
  await f.findings.locator(`[data-testid="finding-detail"][data-finding="${id}"]`).waitFor()
}
const materialDetail = () => f.tracking.getByTestId("material-detail")
async function openFromWatch(tag) {
  const t = f.tracking
  if (await materialDetail().count()) await materialDetail().getByTestId("back").click()
  await t.getByTestId("tab-watch").click()
  if (await t.getByTestId("clear-context").count()) await t.getByTestId("clear-context").click()
  // Lines of one order that say the same thing sit in a folded group; open it first.
  const option = t.locator(`[data-tag="${tag}"][role="option"]`)
  if (!(await option.count())) await t.getByTestId("watch-group").filter({ hasText: tag }).locator("button[aria-expanded]").click()
  await option.click()
  await t.locator(`[data-testid="material-detail"][data-tag="${tag}"]`).waitFor()
}
/** The approver decides one pending register change in the register's own approvals queue. */
async function approveInRegister(tag) {
  if (!(await f.register.getByTestId(`approve-${tag}-${ATTR}`).count())) await f.register.getByTestId("open-approvals").click()
  const decided = page.waitForResponse((r) => r.url().startsWith(`${ORIGINS.register}/api/approvals/`) && r.request().method() === "POST", { timeout: 30_000 })
  await f.register.getByTestId(`approve-${tag}-${ATTR}`).click()
  const response = await decided
  if (response.status() !== 200) throw new Error(`register approval of ${tag} answered ${response.status()}`)
  await f.register.getByTestId("decision-result").waitFor({ timeout: 30_000 })
}
async function backToObjectRegister() {
  await f.register.getByRole("button", { name: "Object Register" }).click()
  await f.register.getByTestId("filter-tag").waitFor()
}

// =================================================================================================
try {
  await page.goto(ORIGINS.shell)
  await page.locator(".split").first().waitFor({ timeout: 60_000 })

  // ---- the shell, signed in ------------------------------------------------------------------------
  await moment(1, "shell", "presenter-tray-quick-signin", "The presenter tray (Ctrl+Shift+.) with quick sign-in on: one Sign in all as Package engineer signs every panel in with no window, each app minting and redeeming its own one-time code inside its own frame; sessions and source links listed per panel.", "RFP 2, 4, 5 (per-panel sign-in, no credential in the shell); demo tooling", async () => {
    await persona("engineer", { keepOpen: true })
    await modelReady()
    await drawn()
  })
  await closeTray()
  await moment(2, "shell", "uc0-signed-in", "UC0 Core layout, every panel signed in as Package engineer: Falkor Surface, 3D Model and SmartPlant P&ID above, iPIMS Asset Register and DMS below; each header shows its trust badge and session.", "RFP 3.1; RFP 4 (each application in its own panel)", async () => {
    await modelReady()
    await drawn()
  })
  await moment(3, "shell", "command-bar-typing", `The tag command bar: typing ${PUMP_A} resolves it against the backbone before anything is broadcast.`, "RFP 3.1 step 1 (search for a tag)", async () => {
    await type(PUMP_A)
    await page.getByTestId("command-option").first().waitFor()
  })

  // ---- UC0 ----------------------------------------------------------------------------------------
  await moment(4, "uc0", "sync-chips-filling", `Enter broadcasts ${PUMP_A}: each panel's dot in the sync row goes hollow and fills with the selection colour as that panel acks. The acks land faster than a screenshot is taken, so the shell's account of them is held for the frame: the moment a second panel acks while another is still hollow, a copy of the sync row and of the bottom bar as they are then sits over the live ones until the frame is taken (the acks themselves are not slowed or held). The panels are mid-update, so some still show their loading state.`, "RFP 3.1 step 1 (selected tag as shared context)", async (take, note) => {
    const STAGE = ["falkor", "twin", "pid", "register", "docs"]
    /** Each dot of the sync row, its ring and fill only, where it is now: the context pill moves the row when it first appears. */
    const dots = async () => Object.fromEntries(await Promise.all(STAGE.map(async (id) => [id, await chip(id).locator("i").boundingBox()])))
    /** Which dots a frame shows filled: most of the dot's pixels are the selection yellow (255, 230, 0). */
    const filledIn = (png, boxes) =>
      STAGE.filter((id) => {
        const { x, y, width, height } = boxes[id]
        const ppm = execFileSync("convert", ["png:-", "-crop", `${Math.round(width - 4)}x${Math.round(height - 4)}+${Math.round(x + 2)}+${Math.round(y + 2)}`, "+repage", "-depth", "8", "ppm:-"], { input: png, maxBuffer: 16 << 20 })
        const data = ppm.subarray(ppm.subarray(0, 32).toString("latin1").match(/^P6\s+\d+\s+\d+\s+255\s/)[0].length)
        let yellow = 0
        for (let i = 0; i < data.length; i += 3) if (data[i] > 230 && data[i + 1] > 200 && data[i + 1] < 245 && data[i + 2] < 60) yellow++
        return yellow > data.length / 3 / 3
      })
    /**
     * Holds the shell's account of the acks for the camera: on every change of a dot's state after
     * Enter, while some dots have acked and some are hollow, a copy of the sync row and of the bottom
     * bar ("n of m acked") as they are now replaces the last one over each live one, until a second
     * ack lands with a dot still hollow. The app is untouched: the live row and the acks carry on underneath.
     */
    const hold = (stage) =>
      page.evaluate((stage) => {
        document.querySelectorAll("[data-tour-hold]").forEach((e) => e.remove())
        const row = document.querySelector('[data-testid="sync-row"]')
        const live = [row, document.querySelector('[data-testid="drawer"] .dbar')]
        const states = () => stage.map((id) => row.querySelector(`[data-testid="sync-dot-${id}"]`)?.dataset.state)
        /** The first opaque background at or above `el`, so a copy hides what it covers. */
        const ground = (el) => {
          for (let e = el; e; e = e.parentElement) {
            const bg = getComputedStyle(e).backgroundColor
            if (bg !== "rgba(0, 0, 0, 0)" && bg !== "transparent") return bg
          }
          return "#fff"
        }
        /** A still copy of `el` over it, in its own parent so its styles hold; no transition runs on a new element. */
        const still = (el, label) => {
          const copy = el.cloneNode(true)
          copy.querySelectorAll("[data-testid]").forEach((e) => e.removeAttribute("data-testid"))
          copy.removeAttribute("data-testid")
          copy.setAttribute("data-tour-hold", label)
          copy.setAttribute("aria-hidden", "true")
          const r = el.getBoundingClientRect()
          Object.assign(copy.style, { position: "absolute", left: "0", top: "0", width: `${r.width}px`, height: `${r.height}px`, margin: "0", zIndex: "1000", pointerEvents: "none", background: ground(el) })
          el.after(copy)
          const c = copy.getBoundingClientRect()
          copy.style.transform = `translate(${r.left - c.left}px, ${r.top - c.top}px)`
        }
        let emptied = false
        window.__tourHeld = new Promise((resolve) => {
          const look = () => {
            const s = states()
            const filled = s.filter((x) => x === "acked" || x === "origin").length
            const hollow = s.filter((x) => x === "waiting").length
            if (filled === 0) emptied = true // the broadcast emptied them: the fills from here on are this tag's
            if (!emptied || !filled) return
            if (hollow) {
              document.querySelectorAll("[data-tour-hold]").forEach((e) => e.remove())
              for (const el of live) if (el) still(el, s.join(","))
            }
            if ((filled >= 2 && hollow) || !hollow) {
              observer.disconnect()
              resolve(document.querySelector("[data-tour-hold]")?.getAttribute("data-tour-hold") ?? null)
            }
          }
          const observer = new MutationObserver(look)
          observer.observe(row, { subtree: true, attributes: true, attributeFilter: ["data-state"] })
          setTimeout(() => (observer.disconnect(), resolve(null)), 60_000)
        })
      }, stage)
    const tried = []
    for (let attempt = 0, tag = PUMP_A; attempt < 6; attempt++, tag = tag === PUMP_A ? PUMP_B : PUMP_A) {
      if (attempt > 0) await type(tag)
      await page.getByTestId("command-input").and(page.locator('[data-resolved="one"]')).waitFor()
      await hold(STAGE)
      await page.keyboard.press("Enter")
      const held = await page.evaluate(() => window.__tourHeld)
      const png = held ? await page.screenshot() : null
      const boxes = await dots()
      await page.evaluate(() => document.querySelectorAll("[data-tour-hold]").forEach((e) => e.remove()))
      await acked(tag, STAGE)
      const states = held?.split(",") ?? []
      const heldFilled = STAGE.filter((_, i) => states[i] === "acked" || states[i] === "origin")
      const shown = png ? filledIn(png, boxes) : []
      // The frame shows exactly the row it held: some filled, some hollow.
      if (png && tag === PUMP_A && shown.length > 0 && shown.length < STAGE.length && shown.join() === heldFilled.join()) {
        writeFileSync(join(out, "04-uc0-sync-chips-filling.png"), png)
        note(`In this frame filled: ${shown.join(", ")}; not filled yet: ${STAGE.filter((id) => !shown.includes(id)).join(", ")}.`)
        return "taken"
      }
      tried.push(`${tag}: held ${held ?? "nothing"}, frame shows ${shown.join("+") || "none"} filled`)
    }
    await broadcast(PUMP_A) // the next steps are on the pump
    await acked(PUMP_A, STAGE)
    throw new Error(`no frame caught the row mid-fill in six broadcasts: ${tried.join("; ")}`)
  })
  await moment(5, "uc0", "every-panel-synced", `${PUMP_A} as a pill; every panel acked it (chips with their own ack times): Falkor's asset card, the 3D model flown to the pump in the selection blue, the P&ID hotspot, the register detail and the datasheet in the DMS.`, "RFP 3.1 steps 1 to 2", async () => {
    await acked(PUMP_A, ["falkor", "twin", "pid", "register", "docs"])
    await f.twin.getByTestId("focus-tag").filter({ hasText: PUMP_A }).waitFor({ timeout: 30_000 })
    await f.pid.locator(`[data-testid="hotspot-${PUMP_A}"][data-context="true"]`).waitFor({ timeout: 30_000 })
    await drawn()
  })
  await moment(6, "uc0", "3d-fly-to-selection", `Close-up: the 3D Model flown to ${PUMP_A}, the pump alone in the viewer's selection blue, its tag and GlobalId in the focus chip.`, "RFP 3.1 step 2 (fly-to and highlight)", async () => {}, { target: "twin" })
  await moment(7, "uc0", "pid-hotspot", `Close-up: SmartPlant P&ID opens the drawing that holds ${PUMP_A} with its hotspot in the context colour and the tag's Properties.`, "RFP 3.1 (P&ID to model and back, keeping tag context)", async () => {}, { target: "pid" })
  await moment(8, "uc0", "register-blank-attribute", `Close-up: the live iPIMS Asset Register shows ${PUMP_A}'s discharge pressure blank.`, "RFP 3.1 step 3", async () => {
    await f.register.getByTestId(`value-${ATTR}`).scrollIntoViewIfNeeded()
  }, { target: "register" })
  await moment(9, "uc0", "3d-context-card", `Right-click on ${PUMP_A} in the model: the context card beside the pump with systems, documents by type, critical attributes (discharge pressure blank in the register), check sheets and vendor data.`, "RFP 3.1 step 4 (right-click a tag)", async () => {
    await rightClickInModel(PUMP_A)
    await f.twin.getByTestId("context-card").getByText("Documents by type").waitFor()
    await f.twin.getByTestId(`card-document-${DATASHEET}`).waitFor()
    await page.waitForTimeout(400)
  }, { target: "twin", wait: 400 })
  await moment(10, "uc0", "datasheet-in-dms", `The datasheet ${DATASHEET} chosen in the card opens in the iPIMS DMS panel (close-up): the vendor datasheet preview with the discharge pressure marked.`, "RFP 3.1 steps 4 to 5", async () => {
    await f.twin.getByTestId(`card-document-${DATASHEET}`).click()
    await f.docs.getByTestId("document-number").filter({ hasText: DATASHEET }).waitFor({ timeout: 30_000 })
    await f.docs.locator('[data-testid^="preview-page-"] img').first().evaluate((img) => img.decode()).catch(() => {})
    await drawn()
  }, { target: "docs" })
  await moment(11, "uc0", "engineer-submits-for-approval", `As Package engineer, ${VALIDATED} barg entered in the register and submitted: the register's own server accepts it as pending approval; the current value stays blank.`, "RFP 3.1 step 6 (native approval workflow)", async () => {
    await openInRegister(PUMP_A)
    await f.register.getByTestId(`edit-button-${ATTR}`).click()
    await f.register.getByTestId(`edit-${ATTR}`).fill(VALIDATED)
    await f.register.getByTestId(`submit-${ATTR}`).click()
    await f.register.getByTestId(`pending-${ATTR}`).waitFor({ timeout: 30_000 })
  })
  await moment(13, "uc0", "tag-without-model-object", `${NO_MODEL} has no model object: the 3D Model shows its sub-system module with a banner and acks handled false; the other panels follow the tag.`, "RFP 3.1 (tags without a 3D representation)", async () => {
    await broadcast(NO_MODEL)
    await f.twin.getByTestId("banner").waitFor({ timeout: 30_000 })
    await drawn()
  })
  await moment(14, "shell", "message-log", "The drawer's message log: every postMessage envelope in order with each ack's time, the selected one shown in full (no token in any of them).", "RFP 4 (versioned context contract), RFP 5", async () => {
    await broadcast(PUMP_A)
    await acked(PUMP_A, ["falkor", "twin", "pid", "register", "docs"])
    await drawerTab("log")
    await page.getByTestId("message-log").locator("li", { hasText: "context.select from shell" }).last().click()
    await page.getByTestId("envelope-json").waitFor()
    await drawn()
  })
  await moment(15, "shell", "scorecard", "The scorecard: panels active, contract version, sync latency p50 and p95 measured at the shell, and each panel's session as the app reports it.", "RFP 2, 9.11 (measured success criteria)", async () => {
    await drawerTab("score")
  })
  await moment(16, "shell", "panel-registry", "The panel registry: every manifest on the allowlist with its origin, topics and contract version, and the log of stage changes.", "RFP 2, 4 (add, remove or replace a panel)", async () => {
    await drawerTab("registry")
  })
  await closeDrawer()
  await moment(17, "shell", "panel-menu", "A panel header's ⋯ menu (here SmartPlant P&ID's), opened on Replace with: Replace with lists every allowlisted panel not on this stage, each with its origin, and Remove from UC0 takes the panel off; either leaves the other panels' frames untouched.", "RFP 2, 4 (add, remove or replace a panel without changes to other panels)", async () => {
    await page.getByTestId("panel-menu-pid").click()
    await page.getByTestId("replace-pid").click()
    await page.getByTestId("replace-pid-with-ecl").waitFor()
    await page.waitForTimeout(1500) // the submenu has grown in; this machine paints frames late
    await page.screenshot({ path: join(out, "17-shell-panel-menu.png") })
    return "taken"
  })
  await setup("close the panel menu", async () => {
    await page.keyboard.press("Escape")
    await page.keyboard.press("Escape")
    await page.getByTestId("replace-pid-with-ecl").waitFor({ state: "detached", timeout: 5000 }).catch(() => page.keyboard.press("Escape"))
  })

  // ---- UC1 (package engineer) -----------------------------------------------------------------------
  await moment(18, "uc1", "completions-layout", "UC1 Completions layout: the 3D Model and iPIMS Completions above, Primavera and the DMS below.", "RFP 3.2 (panels in scope)", async () => {
    await useCase("uc1")
    const cms = f.cms
    await cms.getByTestId("view-systems").click()
    if (await cms.getByRole("button", { name: "Clear context" }).count()) await cms.getByRole("button", { name: "Clear context" }).click()
    await cms.getByTestId("subsystem-grid").waitFor()
    await drawn()
  })
  await moment(19, "uc1", "system-21-picked", `System ${SYSTEM} picked in the CMS's own System picker: the CMS lists its sub-systems with RFC forecasts and names those behind for RFC; the 3D model frames the system, its sub-systems coloured by their CMS stage, the rest dimmed.`, "RFP 3.2 step 1 (select the system and fly to it)", async (_take, note) => {
    await f.cms.getByTestId("system-select").selectOption(SYSTEM)
    await f.twin.locator(`[data-testid="overlay-legend"][data-scope="${SYSTEM}"]`).waitFor({ timeout: 60_000 })
    await drawn()
    const listed = await f.cms.getByTestId("subsystem-grid").locator("[data-row-key]").evaluateAll((rows) => rows.map((r) => r.dataset.rowKey))
    note(`Listed: ${listed.join(", ")}. ${(await f.cms.getByTestId("summary-behind").innerText()).replace(/\s+/g, " ").trim()}.`)
  })
  await moment(20, "uc1", "subsystem-status-in-3d", `Sub-system ${SUBSYSTEM} picked in the system's list: the 3D model frames it at full colour by its CMS stage, its siblings muted and the rest dimmed, with the legend (status, meaning, source rule, tags and objects); the CMS shows the RFC forecast 14 days late under a vendor hold.`, "RFP 3.2 step 2 (colour by completion status beside the schedule, explicit legend)", async () => {
    await f.cms.getByTestId("filter-subsystem").fill(SUBSYSTEM)
    await f.cms.locator(`[data-row-key="${SUBSYSTEM}"]`).click()
    await f.twin.locator(`[data-testid="overlay-legend"][data-scope="${SUBSYSTEM}"]`).waitFor({ timeout: 60_000 })
    await drawn()
  })
  let cardTag = MOTOR
  await moment(21, "uc1", "3d-card-checksheets", "Right-click in the coloured sub-system: the context card's check sheet row counts the tag's A and B check sheets as the CMS holds them and offers to open them in iPIMS CMS.", "RFP 3.2 step 3 (right-click the skid, open its B check sheets)", async (take, note) => {
    // The motor is the tag with the blocked B check sheets; if it cannot be hit in the model, its pump.
    if (!(await rightClickInModel(MOTOR, { orNull: true }))) {
      cardTag = PUMP_A
      await rightClickInModel(PUMP_A)
    }
    await f.twin.getByTestId("card-checksheets").waitFor({ timeout: 30_000 })
    note(`Card on ${cardTag}: "${(await f.twin.getByTestId("card-checksheets").innerText()).replace(/\s+/g, " ").trim()}".`)
  }, { target: "twin", wait: 400 })
  await moment(22, "uc1", "checksheets-from-card", "The check sheet row clicked: the tag goes to every panel and iPIMS CMS opens the tag's check sheets, outstanding first, with the sub-system and RFC context kept.", "RFP 3.2 step 3 (retaining the skid and tag context)", async (take, note) => {
    await f.twin.getByTestId("card-checksheets").click()
    await f.cms.locator(`[data-testid="tag-summary"][data-tag="${cardTag}"]`).waitFor({ timeout: 30_000 })
    note(`Tag: ${cardTag}.`)
    await drawn()
  })
  await moment(23, "uc1", "blocked-b-checksheets", `${MOTOR}'s check sheets: two B check sheets blocked pending vendor information (${VENDOR_DOC}); the motor is selected in the model and every other panel.`, "RFP 3.2 step 4", async () => {
    if (cardTag !== MOTOR) await broadcast(MOTOR)
    await f.cms.locator(`[data-testid="tag-summary"][data-tag="${MOTOR}"]`).waitFor({ timeout: 30_000 })
    if (await f.cms.getByTestId("view-checksheets").count()) await f.cms.getByTestId("view-checksheets").click()
    await f.cms.locator(`[data-row-key="ITR-${MOTOR}-B01"]`).click()
    await f.cms.getByTestId("blocked-reason").waitFor()
    await f.twin.getByTestId("focus-tag").filter({ hasText: MOTOR }).waitFor({ timeout: 30_000 }).catch(() => {})
    await drawn()
  })
  await moment(24, "uc1", "vendor-document-in-dms", `The awaited ${VENDOR_DOC} opens in the DMS from the blocked check sheet.`, "RFP 3.2 step 4 (supporting documents in iPIMS DMS)", async () => {
    await f.cms.getByTestId("awaiting-document").click()
    await f.docs.getByTestId("document-number").filter({ hasText: VENDOR_DOC }).waitFor({ timeout: 30_000 })
    await drawn()
  })
  await moment(25, "uc1", "share-context-link", `Share context on ${MOTOR}: a link that carries only the use case and the tag (uc=uc1, tag=${MOTOR}); whoever opens it signs in to each app themselves and lands on the motor's outstanding check sheets.`, "RFP 3.2 step 5 (share a direct link to the outstanding items)", async () => {
    await broadcast(MOTOR)
    await f.cms.locator(`[data-testid="tag-summary"][data-tag="${MOTOR}"]`).waitFor({ timeout: 30_000 })
    await drawn()
    await page.getByTestId("context-link-button").click()
    await page.getByTestId("context-link-url").waitFor()
  })
  await page.keyboard.press("Escape")
  await moment(26, "uc1", "completion-pending-approval", `The engineer completes ${PUMP_A}'s B01 check sheet: the CMS's server holds it pending approval; B stays unchanged until an approver accepts it.`, "RFP 3.2 (permitted updates through native approval workflows)", async () => {
    await broadcast(PUMP_A)
    await f.cms.locator(`[data-testid="tag-summary"][data-tag="${PUMP_A}"]`).waitFor({ timeout: 30_000 })
    await f.cms.getByTestId("view-checksheets").click()
    await f.cms.locator(`[data-row-key="ITR-${PUMP_A}-B01"]`).click()
    await f.cms.getByTestId("complete-comment").fill("Interlock trip and reset witnessed")
    await f.cms.getByTestId("submit-completion").click()
    await f.cms.getByTestId("pending-completion").waitFor({ timeout: 30_000 })
  }, { target: "cms" })

  // ---- UC3 (package engineer) -----------------------------------------------------------------------
  await moment(39, "uc3", "findings-layout", "UC3 Validation layout: the derived findings panel (run time, source versions, refresh approach) beside SmartPlant P&ID, the DMS and the register.", "RFP 3.4 step 2 (the twin flags the exception; findings as a derived panel)", async () => {
    await useCase("uc3")
    await f.findings.getByTestId("finding-list").waitFor()
    if (await f.findings.getByTestId("clear-context-filter").count()) await f.findings.getByTestId("clear-context-filter").click()
  })
  await moment(40, "uc3", "finding-across-panels", `The ${PUMP_B} discharge pressure finding (rule R-04) opened: the register (blank), the P&ID record (110 barg) and the datasheet in the DMS (${VALIDATED} barg) come to the tag side by side.`, "RFP 3.4 steps 2 to 3", async () => {
    await openFinding(FINDING)
    await f.register.getByTestId("detail-tag").filter({ hasText: PUMP_B }).waitFor({ timeout: 30_000 })
    await f.docs.locator('[data-testid="document-detail"][data-number="JIC-SCS-ME-DS-P2101B"]').waitFor({ timeout: 30_000 })
    await f.pid.locator('svg[data-loaded="true"]').waitFor({ timeout: 30_000 })
    await f.register.getByTestId(`value-${ATTR}`).scrollIntoViewIfNeeded()
    await drawn()
  })
  await moment(41, "uc3", "finding-detail", "Close-up of the finding: rule, attribute, ECL requirement and version, PO, and every source value with its record, revision and provenance.", "RFP 3.4 (source record, revision, attribute, PO and rule per finding)", async () => {}, { target: "findings" })
  await moment(42, "shell", "add-panel-menu", "The stage's + Panel menu on UC3: every allowlisted panel not on this stage with its origin; the ECL's dot is grey because its frame loads only once it is added.", "RFP 2, 4 (add a panel without changes to other panels)", async () => {
    await page.getByTestId("add-panel").click()
    await page.getByTestId("add-ecl").waitFor()
    await page.waitForTimeout(1500)
    await page.screenshot({ path: join(out, "42-shell-add-panel-menu.png") })
    return "taken"
  })
  await moment(43, "shell", "ecl-added-proof-line", "+ Panel ▸ ECL: the ECL loads into the stage beside the other panels, signs itself in (quick sign-in is on) and joins with the held context; the drawer bar's proof line gives its manifest time, its first sync and how many of the other panels reloaded.", "RFP 2, 4 (a panel added with no change to the others, measured)", async (take, note) => {
    await page.getByTestId("add-ecl").click()
    await page.locator('[data-testid="trust-ecl"]:not([data-trust="waiting"])').waitFor({ timeout: 60_000 })
    await f.ecl.getByTestId("auth-state").filter({ hasText: /Signed (in|out)/ }).waitFor({ timeout: 60_000 })
    if (!(await f.ecl.getByTestId("auth-state").filter({ hasText: "Signed in as" }).count())) await persona("engineer")
    await page.locator('[data-testid="proof-sync"][data-landed]').waitFor({ timeout: 120_000 })
    note(`Proof line: "${(await page.getByTestId("change-proof").innerText()).replace(/\s+/g, " ").trim()}".`)
    await f.ecl.getByTestId("context-tag").filter({ hasText: PUMP_B }).waitFor({ timeout: 60_000 })
    await drawn()
  })
  await moment(44, "uc3", "ecl-required-attribute", `The ECL on the stage opens class Pump for ${PUMP_B}: discharge pressure required and critical, beside the blank register value.`, "RFP 3.4 step 2 (required by the ECL)", async () => {
    await f.ecl.getByTestId("context-tag").filter({ hasText: PUMP_B }).waitFor({ timeout: 60_000 })
    await f.ecl.getByTestId(`attr-${ATTR}`).scrollIntoViewIfNeeded()
    await drawn()
  })
  await moment(45, "uc3", "datasheet-value-proposed", `The engineer judges the datasheet right and proposes its ${VALIDATED} barg (record and revision) as the validated value: the findings server holds the proposal until an approver decides it; no source record changes.`, "RFP 3.4 step 4 (datasheet determined correct)", async () => {
    await openFinding(FINDING)
    await findingDetail().getByTestId("propose-datasheet").click()
    await findingDetail().getByTestId("review-message").filter({ hasText: "Proposed" }).waitFor({ timeout: 30_000 })
  }, { target: "findings" })
  await moment(47, "uc3", "register-update-submitted", `The engineer enters the validated ${VALIDATED} barg for ${PUMP_B} in the live register panel and submits it: the register's own server holds it pending approval.`, "RFP 3.4 step 5 (update the register through its normal approval workflow)", async () => {
    await f.register.getByTestId("detail-tag").filter({ hasText: PUMP_B }).waitFor({ timeout: 30_000 })
    await f.register.getByTestId(`edit-button-${ATTR}`).click()
    await f.register.getByTestId(`edit-${ATTR}`).fill(VALIDATED)
    await f.register.getByTestId(`submit-${ATTR}`).click()
    await f.register.getByTestId(`pending-${ATTR}`).waitFor({ timeout: 30_000 })
    await drawn()
  })
  await moment(54, "uc3", "dashboards-equipment-type", "The findings panel's Dashboards by equipment type: completeness of the class library's required attributes per type (records, required, filled, not applicable, blank) beside the run's findings by rule and class.", "RFP 3.4 (dynamic dashboards: equipment type)", async () => {
    await f.findings.getByTestId("tab-dashboards").click()
    await f.findings.getByTestId("dashboards").waitFor()
  }, { target: "findings" })
  for (const [i, [dim, label]] of [["system", "system"], ["discipline", "discipline"], ["po", "Purchase Order"]].entries()) {
    await moment(55 + i, "uc3", `dashboards-${dim}`, `Dashboards by ${label}: the same completeness, grouped by ${label}.`, `RFP 3.4 (dynamic dashboards: ${label})`, async () => {
      await f.findings.getByTestId(`dim-${dim}`).click()
      await f.findings.locator(`[data-testid="completeness"][data-dimension="${dim}"]`).waitFor()
    }, { target: "findings" })
  }
  await setup("findings back to the list", () => f.findings.getByTestId("tab-findings").click())

  // ---- UC4 (package engineer as materials coordinator) ----------------------------------------------
  await moment(58, "uc4", "late-at-risk-list", "UC4 Materials layout: material tracking's late, at-risk and unknown tiles and its watch list, each status naming its feed and as-of date, beside the 3D model, register and DMS.", "RFP 3.5 step 1", async () => {
    await useCase("uc4")
    const t = f.tracking
    if (await materialDetail().count()) await materialDetail().getByTestId("back").click()
    await t.getByTestId("tab-watch").click()
    if (await t.getByTestId("clear-context").count()) await t.getByTestId("clear-context").click()
    await t.getByTestId("watch-list").waitFor()
    await drawn()
  })
  await moment(59, "uc4", "late-material-overlay", "The 3D model's late or at-risk material overlay, turned on from the Home view: the camera frames what it flags, late tags red, at-risk amber, unknown white, the rest grey, its legend counting tags and naming the procurement feed's as-of date.", "RFP 3.5 step 1 (model colour-coded late or at risk, visible freshness)", async () => {
    // From Home: the overlay is about the whole model, and turning it on frames what it flags.
    await f.twin.getByRole("button", { name: "Home view" }).click()
    await f.twin.getByTestId("overlay-materials").click()
    await f.twin.locator('[data-testid="overlay-legend"][data-overlay="materials"]').waitFor({ timeout: 60_000 })
    await drawn()
  })
  await setup("materials overlay off", () => f.twin.getByTestId("overlay-close").click())
  await moment(60, "uc4", "late-item-synced", `${MATERIAL}, the replacement drive motor for liquid pump B, chosen in the watch list: the register, the 3D model and the DMS follow the tag; tracking opens its material history.`, "RFP 3.5 step 2", async (_take, note) => {
    await openFromWatch(MATERIAL)
    await f.register.getByTestId("detail-tag").filter({ hasText: MATERIAL }).waitFor({ timeout: 30_000 })
    // A tag added to the model after the 3D model was translated has no object there; the twin says so.
    const focused = f.twin.getByTestId("focus-tag").filter({ hasText: MATERIAL })
    const banner = f.twin.getByTestId("banner").filter({ hasText: `${MATERIAL} has no model object` })
    await focused.or(banner).waitFor({ timeout: 60_000 })
    note((await banner.count()) ? `The 3D model reads: ${(await banner.innerText()).trim()}` : `The 3D model focuses ${MATERIAL}.`)
    await drawn()
  })
  await moment(61, "uc4", "material-history", `Close-up: ${MATERIAL}'s eight milestones with source and as-of date: fabrication complete, vendor inspection held by an outstanding vendor action, shipment and delivery at risk; clearance outstanding with the open NCR, and the change-out activity it is needed for with its float.`, "RFP 3.5 steps 3 to 4", async () => {}, { target: "tracking" })
  await moment(62, "uc4", "escalated", `The coordinator escalates ${MATERIAL} from tracking: the tracking server records the escalation to procurement, expediting and engineering with the outstanding vendor action, the required-on-site date and the installation activity at risk.`, "RFP 3.5 step 5 (escalate the constraint)", async () => {
    await materialDetail().getByTestId("escalate").click()
    await materialDetail().getByTestId("escalation-message").filter({ hasText: "Escalated" }).waitFor({ timeout: 30_000 })
    await materialDetail().getByTestId("escalation-message").scrollIntoViewIfNeeded()
  }, { target: "tracking" })

  // ---- approver: UC1, UC3 and UC4 decisions ---------------------------------------------------------
  await moment(27, "uc1", "approver-approves", `Signed in as Approver: the CMS's approvals queue, ${PUMP_A} B01 approved by the CMS's own server (an approver cannot approve their own completion).`, "RFP 3.2 (native approval workflow)", async () => {
    await persona("approver")
    await useCase("uc1")
    await f.cms.getByTestId("view-approvals").click()
    await f.cms.getByTestId(`approve-ITR-${PUMP_A}-B01`).click()
    await f.cms.getByTestId("decision-result").filter({ hasText: "approved" }).waitFor({ timeout: 30_000 })
  }, { target: "cms" })
  await moment(46, "uc3", "finding-validated", `As Approver, the engineer's proposal approved in the findings panel: the finding reads Validated ${VALIDATED} barg from the datasheet's revision, who proposed and who approved, and routes the correction to the register and the P&ID owners.`, "RFP 3.4 step 4 (validated against the authoritative deliverable)", async () => {
    await useCase("uc3")
    await openFinding(FINDING)
    await findingDetail().getByTestId("approve").click()
    await findingDetail().getByTestId("validated").waitFor({ timeout: 30_000 })
  }, { target: "findings" })
  await moment(48, "uc3", "register-approved-source-changed", `The approver approves ${PUMP_B}'s ${VALIDATED} barg (and UC0's ${PUMP_A} change) in the register's own approvals queue; the findings panel sees the register's export change and offers a re-run.`, "RFP 3.4 step 5 (normal approval workflow)", async () => {
    await approveInRegister(PUMP_B)
    await approveInRegister(PUMP_A).catch(async () => approveInRegister(PUMP_A))
    await f.findings.getByTestId("sources-changed").filter({ hasText: "Register changed" }).waitFor({ timeout: 60_000 })
    await drawn()
  })
  await setup("register back to its object list", backToObjectRegister)
  await moment(63, "uc4", "mitigation-agreed", `As Approver, a mitigation agreed on the engineer's escalation (accelerate the vendor action): the panel shows who raised and who agreed; the status stays On hold, as the source records decide it.`, "RFP 3.5 step 6 (evaluate mitigation options with the stakeholders)", async () => {
    await useCase("uc4")
    await openFromWatch(MATERIAL)
    await materialDetail().getByTestId("mitigation").selectOption(MITIGATION)
    await materialDetail().getByTestId("agree").click()
    await materialDetail().getByTestId("agreed").waitFor({ timeout: 30_000 })
    await materialDetail().getByTestId("agreed").scrollIntoViewIfNeeded()
  }, { target: "tracking" })

  // ---- UC3 steps 6 and 7 (package engineer) -----------------------------------------------------------
  await moment(49, "uc3", "notified", `Back as Package engineer, Notify on the finding's P&ID route: the findings server builds the notification from the run and the approved review (${PUMP_B}, ${VALIDATED} barg, the datasheet revision, the P&ID drawing and the 110 barg it holds), addressed to the drawing's originator, and shows it Awaiting correction.`, "RFP 3.4 step 6 (notify the engineering company)", async () => {
    await persona("engineer")
    await useCase("uc3")
    await openFinding(FINDING)
    await findingDetail().getByTestId("notify").click()
    await findingDetail().getByTestId("notification").waitFor({ timeout: 30_000 })
    await findingDetail().getByTestId("notification").scrollIntoViewIfNeeded()
  }, { target: "findings" })
  await moment(50, "uc3", "pid-drop-2-staged", `SmartPlant P&ID's Properties for ${PUMP_B}: the engineering company's correction staged as data drop 2 (110 barg → ${VALIDATED} barg against the datasheet revision), labelled a demo event; the P&ID stays read-only.`, "RFP 3.4 step 7 (the engineering company's correction arrives)", async () => {
    await f.pid.getByTestId("staged-drop").waitFor({ timeout: 30_000 })
    await f.pid.getByTestId("staged-drop").scrollIntoViewIfNeeded()
  }, { target: "pid" })
  await moment(51, "uc3", "pid-drop-2-received", `Receive drop 2 clicked: the P&ID's Properties read ${VALIDATED} barg with the record Drop 2 from the engineering contractor; the findings panel's run strip says the register and the P&ID changed.`, "RFP 3.4 step 7 (refresh the relevant data)", async () => {
    await f.pid.getByTestId("apply-drop").click()
    await f.pid.getByTestId(`prop-${ATTR}`).filter({ hasText: `${VALIDATED} barg` }).waitFor({ timeout: 30_000 })
    await f.findings.getByTestId("sources-changed").filter({ hasText: "Register and P&ID changed" }).waitFor({ timeout: 60_000 })
    await f.findings.getByTestId("sources-changed").scrollIntoViewIfNeeded()
    await f.pid.getByTestId(`prop-${ATTR}`).scrollIntoViewIfNeeded()
    await drawn()
  })
  await moment(52, "uc3", "rerun-resolved", `Re-run, by the declared refresh approach (on demand after a source change): the run log lists run 2 with its time, who ran it and the source versions; ${PUMP_B}'s discharge pressure moves to Resolved with each source's value before and after, and the notification reads corrected.`, "RFP 3.4 step 7 (re-run the comparison; values consistent)", async (take, note) => {
    await f.findings.getByTestId("rerun").click()
    await f.findings.getByTestId("notice").filter({ hasText: "Run 2" }).waitFor({ timeout: 90_000 })
    note(`The panel's notice: "${(await f.findings.getByTestId("notice").innerText()).replace(/\s+/g, " ").trim()}".`)
    await f.findings.getByTestId("resolved-detail").waitFor()
    await f.findings.getByTestId("run-number").click()
    await f.findings.getByTestId("run-log").waitFor()
    await take()
    await f.findings.getByTestId("run-number").click()
    return "taken"
  }, { target: "findings" })
  await moment(53, "uc3", "sources-agree", `After the re-run: the register, the P&ID and the DMS datasheet all read ${VALIDATED} barg for ${PUMP_B}, beside the resolved finding.`, "RFP 3.4 step 7 (register and P&ID consistent with the validated datasheet)", async () => {
    await f.register.getByTestId(`value-${ATTR}`).filter({ hasText: VALIDATED }).waitFor({ timeout: 30_000 })
    await f.register.getByTestId(`value-${ATTR}`).scrollIntoViewIfNeeded()
    await drawn()
  })

  // ---- UC2 (planner) --------------------------------------------------------------------------------
  await moment(28, "uc2", "primavera-layout", "UC2 4D layout as Planner: the 3D Model and material tracking above, Primavera (WBS grid, Gantt with baseline bars, critical flag, data date) and the register below.", "RFP 3.3 (live Primavera panel)", async () => {
    await persona("planner")
    await useCase("uc2")
    if (await s().getByTestId("clear-context").count()) await s().getByTestId("clear-context").click()
    await s().locator(`[data-testid="activity-row"][data-activity="${SPOOL}"]`).waitFor({ timeout: 30_000 })
    await drawn()
  })
  await moment(33, "uc2", "whatif-s1", "Primavera opened on What-if S1 (read-only): the activities S1 reschedules are marked.", "RFP 3.3 steps 2 and 5 (baseline, current and proposed sequences from Primavera)", async () => {
    await s().getByTestId("project-select").selectOption("S1")
    await s().locator('[data-testid="activity-row"][data-changed="true"]').first().waitFor()
  }, { target: "schedule" })
  await setup("current schedule", () => s().getByTestId("project-select").selectOption("current"))
  await moment(35, "uc2", "activity-synced-to-3d", `Activity ${SPOOL} chosen in Primavera: the 3D model selects its work pack's objects in the selection blue and names the activity in its chip; Primavera shows its WBS, dates and relationships.`, "RFP 3.3 step 4 (activity and model context)", async () => {
    await openActivity(SPOOL)
    await f.twin.locator(`[data-testid="focus-chip"][data-activity="${SPOOL}"]`).waitFor({ timeout: 90_000 })
    await drawn()
  })
  for (const [i, day] of FOUR_D_DATES.entries()) {
    await moment(30 + i, "uc2", `4d-${day}`, `The 4D schedule overlay on the current schedule at ${day}: complete work drawn in its own material, not started ghosted, in progress and late against baseline marked, the legend counting tags and objects.`, "RFP 3.3 step 2 (play the schedule simulation)", async () => {
      if (!(await f.twin.getByTestId("scrubber").count())) {
        await f.twin.getByTestId("overlay-schedule").click()
        await f.twin.getByTestId("scrubber").waitFor({ timeout: 60_000 })
      }
      await scrubTo(day)
      await drawn()
    }, { target: "twin" })
  }
  await moment(34, "uc2", "4d-conflict-in-model", `At ${COMPARE_DATE} on the current schedule, the derived conflict opened from the overlay: the model frames the clashing work, labels the conflict at it (labelled derived) and draws its temporary works as volumes labelled demonstration assumptions.`, "RFP 3.3 step 3 (identify the conflict, temporary works and staging)", async (take, note) => {
    await scrubTo(COMPARE_DATE)
    await f.twin.getByTestId("version-current").click()
    await f.twin.getByTestId("compare-select").selectOption("S1")
    await f.twin.getByTestId("conflict").first().waitFor()
    const conflict = f.twin.getByTestId("conflict").first()
    note(`Conflict ${await conflict.getAttribute("data-conflict")}.`)
    await conflict.getByTestId("conflict-open").click()
    await drawn()
  }, { target: "twin" })
  await moment(36, "uc2", "4d-compare-s1", `At ${COMPARE_DATE}, What-if S1 played against the current schedule: the compare list names the activities whose state differs, marked in the model, and the derived conflict is struck through as resolved by S1.`, "RFP 3.3 steps 5 and 6 (compare the alternative; review the resolution)", async () => {
    await f.twin.getByTestId("version-S1").click()
    await f.twin.getByTestId("compare-select").selectOption("current")
    await f.twin.getByTestId("diff-list").waitFor()
    await f.twin.getByTestId("conflict").first().waitFor()
    await drawn()
  }, { target: "twin" })
  await moment(29, "uc2", "4d-look-ahead", "The 1-month look-ahead: the scrubber spans the model's window from the data date and opens on it, the work planned to start inside it marked in the model.", "RFP 3.3 step 1 (select a 1-month look-ahead)", async () => {
    await f.twin.getByTestId("version-current").click()
    await f.twin.getByTestId("compare-select").selectOption("")
    await f.twin.getByTestId("range-month").click()
    await drawn()
  })
  await moment(37, "uc2", "planner-progress-saved", `The planner records progress on ${SPOOL} in the live Primavera panel (actual start, 5 %): the schedule server saves it.`, "RFP 3.3 step 7, second half (planner updates the schedule through the native workflow)", async () => {
    await openActivity(SPOOL)
    const msg = await saveProgress()
    if (!msg.startsWith("Saved")) throw new Error(`expected Saved, got ${msg}`)
  }, { target: "schedule" })

  // ---- read-only (project reviewer) ------------------------------------------------------------------
  await moment(12, "uc0", "reviewer-refused", `Signed in as Project reviewer (after the approver accepted ${VALIDATED} barg): a submit of 130 barg on ${PUMP_A} is refused with 403 by the register's own server and shown in the panel as read-only.`, "RFP 3.1 step 7 (read-only access from the source app)", async () => {
    await persona("reviewer")
    await useCase("uc0")
    await openInRegister(PUMP_A)
    await f.register.getByTestId(`edit-button-${ATTR}`).click()
    await f.register.getByTestId(`edit-${ATTR}`).fill("130")
    await f.register.getByTestId(`submit-${ATTR}`).click()
    await f.register.getByTestId("submit-result").filter({ hasText: /read-only/i }).waitFor({ timeout: 30_000 })
    await f.register.getByTestId("submit-result").scrollIntoViewIfNeeded() // the register shows it above the details, out of view
    await drawn()
  })
  await moment(38, "uc2", "reviewer-refused", `Project reviewer tries the same progress update on ${SPOOL}: Primavera's server refuses it.`, "RFP 3.3 (read-only access for users without write permission)", async () => {
    await useCase("uc2")
    await openActivity(SPOOL)
    const msg = await saveProgress()
    if (!msg.startsWith("Refused")) throw new Error(`expected Refused, got ${msg}`)
  }, { target: "schedule" })

  // ---- reset: every app back to its seed ------------------------------------------
  await moment(64, "shell", "reset-to-seed", "The tray's reset: every app returns to its seed through its own server and reports changed or unchanged; the workspace returns to UC0 with no context.", "Demo tooling (leaves the deployment as found)", async () => {
    await openTray()
    await page.getByTestId("reset").click()
    await page.getByTestId("reset-results").waitFor()
    await page.waitForFunction(() => {
      const rows = [...document.querySelectorAll('[data-testid="reset-results"] li')]
      return rows.length > 0 && rows.every((r) => r.dataset.result && r.dataset.result !== "waiting")
    }, null, { timeout: 180_000 })
    const results = await page.getByTestId("reset-results").locator("li").evaluateAll((els) => els.map((e) => [e.dataset.panel, e.dataset.result]))
    console.log(`reset: ${results.map(([p, r]) => `${p} ${r}`).join(", ")}`)
    const bad = results.filter(([, r]) => !["changed", "unchanged"].includes(r))
    if (bad.length) throw new Error(`reset did not finish for ${bad.map(([p, r]) => `${p} (${r})`).join(", ")}`)
    await page.getByTestId("reset-results").locator("li").last().scrollIntoViewIfNeeded()
    await drawn()
  })
} catch (error) {
  failures.push({ file: "(run)", error: String(error?.stack ?? error) })
  await page.screenshot({ path: join(out, "failed-run.png") }).catch(() => {})
} finally {
  await browser.close()
}

// ---- the gallery ----------------------------------------------------------------------------------
shots.sort((a, b) => a.n.localeCompare(b.n))
const esc = (t) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
const groups = Object.keys(SECTION).map((uc) => [uc, shots.filter((x) => x.uc === uc)]).filter(([, list]) => list.length)
const ranAt = new Date().toISOString().slice(0, 16).replace("T", " ")
const browserLabel = `Chrome (Playwright's chromium channel, ${browserVersion}), third-party cookies ${thirdPartyCookiesBlocked ? "blocked" : "allowed"},`

/** Nearest-rank percentile of a list of ms. */
const pct = (list, p) => (list.length ? [...list].sort((a, b) => a - b)[Math.max(0, Math.ceil((p / 100) * list.length) - 1)] : null)
const groupsInOrder = [...ackGroups.values()]
const counted = groupsInOrder
const acksOf = (keep) => counted.flatMap((g) => [...g.acks.entries()].filter(([p, a]) => a.handled && keep(p, a)).map(([, a]) => a.ms))
const stats = (list) => `${list.length} acks: p50 ${pct(list, 50)} ms, p95 ${pct(list, 95)} ms, max ${list.length ? Math.max(...list) : null} ms`
const panelsSeen = [...new Set(groupsInOrder.flatMap((g) => [...g.acks.keys()]))]
const ackSection =
  `## Ack times\n\n` +
  `Read from the shell's message log after every step: each context.ack's ms is the log's own, its arrival at the shell less its selection's. ` +
  `Measured in ${browserLabel} against production, from this machine. Percentiles count handled acks only; an ack with handled false (such as the 3D Model on a tag with no model object) is listed with ◐. ` +
  `A panel framed but not on the stage of the step that made the selection still receives it; its acks (marked † below) are counted apart, as no chip on screen shows them.\n\n` +
  `- On the stage (the chips a presenter sees), over ${counted.length} selections: ${stats(acksOf((p, a) => a.onStage))}.\n` +
  `- Off the stage: ${stats(acksOf((p, a) => !a.onStage))}.\n\n` +
  `| Panel | On stage acks | p50 ms | p95 ms | Off stage acks | p50 ms | p95 ms |\n| --- | ---: | ---: | ---: | ---: | ---: | ---: |\n` +
  panelsSeen
    .map((panel) => {
      const on = acksOf((p, a) => p === panel && a.onStage)
      const off = acksOf((p, a) => p === panel && !a.onStage)
      return `| ${panel} | ${on.length} | ${pct(on, 50) ?? "–"} | ${pct(on, 95) ?? "–"} | ${off.length} | ${pct(off, 50) ?? "–"} | ${pct(off, 95) ?? "–"} |`
    })
    .join("\n") +
  `\n\nPer step, in the order the tour ran (the step is the shot, or set-up step, during which the acks arrived):\n\n| Step | Selection (from → target) | Acks, ms | Slowest on stage, ms |\n| --- | --- | --- | ---: |\n` +
  groupsInOrder
    .map((g) => {
      const acks = [...g.acks.entries()].sort((a, b) => a[1].ms - b[1].ms)
      const slowest = Math.max(...acks.filter(([, a]) => a.handled && a.onStage).map(([, a]) => a.ms), 0)
      return `| ${g.step} | ${g.select} | ${acks.map(([panel, a]) => `${panel} ${a.ms}${a.handled ? "" : " ◐"}${a.onStage ? "" : " †"}`).join(", ")} | ${slowest} |`
    })
    .join("\n") +
  "\n"
const notBuiltSection = `## RFP steps not built\n\nThe tour shows what the deployed apps do; these steps have no shot because nothing in the apps does them yet.\n\n` + NOT_BUILT.map(([step, what]) => `- **${step}.** ${what}`).join("\n") + "\n"
writeFileSync(
  join(out, "README.md"),
  `# Demo tour\n\n${shots.length} screenshots of the deployed workspace (${ORIGINS.shell}), taken by \`pnpm tour\` (scripts/tour.mjs) in ${browserLabel} at 1920x1200 on ${ranAt} UTC. Each caption names the RFP section and step it shows. Open index.html for the gallery.\n\n` +
    `${notBuiltSection}\n${ackSection}\n` +
    groups.map(([uc, list]) => `## ${SECTION[uc]}\n\n` + list.map((x) => `### ${x.n}. ${x.file}\n\n![${x.file}](${x.file})\n\n${x.caption}\n\nShows: ${x.rfp}\n`).join("\n")).join("\n")
)
writeFileSync(
  join(out, "index.html"),
  `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>capitcalc demo tour</title>
<style>
  body { margin: 0; font: 14px/1.5 system-ui, sans-serif; color: #18181b; background: #fafafa; }
  main { max-width: 1280px; margin: 0 auto; padding: 32px 24px 64px; }
  h1 { font-size: 22px; font-weight: 600; margin: 0 0 4px; }
  h2 { font-size: 15px; font-weight: 600; margin: 40px 0 12px; padding-top: 16px; border-top: 1px solid #e4e4e7; }
  .meta { color: #71717a; margin: 0 0 8px; }
  nav a { color: #2563eb; margin-right: 14px; text-decoration: none; }
  figure { margin: 0 0 32px; background: #fff; border: 1px solid #e4e4e7; border-radius: 8px; overflow: hidden; }
  figure img { display: block; width: 100%; height: auto; border-bottom: 1px solid #e4e4e7; }
  figcaption { padding: 12px 16px; }
  .n { font-variant-numeric: tabular-nums; color: #71717a; margin-right: 6px; }
  .rfp { display: block; color: #71717a; font-size: 12.5px; margin-top: 4px; }
</style>
</head>
<body>
<main>
<h1>capitcalc demo tour</h1>
<p class="meta">${shots.length} screenshots of ${esc(ORIGINS.shell)}, taken by <code>pnpm tour</code> in ${esc(browserLabel)} at 1920x1200 on ${ranAt} UTC.</p>
<nav>${groups.map(([uc]) => `<a href="#${uc}">${esc(SECTION[uc])}</a>`).join("")}</nav>
${groups
  .map(
    ([uc, list]) =>
      `<h2 id="${uc}">${esc(SECTION[uc])}</h2>\n` +
      list.map((x) => `<figure id="s${x.n}"><a href="${x.file}"><img src="${x.file}" alt="${esc(x.caption)}" loading="lazy"></a><figcaption><span class="n">${x.n}</span>${esc(x.caption)}<span class="rfp">${esc(x.rfp)}</span></figcaption></figure>`).join("\n")
  )
  .join("\n")}
</main>
</body>
</html>
`
)
if (pageErrors.length) console.log(`page errors from framed apps: ${[...new Set(pageErrors)].slice(0, 5).join(" | ")}`)
console.log(failures.length ? `\n${failures.length} failed:\n${failures.map((x) => `  ${x.file}: ${x.error}`).join("\n")}` : `\nall ${shots.length} shots taken in ${out}`)
process.exit(failures.length ? 1 : 0)
