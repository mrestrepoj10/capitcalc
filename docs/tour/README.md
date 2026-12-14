# Demo tour

64 screenshots of the deployed workspace (https://capitcalc.vercel.app), taken by `pnpm tour` (scripts/tour.mjs) in Chrome (Playwright's chromium channel, 156.0.8078.4), third-party cookies blocked, at 1920x1200 on 2026-12-14 21:39 UTC. Each caption names the RFP section and step it shows. Open index.html for the gallery.

## RFP steps not built

The tour shows what the deployed apps do; these steps have no shot because nothing in the apps does them yet.

- **RFP 3.3 step 7 (first half).** Record the identified risk and proposed mitigation with links to the affected activities and model context for stakeholder review. Nothing in Primavera or the 3D Model records a risk; only the second half, the planner's progress update through Primavera's own server, is built (shot 37).
- **RFP 3.3 step 8.** Refresh the derived 4D view from the updated source schedule. The 4D overlay reads the dates of Primavera's exports built into the 3D Model app, not the live schedule server, so a progress update does not repaint it.
- **RFP 3.4 step 1 (in UC3).** Select the separator in the 3D model to review its consolidated information. UC3's preset has no 3D Model panel and the story starts at the finding; the 3D selection and its context card are shown in UC0 (shots 06 and 09).
- **RFP 3.5 steps 7 and 8.** Monitor the motor through inspection release, shipment, receipt, receiving inspection and installation, then confirm the constraint resolved. Tracking states come from the feeds as of their fixed dates; agreeing a mitigation changes no status, and no control moves a material on.

## Ack times

Read from the shell's message log after every step: each context.ack's ms is the log's own, its arrival at the shell less its selection's. Measured in Chrome (Playwright's chromium channel, 156.0.8078.4), third-party cookies blocked, against production, from this machine. Percentiles count handled acks only; an ack with handled false (such as the 3D Model on a tag with no model object) is listed with ◐. A panel framed but not on the stage of the step that made the selection still receives it; its acks (marked † below) are counted apart, as no chip on screen shows them.

- On the stage (the chips a presenter sees), over 28 selections: 95 acks: p50 155 ms, p95 1062 ms, max 2530 ms.
- Off the stage: 94 acks: p50 155 ms, p95 273 ms, max 322 ms.

| Panel | On stage acks | p50 ms | p95 ms | Off stage acks | p50 ms | p95 ms |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| findings | 3 | 88 | 140 | 14 | 119 | 246 |
| register | 13 | 125 | 830 | 5 | 51 | 131 |
| pid | 10 | 84 | 146 | 8 | 45 | 109 |
| docs | 22 | 78 | 164 | 0 | – | – |
| tracking | 7 | 255 | 336 | 16 | 150 | 244 |
| schedule | 8 | 114 | 249 | 14 | 183 | 315 |
| falkor | 6 | 188 | 214 | 12 | 168 | 322 |
| cms | 4 | 176 | 236 | 14 | 173 | 271 |
| twin | 19 | 365 | 2530 | 4 | 101 | 134 |
| ecl | 3 | 195 | 419 | 7 | 199 | 273 |

Per step, in the order the tour ran (the step is the shot, or set-up step, during which the acks arrived):

| Step | Selection (from → target) | Acks, ms | Slowest on stage, ms |
| --- | --- | --- | ---: |
| 04-uc0-sync-chips-filling.png | shell → tag SCS-P-2101A | findings 78 †, register 125, pid 146, docs 164, tracking 184 †, schedule 192 †, falkor 198, cms 203 †, twin 1721 | 1721 |
| 10-uc0-datasheet-in-dms.png | twin → document JIC-SCS-ME-DS-P2101A | schedule 25 ◐ †, register 36, tracking 66 ◐ †, falkor 88 ◐, pid 110 ◐, findings 127 ◐ †, cms 141 ◐ †, docs 161 | 161 |
| 11-uc0-engineer-submits-for-approval.png | register → tag SCS-P-2101A | pid 36, docs 46, findings 55 †, twin 89, cms 138 †, tracking 155 †, schedule 169 †, falkor 182 | 182 |
| 13-uc0-tag-without-model-object.png | shell → tag SCS-PT-1191A | docs 47, register 62, pid 85, tracking 118 †, falkor 164, schedule 177 †, cms 183 †, findings 200 †, twin 529 ◐ | 164 |
| 14-shell-message-log.png | shell → tag SCS-P-2101A | register 21, pid 59, findings 69 †, docs 78, schedule 135 †, twin 153, cms 168 †, falkor 191, tracking 200 † | 191 |
| 19-uc1-system-21-picked.png | cms → system 21 Liquid Pumping | register 38 ◐ †, falkor 51 ◐ †, schedule 75, findings 92 ◐ †, pid 100 ◐ †, docs 111, tracking 122 †, twin 791 | 791 |
| 20-uc1-subsystem-status-in-3d.png | cms → system 21-01 | pid 71 ◐ †, docs 84, register 98 ◐ †, falkor 110 ◐ †, findings 130 ◐ †, tracking 150 †, schedule 159, twin 326 | 326 |
| 22-uc1-checksheets-from-card.png | twin → tag SCS-PM-2101A | pid 34 †, docs 42, register 51 †, schedule 98, tracking 124 †, falkor 151 †, findings 167 †, cms 176 | 176 |
| 24-uc1-vendor-document-in-dms.png | cms → document JIC-NKS-VM-2101 | twin 65 ◐, falkor 89 ◐ †, tracking 114 ◐ †, register 131 †, pid 143 ◐ †, schedule 149 ◐, docs 155, findings 168 ◐ † | 155 |
| 25-uc1-share-context-link.png | shell → tag SCS-PM-2101A | register 21 †, pid 42 †, docs 55, cms 123, schedule 156, falkor 177 †, tracking 208 †, findings 218 †, twin 230 | 230 |
| 26-uc1-completion-pending-approval.png | shell → tag SCS-P-2101A | findings 16 †, docs 29, pid 40 †, register 50 †, tracking 87 †, schedule 114, falkor 136 †, cms 181, twin 231 | 231 |
| 39-uc3-findings-layout.png | shell → tag SCS-P-2101B | findings 64, docs 93, pid 103, twin 134 †, tracking 172 †, schedule 183 †, cms 203 †, falkor 208 †, register 701 | 701 |
| 40-uc3-finding-across-panels.png | findings → tag SCS-P-2101B | twin 28 †, docs 41, register 69, pid 84, falkor 98 †, tracking 129 †, cms 155 †, schedule 169 † | 84 |
| 43-shell-ecl-added-proof-line.png | shell → tag SCS-P-2101B | ecl 419 | 419 |
| 58-uc4-late-at-risk-list.png | shell → tag SCS-PM-2101R | pid 83 †, docs 103, twin 114, findings 160 †, cms 198 †, schedule 225 †, falkor 252 †, ecl 273 †, tracking 302, register 677 | 677 |
| 60-uc4-late-item-synced.png | tracking → tag SCS-PM-2101R | pid 45 †, register 67, docs 84, cms 124 †, falkor 154 †, schedule 177 †, ecl 199 †, findings 215 †, twin 365 | 365 |
| 27-uc1-approver-approves.png | shell → tag SCS-P-2101A | pid 72 †, docs 96, register 114 †, findings 141 †, falkor 168 †, schedule 189, ecl 205 †, tracking 225 †, cms 236, twin 1640 | 1640 |
| 46-uc3-finding-validated.png | shell → tag SCS-P-2101B | pid 116, twin 128 †, findings 140, docs 165, ecl 192, tracking 244 †, falkor 257 †, cms 271 †, schedule 283 †, register 830 | 830 |
| 63-uc4-mitigation-agreed.png | shell → tag SCS-PM-2101R | docs 70, pid 109 †, cms 173 †, ecl 191 †, schedule 211 †, findings 246 †, tracking 296, falkor 322 †, register 546, twin 1062 | 1062 |
| 63-uc4-mitigation-agreed.png | tracking → tag SCS-PM-2101R | register 25, pid 52 †, docs 68, twin 85, schedule 97 †, findings 119 †, ecl 141 †, falkor 183 †, cms 212 † | 85 |
| 49-uc3-notified.png | shell → tag SCS-P-2101B | pid 72, findings 88, twin 101 †, docs 113, falkor 127 †, cms 152 †, tracking 168 †, ecl 195, schedule 214 †, register 452 | 452 |
| 28-uc2-primavera-layout.png | shell → activity 4102-I03 | pid 116 ◐ †, falkor 150 ◐ †, cms 170 ◐ †, ecl 202 ◐ †, docs 235 ◐ †, schedule 249, findings 286 ◐ †, tracking 336, register 672 ◐, twin 2530 | 2530 |
| 35-uc2-activity-synced-to-3d.png | schedule → activity 4102-I03 | pid 36 ◐ †, docs 70 ◐ †, findings 100 ◐ †, falkor 127 ◐ †, ecl 157 ◐ †, cms 186 ◐ †, register 204 ◐, twin 227, tracking 255 | 255 |
| 37-uc2-planner-progress-saved.png | schedule → activity 4102-I03 | docs 36 ◐ †, ecl 54 ◐ †, falkor 76 ◐ †, cms 98 ◐ †, findings 128 ◐ †, pid 143 ◐ †, register 155 ◐, twin 169, tracking 193 | 193 |
| 12-uc0-reviewer-refused.png | shell → tag SCS-P-2101A | docs 78, pid 96, findings 117 †, tracking 137 †, falkor 188, cms 236 †, ecl 273 †, schedule 315 †, register 353, twin 2251 | 2251 |
| 12-uc0-reviewer-refused.png | register → tag SCS-P-2101A | findings 30 †, docs 46, pid 65, tracking 123 †, cms 146 †, ecl 193 †, falkor 214, schedule 236 †, twin 567 | 567 |
| 38-uc2-reviewer-refused.png | shell → activity 4102-I03 | pid 62 ◐ †, docs 78 ◐ †, register 88 ◐, schedule 95, findings 104 ◐ †, falkor 117 ◐ †, cms 137 ◐ †, ecl 152 ◐ †, tracking 180, twin 991 | 991 |
| 38-uc2-reviewer-refused.png | schedule → activity 4102-I03 | pid 44 ◐ †, ecl 81 ◐ †, docs 120 ◐ †, findings 151 ◐ †, falkor 169 ◐ †, register 193 ◐, cms 207 ◐ †, tracking 232, twin 856 | 856 |

## Shell

### 01. 01-shell-presenter-tray-quick-signin.png

![01-shell-presenter-tray-quick-signin.png](01-shell-presenter-tray-quick-signin.png)

The presenter tray (Ctrl+Shift+.) with quick sign-in on: one Sign in all as Package engineer signs every panel in with no window, each app minting and redeeming its own one-time code inside its own frame; sessions and source links listed per panel.

Shows: RFP 2, 4, 5 (per-panel sign-in, no credential in the shell); demo tooling

### 02. 02-shell-uc0-signed-in.png

![02-shell-uc0-signed-in.png](02-shell-uc0-signed-in.png)

UC0 Core layout, every panel signed in as Package engineer: Falkor Surface, 3D Model and SmartPlant P&ID above, iPIMS Asset Register and DMS below; each header shows its trust badge and session.

Shows: RFP 3.1; RFP 4 (each application in its own panel)

### 03. 03-shell-command-bar-typing.png

![03-shell-command-bar-typing.png](03-shell-command-bar-typing.png)

The tag command bar: typing SCS-P-2101A resolves it against the backbone before anything is broadcast.

Shows: RFP 3.1 step 1 (search for a tag)

### 14. 14-shell-message-log.png

![14-shell-message-log.png](14-shell-message-log.png)

The drawer's message log: every postMessage envelope in order with each ack's time, the selected one shown in full (no token in any of them).

Shows: RFP 4 (versioned context contract), RFP 5

### 15. 15-shell-scorecard.png

![15-shell-scorecard.png](15-shell-scorecard.png)

The scorecard: panels active, contract version, sync latency p50 and p95 measured at the shell, and each panel's session as the app reports it.

Shows: RFP 2, 9.11 (measured success criteria)

### 16. 16-shell-panel-registry.png

![16-shell-panel-registry.png](16-shell-panel-registry.png)

The panel registry: every manifest on the allowlist with its origin, topics and contract version, and the log of stage changes.

Shows: RFP 2, 4 (add, remove or replace a panel)

### 17. 17-shell-panel-menu.png

![17-shell-panel-menu.png](17-shell-panel-menu.png)

A panel header's ⋯ menu (here SmartPlant P&ID's), opened on Replace with: Replace with lists every allowlisted panel not on this stage, each with its origin, and Remove from UC0 takes the panel off; either leaves the other panels' frames untouched.

Shows: RFP 2, 4 (add, remove or replace a panel without changes to other panels)

### 42. 42-shell-add-panel-menu.png

![42-shell-add-panel-menu.png](42-shell-add-panel-menu.png)

The stage's + Panel menu on UC3: every allowlisted panel not on this stage with its origin; the ECL's dot is grey because its frame loads only once it is added.

Shows: RFP 2, 4 (add a panel without changes to other panels)

### 43. 43-shell-ecl-added-proof-line.png

![43-shell-ecl-added-proof-line.png](43-shell-ecl-added-proof-line.png)

+ Panel ▸ ECL: the ECL loads into the stage beside the other panels, signs itself in (quick sign-in is on) and joins with the held context; the drawer bar's proof line gives its manifest time, its first sync and how many of the other panels reloaded. Proof line: "Added ECL · manifest 0.42 s · first sync 0.84 s · 0 of 4 other panels reloaded".

Shows: RFP 2, 4 (a panel added with no change to the others, measured)

### 64. 64-shell-reset-to-seed.png

![64-shell-reset-to-seed.png](64-shell-reset-to-seed.png)

The tray's reset: every app returns to its seed through its own server and reports changed or unchanged; the workspace returns to UC0 with no context.

Shows: Demo tooling (leaves the deployment as found)

## UC0 Connected project data (RFP 3.1)

### 04. 04-uc0-sync-chips-filling.png

![04-uc0-sync-chips-filling.png](04-uc0-sync-chips-filling.png)

Enter broadcasts SCS-P-2101A: each panel's dot in the sync row goes hollow and fills with the selection colour as that panel acks. The acks land faster than a screenshot is taken, so the shell's account of them is held for the frame: the moment a second panel acks while another is still hollow, a copy of the sync row and of the bottom bar as they are then sits over the live ones until the frame is taken (the acks themselves are not slowed or held). The panels are mid-update, so some still show their loading state. In this frame filled: pid, register; not filled yet: falkor, twin, docs.

Shows: RFP 3.1 step 1 (selected tag as shared context)

### 05. 05-uc0-every-panel-synced.png

![05-uc0-every-panel-synced.png](05-uc0-every-panel-synced.png)

SCS-P-2101A as a pill; every panel acked it (chips with their own ack times): Falkor's asset card, the 3D model flown to the pump in the selection blue, the P&ID hotspot, the register detail and the datasheet in the DMS.

Shows: RFP 3.1 steps 1 to 2

### 06. 06-uc0-3d-fly-to-selection.png

![06-uc0-3d-fly-to-selection.png](06-uc0-3d-fly-to-selection.png)

Close-up: the 3D Model flown to SCS-P-2101A, the pump alone in the viewer's selection blue, its tag and GlobalId in the focus chip.

Shows: RFP 3.1 step 2 (fly-to and highlight)

### 07. 07-uc0-pid-hotspot.png

![07-uc0-pid-hotspot.png](07-uc0-pid-hotspot.png)

Close-up: SmartPlant P&ID opens the drawing that holds SCS-P-2101A with its hotspot in the context colour and the tag's Properties.

Shows: RFP 3.1 (P&ID to model and back, keeping tag context)

### 08. 08-uc0-register-blank-attribute.png

![08-uc0-register-blank-attribute.png](08-uc0-register-blank-attribute.png)

Close-up: the live iPIMS Asset Register shows SCS-P-2101A's discharge pressure blank.

Shows: RFP 3.1 step 3

### 09. 09-uc0-3d-context-card.png

![09-uc0-3d-context-card.png](09-uc0-3d-context-card.png)

Right-click on SCS-P-2101A in the model: the context card beside the pump with systems, documents by type, critical attributes (discharge pressure blank in the register), check sheets and vendor data.

Shows: RFP 3.1 step 4 (right-click a tag)

### 10. 10-uc0-datasheet-in-dms.png

![10-uc0-datasheet-in-dms.png](10-uc0-datasheet-in-dms.png)

The datasheet JIC-SCS-ME-DS-P2101A chosen in the card opens in the iPIMS DMS panel (close-up): the vendor datasheet preview with the discharge pressure marked.

Shows: RFP 3.1 steps 4 to 5

### 11. 11-uc0-engineer-submits-for-approval.png

![11-uc0-engineer-submits-for-approval.png](11-uc0-engineer-submits-for-approval.png)

As Package engineer, 125 barg entered in the register and submitted: the register's own server accepts it as pending approval; the current value stays blank.

Shows: RFP 3.1 step 6 (native approval workflow)

### 12. 12-uc0-reviewer-refused.png

![12-uc0-reviewer-refused.png](12-uc0-reviewer-refused.png)

Signed in as Project reviewer (after the approver accepted 125 barg): a submit of 130 barg on SCS-P-2101A is refused with 403 by the register's own server and shown in the panel as read-only.

Shows: RFP 3.1 step 7 (read-only access from the source app)

### 13. 13-uc0-tag-without-model-object.png

![13-uc0-tag-without-model-object.png](13-uc0-tag-without-model-object.png)

SCS-PT-1191A has no model object: the 3D Model shows its sub-system module with a banner and acks handled false; the other panels follow the tag.

Shows: RFP 3.1 (tags without a 3D representation)

## UC1 Systems completion (RFP 3.2)

### 18. 18-uc1-completions-layout.png

![18-uc1-completions-layout.png](18-uc1-completions-layout.png)

UC1 Completions layout: the 3D Model and iPIMS Completions above, Primavera and the DMS below.

Shows: RFP 3.2 (panels in scope)

### 19. 19-uc1-system-21-picked.png

![19-uc1-system-21-picked.png](19-uc1-system-21-picked.png)

System 21 Liquid Pumping picked in the CMS's own System picker: the CMS lists its sub-systems with RFC forecasts and names those behind for RFC; the 3D model frames the system, its sub-systems coloured by their CMS stage, the rest dimmed. Listed: 21-01, 21-02, 21-03. Behind for RFC 21-03 (33 days late), 21-01 (14 days late).

Shows: RFP 3.2 step 1 (select the system and fly to it)

### 20. 20-uc1-subsystem-status-in-3d.png

![20-uc1-subsystem-status-in-3d.png](20-uc1-subsystem-status-in-3d.png)

Sub-system 21-01 picked in the system's list: the 3D model frames it at full colour by its CMS stage, its siblings muted and the rest dimmed, with the legend (status, meaning, source rule, tags and objects); the CMS shows the RFC forecast 14 days late under a vendor hold.

Shows: RFP 3.2 step 2 (colour by completion status beside the schedule, explicit legend)

### 21. 21-uc1-3d-card-checksheets.png

![21-uc1-3d-card-checksheets.png](21-uc1-3d-card-checksheets.png)

Right-click in the coloured sub-system: the context card's check sheet row counts the tag's A and B check sheets as the CMS holds them and offers to open them in iPIMS CMS. Card on SCS-PM-2101A: "Check sheets 3 B, 6 A open in iPIMS CMS".

Shows: RFP 3.2 step 3 (right-click the skid, open its B check sheets)

### 22. 22-uc1-checksheets-from-card.png

![22-uc1-checksheets-from-card.png](22-uc1-checksheets-from-card.png)

The check sheet row clicked: the tag goes to every panel and iPIMS CMS opens the tag's check sheets, outstanding first, with the sub-system and RFC context kept. Tag: SCS-PM-2101A.

Shows: RFP 3.2 step 3 (retaining the skid and tag context)

### 23. 23-uc1-blocked-b-checksheets.png

![23-uc1-blocked-b-checksheets.png](23-uc1-blocked-b-checksheets.png)

SCS-PM-2101A's check sheets: two B check sheets blocked pending vendor information (JIC-NKS-VM-2101); the motor is selected in the model and every other panel.

Shows: RFP 3.2 step 4

### 24. 24-uc1-vendor-document-in-dms.png

![24-uc1-vendor-document-in-dms.png](24-uc1-vendor-document-in-dms.png)

The awaited JIC-NKS-VM-2101 opens in the DMS from the blocked check sheet.

Shows: RFP 3.2 step 4 (supporting documents in iPIMS DMS)

### 25. 25-uc1-share-context-link.png

![25-uc1-share-context-link.png](25-uc1-share-context-link.png)

Share context on SCS-PM-2101A: a link that carries only the use case and the tag (uc=uc1, tag=SCS-PM-2101A); whoever opens it signs in to each app themselves and lands on the motor's outstanding check sheets.

Shows: RFP 3.2 step 5 (share a direct link to the outstanding items)

### 26. 26-uc1-completion-pending-approval.png

![26-uc1-completion-pending-approval.png](26-uc1-completion-pending-approval.png)

The engineer completes SCS-P-2101A's B01 check sheet: the CMS's server holds it pending approval; B stays unchanged until an approver accepts it.

Shows: RFP 3.2 (permitted updates through native approval workflows)

### 27. 27-uc1-approver-approves.png

![27-uc1-approver-approves.png](27-uc1-approver-approves.png)

Signed in as Approver: the CMS's approvals queue, SCS-P-2101A B01 approved by the CMS's own server (an approver cannot approve their own completion).

Shows: RFP 3.2 (native approval workflow)

## UC2 Critical path, 4D (RFP 3.3)

### 28. 28-uc2-primavera-layout.png

![28-uc2-primavera-layout.png](28-uc2-primavera-layout.png)

UC2 4D layout as Planner: the 3D Model and material tracking above, Primavera (WBS grid, Gantt with baseline bars, critical flag, data date) and the register below.

Shows: RFP 3.3 (live Primavera panel)

### 29. 29-uc2-4d-look-ahead.png

![29-uc2-4d-look-ahead.png](29-uc2-4d-look-ahead.png)

The 1-month look-ahead: the scrubber spans the model's window from the data date and opens on it, the work planned to start inside it marked in the model.

Shows: RFP 3.3 step 1 (select a 1-month look-ahead)

### 30. 30-uc2-4d-2024-08-10.png

![30-uc2-4d-2024-08-10.png](30-uc2-4d-2024-08-10.png)

The 4D schedule overlay on the current schedule at 2024-08-10: complete work drawn in its own material, not started ghosted, in progress and late against baseline marked, the legend counting tags and objects.

Shows: RFP 3.3 step 2 (play the schedule simulation)

### 31. 31-uc2-4d-2026-12-13.png

![31-uc2-4d-2026-12-13.png](31-uc2-4d-2026-12-13.png)

The 4D schedule overlay on the current schedule at 2026-12-13: complete work drawn in its own material, not started ghosted, in progress and late against baseline marked, the legend counting tags and objects.

Shows: RFP 3.3 step 2 (play the schedule simulation)

### 32. 32-uc2-4d-2027-01-20.png

![32-uc2-4d-2027-01-20.png](32-uc2-4d-2027-01-20.png)

The 4D schedule overlay on the current schedule at 2027-01-20: complete work drawn in its own material, not started ghosted, in progress and late against baseline marked, the legend counting tags and objects.

Shows: RFP 3.3 step 2 (play the schedule simulation)

### 33. 33-uc2-whatif-s1.png

![33-uc2-whatif-s1.png](33-uc2-whatif-s1.png)

Primavera opened on What-if S1 (read-only): the activities S1 reschedules are marked.

Shows: RFP 3.3 steps 2 and 5 (baseline, current and proposed sequences from Primavera)

### 34. 34-uc2-4d-conflict-in-model.png

![34-uc2-4d-conflict-in-model.png](34-uc2-4d-conflict-in-model.png)

At 2026-12-22 on the current schedule, the derived conflict opened from the overlay: the model frames the clashing work, labels the conflict at it (labelled derived) and draws its temporary works as volumes labelled demonstration assumptions. Conflict CF-01.

Shows: RFP 3.3 step 3 (identify the conflict, temporary works and staging)

### 35. 35-uc2-activity-synced-to-3d.png

![35-uc2-activity-synced-to-3d.png](35-uc2-activity-synced-to-3d.png)

Activity 4102-I03 chosen in Primavera: the 3D model selects its work pack's objects in the selection blue and names the activity in its chip; Primavera shows its WBS, dates and relationships.

Shows: RFP 3.3 step 4 (activity and model context)

### 36. 36-uc2-4d-compare-s1.png

![36-uc2-4d-compare-s1.png](36-uc2-4d-compare-s1.png)

At 2026-12-22, What-if S1 played against the current schedule: the compare list names the activities whose state differs, marked in the model, and the derived conflict is struck through as resolved by S1.

Shows: RFP 3.3 steps 5 and 6 (compare the alternative; review the resolution)

### 37. 37-uc2-planner-progress-saved.png

![37-uc2-planner-progress-saved.png](37-uc2-planner-progress-saved.png)

The planner records progress on 4102-I03 in the live Primavera panel (actual start, 5 %): the schedule server saves it.

Shows: RFP 3.3 step 7, second half (planner updates the schedule through the native workflow)

### 38. 38-uc2-reviewer-refused.png

![38-uc2-reviewer-refused.png](38-uc2-reviewer-refused.png)

Project reviewer tries the same progress update on 4102-I03: Primavera's server refuses it.

Shows: RFP 3.3 (read-only access for users without write permission)

## UC3 Data validation (RFP 3.4)

### 39. 39-uc3-findings-layout.png

![39-uc3-findings-layout.png](39-uc3-findings-layout.png)

UC3 Validation layout: the derived findings panel (run time, source versions, refresh approach) beside SmartPlant P&ID, the DMS and the register.

Shows: RFP 3.4 step 2 (the twin flags the exception; findings as a derived panel)

### 40. 40-uc3-finding-across-panels.png

![40-uc3-finding-across-panels.png](40-uc3-finding-across-panels.png)

The SCS-P-2101B discharge pressure finding (rule R-04) opened: the register (blank), the P&ID record (110 barg) and the datasheet in the DMS (125 barg) come to the tag side by side.

Shows: RFP 3.4 steps 2 to 3

### 41. 41-uc3-finding-detail.png

![41-uc3-finding-detail.png](41-uc3-finding-detail.png)

Close-up of the finding: rule, attribute, ECL requirement and version, PO, and every source value with its record, revision and provenance.

Shows: RFP 3.4 (source record, revision, attribute, PO and rule per finding)

### 44. 44-uc3-ecl-required-attribute.png

![44-uc3-ecl-required-attribute.png](44-uc3-ecl-required-attribute.png)

The ECL on the stage opens class Pump for SCS-P-2101B: discharge pressure required and critical, beside the blank register value.

Shows: RFP 3.4 step 2 (required by the ECL)

### 45. 45-uc3-datasheet-value-proposed.png

![45-uc3-datasheet-value-proposed.png](45-uc3-datasheet-value-proposed.png)

The engineer judges the datasheet right and proposes its 125 barg (record and revision) as the validated value: the findings server holds the proposal until an approver decides it; no source record changes.

Shows: RFP 3.4 step 4 (datasheet determined correct)

### 46. 46-uc3-finding-validated.png

![46-uc3-finding-validated.png](46-uc3-finding-validated.png)

As Approver, the engineer's proposal approved in the findings panel: the finding reads Validated 125 barg from the datasheet's revision, who proposed and who approved, and routes the correction to the register and the P&ID owners.

Shows: RFP 3.4 step 4 (validated against the authoritative deliverable)

### 47. 47-uc3-register-update-submitted.png

![47-uc3-register-update-submitted.png](47-uc3-register-update-submitted.png)

The engineer enters the validated 125 barg for SCS-P-2101B in the live register panel and submits it: the register's own server holds it pending approval.

Shows: RFP 3.4 step 5 (update the register through its normal approval workflow)

### 48. 48-uc3-register-approved-source-changed.png

![48-uc3-register-approved-source-changed.png](48-uc3-register-approved-source-changed.png)

The approver approves SCS-P-2101B's 125 barg (and UC0's SCS-P-2101A change) in the register's own approvals queue; the findings panel sees the register's export change and offers a re-run.

Shows: RFP 3.4 step 5 (normal approval workflow)

### 49. 49-uc3-notified.png

![49-uc3-notified.png](49-uc3-notified.png)

Back as Package engineer, Notify on the finding's P&ID route: the findings server builds the notification from the run and the approved review (SCS-P-2101B, 125 barg, the datasheet revision, the P&ID drawing and the 110 barg it holds), addressed to the drawing's originator, and shows it Awaiting correction.

Shows: RFP 3.4 step 6 (notify the engineering company)

### 50. 50-uc3-pid-drop-2-staged.png

![50-uc3-pid-drop-2-staged.png](50-uc3-pid-drop-2-staged.png)

SmartPlant P&ID's Properties for SCS-P-2101B: the engineering company's correction staged as data drop 2 (110 barg → 125 barg against the datasheet revision), labelled a demo event; the P&ID stays read-only.

Shows: RFP 3.4 step 7 (the engineering company's correction arrives)

### 51. 51-uc3-pid-drop-2-received.png

![51-uc3-pid-drop-2-received.png](51-uc3-pid-drop-2-received.png)

Receive drop 2 clicked: the P&ID's Properties read 125 barg with the record Drop 2 from the engineering contractor; the findings panel's run strip says the register and the P&ID changed.

Shows: RFP 3.4 step 7 (refresh the relevant data)

### 52. 52-uc3-rerun-resolved.png

![52-uc3-rerun-resolved.png](52-uc3-rerun-resolved.png)

Re-run, by the declared refresh approach (on demand after a source change): the run log lists run 2 with its time, who ran it and the source versions; SCS-P-2101B's discharge pressure moves to Resolved with each source's value before and after, and the notification reads corrected. The panel's notice: "Run 2: 2 findings resolved, 0 raised. Unresolved findings are as they were.".

Shows: RFP 3.4 step 7 (re-run the comparison; values consistent)

### 53. 53-uc3-sources-agree.png

![53-uc3-sources-agree.png](53-uc3-sources-agree.png)

After the re-run: the register, the P&ID and the DMS datasheet all read 125 barg for SCS-P-2101B, beside the resolved finding.

Shows: RFP 3.4 step 7 (register and P&ID consistent with the validated datasheet)

### 54. 54-uc3-dashboards-equipment-type.png

![54-uc3-dashboards-equipment-type.png](54-uc3-dashboards-equipment-type.png)

The findings panel's Dashboards by equipment type: completeness of the class library's required attributes per type (records, required, filled, not applicable, blank) beside the run's findings by rule and class.

Shows: RFP 3.4 (dynamic dashboards: equipment type)

### 55. 55-uc3-dashboards-system.png

![55-uc3-dashboards-system.png](55-uc3-dashboards-system.png)

Dashboards by system: the same completeness, grouped by system.

Shows: RFP 3.4 (dynamic dashboards: system)

### 56. 56-uc3-dashboards-discipline.png

![56-uc3-dashboards-discipline.png](56-uc3-dashboards-discipline.png)

Dashboards by discipline: the same completeness, grouped by discipline.

Shows: RFP 3.4 (dynamic dashboards: discipline)

### 57. 57-uc3-dashboards-po.png

![57-uc3-dashboards-po.png](57-uc3-dashboards-po.png)

Dashboards by Purchase Order: the same completeness, grouped by Purchase Order.

Shows: RFP 3.4 (dynamic dashboards: Purchase Order)

## UC4 Material tracking (RFP 3.5)

### 58. 58-uc4-late-at-risk-list.png

![58-uc4-late-at-risk-list.png](58-uc4-late-at-risk-list.png)

UC4 Materials layout: material tracking's late, at-risk and unknown tiles and its watch list, each status naming its feed and as-of date, beside the 3D model, register and DMS.

Shows: RFP 3.5 step 1

### 59. 59-uc4-late-material-overlay.png

![59-uc4-late-material-overlay.png](59-uc4-late-material-overlay.png)

The 3D model's late or at-risk material overlay, turned on from the Home view: the camera frames what it flags, late tags red, at-risk amber, unknown white, the rest grey, its legend counting tags and naming the procurement feed's as-of date.

Shows: RFP 3.5 step 1 (model colour-coded late or at risk, visible freshness)

### 60. 60-uc4-late-item-synced.png

![60-uc4-late-item-synced.png](60-uc4-late-item-synced.png)

SCS-PM-2101R, the replacement drive motor for liquid pump B, chosen in the watch list: the register, the 3D model and the DMS follow the tag; tracking opens its material history. The 3D model focuses SCS-PM-2101R.

Shows: RFP 3.5 step 2

### 61. 61-uc4-material-history.png

![61-uc4-material-history.png](61-uc4-material-history.png)

Close-up: SCS-PM-2101R's eight milestones with source and as-of date: fabrication complete, vendor inspection held by an outstanding vendor action, shipment and delivery at risk; clearance outstanding with the open NCR, and the change-out activity it is needed for with its float.

Shows: RFP 3.5 steps 3 to 4

### 62. 62-uc4-escalated.png

![62-uc4-escalated.png](62-uc4-escalated.png)

The coordinator escalates SCS-PM-2101R from tracking: the tracking server records the escalation to procurement, expediting and engineering with the outstanding vendor action, the required-on-site date and the installation activity at risk.

Shows: RFP 3.5 step 5 (escalate the constraint)

### 63. 63-uc4-mitigation-agreed.png

![63-uc4-mitigation-agreed.png](63-uc4-mitigation-agreed.png)

As Approver, a mitigation agreed on the engineer's escalation (accelerate the vendor action): the panel shows who raised and who agreed; the status stays On hold, as the source records decide it.

Shows: RFP 3.5 step 6 (evaluate mitigation options with the stakeholders)
