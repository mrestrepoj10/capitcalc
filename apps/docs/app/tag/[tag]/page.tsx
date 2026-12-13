import { TagId } from "@capitcalc/contract"

import { DocsPage } from "@/app/docs-page"

/** Deep link by tag: the documents the DMS indexes for it, the datasheet first. */
export default async function Page({ params }: PageProps<"/tag/[tag]">) {
  const { tag } = await params
  return <DocsPage initial={{ kind: "tag", id: TagId.parse(decodeURIComponent(tag)) }} />
}
