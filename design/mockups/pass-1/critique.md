# Pass 1 critique

Three shell directions on the same panels and the same data. Each was judged at 1920x1080 and 1440x900, live and from the screenshots in `shots/`. Mobbin principles are M-1 to M-10 from `chevron-rfp/design/mobbin-references.md`. Emil rules are from the `emil:*` skills.

Shared across all three: the four UC0 panels, the panel header (title, trust badge, sync chip, sign-in, two icon buttons), the pill grammar, the collapsed bottom bar, and the magenta context colour.

## A. Seams

Edge-to-edge tiles split by hairlines. One 48 px top bar holds the mark, the use-case switcher, the command bar and two buttons. On sync, the seams between panels light up from the origin.

| Against | Verdict |
|---|---|
| M-1 hairlines, not boxes | Meets it exactly. One 1 px line between panes, no gutters |
| M-2 elevation only for floats | Meets it. No shadow at rest |
| M-3 small radii | 6 px maximum. Closest of the three to ui-sdk.dev |
| M-9 visible tokens | Pills and the switcher sit on one line with the bar, so context and use case read left to right as one sentence |
| Pixels for panels | 996 of 1080 px tall, full width. The most of the three |
| Emil: cut moving parts | Fails. Seams, a header underline and the chip all fire. The underline repeats what the seams say |
| Emil: under 300 ms | Fails as built. Seams ran 460 ms |
| 1440 px | Switcher labels drop to "UC0" to "UC4". Names survive only in tooltips |

The seam travel is the one idea here that no reference product has. It also tells the truth about the architecture: the lines between panels are where the messages cross.

## B. Cards

Rounded panels with 8 px gutters on a grey canvas. A left rail carries the use cases as icon buttons. The command bar floats at the top centre. On sync, each card's border rings in turn.

| Against | Verdict |
|---|---|
| M-1 | Breaks it on purpose (Linear's variant). In a four-panel layout that already contains four apps' own chrome, the gutters add a fifth layer of boxes |
| M-3 | 10 to 12 px radii around a P6 screen or an Omega grid look like screenshots on a mood board, not like live apps |
| Pixels for panels | Loses the 84 px rail, a 56 px strip for the bar, and the gutters. About 10% fewer panel pixels than A at 1920, and 13% at 1440 (computed from the layout sizes) |
| Use-case switcher | Icon over a 10.5 px label. "Completions" fits only after widening the rail. Weakest legibility of the three |
| Signature 1 | A ring flash is what every focus state looks like. It does not say "travelled" |
| Emil: popover and press details | Same as A, fine |
| In its favour | Cards do make "these are separate applications" obvious at a glance |

## C. Spine

A 316 px left column holds the command bar, a pinned tag card (aliases, systems, critical attributes, vendor, documents by type) and the use cases as a list. Panels tile to the right with hairlines.

| Against | Verdict |
|---|---|
| RFP 3.1 "source applications themselves rather than substitute interfaces" | Risk. A permanent shell-rendered summary of register values is the thing the RFP warns against. It can also disagree with the live panel after an edit until the backbone refreshes |
| RFP 3.1 right-click | The tag card is the right content. It belongs on right-click, where the RFP asks for it |
| Pixels for panels | The column costs 16% of the width at 1920 and 22% at 1440, all the time. Net of the top bar it saves, that is about 12% and 17% fewer panel pixels than A (computed) |
| Signature 2 | Pills stack in a narrow column and the bar stops reading as a bar |
| Signature 3 | The use-case list sits bottom left, far from where the eye is during a layout change |
| M-10 chrome stays put | Meets it |
| In its favour | No top bar, so panels get the full height. The tag card content tested well and moves into pass 2 |

## Decision

**A, Seams.** It gives the panels the most room, matches the hairline references, and owns the only sync motion that is specific to this product.

Carried into pass 2:

1. From C, the tag card, as the right-click context card.
2. From B, nothing visual. The point it makes, that panels are separate apps, is carried instead by the app's own top bar starting directly under the shell header.

Fixed in pass 2:

| Before | After | Why |
|---|---|---|
| Seams, header underline and chip all animate | Seams lead, chips land, underline removed | One entrance per moment (Emil choreograph) |
| Seam sweep 460 ms, chips up to 138 ms | Whole travel inside 300 ms | AGENTS.md motion budget |
| Travel suppressed on Enter | Travel plays for every commit; pills and results still do not animate from keys | It shows acknowledgements, not the keypress. Flagged as an open choice |
| Selection in 3D was a filled pink box and a full dim | Bracketed outline, light fill, scene dimmed 22% outside it | Reads as a viewer selection, keeps the model visible |
| Datasheet and register rows for the hero attribute fell below the fold | Compact form under 420 px panel height; discharge pressure visible in both panels at both sizes | The UC0 story is that one blank field |
| Findings table lost its Datasheet and P&ID columns at 36% width | Two-line rows with the three source values side by side and the evidence line under | RFP 3.4 asks for source, revision, attribute, PO and rule on each finding |
| Context was tag only | A finding carries its attribute; the same row lights in register, datasheet and P&ID record | RFP 3.4 step 3, compare side by side |
| Sign-in was a static label | A button showing what the app reports, with signed-out, read-only and no-access states drawn by the app | AGENTS.md rule 2 |
| P6 Gantt tinted the whole sub-system band | Grid rows marked, bars left alone | The mark was louder than the data |
