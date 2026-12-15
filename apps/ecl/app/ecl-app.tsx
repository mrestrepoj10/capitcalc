"use client"

import { TagId, type PanelStatus, type SelectionTarget } from "@capitcalc/contract"
import { useHydrated, usePanel, usePopupSignIn, type SelectResult, type SessionView } from "@capitcalc/pims-ui"
import { Tabs, TabsList, TabsPanel, TabsTab } from "@ui-sdk/react/tabs"
import { LogOut, X } from "lucide-react"
import { useCallback, useEffect, useRef, useState } from "react"

import { AttributeDetail, AttributeTable, ClassHeader, ClassList, Overview, TagTable, type TagContext } from "@/app/library"
import { getJson } from "@/lib/fetch"
import { SIGNIN_MESSAGE } from "@/lib/signin"
import type { ApplicableTag, Library, TagLookup } from "@/lib/types"

/** What a deep link opens first. */
export type Opening = { kind: "class" | "tag"; id: string }

type Tab = "attributes" | "tags"

/** A tag the shared context is about, with the attribute in question. */
type Kept = { tag: string; attribute: string | null }

export function EclApp({
  shellOrigin,
  initialSession,
  initialLibrary,
  opening,
}: {
  shellOrigin: string | null
  initialSession: SessionView
  initialLibrary: Library | null
  opening: Opening | null
}) {
  const hydrated = useHydrated()
  const [session, setSession] = useState(initialSession)
  const [library, setLibrary] = useState(initialLibrary)
  const [open, setOpen] = useState<string | null>(opening?.kind === "class" ? opening.id : null)
  const [attribute, setAttribute] = useState<string | null>(null)
  /** The attribute the shared context is about (RFP 3.4: the tag supplemented by the attribute), by its library key. */
  const [contextAttribute, setContextAttribute] = useState<string | null>(null)
  const [tab, setTab] = useState<Tab>("attributes")
  const [context, setContext] = useState<TagContext | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [filter, setFilter] = useState("")
  const [tags, setTags] = useState<Record<string, ApplicableTag[]>>({})
  const signedIn = session.state === "signed-in"
  const turn = useRef(0)
  /** The context this panel last showed; a new session opens on it again. */
  const held = useRef<Kept | null>(null)
  /** What to open once signed in, and the ack of it the shell is still waiting for. */
  const pending = useRef<(Kept & { settle?: (result: SelectResult) => void }) | null>(opening?.kind === "tag" ? { tag: opening.id, attribute: null } : null)

  const status: PanelStatus = {
    auth: signedIn ? { state: "signed-in", persona: { displayName: session.displayName } } : { state: "signed-out" },
    health: "ok",
  }

  const openClass = useCallback((id: string) => {
    setOpen(id)
    setAttribute(null)
    setNotice(null)
  }, [])

  /** A tag from anywhere: open the class that applies to it, with the tag as context, and the attribute in question open. */
  const openTag = useCallback(async (text: string, about: string | null): Promise<SelectResult> => {
    const mine = ++turn.current
    held.current = { tag: text, attribute: about }
    const res = await getJson<TagLookup>(`/api/tags/${encodeURIComponent(text)}`)
    if (mine !== turn.current) return { handled: false, reason: "a later selection replaced this one" }
    if (!res.ok) return { handled: false, reason: res.error }
    const found = res.body
    if (found.kind === "unknown") {
      setNotice(`No class applies to ${found.text}: the tag is not in the class library's applicability list.`)
      return { handled: false, reason: `no class applies to ${found.text}; it is not in the ECL applicability list` }
    }
    setContext({ tag: found.tag, description: found.description, classId: found.classId })
    setOpen(found.classId)
    setAttribute(about)
    setContextAttribute(about)
    setTab("attributes")
    setNotice(null)
    return { handled: true }
  }, [])

  const { broadcast } = usePanel({
    id: "ecl",
    title: "ECL",
    shellOrigin,
    status,
    onSelect: (target: SelectionTarget, selection) => {
      if (target.kind !== "tag") return { handled: false, reason: `ECL opens a class by tag; a ${target.kind} spans many classes` }
      if (!signedIn) {
        // Acked once a sign-in has opened it, so the shell's ack says what this panel shows.
        pending.current?.settle?.({ handled: false, reason: "a later selection replaced this one" })
        return new Promise((settle) => (pending.current = { tag: target.id, attribute: selection.attribute ?? null, settle }))
      }
      return openTag(target.id, selection.attribute ?? null)
    },
    onClear: () => {
      turn.current++
      pending.current?.settle?.({ handled: false, reason: "the context was cleared before a sign-in" })
      pending.current = held.current = null
      setContext(null)
      setContextAttribute(null)
      setOpen(null)
      setAttribute(null)
      setNotice(null)
    },
  })

  const { signIn, signOut, error: signInError } = usePopupSignIn(SIGNIN_MESSAGE, async (next) => {
    if (next.state === "signed-out") {
      // The shell still holds the context: whoever signs in next opens on it.
      pending.current ??= held.current
      setSession(next)
      setLibrary(null)
      setContext(null)
      setNotice(null)
      setTags({})
      return
    }
    // The library first, so a selection that waited for sign-in lands on it.
    const res = await getJson<Library>("/api/library")
    if (res.ok) setLibrary(res.body)
    setSession(next)
  })

  // A deep-linked tag, or one received before sign-in, once the library is in.
  useEffect(() => {
    if (!signedIn || !library || !pending.current) return
    const { tag, attribute: about, settle } = pending.current
    pending.current = null
    void openTag(tag, about).then((result) => settle?.(result))
  }, [signedIn, library, openTag])

  // A class's tags, the first time its tag list is shown.
  useEffect(() => {
    if (tab !== "tags" || !open || tags[open]) return
    void getJson<ApplicableTag[]>(`/api/classes/${encodeURIComponent(open)}/tags`).then((res) => {
      if (res.ok) setTags((t) => ({ ...t, [open]: res.body }))
    })
  }, [tab, open, tags])

  const cls = library?.classes.find((c) => c.id === open) ?? null
  const attr = cls?.attributes.find((a) => a.key === attribute) ?? null

  return (
    <div className="flex h-full flex-col" data-testid="ecl">
      <span className="sr-only" data-testid="auth-state">
        {signedIn ? `Signed in as ${session.displayName}` : "Signed out"}
      </span>
      <header className="flex h-9 shrink-0 items-center gap-3 border-b border-border px-3">
        <span className="font-semibold tracking-tight">ECL</span>
        <span className="text-muted-foreground">Engineering Class Library</span>
        {library && (
          <span className="rounded-[3px] border border-border-strong px-1.5 font-mono text-[11px] leading-[18px] text-muted-foreground" data-testid="library-version">
            {library.version}
          </span>
        )}
        <div className="ml-auto flex items-center gap-2 text-muted-foreground">
          {signedIn && (
            <>
              <span>{session.displayName}</span>
              <span className="rounded-[3px] bg-muted px-1.5 text-[11px] leading-[18px]">Read only</span>
              <button type="button" onClick={signOut} aria-label="Sign out" className="grid size-6 place-items-center rounded-[4px] transition-transform duration-150 hover:bg-muted hover:text-foreground active:scale-[0.96]">
                <LogOut className="size-3.5" aria-hidden />
              </button>
            </>
          )}
        </div>
      </header>
      {!signedIn || !library ? (
        <div className="grid flex-1 place-items-center bg-rail">
          <div className="flex flex-col items-center gap-3 text-center">
            <p className="text-[14px] font-semibold">Sign in to the class library</p>
            <p className="max-w-72 text-muted-foreground">Equipment classes and the attributes each one requires.</p>
            {/* Enabled once hydrated: a click on the server-rendered button would open no sign-in window. */}
            <button type="button" onClick={signIn} disabled={!hydrated} className="h-7 rounded-[4px] bg-foreground px-4 font-medium text-background transition-transform duration-150 active:scale-[0.97] disabled:opacity-60">
              Sign in
            </button>
            {signInError && <p className="text-warn">{signInError}</p>}
          </div>
        </div>
      ) : (
        <div className="flex min-h-0 flex-1">
          <ClassList library={library} open={open} contextClass={context?.classId ?? null} filter={filter} onFilter={setFilter} onOpen={openClass} />
          <div className="@container flex min-w-0 flex-1 flex-col">
            {notice && (
              <div className="flex shrink-0 items-center gap-2 border-b border-border bg-warn-tint px-4 py-1.5 text-warn" role="status" data-testid="notice">
                <span className="flex-1">{notice}</span>
                <button type="button" onClick={() => setNotice(null)} aria-label="Dismiss" className="grid size-5 place-items-center rounded-[3px] hover:bg-background/60">
                  <X className="size-3" aria-hidden />
                </button>
              </div>
            )}
            {!cls ? (
              <Overview library={library} />
            ) : (
              <Tabs value={tab} onValueChange={(v) => v && setTab(v as Tab)} className="flex min-h-0 flex-1 flex-col">
                <ClassHeader cls={cls} context={context} />
                <TabsList aria-label="Class" className="flex shrink-0 gap-4 border-b border-border px-4">
                  {(
                    [
                      ["attributes", "Required attributes", cls.attributes.length],
                      ["tags", "Tags of this class", cls.tags],
                    ] as const
                  ).map(([value, label, n]) => (
                    <TabsTab
                      key={value}
                      value={value}
                      data-testid={`tab-${value}`}
                      className="-mb-px flex h-8 items-center gap-1.5 border-b-2 border-transparent text-muted-foreground outline-none hover:text-foreground focus-visible:text-foreground data-selected:border-foreground data-selected:text-foreground"
                    >
                      {label}
                      <span className="rounded-[3px] bg-muted px-1 text-[11px] tabular-nums">{n}</span>
                    </TabsTab>
                  ))}
                </TabsList>
                <TabsPanel value="attributes" className="flex min-h-0 flex-1 flex-col overflow-auto">
                  <AttributeTable cls={cls} selected={attribute} context={context?.classId === cls.id ? contextAttribute : null} onSelect={setAttribute} />
                  {attr ? (
                    <AttributeDetail attribute={attr} library={library} cls={cls} onOpen={openClass} />
                  ) : (
                    <p className="px-4 py-2 text-faint-foreground">Select an attribute for its basis and the other classes that require it.</p>
                  )}
                </TabsPanel>
                <TabsPanel value="tags" className="min-h-0 flex-1 overflow-auto">
                  <TagTable
                    tags={tags[cls.id] ?? null}
                    context={context?.tag ?? null}
                    onPick={(t) => {
                      setContext({ tag: t.tag, description: t.description, classId: cls.id })
                      setContextAttribute(null)
                      held.current = { tag: t.tag, attribute: null }
                      broadcast({ kind: "tag", id: TagId.parse(t.tag) })
                    }}
                  />
                </TabsPanel>
              </Tabs>
            )}
            <footer className="mt-auto flex h-6 shrink-0 items-center gap-3 border-t border-border px-4 text-[11px] text-faint-foreground">
              <span className="tabular-nums">{library.classes.length} classes</span>
              <span className="tabular-nums">{library.classes.reduce((n, c) => n + c.attributes.length, 0)} required attributes</span>
              <span>Data date {library.source.dataDate}</span>
            </footer>
          </div>
        </div>
      )}
    </div>
  )
}
