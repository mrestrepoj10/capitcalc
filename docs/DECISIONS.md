# Decisions

Settled on 2026-12-13 in a grilling session with the operator. Numbers (Q1 to Q47) refer to that session. Do not reopen these; log a conflict in `docs/decisions.tsv` instead.

## Purpose and scope

- **Audience.** We drive it live in a shortlist presentation, and record a walkthrough. It is built to win. No self-serve onboarding. (Q1)
- **Use cases.** All five: UC0 core, UC1 completions, UC2 4D, UC3 data validation, UC4 material tracking. The UI must absorb five use cases without bloat; the design loop decides how. (Q2)
- **RFP only.** Every feature cites an RFP section in `TRACEABILITY.md`. Anything uncited is parked. The AI assistant that drives panels is parked. (Q19, Q43)
- **Build now.** No deadline pacing. (Q8)

## Architecture

- **Separate apps, separate sites.** Each source app is its own Next.js app and Vercel project on its default `*.vercel.app` address, framed cross-site by the shell. No Vercel Microfrontends (it puts every app on one origin). No custom domain. (Q3, Q25, Q26)
- **Messages only.** Panels talk through `postMessage` under a versioned contract in `packages/contract`. (Q3)
- **Sign-in per app.** Each source app runs its own sign-in in a popup (pick a persona). Because `*.vercel.app` sites are cross-site, the popup hands a one-time code back to the framed app, which exchanges it with its own server for a `SameSite=None; Secure; Partitioned` session cookie. Prove this in a spike before anything else. Fallback if the spike fails: a sign-in form inside the frame. Demo browser is Chrome. (Q7, Q41)
- **Data.** One Convex project. Tables are namespaced per app; each app's server functions touch only their own tables and check their own session on every read and write. A backbone service holds only the relationship index with provenance. (Q20, Q44)
- **Approvals.** "Submit for approval" creates a pending change in the iPIMS app that the approver persona approves or rejects there, with an audit trail. (Q21)
- **Personas.** Four: package engineer (write), project reviewer (read-only), approver, planner. Other RFP roles reuse the reviewer's rights. (Q23)
- **3D.** Autodesk APS viewer on the synthetic JIC model (`/home/exedev/projects/chevron-rfp/jic-model`, built by another session, which will message the APS URN). Placeholder scene until then. Swap to an open-source viewer is a stretch goal. (Q16)
- **AI.** Scripted with `createChat()` from `@shadcn/helpers/ai-sdk`. Real AI SDK 7 plus AI Gateway is a later transport swap. AI appears only as extraction provenance. (Q10, Q11, Q43)

## Hosting (deployed 2026-12-13)

Each app is its own Vercel project in team `mrestrepoj10s-projects`, on its default production domain. Production domains are public under Standard Protection; preview deployments stay behind Vercel Authentication.

| App | Project | Production URL |
|---|---|---|
| Shell | `capitcalc` | https://capitcalc.vercel.app |
| Asset Register | `capitcalc-register` | https://capitcalc-register.vercel.app |
| DMS | `capitcalc-docs` | https://capitcalc-docs.vercel.app |
| SmartPlant P&ID | `capitcalc-pid` | https://capitcalc-pid.vercel.app |
| 3D viewer | `capitcalc-twin` | https://capitcalc-twin.vercel.app |
| Falkor Surface | `capitcalc-falkor` | https://capitcalc-falkor.vercel.app |
| iPIMS CMS | `capitcalc-completions` | not created yet (in `scripts/vercel-projects.mjs`) |
| Material tracking | `capitcalc-tracking` | not created yet (in `scripts/vercel-projects.mjs`) |
| Primavera | `capitcalc-schedule` | not created yet (in `scripts/vercel-projects.mjs`) |

- **Deploy flow.** Every project is connected to GitHub with production branch `main`, so each push to `main` deploys. The root directory is `apps/<app>`, the build command is `next build`, and Node is 24.x. The ignored build step `npx -y turbo-ignore@2 --task=typecheck` skips an app when neither it nor a workspace package it depends on changed. A change outside every package, such as `docs/`, skips all six. `node scripts/vercel-projects.mjs` creates or updates the projects and their non-secret production env. A new app is one line in its table.
- **Env.** `SHELL_ORIGIN` and each `*_ORIGIN` hold the exact production origins. Each source app has `CONVEX_URL` and its own `<APP>_SERVER_KEY` (sensitive). The twin also has `APS_CLIENT_ID` and `APS_CLIENT_SECRET` (sensitive). The production server keys differ from the dev keys.
- **Convex.** The hosted apps use the production deployment `greedy-dolphin-978`, never the dev deployment. Each push to `main` deploys the Convex functions from `main`'s tip with the production deploy key (`.github/workflows/convex-deploy.yml`, repository secret `CONVEX_DEPLOY_KEY`), one run at a time. The apps deploy at the same time, so push new functions or schema before the app code that needs them. `pnpm seed:load --prod [app]` resets production tables to the seed.
- **Verifiers on the deployed apps.** Set `VERIFY_SHELL_ORIGIN` and one `VERIFY_<APP>_ORIGIN` per framed app, and `VERIFY_ENV_FILE` to a file with the production `CONVEX_URL` and server keys. `VERIFY_BROWSER` picks `chromium`, `firefox`, or `webkit`. `VERIFY_BLOCK_3PC=1` blocks Chromium's third-party cookies. Evidence goes to `docs/evidence/deploy/<browser>/`.

### Cross-site sign-in on real HTTPS

Results of `verify:spike` (8 checks) and `verify:uc0` (11 checks) against the production URLs, 2026-12-13, Playwright 1.64:

| Browser | Third-party cookies | Spike | UC0 |
|---|---|---|---|
| Chromium 156 | blocked | 8 of 8 | 11 of 11 |
| Firefox (Playwright build) | Total Cookie Protection (Firefox's default) | 8 of 8 | 11 of 11 |
| WebKit 27.2 (Playwright, Linux) | every third-party write refused | fails | not run |

- **Chromium.** Version 156 ignores `--test-third-party-cookie-phaseout`. The verifiers block third-party cookies with the DevTools control `Network.setCookieControls`, with the exemption heuristics off, so the popup sign-in earns no exemption. The `3pc` check proves the block: the framed register cannot see a cookie it set as a top-level site, and `document.hasStorageAccess()` is false.
- **WebKit.** The exchange returns 200, but WebKit drops the `Partitioned` session cookie, so the next call is 401. The frame cannot write any third-party cookie, partitioned or not. This Linux build does not tell you what Safari does. Safari supports partitioned cookies from 26.2 onward. Safari 18.5 to 26.1 refused them ([WebKit bug 292975](https://bugs.webkit.org/show_bug.cgi?id=292975)). A Mac in the room needs Safari 26.2 or later, which is unproven until someone runs `verify:spike` on a Mac.
- **If Safari fails.** The design fallback (a sign-in form inside the frame) does not help, because the cookie is still third-party. Two options would: the Storage Access API (`document.requestStorageAccess()` on a click in the frame, after the popup sign-in), or a per-frame session token held in memory and sent as a header. Both are design changes. Chrome stays the demo browser.

## Panels (Q42)

| Kind | Panels |
|---|---|
| Source apps (live panels) | iPIMS Asset Register, iPIMS DMS, iPIMS CMS, SmartPlant P&ID, Primavera, 3D viewer (APS), Falkor Surface, ECL (light, read-only) |
| Derived panels | UC3 findings, UC3 dashboards, UC4 material tracking, right-click context card |
| Data only, no panel | SMART GEP procurement data, vendor data feeds |

## Source app look (Q4, Q17, Q35, Q36, Q37, Q47)

- Each stand-in reproduces the real product's layout and core features. No "simulated" badge. No vendor logos or exact icons.
- iPIMS (Asset Register, DMS, CMS) is Omega 365 Pims: coloured top bar with breadcrumb, dense register grid with filter row, tabbed detail pane. One layout serves all three. Vocabulary: punch categories A/B, check-sheet results Pass/Fail/N/A, gates MC, RFC, RFSU, document status Planned/Released with release codes.
- Primavera follows P6 EPPM Activities: WBS grid left, Gantt right, detail tabs at the bottom.
- SmartPlant P&ID follows Hexagon SDx: drawing canvas with hotspot bubbles on tags, properties and related-items tabs.
- Falkor Surface stays dark: left nav, central tag search, KPI cards, 3D pins.
- Fidelity: high for Asset Register and DMS, medium for Primavera, CMS and P&ID, light for Falkor and ECL.
- References: `/home/exedev/projects/chevron-rfp/ui-references/`.
- **iPIMS framing.** A framed iPIMS app never scrolls its own document: grids and tab panes scroll themselves, the root clips. With nothing selected the empty details pane collapses and the list takes the width. A server's answer to a submit (200 or 403) stands under the attribute it was for. The register and the DMS reapply the context they showed when a new session signs in.
- **Attribute in context (RFP 3.4).** `context.select` may carry an attribute key beside its target. The register sends it when an engineering attribute row is picked and marks the row it receives; the DMS marks that value on the preview in the context yellow with an ink hairline, drawn at least 16 px tall and scrolled into view, its list giving way (a button brings it back). The 3D card and the findings panel can send it too.
- **Previews.** `pnpm seed:build` previews every document the demo stories open (`demo-stories.json`): the documents a story names, and the datasheet and drawn P&ID of each tag it names. A vendor manual or data book gets a cover page with the equipment it covers. Other types without a page generator say "Preview not generated".
- **CMS system view (RFP 3.2 steps 1 and 2).** The Systems view has a System picker in the Pims toolbar. Choosing a system lists its sub-systems and sends context.select of kind system with the system's name, so the 3D model colours each of its sub-systems by stage. The strip above the grid names the sub-systems behind for RFC. RFC forecast sits beside Stage with its slip in red ("+14 d"). The details pane folds away until a row is chosen. A sub-system's RFC standing sits under its title. A check sheet shows the milestone it counts toward before its completion form. The tour review of 2026-12-13 asked for this.
- **Material tracking reads at a glance (RFP 3.5).** Three or more lines of one order with the same status, dates and sub-system fold into one row with their count, and open on click. Each line's milestone track sits beside its text with "N of 8". A hold reads "On hold, delivery at risk": at risk is the consequence, not a second state. The installation activity sits above document clearance, and an Escalate control sits in the material's header. An installation activity from the schedule lists the material lines it installs (RFP 3.3, activity context with its tags). Feeds that share an as-of date are stated once, and the persona and its rights ("Can escalate") never truncate.

## Shell features

- **Messy data through normal search.** Alias resolves with its chain and provenance; a tag with no 3D object flies to its parent with a banner; a multi-match opens a picker before broadcasting. (Q28)
- **Context link.** Token-free URL (layout, tag, view, camera). The recipient signs in to each app themselves. CMS also offers a native deep link to check-sheet items. (Q29) Built for UC1 as `?uc=<use case>&<kind>=<id>` (the use case and one selection; view and camera are not carried yet). The shell strips it from the address bar once read and sends the selection when every panel has said hello, or after 15 s. The UC1 link carries the newest tag or sub-system in the context history, never a document: RFP 3.2 step 5 links "the specific outstanding items in iPIMS CMS", which are a tag's or a sub-system's check sheets, and the vendor document opened since names none of them. The popover names what the link carries above the URL and says what it left out. Other use cases link the current context as before.
- **Panel titles.** A source panel is titled with the product name the RFP gives it: iPIMS Asset Register, iPIMS DMS, iPIMS CMS, SmartPlant P&ID, Primavera, 3D viewer, Falkor Surface, ECL. Derived panels keep their own names (Validation findings, Material tracking). Header, tray, scorecard and registry all read the one allowlist.
- **Command bar pills.** One yellow pill is the context, left of the field. The contexts it replaced wait after the field under "Recent" (two kept), unfilled until hovered, so the bar never reads as a selection of several things. Picking a recent pill swaps it with the current one: flipping two contexts is the same click on the same spot (Emil pass 1's "pills stay where they are", kept as slots). A system pill whose id names a sub-system (21-01) is labelled "sub-system".
- **Panel registry.** One drawer of manifests (origin, topics, contract version) on an allowlist handles add, remove and replace, with a time-to-first-synced-event stopwatch. A sample panel exists to register live. (Q30)
- **Presenter tray.** Hidden behind a shortcut: reset to seed, chaos controls (throttle Primavera, take P&ID offline), persona windows. (Q31)
- **Provenance review.** An "inferred" badge opens the source box on the document, confidence, extraction time, and Confirm or Flag, which write only to the backbone with an audit record. (Q32)
- **Trust badges.** Every panel header: "Live source", or "Derived, synced N min ago, source version" with run log and refresh. (Q33)
- **Scorecard.** A tab in the telemetry drawer with measured values only: panels active, contract version, sync latency p50/p95, panel onboarding time, per-panel sign-in state, and every message payload and URL inspectable. (Q34)
- **4D.** Timeline scrubber over baseline, current and one prepared alternative; no rescheduling logic in the shell. (Q22) Built for UC2: the scrubber lives in the 3D model's toolbar only, and Primavera is not synced to the scrubbed date (no contract topic). An element takes the state of its installation activity at the date (complete, in progress, not started, or late against the baseline); Primavera records progress natively but never reschedules. Rules in `docs/decisions.tsv`.
  - **UC2 overlay rule (RFP 3.3 step 2).** The 4D view reads as a construction sequence: objects appear as their installation activities complete. Complete draws in the object's own material, untinted. Not started is ghosted: faint, and a click goes through it. In progress is violet. Late against the baseline is red and wins over the others. An object with no installation activity draws in its own material and is never tinted. A survey installs nothing: Primavera codes the seabed survey and the as-found trunkline survey as installation-stage work (STAGE INS), but their VESSEL code is the survey vessel (SRV), so the seabed and the existing trunkline count under no installation activity and draw as context at every date. A selection keeps the viewer's blue, a ghosted object included. The legend counts tags and objects per state as before; its swatches show what is drawn ("own colours" for complete, a ghost for not started). The UC1 completion and UC4 material overlays keep their tints.

## Design

- **Stack.** Next.js 16.5, shadcn on the UI SDK base (pinned beta), Tailwind 4, Geist. (Q9)
- **Theme.** Light, on ey-pilot's theme structure (`/home/exedev/projects/ey-pilot/app/globals.css`). (Q12, Q27)
- **Design direction A ("Seams") approved, with EY colours.** The context accent is EY yellow `#ffe600`, not the mockup's magenta, and stays swappable from one token. Yellow follows ey-pilot's light rule: on a light ground it is a fill only, held by an ink hairline (`--brand-edge`), with ink text on it; thin marks on light are ink. On the dark Falkor panel and in the 3D scene yellow is the mark itself. The other six choices as recommended: travel plays on Enter, keys 1–5 switch instantly; 300 ms travel with a 450 ms presenter-tray toggle; UC3 preset is findings, P&ID, DMS, register with 3D one click away; at 1440px only the active switcher tab shows its name; personas switch only in the presenter tray; the drawer pushes panels up.
- **Layout.** Workbench: tiled panel grid, collapsible bottom message drawer, presets per use case with at most four panels visible, the rest one click away. No drag-to-dock. (Q13, Q38)
  - **Panel floors.** A panel's floor (the width below which its frame is scaled, not reflowed) is the width its app's own layout holds at, measured on the app: the register's title row is one line from 840 px, tracking's source strip fits from 820 px. UC2 splits 0.57/0.43 above and 0.56/0.44 below, so at 1920 the 3D viewer, tracking, Primavera and the register each get their floor; at 1440 the frames scale and stay intact.
  - **Exception, UC0:** five panels visible (Falkor, 3D, P&ID, register, DMS), because UC0's story needs all five apps at once. Approved by the user 2026-12-13.
- **3D selection colour.** The selected element in the 3D Model uses the viewer's default blue selection, not the context yellow, because the model's steel is yellow. The yellow context mark stays on the panel chrome (header chip, tag label). Approved by the user 2026-12-13. At the UC0 size the pump is small and the bright steel in front of it still competed with the blue, so a selection also dims the rest of the scene lightly (a 35% blend toward the background) until it is cleared.
- **Bold.** Three signature moments only (see AGENTS.md). Bold means nailing the UX. (Q40)
- **Seam travel band.** While it travels and holds, the band is 9 px of yellow between ink edges, centred on the 1 px seam and lying 4 px into each panel, so it reads on a projector on white and on Falkor's dark edge. When its neighbours have acked (cap 1.5 s, unchanged) it narrows into the seam as it fades, in 180 ms, transform and opacity only. With reduced motion it fades in in place, holds and fades out; nothing travels or narrows.
- **Loop.** Fable design agents with the `emil:*` skills produce static HTML mockups, UC0 preset first, checked against `/home/exedev/projects/chevron-rfp/design/mobbin-references.md` and the UI SDK references (ui-sdk.dev, /sink, highlight-input, ui-sdk-demos). At most three passes, then the operator picks. The approved mockup binds the build. (Q39)

## Naming and visibility

- Repo `capitcalc`, private on GitHub. Apps are variations of the name: `capitcalc` (shell), `capitcalc-register`, `capitcalc-docs`, `capitcalc-completions`, `capitcalc-pid`, `capitcalc-schedule`, `capitcalc-twin`, `capitcalc-classes`. (Q24, Q45)
- No client name on screen. No synthetic-data notice for now. (Q46)

## Build order (Q19)

1. Foundation: contract, workspace, sign-in spike.
2. UC0 end to end, with trust badges and messy-data behaviour.
3. Shell extras: panel registry, presenter tray, scorecard.
4. UC3 with provenance review.
5. UC1 with context link.
6. UC4.
7. UC2.
- **Emil review pass 1 approved in full (2026-12-13).** All five fixes, nits and removals in `design/reviews/emil-shell-pass-1.md`. Two change settled design: the seam travel still grows in 300 ms (450 ms tray toggle) but each band holds until its neighbouring panels ack (cap about 1.5 s), then fades; and the layout change moves panels at final size with translate plus a clip-path reveal, replacing the scale-and-35%-dim motion in `design/principles.md`. The drawer is the only mover when it opens or closes.
- **Tour review: P&ID, findings and ECL (2026-12-14).** Fixes for the 2026-12-13 tour review shots 02, 05, 07, 32 to 35 and 42 whose fix lands in these apps.
  - **Attribute in context (RFP 3.4 step 3).** The findings panel sends a finding's attribute key with its tag (the contract's `attribute`, see above). The P&ID marks its own value of it in Properties and scrolls to it; the ECL marks the attribute's row, scrolls it to the top and opens its basis; the findings panel opens the finding about an attribute it receives. The shell does not yet carry the attribute when it redelivers the held context to a panel that loads later.
  - **SmartPlant P&ID.** Properties sits beside the drawing from a 560 px panel (200 px wide, 232 from 800), so UC0's and UC3's slots show the item's record; the list view has no pane. On the sheet the context fill is multiplied into the drawing, so the drawing's own ink stays ink on the yellow; hotspots are a thin outline at rest and fill on hover. The drawing number never truncates; the path before it does, the status reads AFC below 900 px, and the persona text moves to the shell's header there. The read-only badge reads "Read-only source". The drawing list drops its Sheet column (a drawing without a generated sheet still says so when opened) and keeps each number on one line.
  - **Validation findings.** The run strip has two lines: run time and refresh approach, then every source version (RFP 3.4 "separately display"). The role chip reads as a permission ("Can propose"). The list names the attribute and its unit, not the property identifier, and its rows snap whole. The floating context chip in the tab row is gone (the shell header and the list's "Only" filter carry it). The open finding is sized to its content and takes the panel before the list when space is short (a list too short for one whole row hides); its class is a chip and its rule reads "Expected: …".
  - **ECL.** Below 640 px the attribute table drops the property identifier and data type columns (both stay in the attribute's detail) and names the deliverable short ("Of record", "Datasheet"), so each row is one line.
    - A selection that reaches the ECL before its sign-in completes is acked once the sign-in has opened it, never before, so the shell's chip says what the panel shows; a new session reopens the context the ECL last showed.
- **UC3 steps 5 to 7: correction and reassessment (2026-12-14).** The user approved completing RFP 3.4 through step 7.
  - **Step 5 stays the register's.** The engineer submits the validated value in the register and its approver approves it there; the findings panel changes no source record.
  - **Step 6 is a stored notification.** Notify sits on the P&ID route of a validated finding. The findings server builds it from the latest run and the approved review and addresses it to the P&ID drawing's originator in the DMS index. Nothing leaves the demo; the notification shows Awaiting correction until a run sees the P&ID corrected. Who may notify and who may re-run: the rights that may propose (package engineer, approver); the reviewer and the planner get 403 from the findings server.
  - **Step 7: the engineering company's correction is P&ID drop 2.** The seed stages it from the UC3 story whose P&ID value differs from the datasheet of record, with the datasheet's value and revision. A Demo event box in the P&ID's Properties, shown for an item a staged drop changes, receives it in any signed-in P&ID session: it stands in for the owner delivering its database, no persona edits the P&ID. The drawing stays rev C3 in the P&ID and the DMS; the database version moves to drop 2, the item's record names the drop, and the sheet's value labels are database-driven, so they show the drop's value. The shell does not change.
  - **Source exports.** The register and the P&ID each publish to the findings server only the attributes changed since the seed (current value, count of approved changes, latest drop), through a function that takes the findings server's key. No app reads another's tables.
  - **Re-run.** The declared refresh is "nightly, and on demand after a source change". The panel polls the exports and says which source changed; Re-run with no change records nothing. A run is the model's rules on the seed's inputs (committed as `apps/findings/data/inputs.json.gz`) with the exports' changes, so a stored run holds only what it read; run 1 is the seed's nightly run. A finding is followed by its subject (tag and attribute) across runs, so a blank that becomes a P&ID-only conflict is the same finding, its review and notification kept. A finding the latest run no longer raises is Resolved, with each source's value before and after and the versions that resolved it. The run log shows each run's time, trigger, who ran it, counts and source versions.
  - **Reset.** The P&ID undoes every applied drop and stages it again; the findings server removes runs and notifications with the reviews; with the register's reset the tray returns every app to the seed and run 1.
- **Tour review: 3D Model (2026-12-14).** Fixes for the 2026-12-13 tour review whose fix lands in the twin.
  - **Ack on highlight.** The 3D Model acks a selection once the first frame with it highlighted is drawn; the camera flight ends after and is measured on its own (`twin:select-to-settled`). The ack measures sync, never camera travel.
  - **Framing.** A tag keeps room around it; a group (a work pack, a system's sub-systems, a conflict's work) fills the panel and is seen from at least 55° above, keeping the heading, so a spool on the seabed reads (RFP 3.3 step 4). No view cube: Home is in the toolbar.
  - **UC1 (RFP 3.2 steps 1 and 2).** A sub-system from the CMS is coloured among its system's sub-systems: it at full colour, the rest muted 55% toward the scene's grey; the camera frames the whole system. A static overlay's legend lists only the statuses present, each with its rule under it, and folds the rest into one line; its source names the model version. An overlay a system selection opened comes off once the context moves outside that system; a model-wide overlay the presenter opened stays.
  - **A new session** shows the context the last one showed, as the register and the DMS do.
  - **Right-click card (RFP 3.1 steps 4 and 5, 3.2 step 3).** It opens beside the point clicked on the side with more room, never over the toolbar, and fades its scroll edge. Order: systems and check sheets, documents by type, drawings, critical attributes, aliases, vendor data. The check sheet row counts the CMS's sheets by type and selects the tag in every panel, so the CMS opens them. A critical attribute can be picked (the first blank one is to begin with); a datasheet opened from the card carries it as the selection's `attribute`, so the DMS marks the value. "Make context" reads "Select in all panels".
  - **4D review (RFP 3.3 steps 1, 3, 5, 6).** Over the states the model marks, strongest first: the derived conflict reviewed (near-white), the activities whose state differs from the compared version (mint), and in the 1-month look-ahead the work planned to start inside it that has not started (lime). The legend counts each mark. Each differing activity (up to four) is labelled at its work with its state in both versions. The conflict reviewed (the one opened, else the first active) carries a label at its work, struck through where the shown version resolves it; its temporary works are drawn as translucent volumes around the work they serve, each labelled "demonstration assumption", never model data. Opening a conflict frames it. The legend holds one height; conflicts other than the open one are one line. The look-ahead always opens on the data date. The scrubber shows the date once, in the app's format, in a field that takes a typed date; the "Data date" label sits above the rail on the side with room, where the thumb never goes. Once an overlay ghosts anything the ground shadow stays off until the overlay comes off: the viewer rebuilt it in the frame where the last ghost appeared, the 231 ms scrub frame of 2026-12-13 (that frame also re-hides about 6,700 elements, the state change itself).
  - **Chrome.** The banner stands beside the model browser button; the focus chip sits above the toolbar below a 1000 px panel and beside it from there.
  - **Late or at-risk material (RFP 3.5).** Unknown is its own row, the tracking panel's rule (M-01, or no forecast); the rest reads "On plan or not tracked".
