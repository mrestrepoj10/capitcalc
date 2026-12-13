import { api } from "@capitcalc/backend/api"
import { sessionView } from "@capitcalc/backend/server"

import { CmsApp } from "@/app/cms-app"
import { cms } from "@/lib/backend"
import type { Initial } from "@/lib/scope"

/** Every route of the app renders this; deep links only choose what opens first. */
export async function CmsPage({ initial }: { initial: Initial | null }) {
  const session = await sessionView("cms")
  const overview = session.state === "signed-in" ? await cms.backend.query(api.cms.overview, {}) : null
  return (
    <main className="h-svh">
      <CmsApp shellOrigin={process.env.SHELL_ORIGIN ?? null} initialSession={session} initialOverview={overview} initial={initial} />
    </main>
  )
}
