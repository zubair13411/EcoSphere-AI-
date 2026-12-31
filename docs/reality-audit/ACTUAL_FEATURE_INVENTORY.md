# Actual Feature Inventory — EcoSphere AI
**Audit Date**: December 27, 2026  
**Scope**: Complete runtime reality inventory across F01–F20 modules.

## Overview
EcoSphere AI is an integrated environmental decision-support platform featuring 20 functional modules ranging from IoT device ingestion and spatial GIS analysis to Python-powered digital twins (F06), BACI environmental impact evaluation (F07), and deployment blueprint generation (F20).

## Feature Status Classification Taxonomy
- **E2E_VERIFIED**: Tested end-to-end via automated unit/integration test suites and live API endpoints.
- **PARTIALLY_FUNCTIONAL**: Fully implemented logic and UI, but requires external third-party API credentials or user sign-in.
- **CONFIGURATION_REQUIRED**: Requires valid third-party API keys (OpenAQ, Copernicus, MQTT, SMTP, Gemini).

---

## Module Inventory

| Module ID | Module Name | Primary Location | Status | Key Capabilities |
| :--- | :--- | :--- | :--- | :--- |
| **F01** | Geospatial & Spatial Data Workspace | `src/features/spatial/` | E2E_VERIFIED | GeoJSON rendering, Leaflet map layers, spatial buffer queries, DBSCAN clustering, bounding-box export |
| **F02** | Canopy & Tree Registry | `src/features/trees/` | E2E_VERIFIED | Individual tree cataloging, survival monitoring, condition logging, cloud Firebase sync |
| **F03** | Waste & Segregation Assistant | `src/features/waste/` | E2E_VERIFIED | Waste identification, segregation rules, illegal dumping reporting, collection request tracking |
| **F04** | Air Quality & Open-Meteo Integration | `src/features/air/`, `src/server/iot/` | CONFIGURATION_REQUIRED | PM2.5/NO2 index calculations, Open-Meteo live meteorology sync, OpenAQ external telemetry adapter |
| **F05** | Environmental Reports & Community Verification | `src/features/reports/`, `src/features/verification/` | E2E_VERIFIED | Citizen science report creation, EXIF stripping, multi-dimensional TrustScore calculation, dispute resolution |
| **F06** | Environmental Digital Twin & EPA SWMM | `src/server/digitalTwin/` | E2E_VERIFIED | Python-backed rainfall-runoff simulation, SWMM hydraulic model execution, calibration engine |
| **F07** | BACI Environmental Impact Evaluation | `src/server/impact/` | E2E_VERIFIED | Before-After Control-Impact statistical evaluation, exact OLS-HC3, cluster-robust standard errors, REML LMM |
| **F08** | Interventions & Action Planning | `src/features/interventions/` | E2E_VERIFIED | Environmental remediation project planning, budgeting, milestone tracking, impact forecasting |
| **F09** | Soil Health & Agricultural Analytics | `src/server/soil/` | E2E_VERIFIED | NPK nutrient balance, soil organic carbon modeling, erosion risk scoring |
| **F10** | Hydrology & Watershed Management | `src/server/hydrology/` | E2E_VERIFIED | Flow accumulation, watershed delineation, discharge capacity modeling |
| **F11** | IoT Sensor Telemetry & MQTT Ingestion | `src/server/iot/` | E2E_VERIFIED | Sensor registration, real-time telemetry streaming, automated alert generation |
| **F12** | Immutable Audit Ledger | `src/server/ledger/` | E2E_VERIFIED | Cryptographic hash chaining, tamper-evident verification checkpoints |
| **F13** | Satellite & Remote Sensing Analysis | `src/server/satellite/` | PARTIALLY_FUNCTIONAL | NDVI vegetation index calculations, Copernicus raster metadata processing |
| **F14** | Science & Research Knowledge Base | `src/features/research/` | E2E_VERIFIED | Environmental research paper registry, citation formatting, evidence linking |
| **F15** | AI Assistant & Environmental Copilot | `src/server/science/` | CONFIGURATION_REQUIRED | Gemini API integration for natural language environmental querying |
| **F16** | Public Dashboard & Community Impact | `src/features/public/` | E2E_VERIFIED | Public metrics, community leaderboard, aggregate impact summaries |
| **F17** | Recommendations & Best Practices Engine | `src/features/recommendations/`, `src/server/recommendations/` | E2E_VERIFIED (SQLite-backed; production persistence pending) | Authenticated generation, safety rules, detail, status, feedback; `recommendations.test.ts` verifies repository and API integration. |
| **F18** | Multi-Comparison Matrix | `src/features/comparison/`, `src/server/comparison/` | E2E_VERIFIED (SQLite-backed; production persistence pending) | Comparability, hard disqualifiers, QA/unit-harmonised datasets, CSV export, restart, F07/F08 handoff and security checks. |
| **F19** | Collaboration & Multi-Tenant Workspaces | `src/server/collaboration/` | E2E_VERIFIED | PGlite-backed PostgreSQL relational storage, organization hierarchies, project task boards |
| **F20** | Deployment Blueprint & Replication Generator | `src/features/blueprints/`, `src/server/blueprints/` | E2E_VERIFIED | GeoPandas spatial analysis, Jinja2 template rendering, ReportLab PDF generation, cross-site replication |
