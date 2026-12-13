import { sessionView } from "@capitcalc/backend/server"

import { FalkorApp } from "@/app/falkor-app"
import { map } from "@/lib/data"

/** Every route renders this; a deep link only chooses the first tag. */
export async function FalkorPage({ initialTag }: { initialTag: string | null }) {
  const session = await sessionView("falkor")
  return (
    <main className="h-svh">
      <FalkorApp
        shellOrigin={process.env.SHELL_ORIGIN ?? null}
        initialSession={session}
        initialMap={session.state === "signed-in" ? map() : null}
        initialTag={initialTag}
      />
    </main>
  )
}
