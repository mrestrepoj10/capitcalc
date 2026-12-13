import { z } from "zod"

import { readRemarks, writeRemarks } from "@/lib/remarks"
import { currentAccess, isSameOrigin } from "@/lib/session"

const Body = z.object({ remarks: z.string().max(500) })

export async function GET() {
  if (!(await currentAccess()))
    return Response.json({ error: "sign in first" }, { status: 401 })
  return Response.json({ remarks: readRemarks() })
}

/** Update one attribute. The permission comes from the session cookie, never from the client. */
export async function POST(request: Request) {
  if (!(await isSameOrigin()))
    return Response.json({ error: "same-origin only" }, { status: 403 })
  const access = await currentAccess()
  if (!access) return Response.json({ error: "sign in first" }, { status: 401 })
  if (access !== "write")
    return Response.json(
      { error: "your role has read-only access" },
      { status: 403 }
    )
  const body = Body.safeParse(await request.json().catch(() => null))
  if (!body.success)
    return Response.json(
      { error: "remarks must be a string up to 500 chars" },
      { status: 400 }
    )
  return Response.json({ remarks: writeRemarks(body.data.remarks) })
}
