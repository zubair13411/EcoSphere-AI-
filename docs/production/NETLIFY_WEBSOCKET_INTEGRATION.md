# EcoSphere AI — Netlify API, WebSocket & CORS Integration (Phase 1)

## 1. Centralized Runtime Configuration (`src/services/runtimeConfig.ts`)
Added a pure, framework-agnostic configuration module supporting split frontend/backend deployments (Netlify frontend + Cloud Run backend):
- **`normalizeApiBaseUrl(raw)`**: Trims whitespace, ignores `MY_*` placeholders, strips trailing slashes, strips trailing `/api/v1`, validates `http:`/`https:` or relative `/` paths.
- **`buildApiUrl(path, rawBaseUrl?)`**: Prevents duplicate `/api/v1/api/v1` prefixes, preserves query strings and hash fragments, and handles already-absolute URLs.
- **`resolveWebSocketUrl(opts)`**:
  1. Explicit `VITE_WS_URL` (normalizes `http://`/`https://` to `ws://`/`wss://`, appends `/ws/telemetry` if path is `/` or empty).
  2. Derived from configured `VITE_API_BASE_URL` (`https://` → `wss://`, `http://` → `ws://` + `/ws/telemetry`).
  3. Same-origin `window.location.host` **only** when not on a standalone static host.
  4. Returns `null` on unconfigured static hosts instead of opening a broken WebSocket to Netlify.
- **`resolveRuntimeApiMode(opts)`** — strict priority order:
  1. `REAL_API` — when `VITE_API_BASE_URL` is configured (never silently falls back to demo/standalone data).
  2. `SHOWCASE_DEMO` — only when user explicitly entered Showcase Demo mode or `VITE_ENABLE_STANDALONE_DEMO=true`.
  3. `BACKEND_UNCONFIGURED` — static host with no `VITE_API_BASE_URL` and no explicit demo session (returns HTTP `503` `BACKEND_NOT_CONFIGURED`).
  4. `SAME_ORIGIN_API` — local development, AI Studio preview, or Cloud Run monolith.

## 2. Frontend Transport & WebSocket Hardening
- **`src/services/demoTransport.ts`**:
  - Routes all `/api/v1/*` requests (including binary export/download calls across 12 feature services) through `buildApiUrl()` and `resolveRuntimeApiMode()`.
  - Eliminated silent fallback to `clientStandaloneRouter.ts` on HTTP `404`, `502`, or network failure.
  - On `BACKEND_UNCONFIGURED` static hosts, `/api/v1/demo/*` control routes still allow explicitly starting Showcase Demo mode while all data endpoints return an honest `503 BACKEND_NOT_CONFIGURED`.
- **`src/services/apiClient.ts`**:
  - Uses `buildApiUrl()`, `resolveRuntimeApiMode()`, and `resolveWebSocketUrl()`.
  - Removed silent fallback to `handleClientStandaloneRequest()` on API errors/network failures.
  - Updated `createTelemetryWebSocket()` to:
    - Connect to resolved `VITE_WS_URL` / derived `VITE_API_BASE_URL` WS origin instead of hard-coded `window.location.host`.
    - Preserve `{ type: "ws:auth", token }` handshake with Firebase ID token.
    - Force-refresh the Firebase ID token once after a `4401` close before surfacing `auth_required`.
    - Guard against duplicate concurrent connection attempts and overlapping reconnect timers.
    - Properly close active socket and cancel timers on cleanup.
    - Emit simulated telemetry **only** when `mode === 'SHOWCASE_DEMO' && isStandaloneHost()`.

## 3. Multi-Origin CORS & WebSocket Origin Validation (`src/server/security.ts`)
- Added `parseCorsOrigins(rawCorsOrigins)` accepting comma-separated `http://` / `https://` origins while ignoring wildcards (`*`), `MY_*` placeholders, non-HTTP schemes, and malformed values.
- Extended `isOriginAllowed(originHeader, hostHeader, configuredAppUrl, configuredCorsOrigins)` to check both `APP_URL` (backward compatible) and `CORS_ORIGINS`.
- Updated `createCorsMiddleware()` and `attachTelemetryWebSocketServer()` to enforce `CORS_ORIGINS` identically across HTTP REST and WebSocket upgrade requests.

## 4. Environment Variables (`.env.example`)
Added (no secrets):
- `CORS_ORIGINS=` (example: `https://ecosphereaii.netlify.app`)
- `VITE_API_BASE_URL=`
- `VITE_WS_URL=`
- `VITE_ENABLE_STANDALONE_DEMO=false`

## 5. Cloud Run WebSocket Operational Note
- Google Cloud Run enforces a maximum request/WebSocket timeout (up to 60 minutes per connection) and scales horizontally across instances.
- With the current in-memory WebSocket hub (`attachTelemetryWebSocketServer`), live broadcasts reach clients connected to the **same** instance. Multi-instance Cloud Run fan-out requires a shared pub/sub broker (e.g., Redis/Memorystore or Cloud Pub/Sub) in a later phase.
- Clients handle reconnect + token refresh cleanly when a connection hits Cloud Run's timeout.

## 6. Automated Verification (`src/services/apiClient.test.ts`)
Executed via `npx tsx --test src/services/apiClient.test.ts`: **5/5 tests passed**.

## 7. Honest Limitations
- No live Cloud Run URL exists yet, and the live Netlify site (`https://ecosphereaii.netlify.app/`) was **not** modified.
- Once the backend is deployed to Cloud Run, set `CORS_ORIGINS=https://ecosphereaii.netlify.app` on Cloud Run and `VITE_API_BASE_URL` / `VITE_WS_URL` in Netlify build settings, then redeploy Netlify.
