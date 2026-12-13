import { CmsPage } from "@/app/cms-page"

/** Deep link: /punch/<id>. It carries only the record's id, never a token. */
export default async function Page({ params }: PageProps<"/punch/[id]">) {
  const { id } = await params
  return <CmsPage initial={{ kind: "punch", id: decodeURIComponent(id) }} />
}
