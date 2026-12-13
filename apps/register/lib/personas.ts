import { z } from "zod"

export const PersonaKey = z.enum([
  "package-engineer",
  "project-reviewer",
  "approver",
  "planner",
])
export type PersonaKey = z.infer<typeof PersonaKey>

export type Access = "write" | "read"

export interface Persona {
  displayName: string
  access: Access
  /** Approver and planner are stubs until their use cases land. */
  available: boolean
}

export const personas: Record<PersonaKey, Persona> = {
  "package-engineer": {
    displayName: "Package engineer",
    access: "write",
    available: true,
  },
  "project-reviewer": {
    displayName: "Project reviewer",
    access: "read",
    available: true,
  },
  approver: { displayName: "Approver", access: "read", available: false },
  planner: { displayName: "Planner", access: "read", available: false },
}

/** What the browser may know about a session. Never the cookie value. */
export type SessionView =
  | { state: "signed-out" }
  | {
      state: "signed-in"
      persona: PersonaKey
      displayName: string
      access: Access
    }

export function sessionView(persona: PersonaKey | null): SessionView {
  if (!persona) return { state: "signed-out" }
  const { displayName, access } = personas[persona]
  return { state: "signed-in", persona, displayName, access }
}
