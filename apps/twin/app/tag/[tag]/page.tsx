import { TwinPage } from "@/app/twin-page"

/** Deep link by tag: flies to the tag once the model is loaded. */
export default async function Page({ params }: PageProps<"/tag/[tag]">) {
  const { tag } = await params
  return <TwinPage initialTag={decodeURIComponent(tag).trim()} />
}
