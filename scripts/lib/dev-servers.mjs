// Starts the apps' dev servers for a verifier and stops exactly the process groups it
// started. Never touches a server it did not spawn.
import { spawn } from "node:child_process"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

export const root = join(dirname(fileURLToPath(import.meta.url)), "../..")

export const ORIGINS = {
  shell: "http://localhost:3000",
  register: "http://127.0.0.1:3101",
  docs: "http://127.0.0.2:3102",
  pid: "http://127.0.0.3:3103",
  twin: "http://127.0.0.4:3104",
  falkor: "http://127.0.0.5:3105",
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
      const child = spawn("pnpm", ["dev"], {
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
