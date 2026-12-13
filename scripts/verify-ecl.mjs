#!/usr/bin/env node
// Drives the ECL (apps/ecl) framed cross-site beside the register, the DMS and the P&ID, in
// Chromium. RFP 3.4 UC3 step 2: SCS-P-2101B's discharge pressure is blank in the register, 125
// on the datasheet, 110 in the P&ID, and the class library marks it required.
//
//   node scripts/verify-ecl.mjs           starts shell, register, docs, pid and ecl, runs, stops them
//   node scripts/verify-ecl.mjs --reuse   uses servers already running on the origins below, starts the rest
//
// The frames run in the real shell when it frames the ECL. Until the shell lists it, a shell
// double stands in at the shell's own origin: the same registry entries, the real broker from
// packages/contract, and the shell's test ids, so the panels see exactly what the shell sends.
// Writes screenshots and result.json to docs/evidence/ecl/. Exits 1 if any check fails.
import { mkdirSync, writeFileSync } from "node:fs"
import { createServer } from "node:http"
import { createRequire } from "node:module"
import { join } from "node:path"
import { chromium } from "playwright"

import { assertFree, devServers, ORIGINS, root, waitUp } from "./lib/dev-servers.mjs"

const { shell: SHELL, register: REGISTER, docs: DOCS, pid: PID, ecl: ECL } = ORIGINS
const PUMP_A = "SCS-P-2101A"
const PUMP_B = "SCS-P-2101B"
const ATTR = "discharge_pressure_barg"
const UNKNOWN = "XX-9999"
const STRANGER = "http://127.0.0.9:3999" // an origin that is not the shell
const evidence = join(root, "docs/evidence/ecl")
mkdirSync(evidence, { recursive: true })

const checks = []
function check(id, name, pass, detail) {
  checks.push({ id, name, pass: Boolean(pass), detail })
  console.log(`${pass ? "PASS" : "FAIL"} (${id}) ${name}: ${JSON.stringify(detail).slice(0, 500)}`)
}

const APPS = ["shell", "register", "docs", "pid", "ecl"]
const PANELS = [
  { id: "register", title: "Asset Register", origin: REGISTER },
  { id: "docs", title: "Document Register", origin: DOCS },
  { id: "pid", title: "SmartPlant P&ID", origin: PID },
  { id: "ecl", title: "ECL", origin: ECL },
]
// --reuse keeps the servers already up and starts only the missing ones.
const serving = (app) => fetch(ORIGINS[app]).then(() => true, () => false)
const reused = process.argv.includes("--reuse") ? (await Promise.all(APPS.map(async (a) => ((await serving(a)) ? a : null)))).filter(Boolean) : []
const servers = devServers(APPS.filter((a) => !reused.includes(a)))
await assertFree(APPS.filter((a) => !reused.includes(a)).map((a) => ORIGINS[a]))
servers.start()
process.on("exit", servers.stop)

/** The contract package bundled for the browser, through the esbuild its test runner already installs. */
async function contractBundle() {
  const from = (req, pkg) => createRequire(req.resolve(`${pkg}/package.json`))
  const contract = createRequire(join(root, "packages/contract/package.json"))
  const esbuild = from(from(contract, "vitest"), "vite")("esbuild")
  const out = await esbuild.build({ entryPoints: [join(root, "packages/contract/src/index.ts")], bundle: true, format: "esm", platform: "browser", write: false })
  return out.outputFiles[0].text
}

/** The shell double: one frame per registry entry, the real broker, the shell's test ids. */
const doublePage = `<!doctype html><html><head><meta charset="utf-8"><title>shell double</title><style>
body{margin:0;font:12px system-ui;background:#f7f7f8}main{display:grid;grid-template-columns:1fr 1fr;gap:1px;background:#e4e4e8}
section{background:#fff;display:flex;flex-direction:column}header{display:flex;justify-content:space-between;padding:6px 10px;border-bottom:1px solid #e4e4e8}
iframe{border:0;width:100%;height:760px}ol{margin:0;padding:0;list-style:none;font:11px ui-monospace,monospace;max-height:220px;overflow:auto}li{padding:3px 10px;border-top:1px solid #eee}
</style></head><body><main id="panels"></main><ol data-testid="message-log"></ol><script type="module">
import { createBroker, PanelId } from "/__verify/contract.js"
const panels = ${JSON.stringify(PANELS)}
const frames = new Map()
const broker = createBroker(panels.map((p) => ({ id: PanelId.parse(p.id), origin: p.origin, frame: () => frames.get(p.id)?.contentWindow ?? null })))
broker.listen(window)
for (const p of panels) {
  const section = document.createElement("section")
  section.innerHTML = '<header><b></b><span data-testid="panel-status-' + p.id + '">Connecting</span></header>'
  section.querySelector("b").textContent = p.title
  const frame = document.createElement("iframe")
  frame.title = p.title
  frames.set(p.id, frame)
  section.append(frame)
  document.getElementById("panels").append(section)
  frame.src = p.origin + "/"
}
const time = (at) => new Date(at).toISOString().slice(11, 23)
broker.subscribe(() => {
  const snap = broker.getSnapshot()
  for (const p of snap.panels) {
    const s = p.state
    const auth = s.phase === "connected" && s.status ? (s.status.auth.state === "signed-in" ? "Signed in as " + s.status.auth.persona.displayName : "Signed out") + " · " + s.status.health : s.phase === "refused" ? "Refused: " + s.reason : s.phase === "connected" ? "Connected" : "Connecting"
    document.querySelector('[data-testid="panel-status-' + p.id + '"]').textContent = auth
  }
  // Append only, like the shell's list, so a row keeps what the verifier marked on it.
  const ol = document.querySelector('[data-testid="message-log"]')
  for (const e of snap.log.slice(ol.children.length)) {
    const li = document.createElement("li")
    li.textContent = e.kind === "relayed" ? time(e.at) + " " + e.envelope.topic + " from " + e.envelope.from + (e.to.length ? " to " + e.to.join(", ") : "") + " " + JSON.stringify(e.envelope.payload) : time(e.at) + " refused from " + e.origin + ": " + e.reason
    ol.append(li)
  }
})
</script></body></html>`

let browser
let page
let shellKind = "real"
const secrets = { codes: [], cookies: [] }
const urls = []
const consoleLines = []
let messageLog = []
try {
  await Promise.all(APPS.map((a) => waitUp(ORIGINS[a])))
  browser = await chromium.launch()
  const context = await browser.newContext({ viewport: { width: 2200, height: 1820 } })
  context.on("request", (r) => {
    urls.push(r.url())
    if (r.url().endsWith("/api/auth/exchange")) secrets.codes.push(JSON.parse(r.postData() ?? "{}").code)
  })
  page = await context.newPage()
  page.on("console", (m) => consoleLines.push(m.text()))

  // ---- the real shell if it frames the ECL, else the double at the shell's origin ----------
  await page.goto(SHELL)
  const shellFramesEcl = await page.locator(`iframe[src^="${ECL}"]`).first().waitFor({ timeout: 20_000 }).then(() => true, () => false)
  if (!shellFramesEcl) {
    shellKind = "double"
    // A routed response has no address, so Chrome counts the double as a public site framing
    // loopback apps; the real shell is served from loopback and needs no grant.
    await context.grantPermissions(["local-network-access"], { origin: SHELL })
    const bundle = await contractBundle()
    await context.route(`${SHELL}/**`, (route) => {
      const path = new URL(route.request().url()).pathname
      if (path === "/") return route.fulfill({ contentType: "text/html", body: doublePage })
      if (path === "/__verify/contract.js") return route.fulfill({ contentType: "text/javascript", body: bundle })
      return route.fulfill({ status: 404, body: "" })
    })
    await page.goto(SHELL)
  }
  const f = Object.fromEntries(PANELS.map((p) => [p.id, page.frameLocator(`iframe[src^="${p.origin}"]`)]))
  const frameOf = (origin) => page.frames().find((fr) => fr.url().startsWith(origin))
  const eclShot = (file) => page.locator(`iframe[src^="${ECL}"]`).screenshot({ path: join(evidence, file) })
  const log = () => page.getByTestId("message-log").locator("li").allTextContents()
  const markLog = () => page.evaluate(() => document.querySelectorAll('[data-testid="message-log"] li').forEach((li) => (li.dataset.old = "1")))
  const newLines = () => page.evaluate(() => [...document.querySelectorAll('[data-testid="message-log"] li')].filter((li) => !li.dataset.old).map((li) => li.textContent))
  const waitNew = (needle) =>
    page.waitForFunction((needle) => [...document.querySelectorAll('[data-testid="message-log"] li')].some((li) => !li.dataset.old && li.textContent.includes(needle)), needle, { timeout: 30_000 })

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
  async function openInRegister(tag) {
    await f.register.getByTestId("filter-tag").fill(tag)
    await f.register.locator("[data-row-key]").filter({ hasText: tag }).first().click()
    await f.register.getByTestId("detail-tag").filter({ hasText: tag }).waitFor()
  }

  // ---- cross-site sign-in: the popup's code becomes a partitioned session of the ECL's own ----
  await signIn("register", "Package engineer")
  await signIn("docs", "Package engineer")
  await signIn("pid", "Package engineer")
  await signIn("ecl", "Project reviewer")
  await f.ecl.getByTestId("overview").waitFor()
  const cookie = (await context.cookies(ECL)).find((c) => c.name === "ecl_session")
  const topLevel = await context.newPage()
  await topLevel.goto(ECL)
  const topLevelAuth = await topLevel.getByTestId("auth-state").textContent()
  await topLevel.close()
  await eclShot("01-signed-in.png")
  check(
    "sign-in",
    "the ECL signs in through its own popup inside the cross-site frame; its session cookie is HttpOnly, Secure, SameSite=None and partitioned under the shell, so the ECL opened top-level is signed out",
    cookie && cookie.httpOnly && cookie.secure && cookie.sameSite === "None" && cookie.partitionKey === `${new URL(SHELL).protocol}//${new URL(SHELL).hostname}` && topLevelAuth === "Signed out",
    { shell: shellKind, cookie: cookie && { name: cookie.name, httpOnly: cookie.httpOnly, secure: cookie.secure, sameSite: cookie.sameSite, partitionKey: cookie.partitionKey }, topLevelAuth, panelStatus: await page.getByTestId("panel-status-ecl").textContent() }
  )

  // ---- UC3 step 2: the register selects SCS-P-2101B, the ECL opens Pump with the attribute required ----
  await markLog()
  await openInRegister(PUMP_B)
  await f.ecl.getByTestId("context-tag").filter({ hasText: PUMP_B }).waitFor({ timeout: 20_000 })
  await f.pid.getByTestId("props-title").filter({ hasText: "P-2101B" }).waitFor({ timeout: 20_000 })
  await f.pid.locator('svg[data-loaded="true"]').waitFor()
  await waitNew("context.ack from ecl")
  const ack = (await newLines()).find((l) => l.includes("context.ack from ecl")) ?? ""
  const otherAcks = (await newLines()).filter((l) => l.includes("context.ack from") && !l.includes("from ecl"))
  const row = f.ecl.getByTestId(`attr-${ATTR}`)
  const eclRow = { text: (await row.innerText()).replace(/\s+/g, " "), required: await row.getAttribute("data-required"), critical: await row.getAttribute("data-critical") }
  const datasheet = await frameOf(DOCS).evaluate(async ([tag, key]) => {
    const number = `JIC-SCS-ME-DS-${tag.split("-").slice(1).join("")}`
    const detail = await (await fetch(`/api/documents/${number}`, { credentials: "include" })).json()
    return { number, revision: detail.preview?.revision ?? null, value: detail.preview?.fields.find((x) => x.key === key || x.key === `${tag}:${key}`)?.text ?? null }
  }, [PUMP_B, ATTR])
  const story = {
    register: (await f.register.getByTestId(`value-${ATTR}`).textContent())?.trim() || "(blank)",
    datasheet,
    pid: (await f.pid.getByTestId(`prop-${ATTR}`).textContent())?.trim(),
    ecl: { class: await f.ecl.getByTestId("class-title").getAttribute("data-class"), ...eclRow },
  }
  await page.waitForTimeout(400)
  await page.screenshot({ path: join(evidence, "02-uc3-side-by-side.png") })
  await eclShot("03-ecl-pump-b.png")
  check(
    "uc3-required",
    `selecting ${PUMP_B} in the register opens class Pump in the ECL with ${PUMP_B} as context; Discharge pressure (DischargePressure_barg, barg) is required and critical; the ECL acks handled true; the register is blank, the datasheet 125, the P&ID 110`,
    ack.includes('"handled":true') &&
      story.ecl.class === "pump" &&
      story.ecl.required === "true" &&
      story.ecl.critical === "true" &&
      ["Discharge pressure", "DischargePressure_barg", "barg", "Required", "Critical", "Equipment datasheet"].every((s) => story.ecl.text.toLowerCase().includes(s.toLowerCase())) &&
      story.register === "(blank)" &&
      story.datasheet.value === "125" &&
      story.pid === "110 barg",
    { ack, otherAcks, story }
  )

  // ---- the attribute in full: basis and the other classes that require it -------------------
  await row.click()
  const detail = (await f.ecl.getByTestId("attribute-detail").innerText()).replace(/\s+/g, " ")
  await eclShot("04-attribute-detail.png")
  check("attribute-detail", "selecting the attribute shows its key, requirement, the datasheet as value of record with its basis, and the other classes that require it", ["discharge_pressure_barg", "Required, critical, for every pump tag", "Equipment datasheet", "approved datasheet revision", "Also required by"].every((s) => detail.includes(s)), { detail: detail.slice(0, 400) })

  // ---- a tag no class applies to: a quiet notice and an ack with the reason -------------------
  await markLog()
  await frameOf(REGISTER).evaluate(
    ([shell, tag]) =>
      window.parent.postMessage({ protocol: "capitcalc.context", v: 1, id: crypto.randomUUID(), ts: Date.now(), from: "register", topic: "context.select", payload: { target: { kind: "tag", id: tag }, origin: "register" } }, shell),
    [SHELL, UNKNOWN]
  )
  await waitNew("context.ack from ecl")
  const unknownAck = (await newLines()).find((l) => l.includes("context.ack from ecl")) ?? ""
  const notice = await f.ecl.getByTestId("notice").innerText()
  await eclShot("05-unknown-tag.png")
  check("unknown-tag", `a context.select for ${UNKNOWN}, a tag no app knows, makes the ECL ack handled false with a reason and say so in the panel`, unknownAck.includes('"handled":false') && unknownAck.includes(`"reason":"no class applies to ${UNKNOWN}`) && notice.includes(UNKNOWN), { ack: unknownAck, notice })

  // ---- a tag chosen in the ECL becomes the shared context --------------------------------------
  await f.ecl.getByTestId("notice").getByRole("button", { name: "Dismiss" }).click()
  await f.ecl.getByTestId("tab-tags").click()
  await markLog()
  await f.ecl.getByTestId(`tag-${PUMP_A}`).click()
  await f.register.getByTestId("detail-tag").filter({ hasText: PUMP_A }).waitFor({ timeout: 20_000 })
  await waitNew("context.ack from register")
  const fromEcl = await newLines()
  const sent = fromEcl.find((l) => l.includes("context.select from ecl")) ?? ""
  await page.waitForTimeout(300)
  await eclShot("06-tags-of-class.png")
  check("broadcast", `choosing ${PUMP_A} among the Pump class's tags sends context.select; the register opens it and acks handled true`, sent.includes(`"id":"${PUMP_A}"`) && fromEcl.some((l) => l.includes("context.ack from register") && l.includes('"handled":true')), { sent, acks: fromEcl.filter((l) => l.includes("context.ack")) })

  // ---- frame-ancestors: only the shell may frame the ECL; data only for a signed-in caller ------
  const csp = {}
  for (const path of ["/", "/signin", "/class/pump", `/tag/${PUMP_B}`, "/api/library"]) csp[path] = (await fetch(`${ECL}${path}`)).headers.get("content-security-policy")
  const anonymous = {}
  for (const path of ["/api/library", `/api/tags/${PUMP_B}`, "/api/classes/pump/tags"]) anonymous[path] = (await fetch(`${ECL}${path}`)).status
  const stranger = await context.newPage()
  const refusals = []
  stranger.on("console", (m) => refusals.push(m.text()))
  // A real loopback server, so the browser judges the frame by its CSP alone.
  const strangerServer = createServer((_req, res) => res.writeHead(200, { "content-type": "text/html" }).end(`<iframe title="ECL" src="${ECL}/" width="900" height="400"></iframe>`))
  await new Promise((resolve) => strangerServer.listen(Number(new URL(STRANGER).port), new URL(STRANGER).hostname, resolve))
  await stranger.goto(`${STRANGER}/`)
  await stranger.waitForTimeout(3000)
  const strangerFramed = await stranger.frames().find((fr) => fr.url().startsWith(ECL))?.locator('[data-testid="ecl"]').count().catch(() => 0) ?? 0
  const refused = refusals.find((l) => l.includes("frame-ancestors")) ?? null
  await stranger.close()
  strangerServer.close()
  check("csp", "every ECL route sends frame-ancestors with the shell origin only; a page on another origin cannot frame it; the data routes refuse an anonymous caller", Object.values(csp).every((v) => v === `frame-ancestors ${SHELL}`) && strangerFramed === 0 && refused !== null && Object.values(anonymous).every((s) => s === 401), { csp, stranger: { origin: STRANGER, rendered: strangerFramed, console: refused }, anonymous })

  // ---- nothing secret in messages, URLs, console or server logs ---------------------------------
  messageLog = await log()
  const needles = [...secrets.codes, ...secrets.cookies].filter(Boolean)
  const leaks = []
  for (const [where, items] of Object.entries({ messageLog, urls, console: consoleLines, serverLog: servers.log })) {
    for (const item of items) for (const needle of needles) if (item.includes(needle)) leaks.push({ where, item: item.slice(0, 120) })
  }
  check("no-leak", "no message, URL, console line or server log line carries a sign-in code or a session value", needles.length >= 8 && leaks.length === 0, {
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
writeFileSync(join(evidence, "result.json"), JSON.stringify({ ranAt: new Date().toISOString(), shell: shellKind, reused, origins: ORIGINS, checks }, null, 2) + "\n")
const failed = checks.filter((c) => !c.pass)
console.log(failed.length ? `\n${failed.length} check(s) failed` : `\nall ${checks.length} checks passed`)
process.exit(failed.length ? 1 : 0)
