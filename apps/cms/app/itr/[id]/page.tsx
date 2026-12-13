import { CmsPage } from "@/app/cms-page"

/** Deep link: /itr/<id>. It carries only the record's id, never a token. */
export default async function Page({ params }: PageProps<"/itr/[id]">) {
  const { id } = await params
  return <CmsPage initial={{ kind: "itr", id: decodeURIComponent(id) }} />
}
