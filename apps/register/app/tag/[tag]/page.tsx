import { TagId } from "@capitcalc/contract"

import { RegisterPage } from "@/app/register-page"

/** Deep link to one object: /tag/SCS-P-2101A. No token ever rides in the URL. */
export default async function Page({ params }: PageProps<"/tag/[tag]">) {
  const { tag } = await params
  return <RegisterPage initial={{ kind: "tag", id: TagId.parse(decodeURIComponent(tag)) }} />
}
