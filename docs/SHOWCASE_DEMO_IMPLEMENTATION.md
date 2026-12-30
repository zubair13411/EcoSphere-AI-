# EcoSphere AI — Public Showcase Demo System Implementation Report

## Overview

The accountless Public Showcase Demo System lets any website visitor click **Demo** in the public header (desktop or mobile) or visit `/demo` to enter a fully populated EcoSphere AI workspace immediately as **`EcoSphere Showcase Researcher`** (`DEMO ACCOUNT`, organization: **`EcoSphere Demonstration Research Institute`**) without registering, logging in, connecting external providers, or supplying credentials.

## Architecture & Production Isolation

- **Per-session isolated SQLite**: Each demo session allocates a fresh `BackendDatabase({ dbPath: ':memory:', storageDir })` instance with zero reads/writes to `.ecosphere-data/ecosphere-backend.sqlite`.
- **Per-session isolated PostgreSQL (F19)**: Each demo session allocates an in-memory PGlite WASM instance (`CollaborationPgDatabase({ inMemory: true, storageDir })`), auto-authenticating `cusr-demo-researcher` strictly within the sandbox.
- **Isolated artifacts & exports**: Temporary file outputs (including F20 Blueprint Markdown/PDF exports) write strictly under `/tmp/ecosphere-demo-sandboxes/<sessionId>`.
- **Cookie & CSRF protection**: Session identity is stored in an HttpOnly cookie (`ecosphere_demo_sid`) scoped to `/api/v1/demo`. Mutating endpoints reject cross-origin `Origin` headers with `403 CSRF_BLOCKED`.
- **Global fetch transport**: When Showcase Demo mode is active, `src/services/demoTransport.ts` rewrites `/api/v1/*` requests to `/api/v1/demo/sandbox/*`, attaches `X-Requested-With: EcoSphere-Demo` and `credentials: 'include'`, and strips any real Firebase `Authorization` header.
- **Response tagging**: All sandbox responses carry `X-EcoSphere-Demo-Sandbox: true` and an ASCII-sanitized `X-EcoSphere-Disclaimer` header.
- **Safe Reset & Exit**: **Reset Demo** destroys and re-seeds the visitor's isolated sandbox; **Exit Demo** destroys the sandbox, clears the demo cookie, deactivates the fetch interceptor, and returns cleanly to the public website without disturbing any real Firebase Auth session.

## Seeded Feature Coverage (F01–F20 + Core Modules)

Every demo session seeds connected, deterministic demonstration records across three storylines plus one honest planning context:

1. **DEMO CASE A — Sample Creek Basin (`DEMO_SITE_001`)**: Multiprobe water station (22 readings, storm turbidity pulse to `41.8 NTU`), verified citizen report with SHA-256 photo evidence & peer review consensus, 30m DEM watershed delineation & connectivity, preloaded Sentinel-2 NDVI scene pair, EPA SWMM 5.2.4 digital twin (`dt-model-demo-creek`) with baseline vs bio-swale scenario runs, completed bio-swale intervention with milestone, approved comparison group (`ELIGIBLE`), BACI impact evaluation (`-11.4 NTU`, 95% CI `-20.1` to `-2.7`, `p = 0.018`), and approved F20 deployment blueprint.
2. **DEMO CASE B — Ridge Sample Plot (`DEMO_SITE_002`)**: Manual soil moisture logger (6 readings illustrating the 15-sample forecasting threshold), soil health sites, White Oak tree cohort, `NEEDS_INFORMATION` erosion report with open dispute, active contour-mulching intervention, and recommendations.
3. **DEMO CASE C — Urban Drainage Corridor (`DEMO_SITE_003`)**: Simulated air node (18 PM2.5 readings), open/acknowledged threshold exceedance alerts, storm grate report (`UNDER_REVIEW`), `SENSOR_SPIKE` anomaly event, hard-disqualifier comparison group (`HYDROLOGICAL_SPILLOVER`), and catch-basin trap intervention.
4. **Honest Planning Context (`DEMO_SITE_TURAG_PLAN`)**: Tongi–Turag corridor planning context with zero synthetic monitoring readings.
5. **Evidence Ledger Tamper Demonstration**: 10 append-only SHA-256 ledger events, 1 checkpoint, and 1 intentionally altered event (`DEMO_LEDGER_TAMPER_01`, updating `canonical_payload` with the append-only trigger dropped and immediately restored) so the Evidence Ledger UI displays a genuine `Chain: TAMPER DETECTED` alert.
6. **F19 Collaboration Portal**: 1 organization, 2 workspaces, 3 active projects, tasks, milestones, 2 shared evidence dossiers, 1 access grant, 1 pending invitation, comment, and notification in in-memory PGlite.
7. **F20 Deployment Blueprints**: 3 pilot projects, 3 blueprints, 1 replication record, and 6 generated MD/PDF exports inside the isolated session export directory.
8. **F15 Copilot Honesty**: Marked strictly as `PRECOMPUTED DEMO PREVIEW — LIVE GEMINI NOT CONNECTED` (`liveAiConnected: false`).

## Key Fixes Completed During Verification

- **`src/server/demo/demoSandboxSeed.ts`**: Aligned seeded records with real repository schemas and TypeScript enums across devices, alerts, reports, verification reviews, science measurements/QA results, hydrology DEM metadata & connectivity, digital twin drainage/subcatchments, comparison engine thresholds/weights/roles, impact sites, anomaly events, `evidence_ledger` tamper trigger handling, and PGlite `evidence_items` parameter binding.
- **`src/server/demo/demoRouter.ts`**: Sanitized `X-EcoSphere-Disclaimer` response header to strict ASCII so Node HTTP never throws `ERR_INVALID_CHAR` on em-dashes.
- **`src/components/layout/PublicShell.tsx`**: Wired desktop and mobile **Demo** buttons to display a loading state and navigate to `/app` upon session creation (or `/demo` on failure).
- **Demo access gates across 17 feature pages**: Updated `isVerifiedCloud` / `isFirebaseSignedIn` / `canProcessSatellite` / `SensorsRegistryPage` / `DeviceDetailPage` checks to honor `useShowcaseDemo().isShowcaseDemo` against the isolated sandbox.
- **`src/features/collaboration/CollaborationPortalPage.tsx`**: Waits for `ShowcaseDemoContext.isInitializing` before calling `/auth/session` and re-bootstraps when `isShowcaseDemo` or `demoRevision` changes, preventing direct loads of `/app/collaboration` from racing ahead of the fetch interceptor.
- **`src/components/layout/AppShell.tsx`, `src/features/dashboard/DashboardPage.tsx`, `src/components/ui/SurfacePrimitives.tsx`**: Suppressed onboarding nudge inside demo mode, greeted `EcoSphere Showcase Researcher`, and kept `<DemoBanner />` on a single crisp row at desktop widths.

## Verification Results

- **Unit & HTTP integration tests** (`npx --yes tsx --test src/server/demo/demo.test.ts`): **2/2 passed** (seeding SQLite/PGlite/F20, CSRF rejection, cookie creation, catalog honesty, sandbox `/reports`, F19 `/auth/session` & `/dashboard`, migration block `403`, cross-session isolation, reset, and exit cleanup).
- **TypeScript & build**: `compile_applet` succeeded; `lint_applet` (`tsc --noEmit`) passed with zero errors.
- **Live browser verification (Headless Chromium via `playwright-cli`)**:
  - Desktop (`1440x900`): Verified public **Demo** button navigates to `/app`, renders single-row `<DemoBanner />`, greets `EcoSphere Showcase Researcher`, opens `ShowcaseExplorerDrawer`, loads Evidence Ledger (`Chain: TAMPER DETECTED`, 10 events, 1 checkpoint), Deployment Blueprints (3 pilots, 3 blueprints, 6 exports, 47 telemetry), and Collaboration Portal (auto-authenticated, 1 org, 2 workspaces, 3 projects, 0 login prompts).
  - Mobile (`390x844`): Verified responsive `<DemoBanner />`, header, greeting, and bottom navigation without clipping or overflow.
  - Lifecycle: Verified **Reset Demo** and **Exit Demo** return cleanly to `/` with **0 console errors**.
- **Production data integrity**: Verified `.ecosphere-data/ecosphere-backend.sqlite` remained unchanged (`1552384` bytes, untouched mtime) and all demo artifacts were written inside `/tmp/ecosphere-demo-sandboxes/`.
