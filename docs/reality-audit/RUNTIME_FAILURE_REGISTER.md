# Runtime Failure Register — EcoSphere AI
**Audit Date**: December 27, 2026

## Log of Identified Runtime & Integration Failures

| ID | Component / Module | Failure Description | Root Cause | Remediation Action Taken | Status |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **RF-01** | Python F20 Bridge (`.ecosphere-data/f20-venv`) | Python virtual environment corrupted during container workspace recovery; missing packages (`scipy`, `numpy`, `geopandas`). | Workspace filesystem reset wiped python package site-packages. | Rebuilt virtual environment cleanly at `.ecosphere-data/f20-venv`, installed pinned dependencies via pip. | **RESOLVED** |
| **RF-02** | Python Rain Processor (`rainfall_processor.py`) | Pandas 3.x frequency alias validation error on `"900S"` string. | Pandas 3.x deprecated uppercase frequency aliases in favor of lowercase `"s"`. | Updated `rainfall_processor.py` line 97 from `"S"` to `"s"`. | **RESOLVED** |
| **RF-03** | API Client Payload Serialization (`apiClient.ts`) | 38 service method calls wrapped request bodies in double `JSON.stringify`, causing malformed JSON payloads to backend routers. | Redundant JSON serialization in feature service methods calling `apiRequest`. | Removed redundant `JSON.stringify` calls across all 6 service files (`treesService`, `wasteService`, `recommendationService`, `comparisonService`, `baciService`, `blueprintService`). | **RESOLVED** |
| **RF-04** | Error Handling (`apiClient.ts`) | `apiClient` dropped non-string error messages and extra error response fields (`nearbyTrees`, `issues`). | Overly restrictive error typing in `ApiErrorShape`. | Extended `ApiErrorShape` to preserve arbitrary response properties and robustly unpack string messages. | **RESOLVED** |
| **RF-05** | Page Auth Guards & UI Crashes | Protected pages threw unhandled 401 errors and console spam when accessed in Demo mode or signed-out state. | Missing condition checks for verified cloud sessions (`isVerifiedCloud`). | Guarded cloud calls behind `isVerifiedCloud` and added honest sign-in prompt UI cards. | **RESOLVED** |
| **RF-06** | Blueprint Portal Contrast & UI Layout | White-on-white button and tab styling errors (`--color-accent` missing), stacked `+` icon on Trees register button. | Missing design system token reference and raw CSS class overlaps. | Switched to `--color-action-primary` tokens and replaced inline icon wrapping with `leadingIcon`. | **RESOLVED** |
