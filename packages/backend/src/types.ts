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

export type CmsOverview = FunctionReturnType<typeof api.cms.overview>
export type CmsSubsystem = CmsOverview["subsystems"][number]
export type CmsStatus = CmsOverview["statuses"][number]
export type CmsCertificate = CmsOverview["certificates"][number]
export type CmsRecords = FunctionReturnType<typeof api.cms.records>
export type CmsChecksheetRow = CmsRecords["checksheets"][number]
export type CmsPunchRow = CmsRecords["punch"][number]
export type CmsChecksheetDetail = FunctionReturnType<typeof api.cms.checksheet>
export type CmsPunchDetail = FunctionReturnType<typeof api.cms.punchItem>
export type CmsApprovals = FunctionReturnType<typeof api.cms.approvals>
export type CmsChange = CmsApprovals["pending"][number]

export type ScheduleOverview = FunctionReturnType<typeof api.schedule.overview>
export type ScheduleProjectRow = ScheduleOverview["projects"][number]
export type ScheduleWbsRow = ScheduleOverview["wbs"][number]
export type ScheduleRow = ScheduleOverview["activities"][number]
export type ScheduleDetail = FunctionReturnType<typeof api.schedule.activity>
