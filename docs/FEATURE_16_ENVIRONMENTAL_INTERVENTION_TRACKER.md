# Feature 16 — Environmental Intervention Tracker

## Official Identity
- **Official Module Name:** Environmental Intervention Tracker (Module 16)
- **Authoritative Spec:** `public/assets/aistudio/ECOSPHERE_AI_UI_UX_MASTER_BLUEPRINT_5e4bf064.md` §12.16
- **Routes:**
  - `/app/interventions` — List, filter, and switch views (`Table` | `Board` | `Map`)
  - `/app/interventions/new` — 7-step proposal wizard (`Problem`, `Location`, `Action`, `People & resources`, `Timeline`, `Baseline & indicators`, `Review & submit`)
  - `/app/interventions/:interventionId` — Detail workspace with 5-stage `LoopTracker`, distinct lifecycle & verification badges, and 7 tabs (`Overview`, `Plan & milestones`, `Participants & resources`, `Progress`, `Indicators`, `Evidence`, `Report`)

## Core Architecture & Canonical Data Reuse
- **Database Migration:** `015_f16_v1_intervention_tracker` in `src/server/db.ts`.
  - Safely extends the canonical `interventions` table (preserving F07 BACI foreign keys) with F16 lifecycle, verification, safety, location precision, and outcome notes columns.
  - Adds normalized child tables: `intervention_milestones`, `intervention_participants`, `intervention_resources`, `intervention_indicators`, `intervention_updates`, `intervention_verifications`, and `impact_records`.
  - Reuses the canonical `intervention_evidence` table.
- **API Router:** `src/server/interventions/interventionRouter.ts`, mounted at `/api/v1/interventions` in `src/server/apiV1Router.ts` and documented in `src/server/openapi.ts`.
- **Ledger Integration (F08):** Writes hash-chained `INTERVENTION_*` and `VERIFICATION_DECISION_RECORDED` events via `LedgerService` inside SQLite transactions.
- **F07 BACI Compatibility:** Maps F16 lifecycle stages and categories to F07 canonical status/type columns on every update and links directly to `/app/impact/baci?interventionId=:id`.
- **F13 Recommendation Handoff:** `InterventionWizardPage` reads navigation `state` (`{ title, description, location, category }`) and query parameters (`?reportId=...&recommendationId=...`).

## Key Scientific & Governance Guarantees
- **Completed ≠ Verified:** Lifecycle `stage` (`DRAFT`, `PROPOSED`, `APPROVED`, `IN_PROGRESS`, `PAUSED`, `COMPLETED`, `CANCELLED`) is tracked separately from `verificationState` (`NOT_SUBMITTED`, `UNDER_REVIEW`, `NEEDS_INFORMATION`, `COMMUNITY_VERIFIED`, `NOT_VERIFIED`).
- **Independent Approval & Verification:** Creators, leads, and participants are blocked (`403 CONFLICT_OF_INTEREST`) from approving (`PROPOSED -> APPROVED`) or verifying outcomes; only independent Reviewers or Administrators may perform those actions.
- **Missing Measurements Stay Missing:** Null/absent `before` and `after` indicator values are never coerced to `0`; UI displays `Not measured` / `Not yet collected` and warns about missing baselines.
- **Cancel Retains History:** Cancellation requires a reason (`>= 5` chars) and archives the record without deleting history.
- **Privacy & Export Safety:** Small participant groups (`< 5`) are summarized without exposing individual identities; CSV exports neutralize spreadsheet formula injection (`=`, `+`, `-`, `@`, `\t`, `\r`).
