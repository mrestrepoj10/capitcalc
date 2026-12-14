import { Shell } from "@/app/shell"
import type { PanelEntry } from "@/app/workspace"

/**
 * The allowlist: every app the workspace may frame, the environment variable that holds the
 * exact origin it is served from, and the narrowest width its own layout holds at. An app whose
 * origin is unset is not on it. A floor is measured on the app itself: the register's title row
 * ("Object Register", Tasks, Approvals) holds on one line from 840 px, tracking's source strip
 * from 820 px. A source app's title is the product name the RFP uses for its
 * panel ("the live iPIMS Asset Register panel", "the iPIMS DMS panel", "the live iPIMS CMS
 * panel", "the 3D viewer"), so an evaluator can tick each step against the panel it names. The panel registry (the drawer) adds, removes and replaces
 * panels from this list.
 */
const REGISTRY: ReadonlyArray<Omit<PanelEntry, "origin"> & { env: string }> = [
  { id: "register", title: "iPIMS Asset Register", short: "REG", env: "REGISTER_ORIGIN", minWidth: 840 },
  { id: "docs", title: "iPIMS DMS", short: "DMS", env: "DOCS_ORIGIN", minWidth: 720 },
  { id: "pid", title: "SmartPlant P&ID", short: "P&ID", env: "PID_ORIGIN", minWidth: 560 },
  { id: "twin", title: "3D viewer", short: "3D", env: "TWIN_ORIGIN", minWidth: 480 },
  { id: "falkor", title: "Falkor Surface", short: "FS", env: "FALKOR_ORIGIN", minWidth: 800 },
  { id: "ecl", title: "ECL", short: "ECL", env: "ECL_ORIGIN", minWidth: 720 },
  { id: "findings", title: "Validation findings", short: "VAL", env: "FINDINGS_ORIGIN", minWidth: 560 },
  { id: "cms", title: "iPIMS CMS", short: "CMS", env: "CMS_ORIGIN", minWidth: 720 },
  { id: "tracking", title: "Material tracking", short: "MAT", env: "TRACKING_ORIGIN", minWidth: 820 },
  { id: "schedule", title: "Primavera", short: "P6", env: "SCHEDULE_ORIGIN", minWidth: 880 },
]

export default function Page() {
  const allowlist: PanelEntry[] = REGISTRY.flatMap(({ env, ...panel }) => {
    const origin = process.env[env]
    return origin ? [{ ...panel, origin }] : []
  })
  return <Shell allowlist={allowlist} />
}
