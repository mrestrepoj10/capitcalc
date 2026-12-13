"use client"

import type { SelectionTarget } from "@capitcalc/contract"
import { Tag, X } from "lucide-react"
import { useId, useMemo, useState, type ReactNode, type Ref, type RefObject } from "react"

import { Tip } from "@/app/tip"
import { search, type Hit, type Result, type TagIndex } from "@/lib/search"

export interface Pill {
  key: number
  /** Null for text that matched nothing: kept as a dashed pill, never broadcast. */
  target: SelectionTarget | null
  text: string
  /** The alias the tag was resolved from, kept as the pill's chain. */
  via?: string
}

const VISIBLE_ROWS = 7

/**
 * A pill enters once, when it is committed with the pointer (180 ms from scale 0.94). Decided
 * at mount, so a later click elsewhere never replays it on the pills already there.
 */
const entered = new WeakSet<Element>()
function enter(el: HTMLSpanElement | null) {
  if (!el || entered.has(el)) return
  entered.add(el)
  if (document.documentElement.dataset.input === "key" || matchMedia("(prefers-reduced-motion: reduce)").matches) return
  el.animate({ opacity: [0, 1], transform: ["scale(0.94)", "none"] }, { duration: 180, easing: "cubic-bezier(0.23, 1, 0.32, 1)" })
}

function highlight(text: string, q: string): ReactNode {
  const i = text.indexOf(q)
  if (!q || i < 0) return text
  return (
    <>
      {text.slice(0, i)}
      <em>{q}</em>
      {text.slice(i + q.length)}
    </>
  )
}

/**
 * The tag command bar. Typed text is resolved against the backbone as you type: one match
 * gets a yellow box behind it, several a grey one. Enter broadcasts the selected match to
 * every panel and keeps it as a pill; an alias keeps its chain. Text with no match becomes a
 * dashed pill and nothing is broadcast.
 */
export function CommandBar({
  ref,
  inputRef,
  index,
  indexError,
  pills,
  active,
  audience,
  onCommit,
  onPick,
  onDrop,
}: {
  ref: Ref<HTMLDivElement>
  inputRef: RefObject<HTMLInputElement | null>
  index: TagIndex | null
  indexError: boolean
  pills: Pill[]
  active: SelectionTarget | null
  audience: number
  onCommit: (hit: Hit | null, text: string) => void
  onPick: (pill: Pill) => void
  onDrop: (pill: Pill) => void
}) {
  const [text, setText] = useState("")
  const [focused, setFocused] = useState(false)
  const [sel, setSel] = useState(0)
  const listId = useId()
  const result: Result = useMemo(() => (index ? search(index, text) : { kind: "empty", q: "", hits: [] }), [index, text])
  const rows = result.hits.slice(0, VISIBLE_ROWS)
  const open = focused && result.kind !== "empty"
  const selected = Math.min(sel, Math.max(0, rows.length - 1))

  const commit = (i = selected) => {
    if (result.kind === "empty") return
    if (result.kind === "none") onCommit(null, text)
    else onCommit(rows[i] ?? null, text)
    setText("")
    setSel(0)
  }

  const isActive = (p: Pill) => !!p.target && !!active && p.target.kind === active.kind && p.target.id === active.id

  return (
    <div className="cmdwrap" ref={ref} data-testid="command-bar">
      <div
        className="cmd"
        onMouseDown={(e) => {
          if (!(e.target as HTMLElement).closest("button, input")) {
            e.preventDefault()
            inputRef.current?.focus()
          }
        }}
      >
        <span className="cmd-glyph" aria-hidden>
          <Tag size={15} />
        </span>
        <div className="pills" data-testid="pills">
          {pills.map((p) => {
            const on = isActive(p)
            return (
              <span key={p.key} ref={enter} className={`pill${on ? " on" : ""}${p.target ? "" : " miss"}`} data-testid="pill" data-active={on || undefined}>
                <span className="k">{p.target ? (p.target.kind === "tag" ? "tag" : p.target.kind) : "no match"}</span>
                {p.via && (
                  <>
                    <span className="chain">{p.via}</span>
                    <span className="arrow" aria-label="resolves to">
                      →
                    </span>
                  </>
                )}
                {p.target ? (
                  <Tip label={on ? "The shared context" : "Make this the shared context again"}>
                    <button className="v" type="button" onClick={() => !on && onPick(p)}>
                      {p.text}
                    </button>
                  </Tip>
                ) : (
                  <Tip label="Not in the backbone. Nothing was broadcast.">
                    <button type="button" className="v tipped">
                      {p.text}
                    </button>
                  </Tip>
                )}
                {/* The active pill keeps its remove slot, empty, so picking a pill moves no pill: only the yellow moves. */}
                <button className="x" type="button" aria-label={`Remove ${p.text}`} disabled={on} aria-hidden={on || undefined} tabIndex={on ? -1 : undefined} onClick={() => onDrop(p)}>
                  <X size={10} />
                </button>
              </span>
            )
          })}
        </div>
        <div className="cmd-field">
          <div className="cmd-mirror" aria-hidden>
            {result.kind === "one" ? <mark>{text}</mark> : result.kind === "many" ? <mark className="many">{text}</mark> : text}
          </div>
          <input
            ref={inputRef}
            value={text}
            placeholder={indexError ? "Search is unavailable: the backbone did not answer" : "Tag or alias"}
            spellCheck={false}
            autoComplete="off"
            role="combobox"
            aria-label="Tag command bar"
            aria-expanded={open}
            aria-controls={listId}
            aria-activedescendant={open && rows.length ? `${listId}-${selected}` : undefined}
            data-testid="command-input"
            data-resolved={result.kind}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            onChange={(e) => {
              setText(e.target.value)
              setSel(0)
            }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                setSel(Math.min(rows.length - 1, selected + 1))
                e.preventDefault()
              } else if (e.key === "ArrowUp") {
                setSel(Math.max(0, selected - 1))
                e.preventDefault()
              } else if (e.key === "Enter") {
                commit()
                e.preventDefault()
              } else if (e.key === "Escape") {
                setText("")
                e.currentTarget.blur()
              } else if (e.key === "Backspace" && !text) {
                const last = [...pills].reverse().find((p) => !isActive(p))
                if (last) onDrop(last)
              }
            }}
          />
        </div>
        <span className="cmd-hint" aria-hidden>
          <kbd>/</kbd>
        </span>
      </div>
      <div className="pop cmd-pop" role="listbox" id={listId} aria-label="Matches" data-hidden={open ? undefined : ""} data-resolved={result.kind} data-testid="command-results">
        {result.kind === "one" && (
          <div className="pop-head">
            {rows[0]?.alias ? (
              <>
                <b>Alias resolved.</b> {rows[0].alias.kind} of one tag.
              </>
            ) : (
              <b>Exact tag.</b>
            )}
          </div>
        )}
        {result.kind === "many" && (
          <div className="pop-head">
            <b>
              {result.hits.length}
              {result.hits.length >= 50 ? "+" : ""} matches
            </b>{" "}
            for “{text.trim()}”. Pick one.
            <span className="hold">
              <i />
              Nothing broadcast yet
            </span>
          </div>
        )}
        {result.kind === "none" && (
          <div className="pop-head">
            <b>No tag or alias matches.</b>
            <span className="hold">
              <i />
              Nothing will be broadcast
            </span>
          </div>
        )}
        {rows.map((h, i) => (
          <div
            key={`${h.entry.tag}-${h.alias?.text ?? ""}`}
            id={`${listId}-${i}`}
            className="opt"
            role="option"
            aria-selected={i === selected}
            data-testid="command-option"
            onMouseDown={(e) => {
              e.preventDefault()
              commit(i)
            }}
            onMouseMove={() => i !== selected && setSel(i)}
          >
            <span className="t">{highlight(h.entry.tag, result.q)}</span>
            <span className="d">
              {h.alias ? (
                <>
                  <span className="via mono">{highlight(h.alias.text, result.q)}</span> → {h.alias.kind.toLowerCase()}, {h.alias.source}
                </>
              ) : (
                (h.entry.subsystem ?? "")
              )}
            </span>
            <span className="m">
              {h.alias ? (
                <Tip label={h.alias.method ?? undefined}>
                  <button type="button" tabIndex={-1} className={`prov tipped ${h.alias.provenance}`} data-testid="provenance">
                    {h.alias.provenance}
                    {h.alias.provenance === "inferred" ? ` ${h.alias.confidence.toFixed(2)}` : ""}
                  </button>
                </Tip>
              ) : (
                <span>{h.entry.subsystem?.split(" ")[0]}</span>
              )}
            </span>
          </div>
        ))}
        <div className="pop-foot">
          {result.kind === "none" ? (
            <>
              <span>
                <kbd>↵</kbd> keep as an unmatched pill
              </span>
              <span>
                <kbd>esc</kbd> clear
              </span>
            </>
          ) : (
            <>
              <span>
                <kbd>↵</kbd> broadcast to {audience} panels
              </span>
              <span>
                <kbd>↑</kbd>
                <kbd>↓</kbd> move
              </span>
              <span>
                <kbd>esc</kbd> close
              </span>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
