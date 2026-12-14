import { json, withSession } from "@/lib/backend"
import { materialsOf } from "@/lib/data"

/** Every material of one system by its code (?system=21), one sub-system (?subsystem=), one purchase order (?po=) or one installation activity (?activity=). */
export async function GET(request: Request) {
  const params = new URL(request.url).searchParams
  const system = params.get("system")?.slice(0, 16)
  const subsystem = params.get("subsystem")?.slice(0, 128)
  const po = params.get("po")?.slice(0, 64)
  const activity = params.get("activity")?.slice(0, 64)
  if (!system && !subsystem && !po && !activity)
    return json(
      { error: "name a system, a subsystem, a po or an activity" },
      400
    )
  return withSession(() =>
    json(
      materialsOf({
        ...(system ? { system } : {}),
        ...(subsystem ? { subsystem } : {}),
        ...(po ? { po } : {}),
        ...(activity ? { activity } : {}),
      })
    )
  )
}
