import { CmsPage } from "@/app/cms-page"

/** Deep link: /subsystem/<id>. It carries only the record's id, never a token. */
export default async function Page({ params }: PageProps<"/subsystem/[id]">) {
  const { id } = await params
  return <CmsPage initial={{ kind: "subsystem", id: decodeURIComponent(id) }} />
}
