#!/usr/bin/env node
// Drives the sign-in spike in Chromium and checks the pass predicate (a) to (f).
//
//   node scripts/verify-spike.mjs           resets the register to its seed, starts both dev servers, runs, stops them
//   node scripts/verify-spike.mjs --reuse   uses servers already on SHELL and REGISTER below
//   VERIFY_SHELL_ORIGIN=... VERIFY_REGISTER_ORIGIN=... node scripts/verify-spike.mjs
//                                           drives deployed apps (see scripts/lib/dev-servers.mjs)
//
// Writes screenshots and result.json to docs/evidence/spike/. Exits 1 if any check fails.

import { mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"

import {
  assertFree,
  browserName,
  deployed,
  deployedServerLog,
  devServers,
  evidenceDir,
  launchBrowser,
  ORIGINS,
  seed,
  shellSite,
  thirdPartyCookiesBlocked,
  waitUp,
} from "./lib/dev-servers.mjs"

const SHELL = ORIGINS.shell
const REGISTER = ORIGINS.register
const evidence = evidenceDir("spike")
mkdirSync(evidence, { recursive: true })

const checks = []
function check(id, name, pass, detail) {
  checks.push({ id, name, pass: Boolean(pass), detail })
  console.log(`${pass ? "PASS" : "FAIL"} (${id}) ${name}: ${JSON.stringify(detail)}`)
}

// ---- servers ---------------------------------------------------------------
// The spike frames the register alone: the shell gets no docs origin.
const servers = devServers(["shell", "register"], { DOCS_ORIGIN: "" })
let serverLog = servers.log
const stopServers = servers.stop
const reuse = process.argv.includes("--reuse") || deployed
if (!reuse) {
  await assertFree([SHELL, REGISTER])
  servers.start()
}
process.on("exit", stopServers)
// Start from the seed: no pending change left by an earlier run.
seed("register")
const startedAt = new Date().toISOString()

// ---- browser ---------------------------------------------------------------
let browser
try {
  await Promise.all([waitUp(SHELL), waitUp(REGISTER)])
  browser = await launchBrowser()
  const context = await browser.newContext({ viewport: { width: 1100, height: 900 } })

  // Everything the shell window ever receives over postMessage.
  await context.addInitScript((shell) => {
    if (location.origin !== shell) return
    window.__shellReceived = []
    window.addEventListener("message", (e) => window.__shellReceived.push(JSON.stringify(e.data)), true)
  }, SHELL)

  const urls = []
  const secrets = { codes: [], cookies: [] }
  let setCookie = null
  let frameRequestHeaders = null
  context.on("request", (request) => {
    urls.push(request.url())
    if (request.url() === `${REGISTER}/api/auth/exchange`) secrets.codes.push(JSON.parse(request.postData() ?? "{}").code)
    if (request.url() === `${REGISTER}/` && request.resourceType() === "document" && request.frame().parentFrame()) {
      request.allHeaders().then((h) => (frameRequestHeaders ??= h))
    }
  })
  context.on("response", async (response) => {
    const url = response.url()
    if (url === `${REGISTER}/api/auth/exchange` && response.ok()) setCookie = await response.headerValue("set-cookie")
  })

  const page = await context.newPage()
  const shot = (name) => page.screenshot({ path: join(evidence, name), fullPage: true })
  const frame = page.frameLocator('iframe[title="Asset Register"]')
  const shellStatus = page.getByTestId("panel-status-register")
  const waitFor = (locator, text) => locator.filter({ hasText: text }).first().waitFor({ timeout: 30_000 })

  async function signIn(persona) {
    const popupPromise = page.waitForEvent("popup")
    await frame.getByRole("button", { name: "Sign in" }).click()
    const popup = await popupPromise
    await popup.getByRole("button", { name: persona }).waitFor()
    await popup.screenshot({ path: join(evidence, `popup-${persona.replaceAll(" ", "-").toLowerCase()}.png`) })
    const closed = popup.waitForEvent("close")
    await popup.getByRole("button", { name: persona }).click()
    await closed
    await waitFor(frame.getByTestId("auth-state"), `Signed in as ${persona}`)
    await waitFor(shellStatus, `Signed in as ${persona}`)
  }
  // An attribute change submitted for approval through the register's own UI.
  async function update(attribute, value) {
    await frame.getByTestId("filter-tag").fill("SCS-P-2101B")
    await frame.locator("[data-row-key]").filter({ hasText: "SCS-P-2101B" }).first().click()
    await frame.getByTestId(`edit-button-${attribute}`).click()
    await frame.getByTestId(`edit-${attribute}`).fill(value)
    const responsePromise = page.waitForResponse((r) => r.url() === `${REGISTER}/api/changes` && r.request().method() === "POST")
    await frame.getByTestId(`submit-${attribute}`).click()
    const response = await responsePromise
    await frame.getByTestId("submit-result").waitFor()
    return { status: response.status(), shown: await frame.getByTestId("submit-result").textContent() }
  }
  const registerFrame = () => page.frames().find((f) => f.url().startsWith(REGISTER))

  // (a) the framed request is cross-site
  await page.goto(SHELL)
  await waitFor(frame.getByTestId("auth-state"), "Signed out")
  await waitFor(shellStatus, "Signed out")
  const serverSaw = await frame.locator("main").getAttribute("data-sec-fetch-site")
  check("a", "framed register request is cross-site", frameRequestHeaders?.["sec-fetch-site"] === "cross-site" && serverSaw === "cross-site", {
    browserSent: frameRequestHeaders?.["sec-fetch-site"],
    secFetchDest: frameRequestHeaders?.["sec-fetch-dest"],
    registerServerSaw: serverSaw,
    shell: SHELL,
    register: REGISTER,
  })
  await shot("01-shell-signed-out.png")

  // (f) the shell cannot read the register frame's document
  const access = await page.evaluate(() => {
    const iframe = document.querySelector('iframe[title="Asset Register"]')
    let documentAccess
    try {
      documentAccess = `readable: ${iframe.contentWindow.document.title}`
    } catch (e) {
      documentAccess = `${e.name}: ${e.message}`
    }
    return { contentDocument: iframe.contentDocument === null ? "null" : "readable", documentAccess }
  })
  check("f", "shell JS cannot read the register frame's document", access.contentDocument === "null" && access.documentAccess.startsWith("SecurityError"), access)

  // Third-party cookies are blocked: a cookie the register sets as a top-level site is
  // invisible to the register framed under the shell.
  if (thirdPartyCookiesBlocked) {
    const first = await context.newPage()
    await first.goto(`${REGISTER}/`)
    await first.evaluate(() => (document.cookie = "probe_first_party=1; SameSite=None; Secure; Path=/"))
    const topLevelSees = await first.evaluate(() => document.cookie.includes("probe_first_party=1"))
    await first.close()
    const framed = await registerFrame().evaluate(async () => ({
      seesFirstPartyCookie: document.cookie.includes("probe_first_party=1"),
      hasStorageAccess: await document.hasStorageAccess?.(),
    }))
    check("3pc", "third-party cookies are blocked: the framed register cannot see its own first-party cookie", topLevelSees && !framed.seesFirstPartyCookie, {
      browser: browserName,
      topLevelSees,
      ...framed,
    })
  }

  // (b) package engineer signs in through the popup and the update returns 200
  await signIn("Package engineer")
  const engineer = await update("suction_pressure_barg", "61")
  check("b", "package engineer signed in, update returns 200", engineer.status === 200, engineer)
  await shot("02-engineer-signed-in-update-200.png")

  const cookies = await context.cookies(REGISTER)
  const session = cookies.find((c) => c.name === "register_session")
  if (session) secrets.cookies.push(session.value)
  const attrs = (setCookie ?? "").split(";").map((s) => s.trim().toLowerCase())

  // The shell's log and inbox reset on reload, so keep what they held before it.
  const logBeforeReload = await page.getByTestId("message-log").locator("li").allTextContents()
  const receivedBeforeReload = await page.evaluate(() => window.__shellReceived)

  // (e) reload keeps the framed session; the cookie is partitioned under the shell's site
  await page.reload()
  await waitFor(frame.getByTestId("auth-state"), "Signed in as Package engineer")
  await waitFor(shellStatus, "Signed in as Package engineer")
  await shot("03-after-reload-still-signed-in.png")
  const topLevel = await context.newPage()
  await topLevel.goto(`${REGISTER}/`)
  const topLevelAuth = await topLevel.getByTestId("auth-state").textContent()
  await topLevel.screenshot({ path: join(evidence, "04-register-top-level-no-session.png") })
  await topLevel.close()
  // Playwright reports a cookie's partition in Chromium only; elsewhere the behaviour proves it.
  const partitioned = browserName === "chromium" ? session?.partitionKey === shellSite : session?.partitionKey === undefined
  check("e", "reload keeps the framed session (partitioned cookie persists)", partitioned && topLevelAuth === "Signed out" && ["samesite=none", "secure", "partitioned", "httponly"].every((a) => attrs.includes(a)), {
    survivedReload: true,
    partitionKey: session?.partitionKey,
    sameSite: session?.sameSite,
    secure: session?.secure,
    httpOnly: session?.httpOnly,
    setCookieAttributes: attrs.filter((a) => !a.startsWith("register_session=")),
    registerOpenedTopLevel: topLevelAuth,
  })

  // One-time code: replaying a spent code is refused by the server.
  const replay = await registerFrame().evaluate(async (code) => {
    const r = await fetch("/api/auth/exchange", { method: "POST", credentials: "include", headers: { "content-type": "application/json" }, body: JSON.stringify({ code }) })
    return r.status
  }, secrets.codes[0])
  check("extra", "a spent sign-in code is refused on replay", replay === 401, { replayStatus: replay })

  // (c) project reviewer gets 403 from the server, through the UI and through a direct call
  await frame.getByRole("button", { name: "Sign out" }).click()
  await waitFor(frame.getByTestId("auth-state"), "Signed out")
  await signIn("Project reviewer")
  const reviewer = await update("rated_power_kw", "1650")
  const direct = await registerFrame().evaluate(async () => {
    const objects = await (await fetch("/api/objects", { credentials: "include" })).json()
    const objectId = objects.find((o) => o.tag === "SCS-P-2101B").objectId
    const r = await fetch("/api/changes", { method: "POST", credentials: "include", headers: { "content-type": "application/json" }, body: JSON.stringify({ objectId, attribute: "design_pressure_barg", value: "230" }) })
    return { status: r.status, body: await r.json() }
  })
  check("c", "project reviewer update returns 403 from the server", reviewer.status === 403 && direct.status === 403, { viaUi: reviewer, directFetch: direct })
  await shot("05-reviewer-update-403.png")
  const reviewerSession = (await context.cookies(REGISTER)).find((c) => c.name === "register_session")
  if (reviewerSession) secrets.cookies.push(reviewerSession.value)

  // (d) the log shows the status change and nothing carries a code or a session value
  if (deployed) {
    await new Promise((r) => setTimeout(r, 15_000)) // let Vercel ingest the run's log lines
    serverLog = deployedServerLog(startedAt)
  }
  const logEntries = [...logBeforeReload, ...(await page.getByTestId("message-log").locator("li").allTextContents())]
  const received = [...receivedBeforeReload, ...(await page.evaluate(() => window.__shellReceived))]
  const statusChanges = logEntries.filter((t) => t.includes("panel.status"))
  const needles = [...secrets.codes, ...secrets.cookies].filter(Boolean)
  const haystacks = { messageLog: logEntries, shellReceived: received, urls, serverLog }
  const leaks = []
  for (const [where, items] of Object.entries(haystacks)) {
    for (const item of items) for (const needle of needles) if (item.includes(needle)) leaks.push({ where, item: item.slice(0, 120) })
  }
  check("d", "log shows the status change; no envelope, URL or server log line carries the code or session", needles.length >= 3 && leaks.length === 0 && statusChanges.some((t) => t.includes("Package engineer")) && statusChanges.some((t) => t.includes("Project reviewer")), {
    secretsSearchedFor: needles.length,
    searched: Object.fromEntries(Object.entries(haystacks).map(([k, v]) => [k, v.length])),
    statusEntries: statusChanges,
    leaks,
  })
  await page.getByTestId("drawer-log").click()
  await page.getByTestId("message-log").waitFor()
  await page.waitForTimeout(400)
  await shot("06-message-log.png")

  writeFileSync(join(evidence, "message-log.json"), JSON.stringify({ messageLog: logEntries, shellReceived: received.map((r) => JSON.parse(r)) }, null, 2) + "\n")
} catch (error) {
  check("run", "script completed", false, String(error?.stack ?? error))
} finally {
  await browser?.close()
  stopServers()
}

writeFileSync(join(evidence, "result.json"), JSON.stringify({ ranAt: new Date().toISOString(), browser: `${browserName} ${browser?.version()}`, thirdPartyCookiesBlocked, shell: SHELL, register: REGISTER, checks }, null, 2) + "\n")
const failed = checks.filter((c) => !c.pass)
console.log(failed.length ? `\n${failed.length} check(s) failed` : `\nall ${checks.length} checks passed`)
process.exit(failed.length ? 1 : 0)
