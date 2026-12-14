# The JIC model

The synthetic JIC model is built by another session in `/home/exedev/projects/chevron-rfp/jic-model` and handed to us through `out/` on its `main` branch. Everything in it is synthetic; vendor and vessel names are invented.

## APS translation in use: compact layout (2026-12-14)

- **URN** `dXJuOmFkc2sub2JqZWN0czpvcy5vYmplY3Q6d2VsbW9waGNvZGpvaHFueW41YXk4eHNjZ2Z2MmswOHJucWp2eHMwczFhcWFicmRlLWNhbnRlcmEtbW9kZWxzL2ppYy1zeW50aGV0aWMtY29tcGFjdC0yMDI2MTIxNGIuaWZj`, object `jic-synthetic-compact-20261214b.ifc`, recorded in `out/compact/aps/translation.json` at jic-model commit `d365229`. 12,778 elements (every sub-system's stage counts in `completions.json`, less its tags without a model object); the join holds on all 2,045 tagged model objects.
- **Viewpoints** `out/compact/viewpoints.json`, same ids as the true-scale ones.
- **What differs.** Structures are true size; the distances between them and the water depth are shortened, and the viewer says so. GlobalIds, tags, property sets and property values (depths, lengths, KPs) are the true-scale model's. World positions differ, an `IfcSite` carries a `JIC_Model.Layout` marker, and type-object GlobalIds differ.
- **Why.** The user chose it on 2026-12-14: only the compact translation holds the replacement motor SCS-PM-2101R (UC4), and the APS translation cap is reached, so the true-scale model is not re-translated.
- The twin's tag data comes from the seed's model commit (`packages/seed/data/meta.json`), not from a translation's own commit.

## APS translation (2026-12-13, true scale, no longer shown)

- **URN** (merged `jic.ifc` only; split files are not published): `dXJuOmFkc2sub2JqZWN0czpvcy5vYmplY3Q6d2VsbW9waGNvZGpvaHFueW41YXk4eHNjZ2Z2MmswOHJucWp2eHMwczFhcWFicmRlLWNhbnRlcmEtbW9kZWxzL2ppYy1zeW50aGV0aWMtMjAyNjEyMTNhLmlmYw`
- **Bucket** `welmophcodjohqnyn5ay8xscgfv2k08rnqjvxs0s1aqabrde-cantera-models`, object `jic-synthetic-20261213a.ifc`, region US, SVF2.
- **Credentials** in `/home/exedev/projects/bimscripts/.env.local` (`APS_CLIENT_ID`, `APS_CLIENT_SECRET`, `APS_MODELS_BUCKET`). Copy into an app's `.env.local`; never print or commit them.
- **Built from** jic-model commit `e27a634`, recorded in `out/aps/translation.json`. 12,752 elements, 16.0 MB.

## Join rule

`atob(viewer externalId) == IFC GlobalId == asset-register.json records[].global_id`, checked on all 2,044 tagged model objects. All elements carry `JIC_Tag` and `JIC_Schedule` properties in the viewer. 30 register-only tags have no model object (FCS 20, MOR 5, SCS 5) (`model_status: "no_model_object"`, `global_id: null`). 3 tags exist only on P&IDs.

## Viewer hints

- Named camera views: `out/viewpoints.json` (21 views in model metres; subtract `model.getData().globalOffset`). Reference page: `jic-model/viewer` (`python3 serve.py`, port 7655).
- FCS enclosure walls and roofs are on storey `FCS/ENCL` (hide it to see inside). Sea-surface disc and navigation aids are on two `SEA` storeys.
- Schedule is also native in the IFC (`IfcTask`, `IfcRelSequence`, `IfcCostItem`).

## Stories

- UC0: `SCS-P-2101A` discharge pressure blank in the register, 125 barg on the datasheet.
- UC3: `SCS-P-2101B` discharge pressure blank in the register, 125 on the datasheet, 110 on the P&ID, required by the ECL for class pump (`blank_and_conflict`, thread B in `demo-stories.json`).
- Schedule: baseline first compression 2027-04-30, forecast 2027-06-18, critical path through `FCS-VSD-6111C`.

## Changes since the first pass (a5900a4)

No tags renamed or removed; about 1,600 new tagged objects. New files: `tag-document-links.json`, `tag-index.json`, `activity-links.json`, `validation-rules.json`, `use-case-coverage.json`, `data-dictionary.json`, `viewpoints.json`, `jic-scenario-S1.xer`. Shapes are additive. Meaning changes: ITR ids `ITR-<tag>-A01/-B01`, ITR type B and status Blocked, punch status Closed, `itr_total`/`itr_complete` count A plus B, `rfc_date` is the end of pre-commissioning, sub-system stage is the least advanced element, legend adds "Conflicting records" and "No completion records", document-register `tags` holds given links only (derived links in `tag-document-links.json`), new revisions A1/B1/Z1 and statuses "Issued for review", "Issued for approval", "On hold", attributes can be "N/A", planted defects add prefixes CQ/MQ/SQ with nullable tag and global_id, `demo-stories.json` has 10 records with `thread` and `checks`, `pid-tags.json` carries `discharge_pressure_barg` for pumps and compressors, 3 tags have no datasheet on purpose.
