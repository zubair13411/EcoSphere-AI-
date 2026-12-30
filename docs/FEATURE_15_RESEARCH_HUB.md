# Feature 15 — Open Environmental Research Hub

## 1. Official Feature Identity
- **Feature Number**: 15
- **Official Name**: Open Environmental Research Hub (`Research Hub` / `My Research`)
- **Authoritative Source**: `ECOSPHERE_AI_UI_UX_MASTER_BLUEPRINT_5e4bf064.md` §12.15, `src/app/routeCatalog.ts` (`pub-research*`, `app-research`)
- **Primary Objective**: Find, understand, cite, submit, review, and reuse open environmental research articles, reports, datasets, projects, and researcher profiles.

## 2. Scope & Architecture
- **Database Migration**: `014_f15_v1_research_hub` (`src/server/db.ts`)
  - `research_items` — Canonical storage for published and submitted articles, reports, datasets, projects, and publications, including provenance (`origin`, `sourceName`, `observedAt`, `isSimulated`, `quality`, `isDemo`), licences, DOIs, variable dictionaries, preview rows, file metadata, and review moderation state (`DRAFT`, `SUBMITTED`, `PUBLISHED`, `REJECTED`).
  - `researcher_profiles` — Self-declared affiliation, expertise tags, region focus, and authored item links without fabricated bibliometrics.
  - `user_saved_research_items` — Per-user saved/bookmarked items (`UNIQUE(user_uid, item_id)`).
  - `user_saved_research_searches` — Per-user saved search filter configurations.
  - `research_broken_link_reports` — Broken external source URL issue tracking.
- **Backend Services & API** (`src/server/research/`):
  - `ResearchRepository` (`researchRepository.ts`): Seeds canonical sample library on empty database, executes full-text and multi-facet SQLite queries, computes facet counts, enforces rights/metadata submission validation, handles admin approval/rejection, and manages user bookmarks/saved searches.
  - `createResearchRouter` (`researchRouter.ts`): Mounted at `/api/v1/research` and documented in `src/server/openapi.ts`:
    - Public endpoints: `GET /items`, `GET /facets`, `GET /researchers`, `GET /researchers/:id`, `GET /items/:id` (strictly `PUBLISHED` only), `GET /items/:id/download/:fileIndex` (serves formula-safe RFC 4180 CSV only when `isAvailable: true`), `POST /items/:id/report-link`.
    - Authenticated endpoints (`auth.authenticate` + `auth.requireVerifiedEmail`):
      - `GET/POST/DELETE /my/saved-items`
      - `GET/POST/DELETE /my/saved-searches`
      - `GET /my/submissions`
      - `POST /submissions` (requires `researcher` or `admin` role)
      - `GET /admin/submissions`, `PATCH /admin/submissions/:id/review` (requires `admin` role)
- **Frontend Modules** (`src/features/research/`):
  - Public routes (`/research`, `/research/articles/:articleId`, `/research/datasets/:datasetId`, `/research/projects/:projectId`, `/research/researchers/:researcherId`): `ResearchHubPage.tsx` and `ResearchDetailPages.tsx`, connected to `/api/v1/research/*` with Save item, Save search, CSV download, and Broken-Link Report dialogs.
  - Signed-in workspace (`/app/research`): `MyResearchPage.tsx` wired in `src/app/AppRouter.tsx` with 5 tabs: Saved Library, Saved Searches, My Submissions, Submit Resource (Researcher/Admin), and Publication Review Queue (Admin).

## 3. Security, Provenance & Limitations
- Unpublished (`SUBMITTED` / `REJECTED`) items are hidden from public `GET /items` and `GET /items/:id` endpoints until published by an administrator.
- Sample items carry `isDemo: true`, display `DEMO` provenance, disable citation export in `CitationBlock`, and block synthetic dataset downloads (`404 File not available. See the source link.`).
- Exported CSV files neutralize spreadsheet formula prefixes (`=`, `+`, `-`, `@`, `\t`, `\r`).
- Full automated verification runs via `npx tsx --test src/server/research/research.test.ts src/features/research/researchUtils.test.ts` and `npm test`.
