import { describe, expect, it } from "vitest"

import { hostParts } from "./sources"

describe("the host a panel's address shows", () => {
  it("sets the label that tells the websites apart from the rest", () => {
    expect(hostParts("https://capitcalc-pid.vercel.app")).toEqual({ name: "capitcalc-pid", rest: ".vercel.app" })
  })

  it("keeps a loopback address and a single label whole, port included", () => {
    expect(hostParts("http://127.0.0.3:3103")).toEqual({ name: "127.0.0.3:3103", rest: "" })
    expect(hostParts("http://localhost:3000")).toEqual({ name: "localhost:3000", rest: "" })
    expect(hostParts("http://[::1]:3101")).toEqual({ name: "[::1]:3101", rest: "" })
  })

  it("is the origin's host, to the letter", () => {
    for (const origin of ["https://capitcalc-completions.vercel.app", "http://127.0.0.8:3108", "https://example.test:8443"]) {
      const { name, rest } = hostParts(origin)
      expect(name + rest).toBe(new URL(origin).host)
    }
  })
})
