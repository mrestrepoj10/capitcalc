import { PersonaPicker } from "@/app/signin/persona-picker"
import { personas } from "@/lib/personas"

export const metadata = { title: "Sign in · capitcalc register" }

export default function SignInPage() {
  return (
    <main className="flex flex-col gap-4 p-6 text-sm">
      <h1 className="font-medium">Sign in to Asset Register</h1>
      <PersonaPicker personas={personas} />
    </main>
  )
}
