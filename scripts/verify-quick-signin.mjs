#!/usr/bin/env node
// Drives the presenter tray's quick sign-in in Chromium (VERIFY_BLOCK_3PC=1 blocks third-party
// cookies) with every built panel: off by default; on, one "Sign in all as" signs every panel in
// with no window, each app minting and redeeming its own one-time code from inside its own frame
// and setting its own HttpOnly, Secure, SameSite=None cookie partitioned under the shell; each app
// opened top-level stays signed out; a per-app override signs one app in as another persona and
// that app's server still refuses the reviewer's write; a panel added while the mode is on signs
// itself in; the message log and scorecard show each app's own session event; "Sign out all" ends
// every session through each app's own server; and no message, URL, console or server-log line
// carries a code or a session value.
//
//   node scripts/verify-quick-signin.mjs           resets the register to its seed, starts every app, runs, stops them
//   node scripts/verify-quick-signin.mjs --reuse   uses servers already running on the origins below
//   VERIFY_SHELL_ORIGIN=... (one VERIFY_<APP>_ORIGIN per app) VERIFY_ENV_FILE=... node scripts/verify-quick-signin.mjs
//                                                  drives the deployed apps (see scripts/lib/dev-servers.mjs)
//
// Writes screenshots and result.json to docs/evidence/quick-signin/ (deployed: docs/evidence/deploy/<browser>/quick-signin/).
import { mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"

import { assertFree, browserName, deployed, deployedServerLog, devServers, evidenceDir, launchBrowser, ORIGINS, seed, shellSite, thirdPartyCookiesBlocked, waitUp } from "./lib/dev-servers.mjs"

const { shell: SHELL } = ORIGINS
const TAG = "SCS-P-2101A"
const ATTR = "discharge_pressure_barg"
const PANELS = ["falkor", "twin", "pid", "register", "docs", "ecl", "findings", "cms", "tracking"]
/** Taken out before "Sign in all" and added back after, to prove a joining panel signs itself in. */
const LATE = "docs"
const SHORTCUT = "Control+Shift+Period"
const evidence = evidenceDir("quick-signin")
mkdirSync(evidence, { recursive: true })

const checks = []
function check(id, name, pass, detail) {
  checks.push({ id, name, pass: Boolean(pass), detail })
  console.log(`${pass ? "PASS" : "FAIL"} (${id}) ${name}: ${JSON.stringify(detail).slice(0, 700)}`)
}

const APPS = ["shell", ...PANELS]
// The ECL is on no use case's preset: its frame loads only once a presenter puts it on a stage.
const LOADED = PANELS.filter((a) => a !== "ecl")
const servers = devServers(APPS)
if (!process.argv.includes("--reuse") && !deployed) {
  await assertFree(APPS.map((a) => ORIGINS[a]))
  servers.start()
}
process.on("exit", servers.stop)
seed("register")
const startedAt = new Date().toISOString()

let browser
let page
const secrets = { codes: [], cookies: [] }
const urls = []
const shellBodies = []
const consoleLines = []
const codeCalls = []
const setCookies = []
let inbox = []
let messageLog = []
try {
  await Promise.all(APPS.map((a) => waitUp(ORIGINS[a])))
  browser = await launchBrowser({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] })
  const context = await browser.newContext({ viewport: { width: 1920, height: 1080 } })
  await context.addInitScript((shell) => {
    if (location.origin !== shell || window.top !== window) return
    window.__inbox = []
    addEventListener("message", (e) => window.__inbox.push(`${e.origin} ${JSON.stringify(e.data)}`), true)
  }, SHELL)
  const appOf = (url) => PANELS.find((a) => url.startsWith(`${ORIGINS[a]}/`))
  context.on("request", (r) => {
    urls.push(r.url())
    if (r.url().endsWith("/api/auth/exchange")) secrets.codes.push(JSON.parse(r.postData() ?? "{}").code)
    if (r.url().endsWith("/api/auth/code")) {
      const frame = r.frame()
      codeCalls.push({ app: appOf(r.url()), framed: Boolean(frame.parentFrame()), frameUrl: frame.url(), topUrl: frame.page().url() })
    }
  })
  context.on("response", async (r) => {
    try {
      if (r.url().endsWith("/api/auth/code")) secrets.codes.push((await r.json()).code)
      else if (r.url().endsWith("/api/auth/exchange") && r.ok()) setCookies.push({ app: appOf(r.url()), header: (await r.headerValue("set-cookie")) ?? "" })
      else if (r.url().startsWith(SHELL)) shellBodies.push(await r.text())
    } catch {}
  })
  page = await context.newPage()
  page.on("console", (m) => consoleLines.push(`${m.type()} ${m.location().url} ${m.text()}`))
  /** Every window the shell or a panel opened: quick sign-in must open none. */
  const popups = []
  page.on("popup", (p) => popups.push(p.url()))
  const pagesBefore = 0
  await page.goto(SHELL)
  await page.locator(".split").first().waitFor()

  const f = Object.fromEntries(PANELS.map((app) => [app, page.frameLocator(`[data-panel="${app}"] iframe`)]))
  const frameOf = (app) => page.frames().find((fr) => fr.url().startsWith(ORIGINS[app]))
  const tray = page.getByTestId("tray")
  const status = (app) => page.getByTestId(`panel-status-${app}`)
  const shot = (file) => page.screenshot({ path: join(evidence, file) })
  const log = () => page.getByTestId("message-log").locator("li").allTextContents()
  const focusShell = () => page.getByTestId("command-input").focus()
  const collectCookies = async () => {
    for (const app of PANELS) for (const c of await context.cookies(ORIGINS[app])) if (c.name.endsWith("_session") && c.value) secrets.cookies.push(c.value)
  }
  async function openTray() {
    if (await tray.isVisible()) return
    await focusShell()
    await page.keyboard.press(SHORTCUT)
    await tray.waitFor()
  }
  async function closeTray() {
    if (!(await tray.isVisible())) return
    await page.getByRole("button", { name: "Close the presenter tray" }).click()
    await tray.waitFor({ state: "detached" })
  }
  const signedInAs = (apps, persona) => Promise.all(apps.map((a) => status(a).filter({ hasText: `Signed in as ${persona}` }).waitFor({ state: "attached", timeout: 90_000 })))
  const signedOut = (apps) => Promise.all(apps.map((a) => status(a).and(page.locator('[data-auth="signed-out"]')).waitFor({ state: "attached", timeout: 90_000 })))
  async function pick(testId, persona) {
    await page.getByTestId(testId).click()
    await page.getByTestId(`${testId}-${persona}`).click()
  }
  /** What each app's own server says about the session its frame holds. */
  const frameSessions = (apps) => Promise.all(apps.map(async (a) => [a, await frameOf(a).evaluate(async () => (await (await fetch("/api/session", { credentials: "include" })).json()).state)]))
  const quickRows = () => page.getByTestId("persona-sessions").locator("li").evaluateAll((els) => Object.fromEntries(els.map((e) => [e.dataset.panel, e.dataset.quick ?? null])))

  // ---- off by default: the tray shows the native popup persona switch ---------------------------------
  await Promise.all(LOADED.map((a) => status(a).and(page.locator('[data-auth="signed-out"]')).waitFor({ state: "attached", timeout: 90_000 })))
  await openTray()
  const switchOff = (await page.getByTestId("quick-switch").getAttribute("aria-checked")) === "false"
  const popupControls = await page.getByTestId("persona-package-engineer").isVisible()
  const quickHidden = (await page.getByTestId("quick-controls").count()) === 0
  check("off-by-default", "on load quick sign-in is off: the tray shows the native popup persona switch and no quick controls", switchOff && popupControls && quickHidden, { switchOff, popupControls, quickHidden })

  // ---- a panel taken out now joins later, while the mode is on ----------------------------------------
  await closeTray()
  await page.getByTestId(`panel-menu-${LATE}`).click()
  await page.getByTestId(`remove-${LATE}`).click()
  await page.locator(`[data-panel="${LATE}"]`).waitFor({ state: "detached" })
  const early = LOADED.filter((a) => a !== LATE)

  // ---- on: one click signs every panel in, each inside its own frame through its own server ----------
  await openTray()
  await page.getByTestId("quick-switch").click()
  await page.getByTestId("quick-controls").waitFor()
  const segmentedGone = (await page.getByTestId("persona-package-engineer").count()) === 0
  await shot("01-tray-quick-on-1920.png")
  // Escape in the persona list closes the list, not the tray.
  await page.getByTestId("quick-persona").click()
  await page.getByTestId("quick-persona-approver").waitFor()
  await page.waitForTimeout(300) // the list has grown in
  await shot("01b-tray-persona-list-1920.png")
  await page.keyboard.press("Escape")
  await page.getByTestId("quick-persona-approver").waitFor({ state: "hidden" })
  const escapeKeepsTray = await tray.isVisible()
  const clicked = Date.now()
  await page.getByTestId("quick-sign-in-all").click()
  await signedInAs(early, "Package engineer")
  const allInMs = Date.now() - clicked
  // Every session row (the deployed shell may frame more apps than this run drives) has its app's answer.
  await page.waitForFunction(() => [...document.querySelectorAll('[data-testid="persona-sessions"] li')].every((l) => l.dataset.quick === "signed-in"), null, { timeout: 30_000 })
  const rows = await quickRows()
  const windows = popups.length - pagesBefore
  await collectCookies()
  const framedCodes = codeCalls.filter((c) => early.includes(c.app))
  check(
    "sign-in-all",
    "one click on Sign in all as Package engineer signs every panel in with no window: each app's own frame asks its own server for a one-time code and redeems it there; every header says Signed in as Package engineer",
    segmentedGone &&
      escapeKeepsTray &&
      windows === 0 &&
      early.every((a) => framedCodes.some((c) => c.app === a && c.framed && c.topUrl.startsWith(SHELL))) &&
      framedCodes.every((c) => c.framed) &&
      early.every((a) => rows[a] === "signed-in"),
    { escapeKeepsTray, windowsOpened: windows, allInMs, codeCalls: framedCodes.map((c) => `${c.app} framed=${c.framed}`), rows }
  )
  await page.waitForTimeout(800)
  await shot("02-quick-signed-in-1920.png")

  // ---- each app's cookie is its own, HttpOnly, Secure, SameSite=None, partitioned under the shell ------
  const cookies = {}
  for (const a of early) cookies[a] = (await context.cookies(ORIGINS[a])).filter((c) => c.name.endsWith("_session") && c.value)
  const headers = Object.fromEntries(early.map((a) => [a, setCookies.filter((s) => s.app === a).map((s) => s.header.split(";").map((x) => x.trim().toLowerCase()))]))
  const cookieOk = (a) => {
    const list = cookies[a]
    if (list.length !== 1) return false
    const c = list[0]
    const partitioned = browserName === "chromium" ? c.partitionKey === shellSite : true
    return c.name === `${a}_session` && c.httpOnly && c.secure && c.sameSite === "None" && partitioned && headers[a].some((h) => ["httponly", "secure", "samesite=none", "partitioned"].every((x) => h.includes(x)))
  }
  const values = early.map((a) => cookies[a][0]?.value)
  check(
    "own-cookie",
    "each app holds exactly one session cookie of its own name on its own origin, HttpOnly, Secure, SameSite=None and Partitioned (keyed to the shell's site), and no two apps share a value",
    thirdPartyCookiesBlocked && early.every(cookieOk) && new Set(values).size === early.length,
    {
      thirdPartyCookiesBlocked,
      shellSite,
      cookies: Object.fromEntries(early.map((a) => [a, cookies[a].map((c) => ({ name: c.name, domain: c.domain, httpOnly: c.httpOnly, secure: c.secure, sameSite: c.sameSite, partitionKey: c.partitionKey }))])),
    }
  )

  // ---- each app opened top-level has no session: its own server says signed out ------------------------
  const top = await context.newPage()
  const topLevel = {}
  for (const a of early) {
    await top.goto(`${ORIGINS[a]}/api/session`)
    topLevel[a] = JSON.parse(await top.locator("body").innerText()).state
  }
  await top.goto(`${ORIGINS.register}/`)
  const registerTopLevel = await top.getByTestId("auth-state").first().textContent()
  await top.screenshot({ path: join(evidence, "03-register-top-level-signed-out.png") })
  await top.close()
  check("top-level-signed-out", "each app opened top-level in the same browser is signed out: the quick session lives only in its frame's partition under the shell", early.every((a) => topLevel[a] === "signed-out") && registerTopLevel === "Signed out", { topLevel, registerTopLevel })

  // ---- a panel added while the mode is on signs itself in the same way ----------------------------------
  await closeTray()
  await page.getByTestId("add-panel").click()
  await page.getByTestId(`add-${LATE}`).click()
  await signedInAs([LATE], "Package engineer")
  await collectCookies()
  const lateCode = codeCalls.filter((c) => c.app === LATE)
  check("joins-signed-in", `${LATE} added to the workspace while quick sign-in is on signs itself in as Package engineer through its own server, with no window`, popups.length - pagesBefore === 0 && lateCode.length >= 1 && lateCode.every((c) => c.framed), { lateCode, windows: popups.length - pagesBefore })

  // ---- per-app override: the register as Approver, then Project reviewer, whose write its server refuses --
  await openTray()
  await pick("quick-persona-register", "approver")
  await signedInAs(["register"], "Approver")
  const others = LOADED.filter((a) => a !== "register")
  const othersKept = (await Promise.all(others.map((a) => status(a).textContent()))).every((t) => t.includes("Package engineer"))
  await collectCookies()
  await shot("04-override-register-approver-1920.png")
  await pick("quick-persona-register", "project-reviewer")
  await signedInAs(["register"], "Project reviewer")
  await collectCookies()
  await closeTray()
  await f.register.getByTestId("filter-tag").fill(TAG)
  await f.register.locator("[data-row-key]").filter({ hasText: TAG }).first().click()
  await f.register.getByTestId("detail-tag").filter({ hasText: TAG }).waitFor()
  await f.register.getByTestId(`edit-button-${ATTR}`).click()
  await f.register.getByTestId(`edit-${ATTR}`).fill("130")
  const response = page.waitForResponse((r) => r.url() === `${ORIGINS.register}/api/changes` && r.request().method() === "POST")
  await f.register.getByTestId(`submit-${ATTR}`).click()
  const reviewerStatus = (await response).status()
  await f.register.getByTestId("submit-result").waitFor()
  const refusal = await f.register.getByTestId("submit-result").innerText()
  await shot("05-override-reviewer-403-1920.png")
  check(
    "override",
    "a per-app override signs only the register in, as Approver and then Project reviewer, through its own server; the other panels stay Package engineer; the register's server refuses the reviewer's submit with 403",
    othersKept && reviewerStatus === 403 && /read-only/i.test(refusal),
    { othersKept, reviewerStatus, refusal }
  )

  // ---- the log and the scorecard show each app's own session event, with no secret ---------------------
  await page.getByTestId("drawer-log").click()
  messageLog = await log()
  const results = messageLog.filter((l) => l.includes("command.result") && l.includes("session issued by the app's own server"))
  const resultFrom = LOADED.filter((a) => results.some((l) => l.includes(`from ${a}`)))
  const commands = messageLog.filter((l) => l.includes("shell.command") && l.includes('"sign-in"'))
  await page.getByTestId("drawer-score").click()
  await page.getByTestId("scorecard").waitFor()
  await page.waitForTimeout(400)
  const issued = Object.fromEntries(await Promise.all(LOADED.map(async (a) => [a, await page.getByTestId(`score-issued-${a}`).count()])))
  await shot("06-scorecard-own-server-1920.png")
  await page.getByTestId("drawer-score").click()
  check(
    "log-scorecard",
    "the message log holds a shell.command sign-in naming only a persona, and from every app a command.result saying its own server issued the session; the scorecard marks each signed-in app's session as issued by its own server",
    resultFrom.length === LOADED.length && commands.length >= LOADED.length && commands.every((l) => /\{"command":"sign-in","persona":"[a-z-]+"\}/.test(l)) && LOADED.every((a) => issued[a] === 1),
    { resultFrom, signInCommands: commands.length, sample: commands[0], issued }
  )

  // ---- Sign out all: each app ends its session through its own server ----------------------------------
  await openTray()
  await page.getByTestId("quick-sign-out-all").click()
  await signedOut(LOADED)
  const after = Object.fromEntries(await frameSessions(LOADED))
  const cookiesLeft = []
  for (const a of PANELS) for (const c of await context.cookies(ORIGINS[a])) if (c.name.endsWith("_session") && c.value) cookiesLeft.push(a)
  await page.waitForTimeout(500)
  const ended = (await page.evaluate(() => window.__inbox)).filter((m) => m.includes('"command.result"') && m.includes("session ended by the app's own server"))
  await shot("07-sign-out-all-1920.png")
  // Nothing signs back in: a frame that loads again stays signed out.
  await page.reload()
  await signedOut(LOADED)
  const reloaded = Object.fromEntries(await frameSessions(["register", "docs"]))
  check(
    "sign-out-all",
    "Sign out all ends every panel's session through its own server: every header says Signed out, every app's server says signed out, no session cookie is left, and after a reload nothing signs back in",
    LOADED.every((a) => after[a] === "signed-out") && cookiesLeft.length === 0 && ended.length >= LOADED.length && reloaded.register === "signed-out" && reloaded.docs === "signed-out",
    { after, cookiesLeft, endedResults: ended.length, reloaded }
  )

  // ---- mode off: back to the native popup switch ------------------------------------------------------------
  await openTray()
  if ((await page.getByTestId("quick-switch").getAttribute("aria-checked")) === "true") await page.getByTestId("quick-switch").click()
  const offAgain = (await page.getByTestId("persona-package-engineer").isVisible()) && (await page.getByTestId("quick-controls").count()) === 0
  check("off-again", "turning quick sign-in off brings back the native popup persona switch", offAgain, { offAgain })
  await closeTray()

  // ---- nothing secret anywhere the shell, a URL, a console or a server log reaches ---------------------------
  inbox = [...inbox, ...(await page.evaluate(() => window.__inbox))]
  const needles = [...new Set([...secrets.codes, ...secrets.cookies].filter(Boolean))]
  if (deployed) await new Promise((r) => setTimeout(r, 15_000)) // let Vercel ingest the run's log lines
  const serverLog = deployed ? deployedServerLog(startedAt) : servers.log
  const leaks = []
  for (const [where, items] of Object.entries({ shellInbox: inbox, messageLog, urls, shellResponses: shellBodies, console: consoleLines, serverLog })) {
    for (const item of items) for (const needle of needles) if (item.includes(needle)) leaks.push({ where, item: item.slice(0, 120) })
  }
  check(
    "no-leak",
    "every message the shell window received, the message log, every URL, every shell response, every console line (shell and frames) and the server logs are free of every sign-in code and session value minted in the run",
    needles.length >= LOADED.length * 2 && leaks.length === 0,
    { secretsSearchedFor: needles.length, searched: { shellInbox: inbox.length, messageLog: messageLog.length, urls: urls.length, shellResponses: shellBodies.length, console: consoleLines.length, serverLog: serverLog.length }, leaks }
  )
} catch (error) {
  await page?.screenshot({ path: join(evidence, "failure.png") }).catch(() => {})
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
