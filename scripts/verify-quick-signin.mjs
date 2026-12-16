#!/usr/bin/env node
// Drives Ready sign-in (quick sign-in) in Chrome (VERIFY_BLOCK_3PC=1 blocks third-party cookies)
// with every built panel: on first load every panel is signed in as Package engineer with no
// window, each app minting and redeeming its own one-time code from inside its own frame and
// setting its own HttpOnly, Secure, SameSite=None cookie partitioned under the shell; the top
// bar names the persona once and no header repeats it; the top bar's switcher signs every panel
// in again as another persona; each app opened top-level stays signed out; a per-app override
// signs one app in as another persona, its header alone names it, and that app's server still
// refuses the reviewer's write; a panel added later signs itself in; the message log and
// scorecard show each app's own session event; "Sign out all" ends every session through each
// app's own server; Required (the ⚙ setting, kept in the browser) brings back each app's own
// sign-in window; and no message, URL, console or server-log line carries a code or a session value.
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
  browser = await launchBrowser({ channel: "chromium", signIn: "ready", args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] })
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

  // ---- Ready by default: every panel signs itself in on load, inside its frame, with no window ---------
  const loaded = Date.now()
  await signedInAs(LOADED, "Package engineer")
  const readyMs = Date.now() - loaded
  await page.getByTestId("persona-switcher").waitFor()
  const topBar = (await page.getByTestId("persona-switcher").innerText()).replace(/\s+/g, " ").trim()
  // A header names a persona only where it differs from the top bar's: none does now.
  const visiblePersonas = () =>
    page.locator('[data-testid^="panel-status-"]').evaluateAll((els) => Object.fromEntries(els.map((e) => [e.dataset.testid.slice(13), e.getBoundingClientRect().width > 2 && !e.dataset.quiet ? e.textContent.trim() : null])))
  const quietAtLoad = await visiblePersonas()
  const loadCodes = codeCalls.filter((c) => LOADED.includes(c.app))
  await shot("00-ready-on-load-1920.png")
  await openTray()
  const switchOn = (await page.getByTestId("quick-switch").getAttribute("aria-checked")) === "true"
  await closeTray()
  check(
    "ready-on-load",
    "on first load (Ready, the default) every panel is signed in as Package engineer with no window: each app's own frame asked its own server for a one-time code and redeemed it there; the top bar reads 'PE Package engineer, demo sign-in'; the tray's quick sign-in is on",
    popups.length === 0 &&
      LOADED.every((a) => loadCodes.some((c) => c.app === a && c.framed && c.topUrl.startsWith(SHELL))) &&
      loadCodes.every((c) => c.framed) &&
      /^PE\s+Package engineer\s+demo sign-in$/.test(topBar) &&
      switchOn,
    { readyMs, topBar, windows: popups.length, codeCalls: loadCodes.map((c) => `${c.app} framed=${c.framed}`) }
  )
  check("persona-once", "with every panel signed in as the top bar's persona, no panel header shows a persona", Object.values(quietAtLoad).every((v) => v === null), quietAtLoad)

  // ---- a panel taken out now joins later and signs itself in ----------------------------------------
  await page.getByTestId(`panel-menu-${LATE}`).click()
  await page.getByTestId(`remove-${LATE}`).click()
  await page.locator(`[data-panel="${LATE}"]`).waitFor({ state: "detached" })
  const early = LOADED.filter((a) => a !== LATE)

  // ---- the top bar's switcher signs every panel in again as another persona -----------------------------
  const switched = Date.now()
  await pick("persona-switcher", "approver")
  await signedInAs(early, "Approver")
  const switchMs = Date.now() - switched
  const topApprover = (await page.getByTestId("persona-switcher").innerText()).replace(/\s+/g, " ").trim()
  const quietApprover = await visiblePersonas()
  await shot("01-switcher-approver-1920.png")
  check(
    "switcher",
    "picking Approver in the top bar signs every panel in again as Approver with no window, each through its own server; the top bar names Approver and no header repeats it",
    popups.length === 0 && /^A\s+Approver\s+demo sign-in$/.test(topApprover) && Object.values(quietApprover).every((v) => v === null),
    { switchMs, topApprover, quietApprover }
  )

  // ---- the tray's controls stay: one click signs every panel in as the persona picked there ------------
  await openTray()
  await page.getByTestId("quick-controls").waitFor()
  // Escape in the persona list closes the list, not the tray.
  await page.getByTestId("quick-persona").click()
  await page.getByTestId("quick-persona-approver").waitFor()
  await page.waitForTimeout(300) // the list has grown in
  await shot("01b-tray-persona-list-1920.png")
  await page.keyboard.press("Escape")
  await page.getByTestId("quick-persona-approver").waitFor({ state: "hidden" })
  const escapeKeepsTray = await tray.isVisible()
  await pick("quick-persona", "package-engineer")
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
    "the tray's Sign in all as Package engineer still signs every panel in with no window: each app's own frame asks its own server for a one-time code and redeems it there; every header says Signed in as Package engineer",
    escapeKeepsTray &&
      windows === 0 &&
      early.every((a) => framedCodes.some((c) => c.app === a && c.framed && c.topUrl.startsWith(SHELL))) &&
      framedCodes.every((c) => c.framed) &&
      early.every((a) => rows[a] === "signed-in"),
    { escapeKeepsTray, windowsOpened: windows, allInMs, codeCalls: framedCodes.length, rows }
  )
  await closeTray()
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
  check("joins-signed-in", `${LATE} added to the workspace under Ready sign-in signs itself in as Package engineer through its own server, with no window`, popups.length - pagesBefore === 0 && lateCode.length >= 1 && lateCode.every((c) => c.framed), { lateCode, windows: popups.length - pagesBefore })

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
  const differs = await visiblePersonas()
  await shot("05-override-reviewer-403-1920.png")
  check(
    "persona-differs",
    "the register alone names its persona in its header (Project reviewer, the reviewer refusal); every other header, signed in as the top bar's Package engineer, shows none",
    /Project reviewer/.test(differs.register ?? "") && Object.entries(differs).filter(([a]) => a !== "register").every(([, v]) => v === null),
    differs
  )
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
  await closeTray()
  await shot("07-sign-out-all-1920.png")
  check(
    "sign-out-all",
    "Sign out all ends every panel's session through its own server: every header says Signed out, every app's server says signed out, and no session cookie is left",
    LOADED.every((a) => after[a] === "signed-out") && cookiesLeft.length === 0 && ended.length >= LOADED.length,
    { after, cookiesLeft, endedResults: ended.length }
  )

  // ---- Required: each app asks for its own sign-in in its own window again, kept in this browser ----------
  await page.getByTestId("settings-button").click()
  await page.getByTestId("signin-required").click()
  await page.keyboard.press("Escape")
  await page.reload()
  await page.locator(".split").first().waitFor()
  await signedOut(LOADED)
  await page.waitForTimeout(3000) // nothing signs itself in
  const reloaded = Object.fromEntries(await frameSessions(["register", "docs"]))
  const switcherGone = (await page.getByTestId("persona-switcher").count()) === 0
  const named = await visiblePersonas()
  const registerButton = f.register.getByRole("button", { name: "Sign in" }).and(f.register.locator(":enabled"))
  await registerButton.waitFor({ timeout: 60_000 })
  const popupOpened = page.waitForEvent("popup", { timeout: 15_000 })
  await registerButton.click()
  const signInWindow = await popupOpened
  const windowUrl = signInWindow.url()
  await signInWindow.getByRole("button", { name: "Package engineer" }).and(signInWindow.locator(":enabled")).click()
  await signedInAs(["register"], "Package engineer")
  const registerNamed = (await visiblePersonas()).register
  await shot("08-required-own-window-1920.png")
  const keptMode = await page.evaluate(() => localStorage.getItem("capitcalc.signin"))
  check(
    "required-popups",
    "Required (the ⚙ setting) is kept in the browser: after a reload no panel signs itself in, the top bar has no persona switcher, each header names its own session, and the register's Sign in opens its own sign-in window on its own origin, which signs that panel in",
    keptMode === "required" &&
      reloaded.register === "signed-out" &&
      reloaded.docs === "signed-out" &&
      switcherGone &&
      Object.values(named).every((v) => v !== null) &&
      windowUrl.startsWith(`${ORIGINS.register}/signin`) &&
      /Package engineer/.test(registerNamed ?? ""),
    { keptMode, reloaded, switcherGone, named, windowUrl, registerNamed }
  )

  // ---- back to Ready: every panel signs itself in again ---------------------------------------------------
  await openTray()
  if ((await page.getByTestId("quick-switch").getAttribute("aria-checked")) === "false") await page.getByTestId("quick-switch").click()
  await page.getByTestId("quick-controls").waitFor()
  await closeTray()
  await signedInAs(LOADED, "Package engineer")
  const readyAgain = (await page.evaluate(() => localStorage.getItem("capitcalc.signin"))) === "ready"
  check("ready-again", "turning quick sign-in on in the tray is Ready again: every panel signs itself in as the top bar's persona, and the browser keeps Ready", readyAgain, { readyAgain })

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
