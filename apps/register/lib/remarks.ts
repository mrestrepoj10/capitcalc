import "server-only"

// Spike store for the one editable attribute. Real register data lands with UC0.
const store = ((
  globalThis as { __registerRemarks?: { value: string } }
).__registerRemarks ??= { value: "" })

export function readRemarks(): string {
  return store.value
}

export function writeRemarks(value: string): string {
  store.value = value
  return value
}
