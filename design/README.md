# capitcalc shell design

Static mockups of the workspace shell. The approved one binds the build.

## Open this

`design/mockups/pass-2/workspace.html`

It is one self-contained file. Open it in Chrome at 1920x1080. No server, no build.

Recommended direction: **A, Seams**. Pass 1 holds the three directions that were compared (`pass-1/a-seams.html`, `b-cards.html`, `c-spine.html`) and `pass-1/critique.md` says why A won. The visual system is in `design/principles.md`. There is no pass 3: pass 2 had no problem left that needed one.

## What to click

| Do this | You should see |
|---|---|
| Click the pump B module in the 3D panel, or any row, bubble or tag in any panel | Magenta runs along the seams from that panel. Each header chip takes the tag and shows its acknowledgement time. The origin says "origin" |
| Press `/`, type `P-2101` | Two matches, grey highlight, "Nothing broadcast yet". Arrow keys and Enter pick one |
| Type `NKS-P-69838`, Enter | The alias highlights magenta, the result shows the chain and INFERRED 0.98 (datasheet title block match), the pill keeps `NKS-P-69838 → SCS-P-2101B`. `P-2101A` resolves the same way and shows PROVIDED |
| Type `SCS-PT-2192B`, Enter | A tag with no model object. The 3D panel flies to its sub-system module and says so in a banner |
| Type `SCS-P-9999`, Enter | A dashed "no match" pill. Nothing is broadcast |
| Click the older, grey pill | It becomes the context again. Use it to flip between pump A and pump B |
| Click UC0 to UC4 in the top bar | Surviving panels travel to their new places, others fade. Keys `1` to `5` switch with no animation |
| Drag any seam | Panels resize 1:1 |
| Right-click a tag, a P&ID bubble or the pump in 3D | The context card: systems, aliases with provenance, critical attributes, vendor data, documents by type. A document row opens it in iPIMS DMS |
| Click a panel title | Replace that panel with one of the others. "Panels 4/10" top right lists all ten |
| Click the name and right in a panel header | What the app reports about its session. Pick another persona, or sign out, to see read-only, approver, no access and signed out |
| In the register on pump A, type `125` in Discharge pressure, click Submit for Approval | The app's own pending-approval state. Switch the register to Mei Sato to approve it |
| UC3, click a finding | Tag and attribute travel together. The same attribute lights in the register, the datasheet and the P&ID record |
| Click "Derived" on a derived panel | Run log and refresh |
| Click "Message log" or "Scorecard" bottom right | The drawer. Click a message to read its full payload and per-panel delivery |

URL parameters set a state directly, which is how the screenshots were made: `?uc=uc3&tag=SCS-P-2101B&attr=rated_power_kw`, `?who=register:reviewer,dms:out`, `?drawer=score`, `?q=P-2101`, `?card=SCS-P-2101A,560,210`, `?tag=SCS-PT-2192B`.

## Screenshots

`pass-2/shots/` holds every state at 1920x1080, and the main ones at 1440x900. Start with `01-uc0`, `02-uc3-attribute`, `13-sync-travel-midframe`, `03-context-card`, `04` and `05` for sign-in states, `07` and `08` for the drawer.

`pass-1/shots/` holds each direction at both sizes, plus a paused frame of its sync travel and its layout change.

## Open choices for the operator

1. **Accent.** Magenta `#d1007e`, chosen because no source app uses it and it is the CAD selection colour. Say so if it should be another hue; the rule that it means only "the shared context" stays.
2. **Travel on keyboard commits.** The seam travel plays when a tag is committed with Enter. Emil's rule says keyboard actions do not animate. The mockup treats the travel as acknowledgements arriving, not as an animation of the keypress. Confirm, or it is cut for keyboard commits.
3. **Travel length.** It is held to 300 ms by the AGENTS.md budget. On a projector in a large room 450 ms would read better. That needs an explicit exception.
4. **UC3 preset.** Findings, P&ID, DMS and register are visible; the 3D model is one click away. The alternative keeps 3D and drops the P&ID to one click. The RFP story compares P&ID, datasheet and register side by side, so the mockup keeps those three.
5. **Use-case labels at 1440 px.** The switcher shows "UC0" to "UC4" with layout glyphs and tooltips. Full names need about 1500 px. If the demo laptop is 1440 wide, choose between names without numbers or numbers without names.
6. **Sign-in control.** Clicking the name in a panel header opens the app's reported session and a persona list. In the build this must open the app's own popup. Confirm that a persona switch belongs in the panel header and not only in the hidden presenter tray.
7. **Drawer pushes the panels.** Opening the drawer shrinks the stage and the panels move up. The alternative is an overlay that covers the bottom row.

## Not in the mockup

- Maximise and the panel "more" menu are drawn but not wired.
- Presenter tray, provenance review (Confirm or Flag on an INFERRED badge), the 4D scrubber, the UC1 completion colouring and legend, and the UC3 dashboards are not designed here. Their panels use this system; the 3D overlays need their own pass.
- UC1, UC2 and UC4 presets show real panels at medium fidelity to prove the layout change, not as finished designs.
- Falkor Surface and ECL are light stand-ins, reachable from any panel title.

## Notes for the lead

- **The JIC output was regenerated at 05:51 UTC on 13 Dec while this work ran** (new schema: aliases with provenance, `model_status`, finding classifications, rules and run). The four HTML files and every screenshot were rebuilt on that output. Findings, aliases, provenance badges, rule ids, the run strip and the no-model tag now come from it.
- **The 3D panel** is the `ref_scs` render with a placed highlight. The pump positions are estimated on the image.
- **The contract carries the context colour and an optional attribute.** Both are design assumptions that `packages/contract` has to adopt: `context.attribute` for UC3, and a selection colour each app paints in its own idiom.
- Sources are in `design/mockups/_src/`. `python3 design/mockups/_src/build.py` rebuilds all four files from the JIC sidecar JSON; `shots1.sh` and `shots2.sh` retake the screenshots. Engineering values in the panels are read from the JSON at build time, so a rebuild after the model changes again will change the content. Persona names, latencies, run-log times and the onboarding time are placeholders.
- Geist and Geist Mono are embedded as base64 so the files render the same on any machine.
