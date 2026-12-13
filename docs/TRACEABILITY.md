# Traceability

Every feature cites the RFP section that asks for it. RFP: `/home/exedev/projects/chevron-rfp/iFrame Proposal Draft suppliers.md`. A feature not in this table is parked. Status: planned, building, done (verified in a browser), parked.

| Feature | RFP | Status |
|---|---|---|
| Single URL hosting each application in its own panel | 1, 3, 4 | done (shell seams layout: UC0 frames Falkor, 3D, P&ID, register and DMS cross-site, use-case presets switch with keys 1 to 5 or a click and keep the context: verify:shell layout, switch-keeps-context) |
| Versioned context contract, panels coupled only through it | 4 | planned |
| Tag as minimum shared context; system context desirable | 3.1, 4 | building (register, DMS and P&ID sync on tag and document: verify:uc0, verify:pid; the shell's tag command bar broadcasts to every panel and each header shows its ack: verify:shell enter-syncs, chip-acks) |
| Add, remove or replace a panel without changing others (panel registry) | 2, 4 | planned |
| Native per-panel sign-in, no bypass, no exposed tokens | 2, 4, 5 | planned |
| Write vs read-only enforced by the source app | 3.1 step 6–7, 4 | done (verify:uc0 reviewer-403) |
| Native approval workflow inside the source panel | 3.1, 4 | done (verify:uc0 submit, approve) |
| iPIMS Asset Register panel: object register, attributes, documents, log entries | 3.1 steps 3, 6 | done (verify:uc0) |
| iPIMS DMS panel: document register, datasheet preview with value boxes | 3.1 steps 4–5 | done (verify:uc0 datasheet-box) |
| SmartPlant P&ID panel: generated drawings with tag hotspots, Properties and Related Items, read-only | 3.1, 3.4 | done (verify:pid) |
| Falkor Surface as a panel | 1, 3, 4, 8 | done (apps/falkor: dark stand-in with its own popup sign-in, global tag and alias search, asset card, isometric site map with pins; UC0 step 1 starts here and the register, DMS, P&ID and 3D model follow; a register select shows the card and pin: verify:falkor uc0-search, inbound, alias, no-position, csp, no-leak) |
| Tag search with fly-to and highlight in 3D | 3.1 | done (3D Model panel: register select highlights in the context colour and flies, model click selects in the register, tag and alias search in the panel: verify:twin select-fly, click-select, timings) |
| P&ID to model and back, keeping tag context | 3.1 | building (P&ID side done: register to P&ID, hotspot and Show in Model to every panel, verify:pid; 3D side done: a received tag flies to it, a model click sends the tag, a drawing in the card sends its number: verify:twin; P&ID and 3D not yet driven together in one run) |
| Right-click tag: systems, drawings, critical attributes, vendor data, documents by type | 3.1 | building (3D Model panel done: right-click card, datasheet opens in the DMS: verify:twin context-card; right-click in other panels planned) |
| Alias resolution, multiple matches, unmatched tags, tags without 3D | 3.1, 4 | building (P&ID resolves its native tags and sends them as resolvedFrom; a tag on no P&ID gets a quiet note: verify:pid alias, deep-links; 3D: a tag without a model object shows its sub-system module with a banner and acks handled false, an alias of two tags opens a picker, an unknown tag is reported: verify:twin no-3d, matches; shell command bar: an alias resolves with its chain and PROVIDED or INFERRED, several matches wait for a pick, no match broadcasts nothing: verify:shell alias, no-match) |
| Relationship provenance: Chevron-provided vs inferred, uncertain matches | 3.1, 4 | building (backbone tables in Convex, no panel yet) |
| Provenance review (confirm or flag an inferred link) | 3.1, 3.4 | building (apps/findings Provenance: every required value of the context tag as the register, the datasheet and the P&ID hold it, the datasheet value PROVIDED from a vendor feed or INFERRED from OCR at its own confidence, and the tag's document links and aliases as the backbone holds them, in the shell's PROVIDED and INFERRED vocabulary: verify:findings provenance; Confirm or Flag not built) |
| Visible refresh status and freshness for derived views (trust badges) | 3.4, 3.5, 4 | building (every panel header shows Live source or Derived with source version and age, from the panel's manifest and panel.status: verify:shell trust; run log and refresh planned) |
| Source unavailable / throttled handling without replacing the live panel (chaos controls) | 4 | planned |
| Measured success criteria: panels, sync latency, auth conformance, panel onboarding time (scorecard) | 2, 9.11 | building (drawer scorecard: panels active, contract version, sync latency p50 and p95 measured at the shell, per-panel session as the app reports it; message log with every envelope in full: verify:shell scorecard, drawer-log; onboarding time waits for the panel registry) |
| UC1 completion status by system, 3D colour coding with legend | 3.2 | planned |
| UC1 CMS panel with A/B check sheets, punch items, native updates | 3.2 | planned |
| UC1 share a direct link to outstanding items (context link) | 3.2 step 5 | planned |
| UC2 4D schedule overlay, baseline/current/forecast, scenario comparison | 3.3 | planned |
| UC2 live Primavera panel with activity and tag context | 3.3 | planned |
| UC3 P&ID record holds its own conflicting value (SCS-P-2101B discharge pressure 110 barg) | 3.4 steps 2–3 | done (verify:pid uc3-pid-value) |
| UC3 validation findings panel with source, revision, attribute, PO, rule | 3.4 | done (apps/findings: a derived panel with its own popup sign-in; a validation run applies the model's rules R-01 to R-10 to the seed's register, DMS, P&ID and backbone, the extracted datasheet values and the procurement records, and raises 90 findings, 90 of the 92 planted UC0 and UC3 cases and nothing else (parent_mismatch is reported unchecked: the run has no model assembly tree); each finding names its rule, attribute, ECL requirement and version, PO, and every source value with record, revision and provenance; run time, source versions and refresh approach on screen; selecting a finding brings the register, P&ID and DMS to the tag; an engineer proposes a source value, an approver decides it in the app's own server, the reviewer and a self-approval get 403, and no source record changes: verify:findings uc3-finding, sync, inbound, reviewer-403, self-approve-403, approve, csp, no-leak) |
| UC3 dashboards by PO, discipline, equipment type, system | 3.4 | done (apps/findings Dashboards: completeness of the class library's required attributes by equipment type, system, discipline and PO, and findings by rule and class, from the run's counts; equal to the counts recomputed from the seed's 2,076 register records and 7,439 required values: verify:findings dashboards) |
| UC3 ECL required attributes | 3.4 | done (apps/ecl: light, read-only class library with its own popup sign-in; the ECL-SYN 3.2 version on screen; every class with its required attributes, critical marks, unit, data type and the deliverable of record with its basis; a selected tag opens its class with the tag as context; a class's tags send the tag; SCS-P-2101B opens Pump with Discharge pressure required and critical beside the blank register, the 125 datasheet and the 110 P&ID: verify:ecl sign-in, uc3-required, attribute-detail, unknown-tag, broadcast, csp, no-leak) |
| UC3 re-run comparison after source correction | 3.4 step 7 | planned |
| UC4 tag and material status through the supply chain, clearance states | 3.5 | planned |
| UC4 late and at-risk model overlay, visible freshness | 3.5 | planned |
| Presenter tray and reset | demo tooling, not product | planned |
| AI assistant that drives panels | none | parked |
