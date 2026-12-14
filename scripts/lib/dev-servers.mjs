// Starts the apps' dev servers for a verifier and stops exactly the process groups it
// started. Never touches a server it did not spawn.
//
// A verifier drives deployed apps instead when VERIFY_SHELL_ORIGIN and one VERIFY_<APP>_ORIGIN
// per framed app are set: it starts no server, seeds the Convex production deployment, reads
// app env from VERIFY_ENV_FILE and the server log from Vercel. VERIFY_BROWSER picks chromium
// (default), firefox or webkit; VERIFY_BLOCK_3PC=1 blocks Chromium's third-party cookies.
// VERIFY_PORT_OFFSET shifts every local port (shell 3000 + offset, register 3101 + offset, ...) so
// verifiers in two worktrees run at once; the loopback hosts stay, so each app keeps its own cookies.
import { execFileSync, spawn } from "node:child_process"
import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import * as playwright from "playwright"

export const root = join(dirname(fileURLToPath(import.meta.url)), "../..")

const LOCAL = {
  shell: "http://localhost:3000",
  register: "http://127.0.0.1:3101",
  docs: "http://127.0.0.2:3102",
  pid: "http://127.0.0.3:3103",
  twin: "http://127.0.0.4:3104",
  falkor: "http://127.0.0.5:3105",
  ecl: "http://127.0.0.6:3106",
  findings: "http://127.0.0.7:3107",
  cms: "http://127.0.0.8:3108",
  tracking: "http://127.0.0.9:3109",
  schedule: "http://127.0.0.10:3110",
}
const PORT_OFFSET = Number(process.env.VERIFY_PORT_OFFSET ?? 0)
/** A local origin with the run's port offset applied, for any server a verifier starts. */
export function localOrigin(origin) {
  const url = new URL(origin)
  url.port = String(Number(url.port) + PORT_OFFSET)
  return url.origin
}
export const deployed = Boolean(process.env.VERIFY_SHELL_ORIGIN)
export const ORIGINS = Object.fromEntries(
  Object.entries(LOCAL).map(([app, origin]) => [app, process.env[`VERIFY_${app.toUpperCase()}_ORIGIN`] ?? localOrigin(origin)])
)

export const browserName = process.env.VERIFY_BROWSER ?? "chromium"
const block3pc = browserName === "chromium" && process.env.VERIFY_BLOCK_3PC === "1"
/** Firefox (Total Cookie Protection) and WebKit keep third-party cookies out of a cross-site frame. */
export const thirdPartyCookiesBlocked = browserName !== "chromium" || block3pc
const label = block3pc ? "chromium-3pc-blocked" : browserName

/**
 * The shell's sign-in mode for a browser context: "ready" (the shell's default, every panel
 * signed in on load) or "required" (each app's own sign-in window). Set before the shell loads,
 * once: a mode the run changes later in the shell's settings is kept.
 */
export async function signInMode(context, mode) {
  await context.addInitScript(
    ([shell, value]) => {
      if (location.origin !== shell || window.top !== window) return
      try {
        if (!localStorage.getItem("capitcalc.signin")) localStorage.setItem("capitcalc.signin", value)
      } catch {}
    },
    [ORIGINS.shell, mode]
  )
}

/**
 * `channel: "chromium"` (Chrome, not the headless shell, which hides cross-frame timing) applies to
 * Chromium only. Each context opens the shell in `signIn` mode: "required" unless asked, because
 * the verifiers written before Ready sign-in drive each app's own sign-in window.
 */
export async function launchBrowser({ channel, signIn = "required", ...options } = {}) {
  // Playwright's Firefox ships with cookieBehavior 0; 5 is Firefox's own default, Total Cookie Protection.
  const firefoxUserPrefs = browserName === "firefox" ? { "network.cookie.cookieBehavior": 5 } : undefined
  const browser = await playwright[browserName].launch({ ...options, firefoxUserPrefs, ...(browserName === "chromium" && channel ? { channel } : {}) })
  // Chromium has no launch flag that still blocks them (156 ignores --test-third-party-cookie-phaseout).
  // DevTools' third-party cookie restriction does, per page and its frames, with the exemption
  // heuristics (a popup flow among them) off. Every page a context opens gets it before it loads.
  const newContext = browser.newContext.bind(browser)
  browser.newContext = async (contextOptions) => {
    const context = await newContext(contextOptions)
    await signInMode(context, signIn)
    if (!block3pc) return context
    const newPage = context.newPage.bind(context)
    context.newPage = async () => {
      const page = await newPage()
      const cdp = await context.newCDPSession(page)
      await cdp.send("Network.enable") // the controls hold only while the domain is enabled
      await cdp.send("Network.setCookieControls", {
        enableThirdPartyCookieRestriction: true,
        disableThirdPartyCookieMetadata: true,
        disableThirdPartyCookieHeuristics: true,
      })
      return page
    }
    return context
  }
  return browser
}

/** Local runs write to docs/evidence/<name>; deployed runs to docs/evidence/deploy/<browser>/<name>. */
export function evidenceDir(name) {
  return join(root, "docs/evidence", ...(deployed ? ["deploy", label] : []), name)
}

/** The cookie partition a frame under the shell gets: the shell's site (scheme and host). */
export const shellSite = `${new URL(ORIGINS.shell).protocol}//${new URL(ORIGINS.shell).hostname}`

/** Reset an app's tables to the seed on the deployment the apps under test use. */
export function seed(app) {
  execFileSync("node", [join(root, "packages/backend/scripts/seed-load.mjs"), app, ...(deployed ? ["--prod"] : [])], { stdio: "ignore" })
}

/** An app's server env: its .env.local, or VERIFY_ENV_FILE for deployed apps. */
export function appEnv(app) {
  const file = deployed ? process.env.VERIFY_ENV_FILE : join(root, "apps", app, ".env.local")
  if (!file) throw new Error("set VERIFY_ENV_FILE to the deployed apps' CONVEX_URL and server keys")
  return Object.fromEntries(
    readFileSync(file, "utf8")
      .split("\n")
      .filter((l) => l.includes("="))
      .map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)])
  )
}

/** Every runtime log line and request path Vercel recorded for the deployed apps since `since`. */
export function deployedServerLog(since) {
  const lines = []
  for (const origin of Object.values(ORIGINS)) {
    const host = new URL(origin).hostname
    if (!host.endsWith(".vercel.app")) continue
    const project = host.slice(0, -".vercel.app".length)
    for (const source of ["runtime", "requests"]) {
      const out = execFileSync("vercel", ["logs", source, "-p", project, "--scope", "mrestrepoj10s-projects", "--since", since, "-e", "production", "-n", "10000", "--json"], {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
        maxBuffer: 256 * 1024 * 1024,
      })
      lines.push(...out.split("\n").filter(Boolean))
    }
  }
  return lines
}

/** The shell frames exactly the apps this run starts; an empty origin unregisters the rest. */
function panelOrigins(apps) {
  return Object.fromEntries(
    Object.entries(ORIGINS)
      .filter(([app]) => app !== "shell")
      .map(([app, origin]) => [`${app.toUpperCase()}_ORIGIN`, apps.includes(app) ? origin : ""])
  )
}

export function devServers(apps, env = {}) {
  const children = []
  const log = []
  const start = () => {
    for (const app of apps) {
      const child = spawn("pnpm", ["dev", "--port", new URL(ORIGINS[app]).port], {
        cwd: join(root, "apps", app),
        env: { ...process.env, SHELL_ORIGIN: ORIGINS.shell, ...panelOrigins(apps), ...env },
        detached: true,
        stdio: ["ignore", "pipe", "pipe"],
      })
      child.stdout.on("data", (d) => log.push(String(d)))
      child.stderr.on("data", (d) => log.push(String(d)))
      children.push(child)
    }
  }
  const stop = () => {
    for (const child of children) {
      try {
        process.kill(-child.pid, "SIGTERM") // the process group this script spawned, nothing else
      } catch {}
    }
  }
  return { start, stop, log }
}

export async function assertFree(urls) {
  for (const url of urls) {
    const busy = await fetch(url).then(
      () => true,
      () => false
    )
    if (busy) throw new Error(`${url} is already serving; stop it or pass --reuse`)
  }
}

export async function waitUp(url) {
  for (let i = 0; i < 180; i++) {
    try {
      if ((await fetch(url)).ok) return
    } catch {}
    await new Promise((r) => setTimeout(r, 500))
  }
  throw new Error(`${url} did not come up`)
}
