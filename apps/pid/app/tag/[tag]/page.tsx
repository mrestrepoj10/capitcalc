import { TagId } from "@capitcalc/contract"

import { PidPage } from "@/app/pid-page"

/** Deep link by plant or P&ID tag: the drawing it is on, with its hotspot in view. */
export default async function Page({ params }: PageProps<"/tag/[tag]">) {
  const { tag } = await params
  return <PidPage initial={{ kind: "tag", id: TagId.parse(decodeURIComponent(tag)) }} />
}
