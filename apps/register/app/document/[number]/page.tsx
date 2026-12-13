import { DocumentId } from "@capitcalc/contract"

import { RegisterPage } from "@/app/register-page"

/** Deep link by document: selects the objects the register links to it. */
export default async function Page({ params }: PageProps<"/document/[number]">) {
  const { number } = await params
  return <RegisterPage initial={{ kind: "document", id: DocumentId.parse(decodeURIComponent(number)) }} />
}
