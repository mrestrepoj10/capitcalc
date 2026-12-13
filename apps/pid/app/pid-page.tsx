import { api } from "@capitcalc/backend/api"
import { sessionView } from "@capitcalc/backend/server"
import type { SelectionTarget } from "@capitcalc/contract"

import { PidApp } from "@/app/pid-app"
import { pid } from "@/lib/backend"

/** Every route of the app renders this; deep links only choose the first selection. */
export async function PidPage({ initial }: { initial: SelectionTarget | null }) {
  const session = await sessionView("pid")
  const index = session.state === "signed-in" ? await pid.backend.query(api.pid.index, {}) : null
  return (
    <main className="h-svh">
      <PidApp shellOrigin={process.env.SHELL_ORIGIN ?? null} initialSession={session} initialIndex={index} initialSelection={initial} />
    </main>
  )
}
