import { PersonaPicker } from "@capitcalc/pims-ui"

export const metadata = { title: "Sign in · SmartPlant P&ID" }

export default function SignInPage() {
  return <PersonaPicker product="SmartPlant P&ID" messageType="capitcalc-pid.signin-code" />
}
