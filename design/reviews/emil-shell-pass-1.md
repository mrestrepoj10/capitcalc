# Shell review, Emil pass 1

Read-only review of the shell chrome against `ask-emil` (routed to `emil-design-eng`, `review-animations`, `choreograph`, `remove-animations`, `interrupt-ui`) and `pick-ui-library`. Evidence: the code, `docs/evidence/shell/*.png`, and live captures of https://capitcalc.vercel.app at 1920 and 1440 (signed out; motion slowed to 0.1x for mid-frames). Paths below are under `apps/shell/`.

The tokens, curves, keyboard gating (`html[data-input]`), hover gating and the clip-path switcher are already right. The problems are in how the three big movers behave together.

## Top 5, ranked

**1. The drawer must not run the layout motion. Effort M.**
`app/workspace.tsx:159` calls `requestMotion()` on every drawer toggle, so `app/stage.tsx:134-138` scales all five panels non-uniformly and dims every body to 35%. On close, `app/drawer.tsx:84` returns early and `dbody` is hidden on frame one, leaving a 300 px grey slab while squashed headers stretch back.
Seen: `/tmp/claude-1000/-home-exedev-projects/429c5b24-2de5-4ec4-9e00-b56f33896c97/scratchpad/emil-review/slow-drawer-open-30pct.png` and `/tmp/claude-1000/-home-exedev-projects/429c5b24-2de5-4ec4-9e00-b56f33896c97/scratchpad/emil-review/slow-drawer-close-20pct.png`.
Do: make the drawer the only mover. Open: slide it over the stage (320 ms, `--ease-drawer`), then resize the stage once it lands. Close: resize the stage first, slide the drawer away in about 200 ms. Panels never animate.
Rule: choreograph (cast one lead, the rest static; an exit matches its entry and is shorter). The end state still pushes panels up, so no conflict.

**2. Layout change: stop stretching text. Effort M.**
`app/stage.tsx:134` uses `scale(w, h)` on the whole panel, so titles and chips distort; the 35% dim hides only the body. `.stage` has `background: var(--border)` (`app/globals.css:593`), so every gap shows as a grey slab.
Seen: `docs/evidence/shell/08-layout-change-midframe-1920.png` and `/tmp/claude-1000/-home-exedev-projects/429c5b24-2de5-4ec4-9e00-b56f33896c97/scratchpad/emil-review/slow-layout-50pct.png`.
Do: lay each panel out at its final size, move it with `translate`, reveal it with `clip-path: inset()` from the old rectangle, and delete the dim. Give the stage the card colour and draw seams with `.split::after`.
Rule: `scale()` scales children; clip-path is the tool for reveals; a mask (the dim) is a sign the transition is wrong. Feel-check at quarter speed with the 3D viewer loaded.

**3. Tie the seam travel to the acknowledgements. Effort M.**
`app/stage.tsx:168-187` plays 260 ms at select time. The chips turn yellow when acks land, which the evidence shows at 631 to 1732 ms (`docs/evidence/shell/10-uc0-1440.png`, `02-sync-travel-midframe-1920.png`). The pulse is gone before anything confirms.
Do: grow as now, hold each band until its neighbouring panels ack (cap about 1.5 s), then fade in 100 ms. Replace the `ease-in` at line 184.
Rule: choreograph step 3, sync to the cause; never `ease-in` on UI.

**4. Pills stay where they are. Effort S.**
`app/workspace.tsx:225` moves the picked pill to the end and `app/command-bar.tsx:117` drops its remove button. Live: the pill clicked at x=903 landed at x=1346, and widths changed 151 to 128 and 234 to 257. Flipping pump A and B means chasing the target.
Do: replace in place and keep the remove slot's width, so only the yellow moves.
Rule: spatial consistency; fix-layout-shift (the button moved as I clicked).

**5. Use the kit we installed. Effort M.**
Only `Tooltip` is imported (`app/switcher.tsx:3`). Hand-rolled: the Share popover with manual outside-click and no focus move (`app/context-link.tsx:88-99,119`), drawer tabs without arrow keys or panels (`app/drawer.tsx:132`), tray segments (`app/tray.tsx:112,162,203`), and a native OS `<select>` for Replace (`app/registry.tsx:131`).
Do: `popover`, `tabs` with `TabsIndicator`, `segmented-control`, `menu`, all in `@ui-sdk/react` 0.1.0-beta.25. Leave the command bar hand-rolled; it works and is a signature moment.
Rule: pick-ui-library, a div-based dropdown with manual focus handling belongs to the primitive.

## Nits

- `.tip` has no `[data-instant]` rule (`app/globals.css:1637-1653`); an instant tooltip measured opacity 0.73 mid-fade.
- Tray at 1440x900: 952 px of content in an 800 px box, so Reset and Sync travel sit below the fold. Merge the session list and the link list into one row per panel.
- Multi-match rows highlight in yellow tint (`app/globals.css:530`) while the rule says grey means several.
- Eleven native `title=` tooltips sit beside kit tooltips.
- Keys 1 to 5 die once a frame has focus; only the tray shortcut is forwarded. That is a contract change, outside this review.

## Remove

- `ThemeHotkey` (`components/theme-provider.tsx:37`): pressing `d` toggles a `dark` class on a light-only shell.
- `components/ui/button.tsx` (unused, `transition-all`) and the `tw-animate-css` import.
- The three `tray-how` paragraphs (`app/tray.tsx:149,173,198`).
- The body dim and the drawer-triggered panel motion (items 1 and 2).

## Conflicts with settled decisions

- **Item 3** holds the band past the settled "300 ms travel, 450 ms tray toggle". The growth stays in budget; the hold is state. Needs the operator.
- **Item 2** changes the signature-moment-3 row in `design/principles.md` (one transform, 35% dim) that the approved mockup binds. Not a `DECISIONS.md` line, but ask first.
- **Not proposed:** NumberFlow on the scorecard. It is on Emil's list, but it would be a fourth motion moment.
