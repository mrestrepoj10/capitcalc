# capitcalc

capitcalc is a demo of a multi-panel orchestrated interface for capital-project engineering data. A workspace shell frames several separately deployed source applications side by side and keeps them in sync on one shared context (a tag, a system, a document, a schedule activity). We drive it live to win a proposal. It is not a product anyone signs up for.

The requirements come from one document: `/home/exedev/projects/chevron-rfp/iFrame Proposal Draft suppliers.md` (the RFP). Read it before you build a feature. Every feature cites the RFP section that asks for it in `docs/TRACEABILITY.md`. A feature with no citation is parked, however good it is.

`main` shows use case 0 only. All five use cases are on the branch `all-use-cases`; `docs/DECISIONS.md` (Use case 0 alone) says what was taken out and how to bring it back.

Settled decisions are in `docs/DECISIONS.md`. Do not reopen them. The decision log is `docs/decisions.tsv` (one row per decision; append only).

## What we never compromise on

### 1. The panels are really separate applications

Every source application is its own Next.js app, deployed as its own Vercel project on its own default `*.vercel.app` address. The shell frames them cross-site. A panel talks to the shell and to other panels only through `window.postMessage` messages defined in `packages/contract`. No panel imports another panel's code, reads its storage, or shares its session. A Chevron architect who opens dev tools must see different sites and real messages.

### 2. Each application owns its sign-in and its permissions

Each source app signs the user in itself (a popup, then a session the app keeps). The shell never sees a credential and never decides what a user may do. A read-only refusal or an approval state comes from the app's own server, never from hiding a button. No URL, message payload or log line carries a token.

### 3. One story, and values that agree

All engineering data comes from the synthetic JIC model in `/home/exedev/projects/chevron-rfp/jic-model/out/` (sidecar JSON, IFC, XER). Never type a value into a component. Two panels that disagree about a tag are a bug, unless the disagreement is a planted defect the story is about.

### 4. Bold means precise

Light theme. Dense, quiet surfaces in the manner of Vercel, Stripe, Linear, Cursor and Devin (references in `/home/exedev/projects/chevron-rfp/design/`). Boldness lives in three signature moments only: the sync row (one dot per panel beside the context pill) filling with the selection colour in the order the panels acknowledge it, the tag command bar where typed tags become pills, and the motion when a use-case layout changes. Follow Emil Kowalski's rules for every interaction (the `emil:*` skills). Animate `transform` and `opacity` only, keep UI motion under 300 ms, give every animation a `prefers-reduced-motion` path, and use `tabular-nums` for changing numbers.

The framed source apps look like the real products they stand in for (layouts in `/home/exedev/projects/chevron-rfp/ui-references/`), not like the shell. Never copy a vendor logo or exact icon set.

### 5. Nothing on screen names the client

No "Chevron" anywhere in the apps, repo names, deployment names, or page titles. Product names (iPIMS, Primavera, SmartPlant P&ID, Falkor Surface, ECL) are fine as panel titles.

## Terminology

- **Shell** is the host app at `apps/shell`. **Source app** is a framed application that stands in for a real product. **Derived panel** is a panel the POC itself builds on the backbone (findings, dashboards, tracking). **Backbone** is the relationship index (tag to document, tag to model object, tag to activity), each link with provenance.
- **Context** is the shared selection. **Contract** is the versioned message protocol in `packages/contract`.
- **Tag** is an equipment tag such as `SCS-P-2101A`. In the 3D model the identity is the IFC GlobalId, never the viewer's dbId.
- **Persona** is one of four demo users: package engineer (write), project reviewer (read-only), approver, planner.

## How we build

- Next.js 16 App Router, React 19, shadcn on the UI SDK base, Tailwind 4, Geist. One Convex project; each app touches only its own tables and checks its own session.
- Read `node_modules/next/dist/docs/` and `node_modules/@ui-sdk/react/docs/` before writing Next.js or UI SDK code. UI SDK idioms: `render={<Button />}`, not `asChild`. Toasts come from `@/components/ui/toast`.
- Pinned: Node 24, pnpm 11.15.1, Next.js 16.5.1, React 19.3.1, `@ui-sdk/core` and `@ui-sdk/react` at exactly `0.1.0-beta.25` (no caret; bump deliberately).
- Local dev is cross-site, like production: shell at `http://localhost:3000`, register at `http://127.0.0.1:3101`, docs at `http://127.0.0.2:3102`, each later app on 3103+ at its own loopback address (`127.0.0.3`, ...), because cookies ignore ports and two apps on one host would share a cookie jar. `pnpm verify:spike` reruns the sign-in proof and `pnpm verify:uc0` the UC0 steps 3 to 7 in Chromium.
- Verifiers in another worktree: set `VERIFY_PORT_OFFSET` to a multiple of 100 (`VERIFY_PORT_OFFSET=100 pnpm verify:uc0` serves the shell on 3100, register on 3201, ...), so two worktrees verify at once. 0, the default, keeps the ports above.
- Data: `pnpm seed:build` rebuilds `packages/seed/data/` and the DMS preview images from the JIC model and fails on any model shape change; `pnpm seed:load [register|docs|backbone]` resets those tables on the Convex dev deployment (code in `packages/backend/convex/`).
- Never run `next build` on this machine. Type-check and lint here; Vercel builds.
- Deploys: each push to `main` deploys every affected app to its own Vercel project (`capitcalc`, `capitcalc-register`, `capitcalc-docs`, `capitcalc-pid`, `capitcalc-twin`, `capitcalc-falkor`, all on `https://<project>.vercel.app`). Convex functions deploy to production from `main`'s tip after each push (`.github/workflows/convex-deploy.yml`). Never deploy them from another branch or a stale tree: that removes functions `main` has. If that run fails, run `npx convex deploy` in `packages/backend` from an up-to-date `main`. Setup, env, and how to run the verifiers against the deployed apps are in `docs/DECISIONS.md` under Hosting.
- This machine runs many dev servers. Never `pkill -f`. Kill only a PID you captured at spawn.
- Credentials live in `.env.local` files and in Vercel. Never print, log or commit them.
- Commit small, verified units. A unit is done when you have driven it in a real browser, not when it compiles.
