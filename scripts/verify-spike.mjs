#!/usr/bin/env node
// Drives the sign-in spike in Chromium and checks the pass predicate (a) to (f).
//
//   node scripts/verify-spike.mjs           starts both dev servers, runs, stops them
//   node scripts/verify-spike.mjs --reuse   uses servers already on SHELL and REGISTER below
//
// Writes screenshots and result.json to docs/evidence/spike/. Exits 1 if any check fails.

import { spawn } from "node:child_process"
import { randomBytes } from "node:crypto"
import { mkdirSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { chromium } from "playwright"

const SHELL = "http://localhost:3000"
const REGISTER = "http://127.0.0.1:3101"
const root = join(dirname(fileURLToPath(import.meta.url)), "..")
const evidence = join(root, "docs/evidence/spike")
mkdirSync(evidence, { recursive: true })

const checks = []
function check(id, name, pass, detail) {
  checks.push({ id, name, pass: Boolean(pass), detail })
  console.log(`${pass ? "PASS" : "FAIL"} (${id}) ${name}: ${JSON.stringify(detail)}`)
}

// ---- servers ---------------------------------------------------------------
const servers = []
const serverLog = []
function start(app, env) {
  const child = spawn("pnpm", ["dev"], {
    cwd: join(root, "apps", app),
    env: { ...process.env, ...env },
    detached: true,
    stdio: ["ignore", "pipe", "pipe"],
  })
  child.stdout.on("data", (d) => serverLog.push(String(d)))
  child.stderr.on("data", (d) => serverLog.push(String(d)))
  servers.push(child)
}
function stopServers() {
  for (const child of servers) {
    try {
      process.kill(-child.pid, "SIGTERM") // the process group this script spawned, nothing else
    } catch {}
  }
}
async function waitUp(url) {
  for (let i = 0; i < 120; i++) {
    try {
      if ((await fetch(url)).ok) return
    } catch {}
    await new Promise((r) => setTimeout(r, 500))
  }
  throw new Error(`${url} did not come up`)
}

const reuse = process.argv.includes("--reuse")
if (!reuse) {
  for (const url of [SHELL, REGISTER]) {
    const busy = await fetch(url).then(() => true, () => false)
    if (busy) throw new Error(`${url} is already serving; stop it or pass --reuse`)
  }
  start("shell", { REGISTER_ORIGIN: REGISTER })
  start("register", { SHELL_ORIGIN: SHELL, REGISTER_SESSION_SECRET: randomBytes(48).toString("base64") })
}
process.on("exit", stopServers)

// ---- browser ---------------------------------------------------------------
let browser
try {
  await Promise.all([waitUp(SHELL), waitUp(REGISTER)])
  browser = await chromium.launch()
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
  async function update(value) {
    const frameInput = frame.locator("#remarks")
    await frameInput.fill(value)
    const responsePromise = page.waitForResponse((r) => r.url() === `${REGISTER}/api/remarks` && r.request().method() === "POST")
    await frame.getByRole("button", { name: "Update" }).click()
    const response = await responsePromise
    await frame.getByTestId("update-result").waitFor()
    return { status: response.status(), shown: await frame.getByTestId("update-result").textContent() }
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

  // (b) package engineer signs in through the popup and the update returns 200
  await signIn("Package engineer")
  const engineer = await update("Checked by package engineer")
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
  check("e", "reload keeps the framed session (partitioned cookie persists)", session?.partitionKey === "http://localhost" && topLevelAuth === "Signed out" && ["samesite=none", "secure", "partitioned", "httponly"].every((a) => attrs.includes(a)), {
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
  const reviewer = await update("Reviewer tries to edit")
  const direct = await registerFrame().evaluate(async () => {
    const r = await fetch("/api/remarks", { method: "POST", credentials: "include", headers: { "content-type": "application/json" }, body: JSON.stringify({ remarks: "bypass the UI" }) })
    return { status: r.status, body: await r.json() }
  })
  check("c", "project reviewer update returns 403 from the server", reviewer.status === 403 && direct.status === 403, { viaUi: reviewer, directFetch: direct })
  await shot("05-reviewer-update-403.png")
  const reviewerSession = (await context.cookies(REGISTER)).find((c) => c.name === "register_session")
  if (reviewerSession) secrets.cookies.push(reviewerSession.value)

  // (d) the log shows the status change and nothing carries a code or a session value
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
  await page.getByTestId("message-log").scrollIntoViewIfNeeded()
  await shot("06-message-log.png")

  writeFileSync(join(evidence, "message-log.json"), JSON.stringify({ messageLog: logEntries, shellReceived: received.map((r) => JSON.parse(r)) }, null, 2) + "\n")
} catch (error) {
  check("run", "script completed", false, String(error?.stack ?? error))
} finally {
  await browser?.close()
  stopServers()
}

const chromeVersion = browser?.version()
writeFileSync(join(evidence, "result.json"), JSON.stringify({ ranAt: new Date().toISOString(), chromium: chromeVersion, shell: SHELL, register: REGISTER, checks }, null, 2) + "\n")
const failed = checks.filter((c) => !c.pass)
console.log(failed.length ? `\n${failed.length} check(s) failed` : `\nall ${checks.length} checks passed`)
process.exit(failed.length ? 1 : 0)
