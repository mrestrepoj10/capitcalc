import { sessionView } from "@capitcalc/backend/server"

import { EclApp, type Opening } from "@/app/ecl-app"
import { getLibrary } from "@/lib/data"

/** Every route renders this; a deep link only chooses what opens first. */
export async function EclPage({ opening }: { opening: Opening | null }) {
  const session = await sessionView("ecl")
  return (
    <main className="h-svh">
      <EclApp
        shellOrigin={process.env.SHELL_ORIGIN ?? null}
        initialSession={session}
        initialLibrary={session.state === "signed-in" ? getLibrary() : null}
        opening={opening}
      />
    </main>
  )
}
