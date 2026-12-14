# capitcalc shell: visual system

The shell is quiet so the framed apps can be loud. Every rule below cites the reference it comes from. Token names match `design/mockups/_src/tokens.css`, which follows the structure of `ey-pilot/app/globals.css`.

References: **M-n** is principle n in `chevron-rfp/design/mobbin-references.md` (Vercel, Stripe, Linear, Cursor, Devin). **Emil** is the `emil:*` skills. **UI SDK** is ui-sdk.dev and its sink. **HI** is highlight-input.vercel.app.

## The one idea

The accent colour means one thing: **the shared context**. It appears on the active pill in the command bar, on the sync chip in every panel header, and on the selected object inside every framed app. It appears nowhere else. No button, link, badge or chart in the shell uses it. When a room sees yellow, it sees the tag that every panel agrees on.

## Colour

| Token | Hex | Use | Reference |
|---|---|---|---|
| `--background` | `#f7f7f8` | Ground behind menus and log zebra | ey-pilot light theme |
| `--card` | `#ffffff` | Every shell surface | M-1, M-2 |
| `--foreground` | `#0b0b0c` | Text, the primary button, focus ring | M-4 (Vercel and Cursor use black for primary) |
| `--muted` | `#f0f0f2` | Hover fill, switcher track | M-4 |
| `--muted-foreground` | `#5c5c66` | Metadata, 7.0:1 on white | M-5 |
| `--faint-foreground` | `#8b8b95` | Units, keyboard hints, 3.4:1, never for body text | M-5 |
| `--border` | `#e4e4e8` | Every hairline | M-1 |
| `--border-strong` | `#cfcfd6` | Input edges, neutral pill | M-3 |
| `--ctx` | `#ffe600` | The context. A fill on light: the active pill, an acked sync chip. The mark itself on dark: the 3D scene, Falkor Surface | see below |
| `--ctx-foreground` | `#0b0b0c` | Text and glyphs on a `--ctx` fill | ey-pilot `--brand-foreground` |
| `--ctx-edge` | ink at 55% | The hairline that holds a `--ctx` fill on light | ey-pilot `--brand-edge` |
| `--ctx-line` | `#0b0b0c` | A thin context mark on light: an outline | ey-pilot `--brand-line` |
| `--ctx-tint` | `--ctx` at 30% on white | Typed-token highlight | HI (tinted token with an edge) |

The context tokens live in one file, `packages/contract/src/context.css`, which every app imports. Changing the accent is one edit to `--ctx` there. The shell, the P&ID, the 3D Model and Falkor Surface derive every context mark from it; the 3D viewer reads `--ctx` from the page when it starts.
| `--ok` / tint / edge | `#1a7f4b` / `#e6f4ec` / `#b9dfc9` | Live source, signed in, acknowledged | M-4, Stripe badges |
| `--warn` / tint / edge | `#9a6200` / `#fdf3dc` / `#f0d696` | Read-only, held, inferred, gap | M-4 |
| `--bad` / tint / edge | `#c0271f` / `#fdecea` / `#f3c1bc` | No access, conflict, source down | M-4 |
| `--info` / tint / edge | `#1f5fbf` / `#e8f0fc` / `#bdd3f5` | Derived view | M-8 |

### Why yellow, and how it reads on light

The operator approved direction A with EY colours: the context accent is EY yellow `#ffe600`. It stays swappable from one token (above). Pass 2 had chosen magenta by elimination; that reasoning still names the risks yellow carries, and each one has a rule.

- **Yellow on white has almost no contrast** (1.2:1), so on a light ground yellow is never a line or text. It is a fill, held by an ink hairline (`--ctx-edge`), with ink text on it (`--ctx-foreground`). This is ey-pilot's light rule for `--brand`, `--brand-edge` and `--brand-line`. Thin marks on light (outlines, a waiting chip's ring, focus) are ink.
- **The sync must read from across a room.** A waiting chip is hollow, an ink ring on white; an acked chip is a yellow fill. Nothing thin is drawn in yellow.
- **On dark grounds yellow is the mark itself.** Falkor Surface pins, outlines and labels, and the 3D selection, are plain `--ctx`.
- **The model's structural steel is yellow.** The 3D selection is a lighter, purer yellow than the steel and sits on grey equipment, and the focus chip names the tag in yellow on dark. Watch this on a projector: if the highlighted pump does not separate from its frame, the scene needs its own treatment (ghosting the rest), not another hue.
- **Yellow is never a warning or a status.** Warnings stay amber (`--warn`, `#9a6200`), darker and browner than the accent, and always carry a word.

One accent plus three status hues plus one informational blue is the count M-4 found in all five products.

## Type

Geist for the shell, Geist Mono for machine data. Framed apps use their own fonts (Segoe UI or Arial for iPIMS and SDx, Tahoma for P6) so the eye separates shell from app before it reads a word.

| Token | Size | Use | Reference |
|---|---|---|---|
| `--t-11` | 11 px | Section labels, units, log detail | M-5 |
| `--t-12` | 12 px | Metadata, chips, the bottom bar, derived-panel rows | M-5 |
| `--t-13` | 13 px | Body and menu rows | M-5 |
| `--t-14` | 14 px | Reserved; nothing larger than 15 px exists in the shell | M-5 (Linear, Cursor and Devin have no large type) |

- Weight carries hierarchy: 400 body, 500 labels and values, 600 panel titles. (M-5)
- Mono marks machine data: tags, document numbers, origins, timestamps, latencies, payloads. (M-6)
- Every number that changes uses `tabular-nums` in a slot with a fixed minimum width: latency chips, message counts, p50 and p95. (Emil, fix-layout-shift)
- The scorecard's 26 px figures are the only large numerals, tracked at -0.02em. (Emil apple-design, tracking is size-specific)

## Space, shape, borders

| Thing | Value | Reference |
|---|---|---|
| Top bar | 48 px | M synthesis tokens |
| Panel header | 36 px, one strip: title, trust, sync chip, sign-in, two icon buttons | Cursor panel tab strip (5a) |
| Bottom bar, collapsed drawer | 36 px | Stripe Workbench (6a), shrunk |
| Register and findings rows | 28 px single line, 50 px two-line | M-7, with Stripe's 44 px rejected as too tall |
| Log rows | 24 px mono, faint zebra | Vercel logs (6b) |
| Controls | 28 px high, 24 px inside headers | M-3 |
| Radii | 3 px mark, 4 px badge and menu row, 6 px control and pill, 6 px menu and card | M-3, pulled one step squarer after ui-sdk.dev |
| Hairlines | 1 px `--border`. Panels sit edge to edge with a 1 px seam, no gutters, no shadows | M-1 |
| Shadow | `--shadow-pop` on menus, the command results and the context card only | M-2 |
| Splitter | 1 px line, 7 px hit area, the line darkens on hover | Mobbin Layout A |

Spacing steps are 2, 4, 6, 8, 10, 12, 14. Nothing in a header is further than 8 px from its neighbour.

## Status language

Status is a glyph plus a word, next to the thing it describes, never colour alone. (M-8)

| State | Where | Form |
|---|---|---|
| Live source | Panel header | Solid green dot, "Live source", solid 1 px edge |
| Derived | Panel header | Hollow blue ring, "Derived", what it was built from, age. Dashed edge. Click for run log and refresh |
| In sync | Sync chip | Yellow fill held by an ink hairline, the tag in mono, acknowledgement time in ms. "origin" on the panel that sent it |
| Held | Sync chip | Amber, the tag, "held". The panel is signed out or has no access, so the shell keeps the context for it |
| Signed in | Header, right | Initials, name, the right the app reports: Write, Read-only (amber), Approver, Viewer |
| Signed out | Header and body | Hollow "?" and "Signed out"; the app draws its own sign-in card |
| No access | Header and body | "No access" in red; the app draws its own refusal with who decided |
| Provenance | Alias rows, results | Small caps badge: PROVIDED solid, INFERRED 0.97 dashed amber |
| Finding class | Findings rows | Red square confirmed, amber dot gap, hollow ring uncertain, grey square not assessable, green dot cleared |

Dashed always means "not from the source as given": a derived view, an inferred link, an unmatched pill, an unused filter chip. (Stripe dashed filter chips, 2c)

Chrome stays put. Signed-out, no-access and empty states replace only the panel body. (M-10)

## Shell versus framed app

A source panel is another site. Three things make that legible without a "simulated" badge:

1. The shell header is Geist on white with hairlines. Directly under it the app's own top bar starts in the app's colour and font.
2. Derived panels (findings, material tracking) wear the shell's own look, because the workspace builds them. A reader can tell source from derived by style alone, then confirm it on the trust badge.
3. The only value the shell lends to an app is the context colour, carried in the contract. Each app paints it its own way: a row bar in the Omega grid, a hotspot outline on the P&ID, a bracket in the model, a cell edge on the datasheet.

## Motion

Tokens:

| Token | Value | Use |
|---|---|---|
| `--ease-out` | `cubic-bezier(0.23, 1, 0.32, 1)` | Anything entering, leaving or answering the user |
| `--ease-in-out` | `cubic-bezier(0.77, 0, 0.175, 1)` | Things already on screen that move: the layout change, the switcher indicator, the camera |
| `--ease-drawer` | `cubic-bezier(0.32, 0.72, 0, 1)` | The bottom drawer |
| `--d-press` | 120 ms | `scale(0.97)` on every pressable |
| `--d-pop` | 150 ms | Menus, command results, context card, in-app context marks |
| `--d-pill` | 180 ms | A pill entering |
| `--d-layout` | 280 ms | The use-case layout change |
| `--d-drawer` | 320 ms | Drawer opening, the documented exception to 300 ms. It closes in 200 ms |
| `--d-camera` | 600 ms | Fly-to, which is the viewer's own move and not shell motion |

Rules, all from Emil:

- Only `transform`, `opacity` and `clip-path` animate. In-app context marks are overlays that fade, so no background colour ever tweens.
- Nothing starts from `scale(0)`. Entrances start at 0.94 to 0.985 with opacity 0.
- Menus and the context card grow from their trigger. The card's origin is the pointer.
- Exits are faster than entrances (100 ms against 150 ms).
- Hover styles sit behind `(hover: hover) and (pointer: fine)`.
- Anything started from the keyboard does not animate: pills committed with Enter, results opening as you type, use cases switched with 1 to 5. The page tracks the last input in `html[data-input]`, as ey-pilot does.
- `prefers-reduced-motion` removes the layout move and the camera glide. State still changes, with opacity only.
- Splitter drags are 1:1 with the pointer and never animate.

### Signature moment 1: the chips fill in ack order

Purpose: state indication. Four separate sites acknowledged one message, and the headers show the order they did it in. (2026-12-14: replaces the seam travel band, which fired on every selection, competed with each app's own selection colour and made a slow panel look like stutter.)

| Element | Role | Starts | Duration | Motion | Relationship |
|---|---|---|---|---|---|
| Sync chips, other panels | Lead | 0 ms, all at once | instant | Turn hollow: an ink ring, the new tag, "…" | Together |
| Each of those chips | Lead | On its own panel's context.ack | 120 ms | Fills yellow and shows its ms (fill opacity and text colour only) | Sequence on real events: the real ack order is the stagger |
| Sync chip, origin panel | Support | 0 ms | 120 ms | Fills, reads "from here" | Together with the hollow chips |
| In-app mark (row, hotspot, cell) | Support | With its app's ack | 150 ms | Overlay fades in | Together with its chip |
| 3D camera | Viewer's own | After its ack | 600 ms | Fly-to, then the bracket fades in | Sequence inside the viewer |
| Command bar pill | Static | 0 ms | none | Already yellow | |

What does not move: panel headers, panel bodies, the seams, the top bar, the bottom bar. No choreographed stagger: the order the chips fill in (the register in under 200 ms, the 3D model last) is measured, not designed.

Feel check: shot `docs/evidence/shell/02-sync-chips-filling-1920.png`, taken as the first chip fills: hollow and filled chips side by side, readable at projector distance.

### Stage changes: add, remove, replace

Purpose: spatial consistency and proof. The panel the presenter acts on moves; every other panel stays still, and its stillness is the "no other panel changed" evidence.

| Element | Role | Starts | Duration | Motion | Relationship |
|---|---|---|---|---|---|
| Panel put on stage | Lead | 0 ms | 200 ms | Opacity 0 to 1 and a clip opening from the seam it shares with the panel that made room (`--ease-out`) | Together with the survivors |
| Panels whose rect changes | Support | 0 ms | 280 ms | The layout move: translate plus clip from the current visual rect (`--ease-in-out`) | Together |
| Panel taken off stage | Support | 0 ms | 150 ms | Fades where it is, lifted out of the layout at once, then leaves the DOM with its frame | Together: its neighbours close over it while it fades |
| Replace, outgoing body | Support | 0 ms | 150 ms | Fades, same rect | |
| Replace, incoming body | Lead | On its panel.hello | 150 ms | Fades in | Sequence on a real event |
| Untouched panels and their frames | Static | | | | |

Reduced motion: rects snap; the arriving and leaving panels keep a 150 ms fade. Keyboard-made changes do not animate. Undo mid-fade turns back from where the panel is.

### Signature moment 2: the tag command bar

Purpose: feedback. The bar tells you what it understood before you commit.

- While you type, a recognised tag or alias gets a tinted box behind the text (HI). Yellow tint with an ink hairline means one exact match. Grey means several.
- Results hang under the bar and do not dim the page (Vercel Find menu, 3b, without its blur). First row is preselected. The footer prints the keys and says how many panels will receive the broadcast.
- Several matches: the header says "Nothing broadcast yet" in amber until you pick.
- An alias commits as a pill that keeps its chain: `NKS-P-69838 → SCS-P-2101B`, with PROVIDED or INFERRED and its confidence on the result row.
- No match: Enter keeps a dashed "no match" pill. Nothing is broadcast.
- A pill is three joined segments, kind, value, remove (Linear filter tokens, 3c). The active pill is a solid yellow fill with an ink edge and ink text. Earlier pills stay neutral and one click makes them the context again, which is how the demo flips between pump A and pump B.

| Element | Role | Starts | Duration | Motion |
|---|---|---|---|---|
| Typed-token highlight | Lead | on input | none | Appears with the keystroke |
| Results | Support | on input | none from keys, 150 ms from pointer | Scale 0.97 and fade, origin top left |
| Pill | Lead | on commit | none from keys, 180 ms from pointer | Scale 0.94 and fade, origin left |

### Signature moment 3: the layout changes

Purpose: spatial consistency. Panels that survive the switch travel to their new place, so nobody has to find the register again.

| Element | Role | Starts | Duration | Motion | Relationship |
|---|---|---|---|---|---|
| Surviving panels | Lead | 0 ms | 280 ms | Laid out at their final size, they travel by `translate` from where they were and are revealed by `clip-path: inset()` from the old rectangle's size. No scale, no dim | Together |
| Switcher indicator | Support | 0 ms | 280 ms | White plate slides by `clip-path` | Together, same curve |
| Leaving panels | Support | 0 ms | 120 ms | Fade out in place | Together |
| Entering panels | Support | 70 ms | 220 ms | Fade in, no scale | Overlaps the move |
| Splitters | Static | | | Hidden while panels travel, each panel carrying its own 1 px edge; drawn again at the end | |

No stagger between panels. Order carries no meaning here, so a stagger would only be delay (Emil choreograph). Total 290 ms.

The stage is white (`--card`) and the seams are drawn by the splitters, so a gap mid-flight is white, never a grey slab. A switch mid-move turns each panel from where it is (its running translate and clip). Keys 1 to 5 switch with no motion, in the shell or inside a panel, which names the key to the shell as a `shell.shortcut`. Under reduced motion panels do not travel; entering and leaving panels still fade.

Feel check: watch UC0 to UC3 at quarter speed with the 3D model loaded. No text should change size in any frame; frame-stepped captures are in `docs/evidence/shell/emil-pass-1/`.

### The drawer

The drawer is not a signature moment and it is the only thing that moves when it opens or closes. Opening, the sheet slides up over the stage (320 ms, `--ease-drawer`) and the stage makes room in one step once it lands; closing, the stage takes the room back at once and the sheet slides away over it (200 ms). The panels never animate. Toggled mid-slide, it turns around from where it is. From the keyboard or under reduced motion it opens and closes in place.
