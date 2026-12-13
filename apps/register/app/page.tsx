import { headers } from "next/headers"

import { RegisterPanel } from "@/app/register-panel"
import { sessionView } from "@/lib/personas"
import { readRemarks } from "@/lib/remarks"
import { currentPersona } from "@/lib/session"

export default async function Page() {
  const session = sessionView(await currentPersona())
  const fetchSite = (await headers()).get("sec-fetch-site") ?? "none"
  return (
    <main className="p-4" data-sec-fetch-site={fetchSite}>
      <RegisterPanel
        shellOrigin={process.env.SHELL_ORIGIN ?? null}
        initialSession={session}
        initialRemarks={session.state === "signed-in" ? readRemarks() : null}
      />
    </main>
  )
}
