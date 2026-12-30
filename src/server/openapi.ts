export function buildOpenApiSpec() {
  return {
    openapi: '3.1.0',
    info: {
      title: 'EcoSphere AI Production Monitoring & Verification API',
      version: '1.0.0',
      description:
        'Versioned REST API for authentication/RBAC, citizen environmental reporting, evidence handling, verification consensus, TrustScore history, environmental device registry, sensor calibration, real telemetry ingestion, external data providers, and alerts.',
    },
    servers: [{ url: '/api/v1' }],
    paths: {
      '/health': {
        get: {
          summary: 'Liveness & readiness health check',
          responses: { '200': { description: 'Backend and SQLite WAL status' } },
        },
      },
      '/auth/me': {
        get: {
          summary: 'Return verified principal, roles, and server user profile',
          responses: { '200': { description: 'Principal & roles' }, '401': { description: 'Unauthorized' } },
        },
      },
      '/reports': {
        get: { summary: 'List authorized community & personal reports' },
        post: { summary: 'Create or submit environmental observation report' },
      },
      '/evidence/upload': {
        post: { summary: 'Validate magic bytes, hash SHA-256, and store report evidence securely' },
      },
      '/verification/cases': {
        get: { summary: 'List verification cases' },
      },
      '/verification/cases/{reportId}/reviews': {
        post: { summary: 'Submit independent peer verification decision (blocks self-review)' },
      },
      '/monitoring/devices': {
        get: { summary: 'List registered environmental devices (redacts restricted_organization coordinates for unauthenticated callers)' },
        post: { summary: 'Register environmental monitoring device & issue one-time token (Admin)' },
      },
      '/monitoring/devices/{deviceId}/rotate-token': {
        post: { summary: 'Rotate X-Device-Token credential and log audit event (Admin)' },
      },
      '/monitoring/devices/{deviceId}/disable': {
        post: { summary: 'Disable device and revoke active device credential (Admin)' },
      },
      '/monitoring/calibration': {
        post: { summary: 'Record sensor calibration event and update device calibration status' },
      },
      '/monitoring/telemetry': {
        post: {
          summary: 'Ingest real sensor telemetry via X-Device-Token or authenticated operator',
          responses: {
            '201': { description: 'Measurement validated and stored' },
            '200': { description: 'Idempotent duplicate measurement acknowledged' },
            '400': { description: 'Schema/unit/timestamp error logged to dead-letter queue' },
            '401': { description: 'Invalid device credential' },
          },
        },
      },
      '/monitoring/measurements': {
        get: { summary: 'Query stored validated/suspect/unavailable environmental measurements' },
      },
      '/monitoring/alerts': {
        get: { summary: 'List active and historical monitoring alerts' },
      },
      '/monitoring/providers': {
        get: { summary: 'Live official provider readings (Open-Meteo, USGS) & credential/probe status (OpenAQ, Copernicus)' },
      },
      '/monitoring/satellite/status': {
        get: { summary: 'Live Copernicus Sentinel-2 L2A STAC catalogue & Processing OAuth status and supported index specs' },
      },
      '/monitoring/satellite/scenes/search': {
        post: { summary: 'Search Copernicus Sentinel-2 Level-2A acquisitions via STAC CQL2 filters for an AOI and date window' },
      },
      '/monitoring/satellite/scenes/{sceneId}': {
        get: { summary: 'Inspect Sentinel-2 L2A acquisition metadata and ESA SCL breakdown' },
      },
      '/monitoring/satellite/scenes/{sceneId}/quicklook': {
        get: { summary: 'Fetch allowlisted JPEG/PNG Copernicus quicklook preview for a scene' },
      },
      '/monitoring/satellite/preview': {
        post: { summary: 'Render on-demand True-Color, False-Color, Spectral Index, or SCL Cloud Mask PNG overlay' },
      },
      '/monitoring/satellite/indices/analyze': {
        post: { summary: 'Compute 5 spectral indices (NDVI, NDWI, MNDWI, NDBI, NDMI), SCL cloud masking, surface cover proxies, and persist artifacts' },
      },
      '/monitoring/satellite/change/analyze': {
        post: { summary: 'Compute two-period temporal change classification with masked-pixel exclusion and UTM/geodesic area tables' },
      },
      '/monitoring/satellite/analyses': {
        get: { summary: 'List saved satellite spectral and change analyses' },
      },
      '/monitoring/satellite/analyses/{analysisId}/artifacts/{artifactId}': {
        get: { summary: 'Download exported PNG, Float32 GeoTIFF, CSV, GeoJSON, or JSON satellite artifact' },
      },
      '/hydrology/status': {
        get: { summary: 'Hydrological engine status, live DEM provider probes, presets, and role quotas' },
      },
      '/hydrology/dem/providers': {
        get: { summary: 'Probe live availability, resolution, licensing, and auth requirements for DEM providers' },
      },
      '/hydrology/dem/search': {
        post: { summary: 'Search required SRTM 1-Arc-Second tiles and NASA CMR metadata for a buffered AOI' },
      },
      '/hydrology/dem/acquire': {
        post: { summary: 'Acquire, verify, cache, and mosaic real SRTM 1-Arc-Second DEM elevation data' },
      },
      '/hydrology/dem/upload': {
        post: { summary: 'Validate and store user-uploaded GeoTIFF DEM with binary signature, CRS, and NoData checks' },
      },
      '/hydrology/terrain/validate': {
        post: { summary: 'Validate DEM quality, relief, flat-terrain fraction, and sink diagnostics' },
      },
      '/hydrology/terrain/condition': {
        post: { summary: 'Run Priority-Flood hydrological conditioning and slope derivation' },
      },
      '/hydrology/flow/direction': {
        post: { summary: 'Derive loop-free D8 single flow direction raster' },
      },
      '/hydrology/flow/accumulation': {
        post: { summary: 'Derive D8 flow accumulation and optional Freeman MFD sensitivity check' },
      },
      '/hydrology/streams/extract': {
        post: { summary: 'Extract directed drainage network reaches, confluences, and Strahler stream orders' },
      },
      '/hydrology/watersheds/delineate': {
        post: { summary: 'Snap outlet and delineate upstream catchment polygon, metrics, and raster/vector artifacts' },
      },
      '/hydrology/watersheds/compare': {
        post: { summary: 'Compare multiple delineated catchments for nested, overlapping, or disjoint relationships' },
      },
      '/hydrology/connectivity/trace': {
        post: { summary: 'Trace directed upstream-to-downstream topographic connectivity between source and target' },
      },
      '/hydrology/connectivity/compare': {
        post: { summary: 'Run multi-source to multi-target connectivity matrix (researcher/admin)' },
      },
      '/hydrology/jobs': {
        post: { summary: 'Submit asynchronous persisted hydrological processing job' },
      },
      '/hydrology/jobs/{jobId}': {
        get: { summary: 'Poll persisted hydrological job progress, stage events, and result reference' },
      },
      '/hydrology/jobs/{jobId}/cancel': {
        post: { summary: 'Cancel an active hydrological processing job (owner or admin)' },
      },
      '/hydrology/analyses': {
        get: { summary: 'List saved hydrological analyses scoped to owner or reviewer/admin' },
        post: { summary: 'Execute and persist complete watershed and connectivity analysis' },
      },
      '/hydrology/analyses/{id}/artifacts/{artifactId}': {
        get: { summary: 'Download SHA-256-verified GeoTIFF, PNG, GeoJSON, CSV, or JSON provenance artifact' },
      },
      '/science/measurements/status': {
        get: { summary: 'F05 Scientific Water Quality QA/QC status, canonical units, and configured parameter metadata' },
      },
      '/science/measurements/parameters': {
        get: { summary: 'List parameter definitions and versioned scientific thresholds' },
      },
      '/science/measurements/records': {
        get: { summary: 'List/filter/sort/paginate water quality measurements with provenance and watershed linkage' },
        post: { summary: 'Create scientific measurement with unit normalization, timestamp/spatial validation, uncertainty, and QA/QC' },
      },
      '/science/measurements/records/{id}': {
        get: { summary: 'Get measurement detail, QA/QC findings, GUM uncertainty, and validation history' },
        patch: { summary: 'Edit measurement fields or record reviewer validation decision' },
      },
      '/science/measurements/records/{id}/validate': {
        post: { summary: 'Re-run deterministic QA/QC evaluation and append immutable validation history' },
      },
      '/science/measurements/instruments': {
        get: { summary: 'List laboratory/field instruments and derived calibration statuses' },
        post: { summary: 'Register laboratory/field instrument (Researcher/Admin)' },
      },
      '/science/measurements/calibrations': {
        get: { summary: 'List immutable calibration evidence records' },
        post: { summary: 'Append immutable calibration certificate record' },
      },
      '/science/measurements/replicates': {
        get: { summary: 'List replicate group descriptive & inferential statistics' },
      },
      '/science/measurements/duplicates': {
        get: { summary: 'List suspected duplicate measurement pairs' },
      },
      '/science/measurements/duplicates/{id}/resolve': {
        post: { summary: 'Resolve duplicate review case with audit trail' },
      },
      '/science/measurements/imports/preview': {
        post: { summary: 'Parse CSV, map columns, normalize units, detect duplicates, and preview QA/QC' },
      },
      '/science/measurements/imports/commit': {
        post: { summary: 'Idempotently commit accepted CSV rows inside a database transaction' },
      },
      '/science/measurements/reports/summary': {
        get: { summary: 'Live aggregated QA/QC KPIs, parameter stats, calibration alerts, and audit feed' },
      },
      '/science/measurements/exports': {
        post: { summary: 'Generate SHA-256-verified CSV, JSON, GeoJSON, PDF, or QA/QC/Calibration/Uncertainty reports' },
      },
      '/science/measurements/exports/{id}': {
        get: { summary: 'Download SHA-256-verified scientific export file' },
      },
      '/models/status': {
        get: { summary: 'F06 Environmental Digital Twin dependency readiness (F03, F04, F05, Python + EPA SWMM) and study presets' },
      },
      '/models': {
        get: { summary: 'List watershed digital twin models scoped by owner/admin/reviewer' },
        post: { summary: 'Create watershed digital twin model with spatial validation and optional preset/F04 linkage' },
      },
      '/models/{id}/watershed': {
        get: { summary: 'Inspect watershed geometry, F04/DEM linkage, and CRS validation' },
        post: { summary: 'Link F04 delineated watershed/DEM or update boundary GeoJSON' },
      },
      '/models/{id}/drainage': {
        get: { summary: 'Inspect drainage network nodes, conduits, and subcatchments' },
        post: { summary: 'Save and topologically validate drainage network' },
      },
      '/models/{id}/rainfall/import': {
        post: { summary: 'Import and validate rainfall CSV/series with unit conversion and gap detection' },
      },
      '/models/{id}/observations/import': {
        post: { summary: 'Import flow, stage, or F05 pollutant concentration series' },
      },
      '/models/{id}/scenarios': {
        get: { summary: 'List scenarios for watershed model' },
        post: { summary: 'Create or update baseline, alternative, or intervention scenario' },
      },
      '/models/digital-twin/run': {
        post: { summary: 'Execute real EPA SWMM 5.2.4 hydrological, hydraulic, and pollutant simulation run' },
      },
      '/models/runs/{runId}': {
        get: { summary: 'Inspect simulation run status, outputs, mass balance, warnings, and artifacts' },
      },
      '/models/runs/{runId}/cancel': {
        post: { summary: 'Cancel an active digital twin simulation run' },
      },
      '/models/{id}/calibration': {
        post: { summary: 'Run bounded SciPy parameter calibration against observed flow or depth' },
      },
      '/models/{id}/validation': {
        post: { summary: 'Run independent validation on an observation period strictly disjoint from calibration' },
      },
      '/models/compare': {
        post: { summary: 'Compare baseline, alternative, and intervention simulation runs side-by-side' },
      },
      '/models/runs/{runId}/export': {
        post: { summary: 'Generate SHA-256-verified CSV, JSON, GeoJSON, or PDF digital twin export' },
      },
      '/models/exports/{artifactId}': {
        get: { summary: 'Download SHA-256-verified digital twin artifact' },
      },
      '/impact/status': {
        get: { summary: 'Feature 07 BACI statistical engine status and F03/F04/F05 dependency readiness' },
      },
      '/impact/dashboard': {
        get: { summary: 'Authenticated KPI summary of interventions, sites, datasets, and BACI evaluations' },
      },
      '/impact/interventions': {
        get: { summary: 'List environmental interventions accessible to the caller' },
        post: { summary: 'Create a new draft, planned, or implemented environmental intervention' },
      },
      '/impact/interventions/{id}/evidence': {
        post: { summary: 'Attach implementation evidence metadata to an intervention' },
      },
      '/impact/sites': {
        get: { summary: 'List Treatment/Control monitoring sites' },
        post: { summary: 'Register monitoring site with watershed and hydrological position metadata' },
      },
      '/impact/datasets/import-csv': {
        post: { summary: 'Import RFC 4180 CSV observation dataset with explicit real/synthetic provenance label' },
      },
      '/impact/baci/evaluate': {
        post: { summary: 'Run complete BACI statistical evaluation (screening, Welch/OLS-HC3/CR1/REML-LMM/permutation, assumptions, sensitivity)' },
      },
      '/impact/evaluations': {
        get: { summary: 'List BACI evaluations with latest result summaries' },
      },
      '/impact/evaluations/{id}': {
        get: { summary: 'Retrieve full BACI evaluation detail, models, assumptions, sensitivity, history, observations, and artifacts' },
      },
      '/impact/evaluations/{id}/recalculate': {
        post: { summary: 'Deterministically recalculate evaluation from its immutable input snapshot (creates new version)' },
      },
      '/impact/evaluations/{id}/report': {
        post: { summary: 'Generate SHA-256-verified CSV, JSON, or PDF BACI evaluation report' },
      },
      '/impact/artifacts/{artifactId}/download': {
        get: { summary: 'Download SHA-256-verified BACI report artifact with nosniff headers' },
      },
      '/evidence/ledger/status': {
        get: { summary: 'Feature 08 Tamper-Evident Evidence Ledger readiness, cryptographic spec, and signing configuration status' },
      },
      '/evidence/ledger/dashboard': {
        get: { summary: 'Live ledger counts by category, latest event, checkpoint, verification status, and reconciliation summary' },
      },
      '/evidence/ledger/events': {
        get: { summary: 'Paginated, filtered evidence ledger event timeline' },
        post: { summary: 'Append an authorized evidence event with server-controlled canonicalization and SHA-256 hash chaining' },
      },
      '/evidence/ledger/events/{id}': {
        get: { summary: 'Retrieve a specific ledger event with independent cryptographic verification and related source events' },
      },
      '/evidence/ledger/sources/{sourceType}/{sourceRecordId}': {
        get: { summary: 'Retrieve chronological ledger event history for a canonical EcoSphere source record' },
      },
      '/evidence/ledger/verify': {
        get: { summary: 'Run independent cryptographic verification (full, single, range, source, checkpoint, or post_restore)' },
      },
      '/evidence/ledger/checkpoints': {
        get: { summary: 'List ledger checkpoints and signing status' },
        post: { summary: 'Create an append-only integrity checkpoint (Reviewer/Admin; Ed25519 signed if configured, else UNSIGNED)' },
      },
      '/evidence/ledger/checkpoints/{id}/verify': {
        post: { summary: 'Verify a checkpoint against current ledger chain and cryptographic signature' },
      },
      '/evidence/ledger/reconciliation': {
        get: { summary: 'Reconcile canonical reports, reviews, measurements, and interventions against evidence ledger entries' },
      },
      '/evidence/ledger/backups': {
        get: { summary: 'List verified ledger SQLite hot backups (Admin)' },
        post: { summary: 'Create SHA-256-checksummed hot SQLite backup and verify chain (Admin)' },
      },
      '/evidence/ledger/backups/{id}/verify': {
        post: { summary: 'Verify backup SHA-256 checksum, SQLite integrity, and ledger hash chain (Admin)' },
      },
      '/evidence/ledger/export': {
        post: { summary: 'Generate portable, independently verifiable JSON package, CSV, or TXT verification report' },
      },
      '/evidence/ledger/exports/{id}/download': {
        get: { summary: 'Download SHA-256-verified evidence ledger export artifact with nosniff header' },
      },
      '/monitoring/soil/meta': {
        get: { summary: 'Get Feature 09 Soil Health parameter catalog, units, method guidance, and copy rules' },
      },
      '/monitoring/soil/sites': {
        get: { summary: 'List soil monitoring sites with region/search filters and sampling metadata' },
        post: { summary: 'Create a soil monitoring site (researcher/admin)' },
      },
      '/monitoring/soil/sites/{siteId}': {
        get: { summary: 'Get soil site detail, condition overview, nutrient visibility, and separated discrete series' },
        patch: { summary: 'Update soil site metadata (owner researcher/admin)' },
      },
      '/monitoring/soil/sites/{siteId}/samples': {
        get: { summary: 'List paginated soil samples for a site with depth, method, basis, and quality filters' },
        post: { summary: 'Record one or more validated soil samples atomically with F08 evidence ledger link (researcher/admin)' },
      },
      '/monitoring/soil/sites/{siteId}/samples/{sampleId}/quality': {
        post: { summary: 'Assess soil sample quality status and flags (reviewer/researcher/admin)' },
      },
      '/monitoring/soil/sites/{siteId}/samples/{sampleId}/correct': {
        post: { summary: 'Append a superseding correction sample without overwriting history (researcher/admin)' },
      },
      '/monitoring/soil/sites/{siteId}/import-csv': {
        post: { summary: 'Import laboratory CSV rows as IMPORTED with provider attribution and validation report' },
      },
      '/monitoring/soil/sites/{siteId}/export': {
        get: { summary: 'Export soil samples as formula-safe CSV or JSON with provenance and X-Artifact-Sha256' },
      },
      '/monitoring/soil/ranges': {
        get: { summary: 'List configured soil parameter reference ranges (global and site-specific)' },
        post: { summary: 'Configure or update a soil parameter reference range (admin)' },
      },
      '/monitoring/summary': {
        get: { summary: 'Get F10 fleet counts separating physical connected, physical not connected, and simulated devices' },
      },
      '/monitoring/stations': {
        get: { summary: 'List monitoring stations with device counts and region/status filters' },
        post: { summary: 'Create a monitoring station (admin)' },
      },
      '/monitoring/stations/{stationId}': {
        patch: { summary: 'Update a monitoring station (admin)' },
      },
      '/monitoring/devices/{deviceId}': {
        patch: { summary: 'Update device reporting interval, station link, mappings, QoS, and watchdog thresholds (admin)' },
        delete: { summary: 'Soft-retire device while retaining historical measurements permanently (admin)' },
      },
      '/monitoring/devices/{deviceId}/ingestion': {
        get: { summary: 'Get per-device ingestion summary, rejection reasons, delay, and secret-redacted payload samples' },
      },
      '/monitoring/devices/{deviceId}/history': {
        get: { summary: 'Get device lifecycle events (config changes, maintenance, rotations, retirements) and calibrations' },
      },
      '/monitoring/devices/{deviceId}/maintenance': {
        post: { summary: 'Record a device maintenance log entry linked to F08 evidence ledger (researcher/admin)' },
      },
      '/monitoring/devices/{deviceId}/export': {
        get: { summary: 'Export device measurements as formula-safe CSV or JSON with X-Artifact-SHA256 header' },
      },
      '/comparison/status': {
        get: { summary: 'Get F11 Comparison Engine status, scientific notice, default thresholds/weights, and dependency readiness' },
      },
      '/comparison/dashboard': {
        get: { summary: 'Get authenticated F11 comparison dashboard counts and dependency lists' },
      },
      '/comparison/sites': {
        get: { summary: 'Discover canonical monitoring sites across impact_sites, monitoring_stations, soil_sites, and environmental_devices' },
      },
      '/comparison/sites/{siteId}/measurements': {
        get: { summary: 'Retrieve canonical F05 environmental measurements for a site' },
      },
      '/comparison/groups': {
        get: { summary: 'List comparison groups' },
        post: { summary: 'Create a draft comparison group with explicit parameter, study windows, and thresholds' },
      },
      '/comparison/groups/{groupId}': {
        get: { summary: 'Retrieve comparison group, assigned sites, current assessments, datasets, and review history' },
      },
      '/comparison/groups/{groupId}/sites': {
        post: { summary: 'Add a canonical site as TREATMENT or CANDIDATE_COMPARISON' },
      },
      '/comparison/groups/{groupId}/sites/{siteId}': {
        delete: { summary: 'Remove a site from a non-approved comparison group' },
      },
      '/comparison/groups/{groupId}/assess': {
        post: { summary: 'Run server-computed 8-dimension explainable comparability assessment with hard disqualifiers' },
      },
      '/comparison/groups/{groupId}/datasets/assemble': {
        post: { summary: 'Assemble a versioned, reproducible comparison dataset referencing canonical F05 measurements' },
      },
      '/comparison/datasets/{datasetId}': {
        get: { summary: 'Inspect comparison dataset version, included/excluded observations, coverage summary, and provenance' },
      },
      '/comparison/datasets/{datasetId}/submit': {
        post: { summary: 'Submit comparison dataset for scientific review' },
      },
      '/comparison/datasets/{datasetId}/review': {
        post: { summary: 'Approve, reject, or request changes on a comparison dataset (reviewer/admin; anchored to F08 ledger)' },
      },
      '/comparison/datasets/{datasetId}/handoff-f07': {
        post: { summary: 'Hand off an approved F11 comparison dataset to F07 BACI as a versioned F05_SNAPSHOT dataset' },
      },
      '/comparison/datasets/{datasetId}/export': {
        get: { summary: 'Export comparison dataset as formula-safe CSV or JSON with X-Artifact-SHA256 header' },
      },
      '/comparison/audit-events': {
        get: { summary: 'List F11 comparison audit events (reviewer/admin)' },
      },
      '/migration/preview': {
        post: { summary: 'Analyze local browser records for cloud migration excluding DEMO fixtures' },
      },
      '/migration/execute': {
        post: { summary: 'Idempotently migrate validated local records to the backend database' },
      },
      '/waste/guidance': {
        get: { summary: 'List or query waste disposal guidance rules for all 10 waste categories' },
      },
      '/waste/identify': {
        post: { summary: 'Classify waste description or photo upload with confidence and provenance' },
      },
      '/waste/collections': {
        get: { summary: 'List waste collection requests with optional status and category filters' },
        post: { summary: 'Submit a new waste collection request' },
      },
      '/waste/collections/{id}/status': {
        patch: { summary: 'Transition collection request status (Reported -> Acknowledged -> Scheduled -> Collected -> Closed)' },
      },
      '/waste/reduction-logs': {
        get: { summary: 'List community waste reduction and diversion logs' },
        post: { summary: 'Record waste diversion event with weight in kg' },
      },
      '/waste/insights': {
        get: { summary: 'Get summary metrics and category breakdowns for waste management' },
      },
      '/research/items': {
        get: { summary: 'Search and filter published environmental research articles, datasets, projects, and reports' },
      },
      '/research/items/{id}': {
        get: { summary: 'Get full details, variable dictionary, provenance, and preview rows for a research item' },
      },
      '/research/facets': {
        get: { summary: 'Get aggregated research faceted counts across categories, regions, years, and licences' },
      },
      '/research/researchers': {
        get: { summary: 'List self-declared researcher profiles' },
      },
      '/research/my/saved-items': {
        get: { summary: 'List bookmarked research items for the authenticated user' },
      },
      '/research/my/saved-searches': {
        get: { summary: 'List saved research search queries' },
        post: { summary: 'Save a research search query' },
      },
      '/research/submissions': {
        post: { summary: 'Submit a new research resource for publication review (Researcher or Admin)' },
      },
      '/research/admin/submissions': {
        get: { summary: 'List submitted research resources pending review (Admin only)' },
      },
      '/interventions/status': {
        get: { summary: 'Feature 16 Environmental Intervention Tracker status, stages, categories, and verification states' },
      },
      '/interventions/impact-records': {
        get: { summary: 'List published community-verified impact records derived from Feature 16 interventions' },
      },
      '/interventions/evidence-options': {
        get: { summary: 'List linkable reports, F13 recommendations, F04 watersheds, and F03 satellite runs for proposals' },
      },
      '/interventions': {
        get: { summary: 'List and filter interventions across stages, categories, areas, verification states, and involvement' },
        post: { summary: 'Create a draft or proposed environmental intervention with milestones, indicators, and safety notes' },
      },
      '/interventions/{id}': {
        get: { summary: 'Get full intervention detail including loop milestones, participants, resources, indicators, updates, evidence, and verification history' },
        patch: { summary: 'Update intervention metadata (lead or admin only)' },
      },
      '/interventions/{id}/stage': {
        post: { summary: 'Transition lifecycle stage (approval requires independent Reviewer/Admin; cancel requires reason and retains history)' },
      },
      '/interventions/{id}/milestones': {
        post: { summary: 'Add a milestone to an intervention plan (lead or admin)' },
      },
      '/interventions/{id}/milestones/{msId}': {
        patch: { summary: 'Update or complete a milestone (lead or admin)' },
        delete: { summary: 'Delete a milestone (lead or admin)' },
      },
      '/interventions/{id}/participants': {
        post: { summary: 'Join intervention as participant or invite a contributor (lead or admin)' },
      },
      '/interventions/{id}/participants/{userUid}': {
        delete: { summary: 'Leave intervention or remove a non-lead participant' },
      },
      '/interventions/{id}/resources': {
        post: { summary: 'Add planned/used resource entry (lead or admin)' },
      },
      '/interventions/{id}/resources/{resId}': {
        patch: { summary: 'Update resource quantity used or confirmation status (lead or admin)' },
        delete: { summary: 'Delete resource entry (lead or admin)' },
      },
      '/interventions/{id}/indicators': {
        post: { summary: 'Add environmental indicator preserving missing before/after measurements as null' },
      },
      '/interventions/{id}/indicators/{indId}': {
        patch: { summary: 'Update indicator definition or measured before/after values (never coerces missing to 0)' },
        delete: { summary: 'Delete indicator entry (lead or admin)' },
      },
      '/interventions/{id}/updates': {
        post: { summary: 'Post chronological progress update (lead, participant, or admin)' },
      },
      '/interventions/{id}/evidence': {
        post: { summary: 'Attach implementation evidence metadata to canonical intervention_evidence table' },
      },
      '/interventions/{id}/submit-outcome': {
        post: { summary: 'Submit intervention outcome for independent verification (requires after-data or unmeasurable explanation)' },
      },
      '/interventions/{id}/verify': {
        post: { summary: 'Record independent verification decision (Reviewer/Admin non-participant only; anchored in F08 ledger)' },
      },
      '/interventions/{id}/publish-impact': {
        post: { summary: 'Publish COMMUNITY_VERIFIED intervention indicators to the Impact Tracker (impact_records)' },
      },
      '/interventions/{id}/report': {
        get: { summary: 'Export structured intervention impact report as JSON or formula-safe RFC 4180 CSV' },
      },
    },
  };
}
