#!/usr/bin/env node
// Drives the deployed workspace like a presenter through RFP 3.1 to 3.5 and saves a numbered,
// captioned screenshot per moment a presenter would show, with a gallery page and a README.
//
//   pnpm tour                           production (https://capitcalc.vercel.app and its panels)
//   VERIFY_SHELL_ORIGIN=... VERIFY_<APP>_ORIGIN=... pnpm tour
//                                       other deployments (see scripts/lib/dev-servers.mjs)
//
// Signs every app in through the presenter tray (one popup per app), as the persona each story
// needs. It submits a register change, a CMS completion and its approval and a Primavera progress
// update, then ends with the tray's reset, which returns every app to its seed through its own
// server; the run fails if any app does not report it. Writes docs/tour/NN-ucX-name.png,
// docs/tour/index.html and docs/tour/README.md. Exits 1 if any shot failed.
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
const { launchBrowser, ORIGINS, root } = await import("./lib/dev-servers.mjs")

const PUMP_A = "SCS-P-2101A"
const PUMP_B = "SCS-P-2101B"
const ATTR = "discharge_pressure_barg"
const DATASHEET = "JIC-SCS-ME-DS-P2101A"
const NO_MODEL = "SCS-PT-1191A" // in the register, no model object
const SUBSYSTEM = "21-01" // UC1: the liquid pump module, late for RFC
const MOTOR = "SCS-PM-2101A" // UC1: two B check sheets wait for vendor information
const VENDOR_DOC = "JIC-NKS-VM-2101"
const SPOOL = "4102-I03" // UC2: a rigid spool installation inside derived conflict CF-01
const FOUR_D_DATES = ["2024-08-10", "2026-12-13", "2027-01-20"]
const COMPARE_DATE = "2026-12-22" // inside CF-01, which S1 resolves
const FINDING = `R-04/${PUMP_B}/${ATTR}` // UC3: register blank, datasheet 125, P&ID 110
const MATERIAL = "TIE-PLET-4162" // UC4: fabrication complete, vendor inspection held
const PERSONA = { engineer: ["package-engineer", "Package engineer"], reviewer: ["project-reviewer", "Project reviewer"], approver: ["approver", "Approver"], planner: ["planner", "Planner"] }
const SECTION = { shell: "Shell", uc0: "UC0 Connected project data (RFP 3.1)", uc1: "UC1 Systems completion (RFP 3.2)", uc2: "UC2 Critical path, 4D (RFP 3.3)", uc3: "UC3 Data validation (RFP 3.4)", uc4: "UC4 Material tracking (RFP 3.5)" }

const out = join(root, "docs/tour")
mkdirSync(out, { recursive: true })
const shots = []
for (const f of readdirSync(out)) if (f.endsWith(".png")) rmSync(join(out, f))
const failures = []

const browser = await launchBrowser({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] })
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
const chip = (app) => page.getByTestId(`sync-chip-${app}`)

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
  const started = Date.now()
  try {
    const took = await run(take)
    if (took !== "taken") await take()
    shots.push({ n: nn, uc, file, caption, rfp })
    console.log(`shot ${file} (${Math.round((Date.now() - started) / 1000)} s)`)
  } catch (error) {
    failures.push({ file, error: String(error?.message ?? error).split("\n")[0] })
    await page.screenshot({ path: join(out, `failed-${file}`) }).catch(() => {})
    console.log(`FAILED ${file}: ${String(error?.message ?? error).split("\n")[0]}`)
  }
}
/** A step with no shot of its own, for state the next moments need. */
async function setup(name, run) {
  try {
    await run()
  } catch (error) {
    failures.push({ file: `(setup) ${name}`, error: String(error?.message ?? error).split("\n")[0] })
    console.log(`FAILED setup ${name}: ${String(error?.message ?? error).split("\n")[0]}`)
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
/** Every panel on the allowlist signs in as `who` through its own popup, from the tray. */
async function persona(who, { keepOpen = false } = {}) {
  const [key, label] = PERSONA[who]
  await openTray()
  const statuses = page.locator('[data-testid^="panel-status-"]')
  const all = await statuses.count()
  const already = await statuses.filter({ hasText: `Signed in as ${label}` }).count()
  if (already !== all) {
    // Every panel has said hello and reported its session, so the switch reaches all of them.
    await page.waitForFunction(() => [...document.querySelectorAll('[data-testid^="panel-status-"]')].every((el) => /Signed (in|out)/.test(el.textContent)), null, { timeout: 90_000 })
    await page.waitForTimeout(1000)
    const allIn = (label) => {
      const s = [...document.querySelectorAll('[data-testid^="panel-status-"]')]
      return s.length > 0 && s.every((el) => el.textContent.includes(`Signed in as ${label}`))
    }
    for (let attempt = 0; ; attempt++) {
      await page.getByTestId(`persona-${key}`).click()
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

// =================================================================================================
try {
  await page.goto(ORIGINS.shell)
  await page.locator(".split").first().waitFor({ timeout: 60_000 })

  // ---- the shell, signed in ------------------------------------------------------------------------
  await moment(1, "shell", "presenter-tray-persona", "The presenter tray (Ctrl+Shift+.) after one click on Package engineer: every app signed in through its own popup on its own origin, sessions and source links listed per panel.", "RFP 2, 4, 5 (native per-panel sign-in); demo tooling", async () => {
    await persona("engineer", { keepOpen: true })
    await modelReady()
    await drawn()
  })
  await closeTray()
  await moment(2, "shell", "uc0-signed-in", "UC0 Core layout, every panel signed in as Package engineer: Falkor Surface, 3D Model and SmartPlant P&ID above, iPIMS Asset Register and DMS below; each header shows its trust badge and session.", "RFP 3.1; RFP 4 (each application in its own panel)", async () => {
    await modelReady()
    await drawn()
  })
  await moment(3, "shell", "command-bar-typing", `The tag command bar: typing ${PUMP_A} resolves it against the backbone before anything is broadcast.`, "RFP 3.1 (search for a tag), step 1", async () => {
    await type(PUMP_A)
    await page.getByTestId("command-option").first().waitFor()
  })

  // ---- UC0 ----------------------------------------------------------------------------------------
  await moment(4, "uc0", "sync-travelling", `Enter broadcasts ${PUMP_A}: the selection colour travels along the seams to every panel (held mid-travel for the picture).`, "RFP 3.1 (selected tag as shared context), step 1", async (take) => {
    await page.getByTestId("command-input").and(page.locator('[data-resolved="one"]')).waitFor()
    await page.keyboard.press("Enter")
    await page.evaluate(async () => {
      const seams = () => document.getAnimations().filter((a) => a.effect?.target?.matches?.("[data-seam]"))
      for (let i = 0; i < 60 && seams().length === 0; i++) await new Promise(requestAnimationFrame)
      seams().forEach((a) => (a.pause(), (a.currentTime = 150)))
    })
    await page.screenshot({ path: join(out, "04-uc0-sync-travelling.png") })
    await page.evaluate(() => document.getAnimations().forEach((a) => a.effect?.target?.matches?.("[data-seam]") && a.play()))
    return "taken"
  })
  await moment(5, "uc0", "every-panel-synced", `${PUMP_A} as a pill; every panel acked it (chips with their own ack times): Falkor's asset card, the 3D model flown to the pump in the selection blue, the P&ID hotspot, the register detail and the datasheet in the DMS.`, "RFP 3.1 steps 1 to 2", async () => {
    await acked(PUMP_A, ["falkor", "twin", "pid", "register", "docs"])
    await f.twin.getByTestId("focus-tag").filter({ hasText: PUMP_A }).waitFor({ timeout: 30_000 })
    await f.pid.locator(`[data-testid="hotspot-${PUMP_A}"][data-context="true"]`).waitFor({ timeout: 30_000 })
    await drawn()
  })
  await moment(6, "uc0", "3d-fly-to-selection", `Close-up: the 3D Model flown to ${PUMP_A}, the pump alone in the viewer's selection blue, its tag and GlobalId in the focus chip.`, "RFP 3.1 (fly-to and highlight), step 2", async () => {}, { target: "twin" })
  await moment(7, "uc0", "pid-hotspot", `Close-up: SmartPlant P&ID opens the drawing that holds ${PUMP_A} with its hotspot in the context colour and the tag's Properties.`, "RFP 3.1 (P&ID to model and back, keeping tag context)", async () => {}, { target: "pid" })
  await moment(8, "uc0", "register-blank-attribute", `Close-up: the live iPIMS Asset Register shows ${PUMP_A}'s discharge pressure blank.`, "RFP 3.1 step 3", async () => {
    await f.register.getByTestId(`value-${ATTR}`).scrollIntoViewIfNeeded()
  }, { target: "register" })
  await moment(9, "uc0", "3d-context-card", `Right-click on ${PUMP_A} in the model: systems, drawings, critical attributes (discharge pressure blank in the register), vendor data and documents by type.`, "RFP 3.1 (right-click a tag), step 4", async () => {
    let at = await modelPoint(PUMP_A)
    if (!at) {
      await f.twin.getByRole("button", { name: "Home view" }).click()
      await drawn()
      at = await modelPoint(PUMP_A)
    }
    if (!at) throw new Error(`${PUMP_A} is not visible in the 3D Model panel`)
    await page.mouse.click(at.x, at.y, { button: "right" })
    await f.twin.getByTestId("context-card").getByText("Documents by type").waitFor()
    await f.twin.getByTestId(`card-document-${DATASHEET}`).waitFor()
    await page.waitForTimeout(400)
    await panel("twin").screenshot({ path: join(out, "09-uc0-3d-context-card.png") })
    return "taken"
  })
  await moment(10, "uc0", "datasheet-in-dms", `The datasheet ${DATASHEET} chosen in the card opens in the iPIMS DMS panel (close-up): the vendor datasheet preview that holds the discharge pressure.`, "RFP 3.1 steps 4 to 5", async () => {
    await f.twin.getByTestId(`card-document-${DATASHEET}`).click()
    await f.docs.getByTestId("document-number").filter({ hasText: DATASHEET }).waitFor({ timeout: 30_000 })
    await f.docs.locator('[data-testid^="preview-page-"] img').first().evaluate((img) => img.decode()).catch(() => {})
    await drawn()
  }, { target: "docs" })
  await moment(11, "uc0", "engineer-submits-for-approval", `As Package engineer, 125 barg entered in the register and submitted: the register's own server accepts it as pending approval; the current value stays blank.`, "RFP 3.1 step 6 (native approval workflow)", async () => {
    await openInRegister(PUMP_A)
    await f.register.getByTestId(`edit-button-${ATTR}`).click()
    await f.register.getByTestId(`edit-${ATTR}`).fill("125")
    await f.register.getByTestId(`submit-${ATTR}`).click()
    await f.register.getByTestId(`pending-${ATTR}`).waitFor({ timeout: 30_000 })
  })
  await moment(13, "uc0", "tag-without-model-object", `${NO_MODEL} has no model object: the 3D Model shows its sub-system module with a banner and acks handled false; the other panels follow the tag.`, "RFP 3.1 (tags without a 3D representation)", async () => {
    await broadcast(NO_MODEL)
    await f.twin.getByTestId("banner").waitFor({ timeout: 30_000 })
    await drawn()
  })
  await moment(14, "shell", "message-log", "The drawer's message log: every postMessage envelope in order, the selected one shown in full (no token in any of them).", "RFP 4 (versioned context contract), RFP 5", async () => {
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
  await moment(16, "shell", "panel-registry", "The panel registry: every manifest on the allowlist with its origin, topics and contract version; remove, replace and add for the use case on screen.", "RFP 2, 4 (add, remove or replace a panel)", async () => {
    await drawerTab("registry")
  })
  await closeDrawer()

  // ---- UC1 (package engineer) -----------------------------------------------------------------------
  await moment(17, "uc1", "completions-layout", "UC1 Completions layout: the 3D Model and iPIMS Completions above, Primavera and the DMS below.", "RFP 3.2 (panels in scope)", async () => {
    await useCase("uc1")
    const cms = f.cms
    await cms.getByTestId("view-systems").click()
    if (await cms.getByRole("button", { name: "Clear context" }).count()) await cms.getByRole("button", { name: "Clear context" }).click()
    await cms.getByTestId("subsystem-grid").waitFor()
    await drawn()
  })
  await moment(18, "uc1", "subsystem-status-in-3d", `Sub-system ${SUBSYSTEM} picked in Completions: the 3D model frames it coloured by its CMS stage, the rest dimmed, with the legend (status, meaning, source rule, tags and objects); the CMS shows the RFC forecast 14 days late under a vendor hold.`, "RFP 3.2 steps 1 to 2 (colour by completion status, explicit legend)", async () => {
    await f.cms.getByTestId("filter-subsystem").fill(SUBSYSTEM)
    await f.cms.locator(`[data-row-key="${SUBSYSTEM}"]`).click()
    await f.twin.locator(`[data-testid="overlay-legend"][data-scope="${SUBSYSTEM}"]`).waitFor({ timeout: 60_000 })
    await drawn()
  })
  await moment(19, "uc1", "blocked-b-checksheets", `${MOTOR}'s check sheets: two B check sheets blocked pending vendor information (${VENDOR_DOC}); the motor is selected in the model and every other panel.`, "RFP 3.2 steps 3 to 4", async () => {
    await f.cms.getByTestId("open-subsystem-checksheets").click()
    await f.cms.getByTestId("filter-tag").fill(MOTOR)
    await f.cms.locator(`[data-row-key="ITR-${MOTOR}-B01"]`).click()
    await f.cms.getByTestId("blocked-reason").waitFor()
    await f.twin.getByTestId("focus-tag").filter({ hasText: MOTOR }).waitFor({ timeout: 30_000 }).catch(() => {})
    await drawn()
  })
  await moment(20, "uc1", "vendor-document-in-dms", `The awaited ${VENDOR_DOC} opens in the DMS from the blocked check sheet.`, "RFP 3.2 (supporting documents in iPIMS DMS), step 4", async () => {
    await f.cms.getByTestId("awaiting-document").click()
    await f.docs.getByTestId("document-number").filter({ hasText: VENDOR_DOC }).waitFor({ timeout: 30_000 })
    await drawn()
  })
  await moment(21, "uc1", "share-context-link", `Share context on ${MOTOR}: a link that carries only the use case and the tag (uc=uc1, tag=${MOTOR}); whoever opens it signs in to each app themselves and lands on the motor's outstanding check sheets.`, "RFP 3.2 step 5 (share a direct link to the outstanding items)", async () => {
    await broadcast(MOTOR)
    await f.cms.locator(`[data-testid="tag-summary"][data-tag="${MOTOR}"]`).waitFor({ timeout: 30_000 })
    await drawn()
    await page.getByTestId("context-link-button").click()
    await page.getByTestId("context-link-url").waitFor()
  })
  await page.keyboard.press("Escape")
  await moment(22, "uc1", "completion-pending-approval", `The engineer completes ${PUMP_A}'s B01 check sheet: the CMS's server holds it pending approval; B stays unchanged until an approver accepts it.`, "RFP 3.2 (permitted updates through native approval workflows)", async () => {
    await broadcast(PUMP_A)
    await f.cms.locator(`[data-testid="tag-summary"][data-tag="${PUMP_A}"]`).waitFor({ timeout: 30_000 })
    await f.cms.getByTestId("view-checksheets").click()
    await f.cms.locator(`[data-row-key="ITR-${PUMP_A}-B01"]`).click()
    await f.cms.getByTestId("complete-comment").fill("Interlock trip and reset witnessed")
    await f.cms.getByTestId("submit-completion").click()
    await f.cms.getByTestId("pending-completion").waitFor({ timeout: 30_000 })
  }, { target: "cms" })

  // ---- UC3 (package engineer) -----------------------------------------------------------------------
  await moment(32, "uc3", "findings-layout", "UC3 Validation layout: the derived findings panel (run time, source versions, refresh approach) beside SmartPlant P&ID, the DMS and the register.", "RFP 3.4 (validation findings as a derived panel)", async () => {
    await useCase("uc3")
    await f.findings.getByTestId("finding-list").waitFor()
    if (await f.findings.getByTestId("clear-context-filter").count()) await f.findings.getByTestId("clear-context-filter").click()
  })
  await moment(33, "uc3", "finding-across-panels", `The ${PUMP_B} discharge pressure finding (rule R-04) opened: the register (blank), the P&ID record (110 barg) and the datasheet in the DMS (125 barg) come to the tag side by side.`, "RFP 3.4 steps 2 to 3", async () => {
    await f.findings.locator(`[data-finding="${FINDING}"][role="option"]`).click()
    await f.findings.locator(`[data-testid="finding-detail"][data-finding="${FINDING}"]`).waitFor()
    await f.register.getByTestId("detail-tag").filter({ hasText: PUMP_B }).waitFor({ timeout: 30_000 })
    await f.docs.locator('[data-testid="document-detail"][data-number="JIC-SCS-ME-DS-P2101B"]').waitFor({ timeout: 30_000 })
    await f.pid.locator('svg[data-loaded="true"]').waitFor({ timeout: 30_000 })
    await f.register.getByTestId(`value-${ATTR}`).scrollIntoViewIfNeeded()
    await drawn()
  })
  await moment(34, "uc3", "finding-detail", "Close-up of the finding: rule, attribute, ECL requirement and version, PO, and every source value with its record, revision and provenance.", "RFP 3.4 (source record, revision, attribute, PO and rule per finding)", async () => {}, { target: "findings" })
  await moment(35, "uc3", "ecl-required-attribute", `The ECL added from the panel registry: it joins with the held context and opens class Pump for ${PUMP_B}, discharge pressure required and critical, beside the blank register value.`, "RFP 3.4 (ECL required attributes), step 2", async () => {
    await drawerTab("registry")
    await page.getByTestId("add-ecl").click()
    await f.ecl.getByTestId("auth-state").filter({ hasText: "Signed in as" }).waitFor({ timeout: 90_000 }).catch(() => {})
    await closeDrawer()
    if (!(await f.ecl.getByTestId("auth-state").filter({ hasText: "Signed in as" }).count())) await persona("engineer")
    await f.ecl.getByTestId("context-tag").filter({ hasText: PUMP_B }).waitFor({ timeout: 60_000 })
    await f.ecl.getByTestId(`attr-${ATTR}`).scrollIntoViewIfNeeded()
    await drawn()
  })

  // ---- UC4 (package engineer as materials coordinator) ----------------------------------------------
  await moment(36, "uc4", "late-at-risk-list", "UC4 Materials layout: material tracking's late, at-risk and unknown tiles and its watch list, each status naming its feed and as-of date, beside the 3D model, register and DMS.", "RFP 3.5 step 1", async () => {
    await useCase("uc4")
    if (await f.twin.getByTestId("overlay-close").count()) await f.twin.getByTestId("overlay-close").click()
    const t = f.tracking
    if (await t.getByTestId("material-detail").count()) await t.getByTestId("back").click()
    await t.getByTestId("tab-watch").click()
    if (await t.getByTestId("clear-context").count()) await t.getByTestId("clear-context").click()
    await t.getByTestId("watch-list").waitFor()
    await drawn()
  })
  await moment(37, "uc4", "late-item-synced", `${MATERIAL} chosen in the watch list: the register, the 3D model and the DMS follow the tag; tracking opens its material history.`, "RFP 3.5 step 2", async () => {
    await f.tracking.locator(`[data-tag="${MATERIAL}"][role="option"]`).click()
    await f.tracking.locator(`[data-testid="material-detail"][data-tag="${MATERIAL}"]`).waitFor()
    await f.register.getByTestId("detail-tag").filter({ hasText: MATERIAL }).waitFor({ timeout: 30_000 })
    await f.twin.getByTestId("focus-tag").filter({ hasText: MATERIAL }).waitFor({ timeout: 60_000 })
    await drawn()
  })
  await moment(38, "uc4", "material-history", `Close-up: ${MATERIAL}'s eight milestones with source and as-of date: fabrication complete, vendor inspection held by an outstanding vendor action, shipment and delivery at risk; clearance outstanding and the installation activity.`, "RFP 3.5 steps 3 to 4", async () => {}, { target: "tracking" })
  await moment(39, "uc4", "late-material-overlay", "The 3D model's late or at-risk material overlay: late tags red, at-risk amber, the rest grey, its legend counting tags and naming the procurement feed's as-of date.", "RFP 3.5 (late and at-risk model overlay, visible freshness), step 1", async () => {
    await f.twin.getByTestId("overlay-materials").click()
    await f.twin.locator('[data-testid="overlay-legend"][data-overlay="materials"]').waitFor({ timeout: 60_000 })
    await drawn()
  })
  await setup("materials overlay off", () => f.twin.getByTestId("overlay-close").click())

  // ---- UC1 approver ---------------------------------------------------------------------------------
  await moment(23, "uc1", "approver-approves", `Signed in as Approver: the CMS's approvals queue, ${PUMP_A} B01 approved by the CMS's own server (an approver cannot approve their own completion).`, "RFP 3.2 (native approval workflow)", async () => {
    await persona("approver")
    await useCase("uc1")
    await f.cms.getByTestId("view-approvals").click()
    await f.cms.getByTestId(`approve-ITR-${PUMP_A}-B01`).click()
    await f.cms.getByTestId("decision-result").filter({ hasText: "approved" }).waitFor({ timeout: 30_000 })
  }, { target: "cms" })
  await setup("approver approves the register change", async () => {
    await useCase("uc0")
    await f.register.getByTestId("open-approvals").click()
    await f.register.getByTestId(`approve-${PUMP_A}-${ATTR}`).click()
    await f.register.getByTestId("decision-result").waitFor({ timeout: 30_000 })
    await f.register.getByRole("button", { name: "Object Register" }).click()
    await f.register.getByTestId("filter-tag").waitFor()
  })

  // ---- UC2 (planner) --------------------------------------------------------------------------------
  await moment(24, "uc2", "primavera-layout", "UC2 4D layout as Planner: the 3D Model and material tracking above, Primavera (WBS grid, Gantt with baseline bars, critical flag, data date) and the register below.", "RFP 3.3 (live Primavera panel)", async () => {
    await persona("planner")
    await useCase("uc2")
    if (await s().getByTestId("clear-context").count()) await s().getByTestId("clear-context").click()
    await s().locator(`[data-testid="activity-row"][data-activity="${SPOOL}"]`).waitFor({ timeout: 30_000 })
    await drawn()
  })
  await moment(25, "uc2", "whatif-s1", "Primavera opened on What-if S1 (read-only): the activities S1 reschedules are marked.", "RFP 3.3 steps 2 and 5 (baseline, current and proposed sequences)", async () => {
    await s().getByTestId("project-select").selectOption("S1")
    await s().locator('[data-testid="activity-row"][data-changed="true"]').first().waitFor()
  }, { target: "schedule" })
  await setup("current schedule", () => s().getByTestId("project-select").selectOption("current"))
  await moment(26, "uc2", "activity-synced-to-3d", `Activity ${SPOOL} chosen in Primavera: the 3D model selects its work pack's objects in the selection blue and names the activity in its chip.`, "RFP 3.3 step 4 (activity and model context)", async () => {
    await openActivity(SPOOL)
    await f.twin.locator(`[data-testid="focus-chip"][data-activity="${SPOOL}"]`).waitFor({ timeout: 90_000 })
    await drawn()
  })
  for (const [i, day] of FOUR_D_DATES.entries()) {
    await moment(27 + i, "uc2", `4d-${day}`, `The 4D schedule overlay on the current schedule at ${day}: elements painted not started, in progress, complete or late against baseline, the legend counting tags and objects.`, "RFP 3.3 steps 1 to 2 (play the schedule simulation)", async () => {
      if (!(await f.twin.getByTestId("scrubber").count())) {
        await f.twin.getByTestId("overlay-schedule").click()
        await f.twin.getByTestId("scrubber").waitFor({ timeout: 60_000 })
      }
      await scrubTo(day)
      await drawn()
    }, { target: "twin" })
  }
  await moment(30, "uc2", "4d-compare-conflict", `At ${COMPARE_DATE}, What-if S1 played against the current schedule: the compare list names the activities whose state differs, and the derived conflict CF-01 (labelled derived, temporary works as demonstration assumptions) is marked resolved by S1.`, "RFP 3.3 steps 3, 5 and 6", async () => {
    await scrubTo(COMPARE_DATE)
    await f.twin.getByTestId("version-S1").click()
    await f.twin.getByTestId("compare-select").selectOption("current")
    await f.twin.getByTestId("diff-list").waitFor()
    await f.twin.getByTestId("conflict").first().waitFor()
    await drawn()
  }, { target: "twin" })
  await moment(31, "uc2", "4d-look-ahead", "The 1-month look-ahead: the scrubber spans the model's window from the data date and opens on it.", "RFP 3.3 step 1", async () => {
    await f.twin.getByTestId("version-current").click()
    await f.twin.getByTestId("compare-select").selectOption("")
    await f.twin.getByTestId("range-month").click()
    await drawn()
  })
  await moment(40, "uc2", "planner-progress-saved", `The planner records progress on ${SPOOL} in the live Primavera panel (actual start, 5 %): the schedule server saves it.`, "RFP 3.3 step 7 (planner updates the schedule through the native workflow)", async () => {
    await openActivity(SPOOL)
    const msg = await saveProgress()
    if (!msg.startsWith("Saved")) throw new Error(`expected Saved, got ${msg}`)
  }, { target: "schedule" })

  // ---- read-only (project reviewer) ------------------------------------------------------------------
  await moment(12, "uc0", "reviewer-refused", `Signed in as Project reviewer (after the approver accepted 125 barg): a submit of 130 barg on ${PUMP_A} is refused with 403 by the register's own server and shown in the panel as read-only.`, "RFP 3.1 step 7 (read-only access from the source app)", async () => {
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
  await moment(41, "uc2", "reviewer-refused", `Project reviewer tries the same progress update on ${SPOOL}: Primavera's server refuses it.`, "RFP 3.3 (read-only access for users without write permission)", async () => {
    await useCase("uc2")
    await openActivity(SPOOL)
    const msg = await saveProgress()
    if (!msg.startsWith("Refused")) throw new Error(`expected Refused, got ${msg}`)
  }, { target: "schedule" })

  // ---- reset: every app back to its seed -------------------------------------------------------------
  await moment(42, "shell", "reset-to-seed", "The tray's reset: every app returns to its seed through its own server and reports changed or unchanged; the workspace returns to UC0 with no context.", "Demo tooling (leaves the deployment as found)", async () => {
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
writeFileSync(
  join(out, "README.md"),
  `# Demo tour\n\n${shots.length} screenshots of the deployed workspace (${ORIGINS.shell}), taken by \`pnpm tour\` (scripts/tour.mjs) in Chromium at 1920x1200 on ${ranAt} UTC. Open index.html for the gallery.\n\n` +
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
<p class="meta">${shots.length} screenshots of ${esc(ORIGINS.shell)}, taken by <code>pnpm tour</code> in Chromium at 1920x1200 on ${ranAt} UTC.</p>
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
