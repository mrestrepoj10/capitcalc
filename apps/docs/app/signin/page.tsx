import { PersonaPicker } from "@capitcalc/pims-ui"

export const metadata = { title: "Sign in · iPIMS Document Register" }

export default function SignInPage() {
  return <PersonaPicker product="iPIMS Document Register" messageType="capitcalc-docs.signin-code" />
}
