import { Workspace, type PanelEntry } from "@/app/workspace"

export default function Page() {
  // The registry: every framed app and the exact origin it is served from, per environment.
  const panels: PanelEntry[] = []
  if (process.env.REGISTER_ORIGIN) {
    panels.push({
      id: "register",
      title: "Asset Register",
      origin: process.env.REGISTER_ORIGIN,
    })
  }
  if (process.env.DOCS_ORIGIN) {
    panels.push({
      id: "docs",
      title: "Document Register",
      origin: process.env.DOCS_ORIGIN,
    })
  }
  if (process.env.PID_ORIGIN) {
    panels.push({
      id: "pid",
      title: "SmartPlant P&ID",
      origin: process.env.PID_ORIGIN,
    })
  }
  if (process.env.TWIN_ORIGIN) {
    panels.push({
      id: "twin",
      title: "3D Model",
      origin: process.env.TWIN_ORIGIN,
    })
  }
  if (process.env.FALKOR_ORIGIN) {
    panels.push({
      id: "falkor",
      title: "Falkor Surface",
      origin: process.env.FALKOR_ORIGIN,
    })
  }
  return <Workspace panels={panels} />
}
