import { json, withSession } from "@/lib/backend"
import { materialsOf } from "@/lib/data"

/** Every material of one sub-system (?subsystem=) or one purchase order (?po=). */
export async function GET(request: Request) {
  const params = new URL(request.url).searchParams
  const subsystem = params.get("subsystem")?.slice(0, 128)
  const po = params.get("po")?.slice(0, 64)
  if (!subsystem && !po) return json({ error: "name a subsystem or a po" }, 400)
  return withSession(() =>
    json(
      materialsOf({
        ...(subsystem ? { subsystem } : {}),
        ...(po ? { po } : {}),
      })
    )
  )
}
