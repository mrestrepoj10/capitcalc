// Return shapes of the apps' backend functions, for their client components.
import type { FunctionReturnType } from "convex/server"

import type { api } from "../convex/_generated/api"

export type RegisterRow = FunctionReturnType<typeof api.register.list>[number]
export type RegisterDetail = FunctionReturnType<typeof api.register.get>
export type RegisterObject = RegisterDetail["object"]
export type RegisterApprovals = FunctionReturnType<typeof api.register.approvals>
export type RegisterChange = RegisterApprovals["pending"][number]

export type DocsRow = FunctionReturnType<typeof api.docs.list>[number]
export type DocsDetail = FunctionReturnType<typeof api.docs.get>

export type PidIndex = FunctionReturnType<typeof api.pid.index>
export type PidDrawingDetail = FunctionReturnType<typeof api.pid.drawing>
export type PidItemRow = PidDrawingDetail["items"][number]
