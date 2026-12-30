# Repair Changelog — EcoSphere AI
**Audit Date**: December 27, 2026

## Summary of Code Changes
1. **Python Environment & Bridges**:
   - Rebuilt `.ecosphere-data/f20-venv` with Python 3.11, NumPy, SciPy, Pandas, GeoPandas, Shapely, PyProj, PyOGRIO, ReportLab, PySWMM, and Pytest.
   - Updated `src/server/digitalTwin/pythonBridge.ts` and `src/server/impact/pythonBridge.ts` to resolve workspace venv python binary correctly.
   - Patched `src/server/digitalTwin/python/rainfall_processor.py` for pandas 3.x frequency compatibility.

2. **API Client & Service Layer**:
   - Updated `src/services/apiClient.ts` to preserve arbitrary error payload properties and status messages.
   - Removed redundant `JSON.stringify` calls in 38 service methods across `treesService.ts`, `wasteService.ts`, `recommendationService.ts`, `comparisonService.ts`, `baciService.ts`, and `blueprintService.ts`.

3. **Frontend Guards & UI**:
   - Guarded protected feature pages (`TreesRegistryPage`, `WasteAssistantPage`, `InterventionsListPage`, `BlueprintPortalPage`) behind `isVerifiedCloud` with honest sign-in prompt UI cards.
   - Fixed white-on-white button and tab contrast tokens in `BlueprintPortalPage.tsx` and icon layout in `TreesRegistryPage.tsx`.
