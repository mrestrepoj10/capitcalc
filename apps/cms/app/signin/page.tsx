import { PersonaPicker } from "@capitcalc/pims-ui"

export const metadata = { title: "Sign in · iPIMS Completions" }

export default function SignInPage() {
  return <PersonaPicker product="iPIMS Completions" messageType="capitcalc-cms.signin-code" />
}
