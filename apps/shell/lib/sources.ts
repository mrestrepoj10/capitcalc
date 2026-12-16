// Show sources: what a panel header says about the website it frames. The address is read from
// the panel's origin on the allowlist, the same string its frame loads; nothing is typed.

/**
 * A host as an address field shows it: the label that tells the websites apart, then the rest
 * (`capitcalc-pid` and `.vercel.app`). An IP address or a single label has no rest.
 */
export function hostParts(origin: string): { name: string; rest: string } {
  const { host, hostname } = new URL(origin)
  const dot = host.indexOf(".")
  if (dot < 0 || hostname.startsWith("[") || /^[\d.]+$/.test(hostname)) return { name: host, rest: "" }
  return { name: host.slice(0, dot), rest: host.slice(dot) }
}
