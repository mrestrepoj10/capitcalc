import { sessionView } from "@capitcalc/backend/server"

import { FindingsApp } from "@/app/findings-app"
import { getRun } from "@/lib/data"

export default async function Page() {
  const session = await sessionView("findings")
  return (
    <main className="h-svh">
      <FindingsApp shellOrigin={process.env.SHELL_ORIGIN ?? null} initialSession={session} initialRun={session.state === "signed-in" ? getRun() : null} />
    </main>
  )
}
