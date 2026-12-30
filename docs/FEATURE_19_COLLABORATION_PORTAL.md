# Feature 19 — Multi-Stakeholder Research & Collaboration Intelligence Portal

## 1. Purpose & Scope
F19 provides a dedicated multi-stakeholder collaboration portal inside EcoSphere AI at `/app/collaboration` for independent environmental researchers, schools, universities, scientific laboratories, environmental organizations, NGOs, and approved external collaborators.

F19 covers organizations, workspaces, cross-institution research projects, deterministic collaboration intelligence, tasks & dependencies, evidence-gated milestones, secure evidence sharing with explicit least-privilege grants, invitations, activity feeds, restricted security audits, permission-filtered search, in-app notifications, and session management.

## 2. Technology Stack (Open-Source & Free)
- **Frontend**: React, TypeScript, Tailwind CSS (reusing EcoSphere's Field Atlas design system).
- **Backend**: Express.js router mounted at `/api/v1/collaboration` with `zod` request validation.
- **Database**: **PostgreSQL** (`CollaborationPgDatabase`):
  - External PostgreSQL via `node-postgres` (`pg.Pool`) when `F19_PG_CONNECTION_STRING` or `PGHOST`/`PGDATABASE`/`PGUSER` are configured.
  - Embedded Apache-2.0 **PGlite** (`@electric-sql/pglite`, real PostgreSQL WASM engine) persisted to `<ECOSPHERE_DATA_DIR>/f19-postgres` when no external PostgreSQL server is configured.
- **Authentication**:
  - **Open-source local auth**: **Argon2id** password hashing (`hash-wasm`, 19 MiB memory, 2 iterations, parallelism 1, random 16-byte salt) + SHA-256 hashed opaque session tokens persisted in PostgreSQL (`collab_sessions`), delivered via `HttpOnly; Secure; SameSite=None; Partitioned` cookie (`ecosphere_f19_session`) and optional in-memory `Authorization: Bearer` header (zero `localStorage`/`sessionStorage` token storage).
  - **Existing EcoSphere identity bridge**: Existing EcoSphere login continues using Firebase Auth (not open-source). Verified Firebase JWTs are mapped to a single canonical `collab_users` row (`FIREBASE_LINKED`/`HYBRID`) so users are never duplicated.

## 3. PostgreSQL Schema (`001_f19_collaboration_portal_v1`)
24 relational tables (plus `f19_schema_migrations`):
`collab_users`, `collab_sessions`, `collab_password_reset_tokens`, `organizations`, `organization_memberships`, `workspaces`, `workspace_memberships`, `projects`, `project_memberships`, `invitations`, `milestones`, `milestone_dependencies`, `tasks`, `task_assignments`, `task_dependencies`, `evidence_items`, `evidence_versions`, `evidence_access_grants`, `evidence_permission_events`, `project_comments`, `collaboration_activity`, `collab_audit_events`, `collab_notifications`, `source_module_references`.

## 4. API Surface (`/api/v1/collaboration`)
- `GET /status` — Engine status, PostgreSQL mode, honest SMTP/antivirus disclosures, and EcoSphere module readiness.
- `POST /auth/register`, `POST /auth/login`, `POST /auth/logout`, `GET /auth/me`, `GET /auth/sessions`, `DELETE /auth/sessions/:sessionId`, `POST /auth/password-reset/request`, `POST /auth/password-reset/confirm`.
- `GET /dashboard`, `GET /search`, `GET /activity`, `GET /audit` (org owner/admin restricted), `GET /notifications`, `POST /notifications/:id/read`.
- `GET|POST /organizations`, `GET|PATCH /organizations/:id`, `PATCH /organizations/:id/members/:userId`.
- `GET|POST /workspaces`, `GET|PATCH /workspaces/:id`, `POST /workspaces/:id/members`, `DELETE /workspaces/:id/members/:userId`.
- `GET|POST /projects`, `GET|PATCH /projects/:id`, `POST /projects/:id/members`, `DELETE /projects/:id/members/:userId`, `POST /projects/:id/comments`.
- `GET|POST /invitations`, `POST /invitations/accept`, `POST /invitations/reject`, `POST /invitations/:id/revoke`.
- `GET|POST /tasks`, `PATCH /tasks/:id`, `POST /tasks/:id/dependencies`, `GET /tasks/:id/history`.
- `GET|POST /milestones`, `PATCH /milestones/:id`.
- `GET /evidence`, `POST /evidence/upload`, `POST /evidence/link-source`, `GET /evidence/:id`, `PATCH /evidence/:id/access-level`, `POST /evidence/:id/versions`, `GET /evidence/:id/download`, `POST /evidence/:id/grants`, `POST /evidence/:id/grants/:grantId/revoke`.
- `GET /ecosphere-sources`, `GET /ecosphere-sources/:moduleId`.

## 5. Authorization & Security Model
- **Server-side checks on every endpoint**: Organization, workspace, and project roles are verified directly against PostgreSQL.
- **Cross-institution isolation**: External collaborators invited to a project receive access only to that project—never the host organization's other workspaces, projects, or restricted audit logs.
- **Explicit evidence permissions**: Default least-privilege access (`PRIVATE`, `SPECIFIC`, `PROJECT`, `WORKSPACE`, `ORGANIZATION`). Capabilities (`VIEW_META`, `VIEW`, `DOWNLOAD`, `COMMENT`, `ATTACH`, `MANAGE_SHARING`) are evaluated deterministically with expiration checks and immediate revocation. Every grant, modification, revocation, view, download, and denial writes an immutable `evidence_permission_events` record.
- **Upload safety**: Allowlisted MIME/extension pairs (PDF, PNG, JPEG, WEBP, CSV, TXT, MD, JSON) validated via magic-byte signatures, size-limited (`F19_MAX_UPLOAD_BYTES`, default 10 MB), filename-sanitized, SHA-256 hashed, stored under `<ECOSPHERE_DATA_DIR>/f19-evidence-objects`, and served with `X-Content-Type-Options: nosniff` + `Content-Disposition: attachment`. Executable, HTML, SVG, and script payloads are rejected.
- **CSRF & Rate Limiting**: Cookie-authenticated mutations require `Origin` match or `X-Requested-With: EcoSphere-F19`. Auth endpoints use a sliding-window rate limiter.
- **Password & Token Hygiene**: Argon2id password hashes; invitation, session, and password-reset tokens are stored strictly as SHA-256 hashes with expiration and single-use replay protection.

## 6. Deterministic Collaboration Intelligence
All overview insights are computed strictly from real PostgreSQL records using explainable rules (zero ML or fabricated scores):
- Task bottlenecks (overdue tasks, blocked tasks with incomplete dependencies)
- Milestone risks (at-risk or overdue milestones, milestones requiring evidence with zero linked evidence)
- Evidence coverage gaps (active projects with zero linked/uploaded evidence)
- Low activity signals (active projects with no recent activity)
- Permission review alerts (explicit evidence grants expiring within 14 days)
- Pending invitation notices

## 7. EcoSphere Integration (By Reference)
`EcoSphereSourceBridge` reads canonical EcoSphere SQLite records (`reports`, `environmental_measurements`, `hydrology_analysis_runs`, `impact_evaluations`, `comparison_groups`, `evidence_ledger`, `research_items`, `interventions`) respecting existing owner/role checks without duplicating domain records. Modules whose tables are absent are reported honestly as `UNAVAILABLE`.

## 8. Environment Variables & External Service Disclosures
See `.env.example` for `F19_PG_CONNECTION_STRING`, `PGHOST`, `PGPORT`, `PGDATABASE`, `PGUSER`, `PGPASSWORD`, `PGSSL`, `F19_MAX_UPLOAD_BYTES`, and `SMTP_HOST`.
- **Email delivery**: Not configured by default (`SMTP_HOST` empty). Invitations and password resets persist in PostgreSQL with one-time tokens; no email dispatch is claimed.
- **Malware scanning**: ClamAV / antivirus scanning is not configured in this environment. Magic-byte validation and executable/script blocking are enforced on all uploads.
- **Boundary**: F20 is intentionally excluded from this feature.
