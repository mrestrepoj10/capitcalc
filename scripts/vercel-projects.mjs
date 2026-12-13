#!/usr/bin/env node
// node scripts/vercel-projects.mjs — creates or updates one Vercel project per app, connected to
// GitHub (production branch main), and sets the non-secret production env: each app's exact
// origins and the Convex production URL. Safe to rerun. Server keys and APS credentials are
// set separately with `vercel env add`, piped, never through this script.
import { execFileSync } from "node:child_process"

const SCOPE = "mrestrepoj10s-projects"
const REPO = "mrestrepoj10/capitcalc"
const CONVEX_URL = "https://greedy-dolphin-978.convex.cloud"
const PROJECTS = {
  shell: "capitcalc",
  register: "capitcalc-register",
  docs: "capitcalc-docs",
  pid: "capitcalc-pid",
  twin: "capitcalc-twin",
  falkor: "capitcalc-falkor",
  ecl: "capitcalc-ecl",
  findings: "capitcalc-findings",
  cms: "capitcalc-completions",
  tracking: "capitcalc-tracking",
  schedule: "capitcalc-schedule",
}

function api(path, method = "GET", body) {
  const args = ["api", path, "-X", method, "--scope", SCOPE, "--raw"]
  if (body) args.push("--input", "-")
  const out = execFileSync("vercel", args, { input: body ? JSON.stringify(body) : undefined, encoding: "utf8", stdio: ["pipe", "pipe", "pipe"] })
  return out ? JSON.parse(out) : null
}

const settings = (app) => ({
  framework: "nextjs",
  rootDirectory: `apps/${app}`,
  // The apps have no build script; Next.js transpiles the workspace packages they import.
  buildCommand: "next build",
  // Skip the build when neither the app nor a workspace package it depends on changed.
  commandForIgnoringBuildStep: "npx -y turbo-ignore@2 --task=typecheck",
  nodeVersion: "24.x",
})

const origin = {}
for (const [app, name] of Object.entries(PROJECTS)) {
  let project
  try {
    project = api(`/v9/projects/${name}`)
  } catch {
    const { nodeVersion, ...create } = settings(app) // set by the PATCH below; create refuses it
    project = api("/v11/projects", "POST", { name, ...create, gitRepository: { type: "github", repo: REPO } })
  }
  api(`/v9/projects/${project.id}`, "PATCH", settings(app))
  const domains = api(`/v9/projects/${project.id}/domains`).domains.map((d) => d.name)
  const vercelApp = domains.find((d) => d.endsWith(".vercel.app"))
  if (!vercelApp) throw new Error(`${name} has no *.vercel.app domain: ${domains.join(", ")}`)
  origin[app] = `https://${vercelApp}`
  console.log(`${name}: ${origin[app]} (git ${project.link?.repo ?? REPO}, root apps/${app})`)
}

for (const [app, name] of Object.entries(PROJECTS)) {
  const env =
    app === "shell"
      ? { CONVEX_URL, ...Object.fromEntries(Object.keys(PROJECTS).filter((a) => a !== "shell").map((a) => [`${a.toUpperCase()}_ORIGIN`, origin[a]])) }
      : { SHELL_ORIGIN: origin.shell, CONVEX_URL }
  for (const [key, value] of Object.entries(env)) {
    api(`/v10/projects/${name}/env?upsert=true`, "POST", { key, value, type: "encrypted", target: ["production"] })
  }
  console.log(`${name}: ${Object.keys(env).join(", ")}`)
}
