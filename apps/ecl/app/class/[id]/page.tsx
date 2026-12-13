import { EclPage } from "@/app/ecl-page"

/** Deep link to a class by its id, e.g. /class/pump. */
export default async function Page({ params }: PageProps<"/class/[id]">) {
  const { id } = await params
  return <EclPage opening={{ kind: "class", id: decodeURIComponent(id).slice(0, 64) }} />
}
