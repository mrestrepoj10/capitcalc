import { Shell } from "@/app/shell"
import type { PanelEntry } from "@/app/workspace"

/**
 * The allowlist: every app the workspace may frame, the environment variable that holds the
 * exact origin it is served from, and the narrowest width its own layout holds at. An app whose
 * origin is unset is not on it. The panel registry (the drawer) adds, removes and replaces
 * panels from this list.
 */
const REGISTRY: ReadonlyArray<Omit<PanelEntry, "origin"> & { env: string }> = [
  { id: "register", title: "Asset Register", env: "REGISTER_ORIGIN", minWidth: 720 },
  { id: "docs", title: "Document Register", env: "DOCS_ORIGIN", minWidth: 720 },
  { id: "pid", title: "SmartPlant P&ID", env: "PID_ORIGIN", minWidth: 560 },
  { id: "twin", title: "3D Model", env: "TWIN_ORIGIN", minWidth: 480 },
  { id: "falkor", title: "Falkor Surface", env: "FALKOR_ORIGIN", minWidth: 800 },
  { id: "ecl", title: "ECL", env: "ECL_ORIGIN", minWidth: 720 },
  { id: "findings", title: "Validation findings", env: "FINDINGS_ORIGIN", minWidth: 560 },
  { id: "cms", title: "Completions", env: "CMS_ORIGIN", minWidth: 720 },
  { id: "tracking", title: "Material tracking", env: "TRACKING_ORIGIN", minWidth: 640 },
  { id: "schedule", title: "Primavera", env: "SCHEDULE_ORIGIN", minWidth: 880 },
]

export default function Page() {
  const allowlist: PanelEntry[] = REGISTRY.flatMap(({ env, ...panel }) => {
    const origin = process.env[env]
    return origin ? [{ ...panel, origin }] : []
  })
  return <Shell allowlist={allowlist} />
}
