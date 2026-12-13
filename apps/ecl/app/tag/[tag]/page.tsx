import { EclPage } from "@/app/ecl-page"

/** Deep link by tag: the class that applies to it, with the tag as context. */
export default async function Page({ params }: PageProps<"/tag/[tag]">) {
  const { tag } = await params
  return <EclPage opening={{ kind: "tag", id: decodeURIComponent(tag).trim().slice(0, 128) }} />
}
