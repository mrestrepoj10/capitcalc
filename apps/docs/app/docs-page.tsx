import { api } from "@capitcalc/backend/api"
import { sessionView } from "@capitcalc/backend/server"
import type { SelectionTarget } from "@capitcalc/contract"

import { DocsApp } from "@/app/docs-app"
import { docs } from "@/lib/backend"

/** Every route of the app renders this; deep links only choose the first selection. */
export async function DocsPage({ initial, highlight }: { initial: SelectionTarget | null; highlight?: string | undefined }) {
  const session = await sessionView("docs")
  const rows = session.state === "signed-in" ? await docs.backend.query(api.docs.list, {}) : null
  return (
    <main className="h-svh overflow-clip">
      <DocsApp
        shellOrigin={process.env.SHELL_ORIGIN ?? null}
        initialSession={session}
        initialRows={rows}
        initialSelection={initial}
        highlight={highlight ?? null}
      />
    </main>
  )
}
