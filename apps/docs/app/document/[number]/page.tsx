import { DocumentId } from "@capitcalc/contract"

import { DocsPage } from "@/app/docs-page"

/** Deep link: /document/JIC-SCS-ME-DS-P2101A, optionally ?highlight=<field> to outline a value. */
export default async function Page({ params, searchParams }: PageProps<"/document/[number]">) {
  const { number } = await params
  const { highlight } = await searchParams
  return (
    <DocsPage
      initial={{ kind: "document", id: DocumentId.parse(decodeURIComponent(number)) }}
      highlight={typeof highlight === "string" ? highlight : undefined}
    />
  )
}
