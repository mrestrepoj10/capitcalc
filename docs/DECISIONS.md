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

## Shell features

- **Messy data through normal search.** Alias resolves with its chain and provenance; a tag with no 3D object flies to its parent with a banner; a multi-match opens a picker before broadcasting. (Q28)
- **Context link.** Token-free URL (layout, tag, view, camera). The recipient signs in to each app themselves. CMS also offers a native deep link to check-sheet items. (Q29)
- **Panel registry.** One drawer of manifests (origin, topics, contract version) on an allowlist handles add, remove and replace, with a time-to-first-synced-event stopwatch. A sample panel exists to register live. (Q30)
- **Presenter tray.** Hidden behind a shortcut: reset to seed, chaos controls (throttle Primavera, take P&ID offline), persona windows. (Q31)
- **Provenance review.** An "inferred" badge opens the source box on the document, confidence, extraction time, and Confirm or Flag, which write only to the backbone with an audit record. (Q32)
- **Trust badges.** Every panel header: "Live source", or "Derived, synced N min ago, source version" with run log and refresh. (Q33)
- **Scorecard.** A tab in the telemetry drawer with measured values only: panels active, contract version, sync latency p50/p95, panel onboarding time, per-panel sign-in state, and every message payload and URL inspectable. (Q34)
- **4D.** Timeline scrubber over baseline, current and one prepared alternative; no rescheduling logic in the shell. (Q22)

## Design

- **Stack.** Next.js 16.5, shadcn on the UI SDK base (pinned beta), Tailwind 4, Geist. (Q9)
- **Theme.** Light, on ey-pilot's theme structure (`/home/exedev/projects/ey-pilot/app/globals.css`). (Q12, Q27)
- **Design direction A ("Seams") approved, with EY colours.** The context accent is EY yellow `#ffe600`, not the mockup's magenta, and stays swappable from one token. Yellow follows ey-pilot's light rule: on a light ground it is a fill only, held by an ink hairline (`--brand-edge`), with ink text on it; thin marks on light are ink. On the dark Falkor panel and in the 3D scene yellow is the mark itself. The other six choices as recommended: travel plays on Enter, keys 1–5 switch instantly; 300 ms travel with a 450 ms presenter-tray toggle; UC3 preset is findings, P&ID, DMS, register with 3D one click away; at 1440px only the active switcher tab shows its name; personas switch only in the presenter tray; the drawer pushes panels up.
- **Layout.** Workbench: tiled panel grid, collapsible bottom message drawer, presets per use case with at most four panels visible, the rest one click away. No drag-to-dock. (Q13, Q38)
- **Bold.** Three signature moments only (see AGENTS.md). Bold means nailing the UX. (Q40)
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
