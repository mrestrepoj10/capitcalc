import { api } from "@capitcalc/backend/api"
import { sessionView } from "@capitcalc/backend/server"
import type { SelectionTarget } from "@capitcalc/contract"
import { headers } from "next/headers"

import { RegisterApp } from "@/app/register-app"
import { register } from "@/lib/backend"

/** Every route of the app renders this; deep links only choose the first selection. */
export async function RegisterPage({ initial }: { initial: SelectionTarget | null }) {
  const session = await sessionView("register")
  const rows = session.state === "signed-in" ? await register.backend.query(api.register.list, {}) : null
  const fetchSite = (await headers()).get("sec-fetch-site") ?? "none"
  return (
    <main className="h-svh overflow-clip" data-sec-fetch-site={fetchSite}>
      <RegisterApp shellOrigin={process.env.SHELL_ORIGIN ?? null} initialSession={session} initialRows={rows} initialSelection={initial} />
    </main>
  )
}
