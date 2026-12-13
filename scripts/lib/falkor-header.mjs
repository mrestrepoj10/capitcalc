// Falkor Surface's header and view bar at a narrow panel width, with the demo data and with the
// worst realistic data (emil:break-ui): a long persona name and long view titles, injected at the
// API boundary the app reads them from. Used by scripts/verify-falkor.mjs.

/** The worst case enters where the demo data does: the sign-in exchange and the site map. */
export const WORST = {
  displayName: "Aleksandra Wiśniewska-Kowalczyk",
  views: { field: "Field layout and umbilical routing", station: "Subsea compression station SCS-01", fcs: "Field control station and topsides tie-in" },
}

export async function injectWorstCase(page, origin) {
  await page.route(`${origin}/api/auth/exchange`, async (route) => {
    // The browser sets sec-fetch-site itself; a fetch made here has to name it.
    const response = await route.fetch({ headers: { ...route.request().headers(), "sec-fetch-site": "same-origin" } })
    await route.fulfill({ response, json: { ...(await response.json()), displayName: WORST.displayName } })
  })
  await page.route(`${origin}/api/map`, async (route) => {
    const response = await route.fetch()
    const map = await response.json()
    await route.fulfill({ response, json: { ...map, views: map.views.map((v) => ({ ...v, title: WORST.views[v.id] ?? v.title })) } })
  })
}

/**
 * Every text run and control in the header and the view bar: on one line, inside its bar, and
 * clear of every other one. A run cut short carries its full text in a title.
 */
export function headerLayout(page) {
  return page.evaluate(() => {
    const app = document.querySelector('[data-testid="falkor"]')
    const bars = { header: app.querySelector(":scope > header"), views: app.querySelector('[role="tablist"]')?.parentElement }
    const search = app.querySelector('[data-testid="falkor-search"]')?.parentElement
    const labelOf = (el) => (el === search ? "search" : el.textContent.trim())
    const problems = []
    const pieces = []
    const units = []
    for (const [name, bar] of Object.entries(bars)) {
      if (!bar) continue
      const b = bar.getBoundingClientRect()
      const mine = [...bar.querySelectorAll("span, button, [role=tab]")].filter(
        (el) => !search?.contains(el) && el.getClientRects().length && !el.querySelector("span, button, [role=tab]") && el.textContent.trim()
      )
      if (search && bar.contains(search)) mine.push(search)
      for (const el of mine) {
        const r = el.getBoundingClientRect()
        const label = labelOf(el)
        const range = document.createRange()
        range.selectNodeContents(el)
        const lines = el === search ? 1 : new Set([...range.getClientRects()].map((q) => Math.round(q.top))).size
        const cut = el !== search && el.scrollWidth > el.clientWidth + 1
        pieces.push({ bar: name, label, x: Math.round(r.left), width: Math.round(r.width), cut: cut || undefined })
        if (lines > 1) problems.push(`${name}: "${label}" wraps onto ${lines} lines`)
        // A tab's underline sits on the bar's bottom border, a pixel past it.
        if (r.top < b.top - 1.5 || r.bottom > b.bottom + 1.5 || r.left < b.left - 0.5 || r.right > b.right + 0.5) problems.push(`${name}: "${label}" leaves its bar`)
        if (cut && el.title !== label) problems.push(`${name}: "${label}" is cut short with no title`)
        if (el === search && r.width < 160) problems.push(`search is ${Math.round(r.width)} px wide`)
      }
      units.push(...mine)
    }
    for (let i = 0; i < units.length; i++)
      for (let j = i + 1; j < units.length; j++) {
        const [a, c] = [units[i].getBoundingClientRect(), units[j].getBoundingClientRect()]
        const w = Math.min(a.right, c.right) - Math.max(a.left, c.left)
        const h = Math.min(a.bottom, c.bottom) - Math.max(a.top, c.top)
        if (w > 0.5 && h > 0.5) problems.push(`"${labelOf(units[i])}" overlaps "${labelOf(units[j])}"`)
      }
    return { width: window.innerWidth, problems, pieces }
  })
}
