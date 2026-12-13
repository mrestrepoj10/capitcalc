import { PersonaPicker } from "@capitcalc/pims-ui"

export const metadata = { title: "Sign in · iPIMS Asset Register" }

export default function SignInPage() {
  return <PersonaPicker product="iPIMS Asset Register" messageType="capitcalc-register.signin-code" />
}
