# Demo tour

42 screenshots of the deployed workspace (https://capitcalc.vercel.app), taken by `pnpm tour` (scripts/tour.mjs) in Chromium at 1920x1200 on 2026-12-13 22:38 UTC. Open index.html for the gallery.

## Shell

### 01. 01-shell-presenter-tray-persona.png

![01-shell-presenter-tray-persona.png](01-shell-presenter-tray-persona.png)

The presenter tray (Ctrl+Shift+.) after one click on Package engineer: every app signed in through its own popup on its own origin, sessions and source links listed per panel.

Shows: RFP 2, 4, 5 (native per-panel sign-in); demo tooling

### 02. 02-shell-uc0-signed-in.png

![02-shell-uc0-signed-in.png](02-shell-uc0-signed-in.png)

UC0 Core layout, every panel signed in as Package engineer: Falkor Surface, 3D Model and SmartPlant P&ID above, iPIMS Asset Register and DMS below; each header shows its trust badge and session.

Shows: RFP 3.1; RFP 4 (each application in its own panel)

### 03. 03-shell-command-bar-typing.png

![03-shell-command-bar-typing.png](03-shell-command-bar-typing.png)

The tag command bar: typing SCS-P-2101A resolves it against the backbone before anything is broadcast.

Shows: RFP 3.1 (search for a tag), step 1

### 14. 14-shell-message-log.png

![14-shell-message-log.png](14-shell-message-log.png)

The drawer's message log: every postMessage envelope in order, the selected one shown in full (no token in any of them).

Shows: RFP 4 (versioned context contract), RFP 5

### 15. 15-shell-scorecard.png

![15-shell-scorecard.png](15-shell-scorecard.png)

The scorecard: panels active, contract version, sync latency p50 and p95 measured at the shell, and each panel's session as the app reports it.

Shows: RFP 2, 9.11 (measured success criteria)

### 16. 16-shell-panel-registry.png

![16-shell-panel-registry.png](16-shell-panel-registry.png)

The panel registry: every manifest on the allowlist with its origin, topics and contract version; remove, replace and add for the use case on screen.

Shows: RFP 2, 4 (add, remove or replace a panel)

### 42. 42-shell-reset-to-seed.png

![42-shell-reset-to-seed.png](42-shell-reset-to-seed.png)

The tray's reset: every app returns to its seed through its own server and reports changed or unchanged; the workspace returns to UC0 with no context.

Shows: Demo tooling (leaves the deployment as found)

## UC0 Connected project data (RFP 3.1)

### 04. 04-uc0-sync-travelling.png

![04-uc0-sync-travelling.png](04-uc0-sync-travelling.png)

Enter broadcasts SCS-P-2101A: the selection colour travels along the seams to every panel (held mid-travel for the picture).

Shows: RFP 3.1 (selected tag as shared context), step 1

### 05. 05-uc0-every-panel-synced.png

![05-uc0-every-panel-synced.png](05-uc0-every-panel-synced.png)

SCS-P-2101A as a pill; every panel acked it (chips with their own ack times): Falkor's asset card, the 3D model flown to the pump in the selection blue, the P&ID hotspot, the register detail and the datasheet in the DMS.

Shows: RFP 3.1 steps 1 to 2

### 06. 06-uc0-3d-fly-to-selection.png

![06-uc0-3d-fly-to-selection.png](06-uc0-3d-fly-to-selection.png)

Close-up: the 3D Model flown to SCS-P-2101A, the pump alone in the viewer's selection blue, its tag and GlobalId in the focus chip.

Shows: RFP 3.1 (fly-to and highlight), step 2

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

Right-click on SCS-P-2101A in the model: systems, drawings, critical attributes (discharge pressure blank in the register), vendor data and documents by type.

Shows: RFP 3.1 (right-click a tag), step 4

### 10. 10-uc0-datasheet-in-dms.png

![10-uc0-datasheet-in-dms.png](10-uc0-datasheet-in-dms.png)

The datasheet JIC-SCS-ME-DS-P2101A chosen in the card opens in the iPIMS DMS panel (close-up): the vendor datasheet preview that holds the discharge pressure.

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

### 17. 17-uc1-completions-layout.png

![17-uc1-completions-layout.png](17-uc1-completions-layout.png)

UC1 Completions layout: the 3D Model and iPIMS Completions above, Primavera and the DMS below.

Shows: RFP 3.2 (panels in scope)

### 18. 18-uc1-subsystem-status-in-3d.png

![18-uc1-subsystem-status-in-3d.png](18-uc1-subsystem-status-in-3d.png)

Sub-system 21-01 picked in Completions: the 3D model frames it coloured by its CMS stage, the rest dimmed, with the legend (status, meaning, source rule, tags and objects); the CMS shows the RFC forecast 14 days late under a vendor hold.

Shows: RFP 3.2 steps 1 to 2 (colour by completion status, explicit legend)

### 19. 19-uc1-blocked-b-checksheets.png

![19-uc1-blocked-b-checksheets.png](19-uc1-blocked-b-checksheets.png)

SCS-PM-2101A's check sheets: two B check sheets blocked pending vendor information (JIC-NKS-VM-2101); the motor is selected in the model and every other panel.

Shows: RFP 3.2 steps 3 to 4

### 20. 20-uc1-vendor-document-in-dms.png

![20-uc1-vendor-document-in-dms.png](20-uc1-vendor-document-in-dms.png)

The awaited JIC-NKS-VM-2101 opens in the DMS from the blocked check sheet.

Shows: RFP 3.2 (supporting documents in iPIMS DMS), step 4

### 21. 21-uc1-share-context-link.png

![21-uc1-share-context-link.png](21-uc1-share-context-link.png)

Share context on SCS-PM-2101A: a link that carries only the use case and the tag (uc=uc1, tag=SCS-PM-2101A); whoever opens it signs in to each app themselves and lands on the motor's outstanding check sheets.

Shows: RFP 3.2 step 5 (share a direct link to the outstanding items)

### 22. 22-uc1-completion-pending-approval.png

![22-uc1-completion-pending-approval.png](22-uc1-completion-pending-approval.png)

The engineer completes SCS-P-2101A's B01 check sheet: the CMS's server holds it pending approval; B stays unchanged until an approver accepts it.

Shows: RFP 3.2 (permitted updates through native approval workflows)

### 23. 23-uc1-approver-approves.png

![23-uc1-approver-approves.png](23-uc1-approver-approves.png)

Signed in as Approver: the CMS's approvals queue, SCS-P-2101A B01 approved by the CMS's own server (an approver cannot approve their own completion).

Shows: RFP 3.2 (native approval workflow)

## UC2 Critical path, 4D (RFP 3.3)

### 24. 24-uc2-primavera-layout.png

![24-uc2-primavera-layout.png](24-uc2-primavera-layout.png)

UC2 4D layout as Planner: the 3D Model and material tracking above, Primavera (WBS grid, Gantt with baseline bars, critical flag, data date) and the register below.

Shows: RFP 3.3 (live Primavera panel)

### 25. 25-uc2-whatif-s1.png

![25-uc2-whatif-s1.png](25-uc2-whatif-s1.png)

Primavera opened on What-if S1 (read-only): the activities S1 reschedules are marked.

Shows: RFP 3.3 steps 2 and 5 (baseline, current and proposed sequences)

### 26. 26-uc2-activity-synced-to-3d.png

![26-uc2-activity-synced-to-3d.png](26-uc2-activity-synced-to-3d.png)

Activity 4102-I03 chosen in Primavera: the 3D model selects its work pack's objects in the selection blue and names the activity in its chip.

Shows: RFP 3.3 step 4 (activity and model context)

### 27. 27-uc2-4d-2024-08-10.png

![27-uc2-4d-2024-08-10.png](27-uc2-4d-2024-08-10.png)

The 4D schedule overlay on the current schedule at 2024-08-10: elements painted not started, in progress, complete or late against baseline, the legend counting tags and objects.

Shows: RFP 3.3 steps 1 to 2 (play the schedule simulation)

### 28. 28-uc2-4d-2026-12-13.png

![28-uc2-4d-2026-12-13.png](28-uc2-4d-2026-12-13.png)

The 4D schedule overlay on the current schedule at 2026-12-13: elements painted not started, in progress, complete or late against baseline, the legend counting tags and objects.

Shows: RFP 3.3 steps 1 to 2 (play the schedule simulation)

### 29. 29-uc2-4d-2027-01-20.png

![29-uc2-4d-2027-01-20.png](29-uc2-4d-2027-01-20.png)

The 4D schedule overlay on the current schedule at 2027-01-20: elements painted not started, in progress, complete or late against baseline, the legend counting tags and objects.

Shows: RFP 3.3 steps 1 to 2 (play the schedule simulation)

### 30. 30-uc2-4d-compare-conflict.png

![30-uc2-4d-compare-conflict.png](30-uc2-4d-compare-conflict.png)

At 2026-12-22, What-if S1 played against the current schedule: the compare list names the activities whose state differs, and the derived conflict CF-01 (labelled derived, temporary works as demonstration assumptions) is marked resolved by S1.

Shows: RFP 3.3 steps 3, 5 and 6

### 31. 31-uc2-4d-look-ahead.png

![31-uc2-4d-look-ahead.png](31-uc2-4d-look-ahead.png)

The 1-month look-ahead: the scrubber spans the model's window from the data date and opens on it.

Shows: RFP 3.3 step 1

### 40. 40-uc2-planner-progress-saved.png

![40-uc2-planner-progress-saved.png](40-uc2-planner-progress-saved.png)

The planner records progress on 4102-I03 in the live Primavera panel (actual start, 5 %): the schedule server saves it.

Shows: RFP 3.3 step 7 (planner updates the schedule through the native workflow)

### 41. 41-uc2-reviewer-refused.png

![41-uc2-reviewer-refused.png](41-uc2-reviewer-refused.png)

Project reviewer tries the same progress update on 4102-I03: Primavera's server refuses it.

Shows: RFP 3.3 (read-only access for users without write permission)

## UC3 Data validation (RFP 3.4)

### 32. 32-uc3-findings-layout.png

![32-uc3-findings-layout.png](32-uc3-findings-layout.png)

UC3 Validation layout: the derived findings panel (run time, source versions, refresh approach) beside SmartPlant P&ID, the DMS and the register.

Shows: RFP 3.4 (validation findings as a derived panel)

### 33. 33-uc3-finding-across-panels.png

![33-uc3-finding-across-panels.png](33-uc3-finding-across-panels.png)

The SCS-P-2101B discharge pressure finding (rule R-04) opened: the register (blank), the P&ID record (110 barg) and the datasheet in the DMS (125 barg) come to the tag side by side.

Shows: RFP 3.4 steps 2 to 3

### 34. 34-uc3-finding-detail.png

![34-uc3-finding-detail.png](34-uc3-finding-detail.png)

Close-up of the finding: rule, attribute, ECL requirement and version, PO, and every source value with its record, revision and provenance.

Shows: RFP 3.4 (source record, revision, attribute, PO and rule per finding)

### 35. 35-uc3-ecl-required-attribute.png

![35-uc3-ecl-required-attribute.png](35-uc3-ecl-required-attribute.png)

The ECL added from the panel registry: it joins with the held context and opens class Pump for SCS-P-2101B, discharge pressure required and critical, beside the blank register value.

Shows: RFP 3.4 (ECL required attributes), step 2

## UC4 Material tracking (RFP 3.5)

### 36. 36-uc4-late-at-risk-list.png

![36-uc4-late-at-risk-list.png](36-uc4-late-at-risk-list.png)

UC4 Materials layout: material tracking's late, at-risk and unknown tiles and its watch list, each status naming its feed and as-of date, beside the 3D model, register and DMS.

Shows: RFP 3.5 step 1

### 37. 37-uc4-late-item-synced.png

![37-uc4-late-item-synced.png](37-uc4-late-item-synced.png)

TIE-PLET-4162 chosen in the watch list: the register, the 3D model and the DMS follow the tag; tracking opens its material history.

Shows: RFP 3.5 step 2

### 38. 38-uc4-material-history.png

![38-uc4-material-history.png](38-uc4-material-history.png)

Close-up: TIE-PLET-4162's eight milestones with source and as-of date: fabrication complete, vendor inspection held by an outstanding vendor action, shipment and delivery at risk; clearance outstanding and the installation activity.

Shows: RFP 3.5 steps 3 to 4

### 39. 39-uc4-late-material-overlay.png

![39-uc4-late-material-overlay.png](39-uc4-late-material-overlay.png)

The 3D model's late or at-risk material overlay: late tags red, at-risk amber, the rest grey, its legend counting tags and naming the procurement feed's as-of date.

Shows: RFP 3.5 (late and at-risk model overlay, visible freshness), step 1
