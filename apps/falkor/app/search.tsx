"use client"

import { useAsyncOptions } from "@ui-sdk/react/async-options"
import { Combobox, ComboboxContent, ComboboxEmpty, ComboboxInput, ComboboxItem, ComboboxList, ComboboxStatus } from "@ui-sdk/react/combobox"
import { Search } from "lucide-react"
import { useEffect, useRef, useState } from "react"

import type { SearchHit } from "@/lib/types"

type Option = SearchHit & { value: string; label: string }

const ALIAS_TYPE: Record<string, string> = {
  pid_tag: "P&ID tag",
  vendor_tag: "vendor tag",
  legacy_tag: "legacy tag",
  completions_tag: "completions tag",
}

async function find(query: string, { signal }: { signal: AbortSignal }): Promise<Option[]> {
  if (query.trim().length < 2) return []
  const res = await fetch(`/api/search?q=${encodeURIComponent(query.trim())}`, { credentials: "include", signal })
  if (!res.ok) throw new Error("search failed")
  const hits = (await res.json()) as SearchHit[]
  return hits.map((h) => ({ ...h, value: `${h.tag}|${h.via?.alias ?? ""}`, label: h.tag }))
}

/** The global tag search: a tag or any of its aliases; choosing a row makes its tag the context. */
export function TagSearch({ onPick }: { onPick: (tag: string, alias: string | null) => void }) {
  const hits = useAsyncOptions(find, { debounce: 120 })
  const [query, setQuery] = useState("")
  const input = useRef<HTMLInputElement>(null)

  // "/" or Ctrl/Cmd+K focuses the search, as in the product.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLElement && e.target.closest("input, textarea")
      if ((e.key === "/" && !typing) || (e.key.toLowerCase() === "k" && (e.metaKey || e.ctrlKey))) {
        e.preventDefault()
        input.current?.focus()
      }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [])

  return (
    <Combobox
      items={hits.items}
      filter={false}
      status={hits.status}
      value={null}
      query={query}
      onQueryChange={(next) => {
        setQuery(next)
        hits.setQuery(next)
      }}
      onValueChange={(next) => {
        if (typeof next !== "string") return
        const [tag, alias] = next.split("|")
        setQuery("")
        hits.setQuery("")
        input.current?.blur()
        onPick(tag!, alias || null)
      }}
    >
      <div className="relative w-full">
        <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-faint-fg" aria-hidden />
        <ComboboxInput
          ref={input}
          aria-label="Search tags"
          placeholder="Search tags and aliases"
          data-testid="falkor-search"
          data-guide="search"
          className="h-7 w-full rounded-md border border-line bg-raised pr-12 pl-8 font-mono text-[12px] text-fg outline-none placeholder:font-sans placeholder:text-faint-fg focus:border-line-strong focus-visible:ring-1 focus-visible:ring-ctx/60"
        />
        <kbd className="pointer-events-none absolute top-1/2 right-2 -translate-y-1/2 rounded border border-line px-1 font-sans text-[10px] text-faint-fg">Ctrl K</kbd>
      </div>
      <ComboboxContent className="z-50 w-(--anchor-width) origin-(--transform-origin) overflow-hidden rounded-md border border-line-strong bg-raised p-1 shadow-(--shadow-pop) transition-[opacity,scale] duration-150 data-ending-style:scale-[0.98] data-ending-style:opacity-0 data-starting-style:scale-[0.98] data-starting-style:opacity-0 motion-reduce:transition-none">
        <ComboboxStatus className="px-2 py-1 text-[11px] text-faint-fg">
          {(state) => (state.status === "error" ? "Search is unavailable." : state.loading ? "Searching…" : `${state.count} ${state.count === 1 ? "match" : "matches"}`)}
        </ComboboxStatus>
        <ComboboxEmpty className="px-2 py-1.5 text-muted-fg">
          {(state) => (state.empty && !state.loading && state.query.trim().length >= 2 ? `No tag or alias matches “${state.query}”.` : null)}
        </ComboboxEmpty>
        <ComboboxList className="max-h-72 overflow-auto">
          {(state) =>
            (state.items as Option[]).map((item) => (
              <ComboboxItem
                key={item.value}
                value={item.value}
                label={item.label}
                data-testid={`hit-${item.tag}`}
                data-alias={item.via?.alias}
                className="flex cursor-default items-center gap-2 rounded px-2 py-1.5 data-highlighted:bg-hover"
              >
                <span className="font-mono text-[12px] text-fg">{item.tag}</span>
                <span className="min-w-0 flex-1 truncate text-muted-fg">{item.description}</span>
                {item.via && (
                  <span className="shrink-0 text-[11px] text-faint-fg">
                    {ALIAS_TYPE[item.via.type] ?? "alias"} <span className="font-mono text-muted-fg">{item.via.alias}</span>
                  </span>
                )}
                <span className="shrink-0 rounded-sm bg-hover px-1 text-[10px] text-muted-fg">{item.area}</span>
              </ComboboxItem>
            ))
          }
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  )
}
