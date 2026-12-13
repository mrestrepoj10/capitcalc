import type { NextRequest } from "next/server"

import { json, withSession } from "@/lib/backend"
import { search } from "@/lib/data"

export function GET(request: NextRequest) {
  const q = request.nextUrl.searchParams.get("q") ?? ""
  return withSession(() => json(search(q.slice(0, 64))))
}
