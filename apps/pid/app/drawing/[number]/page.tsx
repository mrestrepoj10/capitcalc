import { DocumentId } from "@capitcalc/contract"

import { PidPage } from "@/app/pid-page"

/** Deep link: /drawing/JIC-SCS-PR-PID-2101 opens that drawing. */
export default async function Page({ params }: PageProps<"/drawing/[number]">) {
  const { number } = await params
  return <PidPage initial={{ kind: "document", id: DocumentId.parse(decodeURIComponent(number)) }} />
}
