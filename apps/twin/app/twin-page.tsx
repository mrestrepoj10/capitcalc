import { sessionView } from "@capitcalc/backend/server"

import { TwinApp } from "@/app/twin-app"
import { modelInfo } from "@/lib/data"

/** Every route renders this; a deep link only chooses the first tag. */
export async function TwinPage({ initialTag }: { initialTag: string | null }) {
  const session = await sessionView("twin")
  return (
    <main className="h-svh">
      <TwinApp
        shellOrigin={process.env.SHELL_ORIGIN ?? null}
        initialSession={session}
        initialModel={session.state === "signed-in" ? modelInfo() : null}
        initialTag={initialTag}
      />
    </main>
  )
}
