"use client"

import { TagId, type PanelStatus, type SelectionTarget } from "@capitcalc/contract"
import { usePanel, usePopupSignIn, type SelectResult, type SessionView } from "@capitcalc/pims-ui"
import { Tabs, TabsList, TabsPanel, TabsTab } from "@ui-sdk/react/tabs"
import {
  Activity,
  BarChart3,
  Box,
  CalendarClock,
  ClipboardList,
  FileText,
  LayoutDashboard,
  ListTree,
  LogOut,
  MessageSquare,
  Network,
  Settings,
  CircleHelp,
} from "lucide-react"
import { useCallback, useEffect, useRef, useState } from "react"

import { AssetCard, Notice, Picker, WorkTable, type Shown } from "@/app/panels"
import { TagSearch } from "@/app/search"
import { SiteMapView, viewFor } from "@/app/site-map"
import { getJson } from "@/lib/fetch"
import { SIGNIN_MESSAGE } from "@/lib/signin"
import type { Lookup, MapView, SiteMap } from "@/lib/types"

const PROJECT = "JIC Subsea Gas Compression"

const NAV = [
  {
    group: "Workflow",
    items: [
      { label: "Overview", icon: LayoutDashboard },
      { label: "Planning", icon: ClipboardList },
      { label: "Scheduling", icon: CalendarClock },
      { label: "Execution", icon: Activity },
      { label: "Analytics", icon: BarChart3 },
    ],
  },
  {
    group: "Tools",
    items: [
      { label: "Asset Explorer", icon: ListTree, active: true },
      { label: "3D Viewer", icon: Box },
      { label: "Context Kit", icon: Network },
      { label: "Chat", icon: MessageSquare },
      { label: "Document Viewer", icon: FileText },
    ],
  },
]

export function FalkorApp({
  shellOrigin,
  initialSession,
  initialMap,
  initialTag,
}: {
  shellOrigin: string | null
  initialSession: SessionView
  initialMap: SiteMap | null
  initialTag: string | null
}) {
  const [session, setSession] = useState(initialSession)
  const [map, setMap] = useState(initialMap)
  const [view, setView] = useState<MapView["id"]>("field")
  const [shown, setShown] = useState<Shown | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [picker, setPicker] = useState<{ alias: string; tags: { tag: string; description: string }[] } | null>(null)
  const signedIn = session.state === "signed-in"
  const turn = useRef(0)
  const pending = useRef<string | null>(initialTag)

  const status: PanelStatus = {
    auth: signedIn ? { state: "signed-in", persona: { displayName: session.displayName } } : { state: "signed-out" },
    health: "ok",
  }

  /** Shows a tag's card and pin, resolving an alias of one tag. Every entry point comes here. */
  const show = useCallback(
    async (text: string, resolvedFrom: string | null = null): Promise<SelectResult> => {
      const mine = ++turn.current
      const res = await resolve(text)
      if (mine !== turn.current) return { handled: false, reason: "a later selection replaced this one" }
      if (!res.ok) return { handled: false, reason: res.error }
      const found = res.body
      resolvedFrom = res.alias ?? resolvedFrom
      setPicker(null)
      if (found.kind === "unknown") {
        setNotice(`No tag or alias ${found.text} in the asset register.`)
        return { handled: false, reason: `no tag or alias ${found.text} in the asset register` }
      }
      if (found.kind === "alias") {
        setPicker({ alias: found.alias, tags: found.tags })
        setNotice(null)
        return { handled: false, reason: `alias ${found.alias} matches ${found.tags.length} tags (${found.tags.map((t) => t.tag).join(", ")}); pick one` }
      }
      setNotice(null)
      setShown({ asset: found.asset, placement: found.placement, resolvedFrom })
      if (map) setView(viewFor(map, found.placement).id)
      return { handled: true }
    },
    [map]
  )

  const { broadcast } = usePanel({
    id: "falkor",
    title: "Falkor Surface",
    shellOrigin,
    status,
    onSelect: (target: SelectionTarget) => {
      if (target.kind !== "tag") return { handled: false, reason: `Falkor Surface selects by tag, not by ${target.kind}` }
      if (!signedIn) {
        pending.current = target.id
        return { handled: false, reason: "not signed in to Falkor Surface; selection kept for after sign-in" }
      }
      return show(target.id)
    },
    // The view on screen stays, as the 3D camera does.
    onClear: () => {
      turn.current++
      pending.current = null
      setShown(null)
      setNotice(null)
      setPicker(null)
    },
  })

  /** A tag chosen here: show it and make it the shared context, so the 3D panel flies to it. */
  const pick = useCallback(
    async (tag: string, alias: string | null) => {
      const result = await show(tag, alias)
      if (result.handled) broadcast({ kind: "tag", id: TagId.parse(tag) }, alias ?? undefined)
    },
    [show, broadcast]
  )

  const { signIn, signOut, error: signInError } = usePopupSignIn(SIGNIN_MESSAGE, async (next) => {
    if (next.state === "signed-out") {
      setSession(next)
      setMap(null)
      setShown(null)
      setNotice(null)
      setPicker(null)
      return
    }
    // The map first, so a selection that waited for sign-in lands on it.
    const res = await getJson<SiteMap>("/api/map")
    if (res.ok) setMap(res.body)
    setSession(next)
  })

  // A deep-linked tag, or one received before sign-in, once the map is in.
  useEffect(() => {
    if (!signedIn || !map || !pending.current) return
    const tag = pending.current
    pending.current = null
    void show(tag)
  }, [signedIn, map, show])

  const area = map && shown ? map.areas.find((a) => a.id === shown.asset.area) : null
  const kpis = area ?? (map ? sum(map) : null)

  return (
    <div className="flex h-full flex-col bg-bg" data-testid="falkor">
      <span className="sr-only" data-testid="auth-state">
        {signedIn ? `Signed in as ${session.displayName}` : "Signed out"}
      </span>
      {/* One line at any panel width: the project name and the search give up room; nothing wraps. */}
      <header className="flex h-10 shrink-0 items-center gap-3 border-b border-line px-3 whitespace-nowrap">
        <div className="flex min-w-0 items-center gap-2">
          <span className="grid size-5 shrink-0 place-items-center rounded-[5px] bg-fg/90 text-[10px] font-bold text-bg" aria-hidden>
            S
          </span>
          <span className="shrink-0 font-medium tracking-tight">Surface</span>
          <span className="shrink-0 text-faint-fg">/</span>
          <span className="min-w-0 truncate text-muted-fg" title={PROJECT}>
            {PROJECT}
          </span>
        </div>
        <div className="mx-auto w-[440px] min-w-44 shrink-[2]">{signedIn && <TagSearch onPick={(tag, alias) => void pick(tag, alias)} />}</div>
        <div className="flex shrink-0 items-center justify-end gap-2 text-muted-fg">
          {signedIn && (
            <>
              <span className="max-w-36 truncate" title={session.displayName}>
                {session.displayName}
              </span>
              <button type="button" onClick={signOut} aria-label="Sign out" data-guide="sign-in" className="grid size-7 shrink-0 place-items-center rounded-md hover:bg-hover hover:text-fg active:scale-[0.96]">
                <LogOut className="size-3.5" aria-hidden />
              </button>
            </>
          )}
        </div>
      </header>
      <div className="flex min-h-0 flex-1">
        <nav aria-label="Surface" className="flex w-48 shrink-0 flex-col border-r border-line px-2 py-3">
          {NAV.map((section) => (
            <div key={section.group} className="mb-4">
              <p className="px-2 pb-1 text-[11px] text-faint-fg">{section.group}</p>
              {section.items.map((item) => (
                <span
                  key={item.label}
                  aria-current={"active" in item ? "page" : undefined}
                  className={`flex h-7 items-center gap-2 rounded-md px-2 whitespace-nowrap ${"active" in item ? "bg-hover text-fg" : "text-muted-fg"}`}
                >
                  <item.icon className="size-3.5" aria-hidden />
                  {item.label}
                </span>
              ))}
            </div>
          ))}
          <div className="mt-auto">
            <p className="px-2 pb-1 text-[11px] text-faint-fg">Support</p>
            <span className="flex h-7 items-center gap-2 px-2 text-muted-fg">
              <Settings className="size-3.5" aria-hidden /> Settings
            </span>
            <span className="flex h-7 items-center gap-2 px-2 text-muted-fg">
              <CircleHelp className="size-3.5" aria-hidden /> Help center
            </span>
          </div>
        </nav>
        {!signedIn || !map ? (
          <div className="grid flex-1 place-items-center">
            <div className="flex flex-col items-center gap-3 text-center">
              <p className="text-[14px] font-medium">Sign in to Surface</p>
              <p className="max-w-64 text-muted-fg">Search tags across the asset register and see them on the site map.</p>
              <button type="button" onClick={signIn} data-guide="sign-in" className="h-8 rounded-md bg-fg px-4 font-medium text-bg transition-transform active:scale-[0.97]">
                Sign in
              </button>
              {signInError && <p className="text-red">{signInError}</p>}
            </div>
          </div>
        ) : (
          <Tabs value={view} onValueChange={(v) => v && setView(v as MapView["id"])} className="flex min-w-0 flex-1 flex-col">
            <div className="@container flex h-9 shrink-0 items-end justify-between gap-4 border-b border-line px-3 whitespace-nowrap">
              <TabsList aria-label="Views" className="flex min-w-0 gap-4">
                {map.views.map((v) => (
                  <TabsTab
                    key={v.id}
                    value={v.id}
                    data-testid={`view-${v.id}`}
                    title={v.title}
                    className="-mb-px min-w-0 truncate border-b-2 border-transparent pb-2 text-muted-fg outline-none hover:text-fg focus-visible:text-fg data-selected:border-fg data-selected:text-fg"
                  >
                    {v.title}
                  </TabsTab>
                ))}
              </TabsList>
              <span className="hidden shrink-0 pb-2 text-[11px] text-faint-fg @md:inline">Register data {map.source.dataDate}</span>
            </div>
            <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-auto p-3">
              {kpis && (
                <section aria-label="Key figures" className="grid shrink-0 grid-cols-4 gap-3" data-testid="kpis">
                  <Kpi label={area ? `Tags in ${area.id}` : "Tags in register"} value={kpis.tags} />
                  <Kpi label="Open check sheets" value={kpis.openWork} />
                  <Kpi label="Blocked check sheets" value={kpis.blockedWork} tone={kpis.blockedWork ? "red" : undefined} />
                  <Kpi label="No model object" value={kpis.noModelObject} tone={kpis.noModelObject ? "amber" : undefined} />
                </section>
              )}
              <div className="grid min-h-[300px] flex-1 grid-cols-[minmax(0,1fr)_300px] gap-3">
                <div className="relative min-h-0 overflow-hidden rounded-lg border border-line bg-surface">
                  {map.views.map((v) => (
                    <TabsPanel key={v.id} value={v.id} className="h-full">
                      {v.id === view && (
                        <SiteMapView
                          map={map}
                          view={v}
                          pinned={shown?.placement ? { tag: shown.asset.tag, area: shown.asset.area, placement: shown.placement } : null}
                          onPick={(tag) => void pick(tag, null)}
                        />
                      )}
                    </TabsPanel>
                  ))}
                  <div className="pointer-events-none absolute inset-x-3 top-3 flex flex-col items-start gap-2">
                    {notice && <Notice text={notice} onDismiss={() => setNotice(null)} />}
                    {picker && <Picker alias={picker.alias} tags={picker.tags} onPick={(tag) => void pick(tag, picker.alias)} />}
                  </div>
                </div>
                <AssetCard shown={shown} onFly={(tag) => broadcast({ kind: "tag", id: TagId.parse(tag) })} />
              </div>
              <WorkTable asset={shown?.asset ?? null} dataDate={map.source.dataDate} />
            </div>
          </Tabs>
        )}
      </div>
    </div>
  )
}

/** What the server says about a tag; an alias of exactly one tag stands for that tag. */
async function resolve(text: string) {
  const res = await getJson<Lookup>(`/api/assets/${encodeURIComponent(text)}`)
  if (!res.ok || res.body.kind !== "alias" || res.body.tags.length !== 1) return { ...res, alias: null }
  const alias = res.body.alias
  return { ...(await getJson<Lookup>(`/api/assets/${encodeURIComponent(res.body.tags[0]!.tag)}`)), alias }
}

function sum(map: SiteMap) {
  return map.areas.reduce(
    (t, a) => ({ tags: t.tags + a.tags, openWork: t.openWork + a.openWork, blockedWork: t.blockedWork + a.blockedWork, noModelObject: t.noModelObject + a.noModelObject }),
    { tags: 0, openWork: 0, blockedWork: 0, noModelObject: 0 }
  )
}

function Kpi({ label, value, tone }: { label: string; value: number; tone?: "red" | "amber" }) {
  return (
    <div className="rounded-lg border border-line bg-surface px-3 py-2">
      <p className="text-[11px] text-muted-fg">{label}</p>
      <p className={`text-[18px] font-medium tabular-nums ${tone === "red" ? "text-red" : tone === "amber" ? "text-amber" : "text-fg"}`}>{value.toLocaleString("en")}</p>
    </div>
  )
}
