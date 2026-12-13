import { FalkorPage } from "@/app/falkor-page"

/** Deep link by tag or alias: the asset card and its pin on the site map. */
export default async function Page({ params }: PageProps<"/tag/[tag]">) {
  const { tag } = await params
  return <FalkorPage initialTag={decodeURIComponent(tag).trim().slice(0, 128)} />
}
