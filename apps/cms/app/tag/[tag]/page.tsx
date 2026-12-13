import { CmsPage } from "@/app/cms-page"

/** Deep link: /tag/<id>. It carries only the record's id, never a token. */
export default async function Page({ params }: PageProps<"/tag/[tag]">) {
  const { tag } = await params
  return <CmsPage initial={{ kind: "tag", id: decodeURIComponent(tag) }} />
}
