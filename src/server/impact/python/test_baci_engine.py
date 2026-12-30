"""Unit tests for EcoSphere AI F07 BACI Python statistical engine."""

from __future__ import annotations

import math
import os
import sys
import unittest

_THIS_DIR = os.path.dirname(os.path.abspath(__file__))
_PKG_PARENT = os.path.dirname(_THIS_DIR)
if _PKG_PARENT not in sys.path:
    sys.path.insert(0, _PKG_PARENT)

from python.cli import op_evaluate, op_status  # type: ignore[no-redef]


def _make_obs(obs_id, site_id, iso_ts, val, param="bod", unit="mg/L", qa="VALIDATED", cal="VALID", synthetic=True):
    return {
        "id": obs_id,
        "sourceTable": "test_fixture",
        "siteId": site_id,
        "parameter": param,
        "measuredAtUtc": iso_ts,
        "value": val,
        "unit": unit,
        "qaStatus": qa,
        "calibrationStatus": cal,
        "isSyntheticTestData": synthetic,
    }


class TestBaciEngine(unittest.TestCase):
    def test_status_reports_runtime_honestly(self):
        st = op_status({})
        self.assertEqual(st["engineName"], "ecosphere-baci-python")
        self.assertIn("numpy", st["packages"])
        self.assertIn("scipy", st["packages"])
        self.assertIn("pandas", st["packages"])

    def test_exact_baci_formula_and_directionality(self):
        # T_before mean = 30.0, T_after mean = 18.0 (delta = -12.0)
        # C_before mean = 28.0, C_after mean = 26.0 (delta = -2.0)
        # Exact BACI = (-12.0) - (-2.0) = -10.0 mg/L BOD (improvement!)
        obs = [
            _make_obs("t1", "T1", "2025-01-05T00:00:00Z", 29.0),
            _make_obs("t2", "T1", "2025-01-12T00:00:00Z", 31.0),
            _make_obs("t3", "T1", "2025-01-19T00:00:00Z", 30.0),
            _make_obs("t4", "T1", "2025-01-26T00:00:00Z", 30.0),
            _make_obs("t5", "T1", "2025-03-05T00:00:00Z", 17.5),
            _make_obs("t6", "T1", "2025-03-12T00:00:00Z", 18.5),
            _make_obs("t7", "T1", "2025-03-19T00:00:00Z", 18.0),
            _make_obs("t8", "T1", "2025-03-26T00:00:00Z", 18.0),
            _make_obs("c1", "C1", "2025-01-05T00:00:00Z", 27.5),
            _make_obs("c2", "C1", "2025-01-12T00:00:00Z", 28.5),
            _make_obs("c3", "C1", "2025-01-19T00:00:00Z", 28.0),
            _make_obs("c4", "C1", "2025-01-26T00:00:00Z", 28.0),
            _make_obs("c5", "C1", "2025-03-05T00:00:00Z", 25.5),
            _make_obs("c6", "C1", "2025-03-12T00:00:00Z", 26.5),
            _make_obs("c7", "C1", "2025-03-19T00:00:00Z", 26.0),
            _make_obs("c8", "C1", "2025-03-26T00:00:00Z", 26.0),
            # Should be excluded: transition, QA rejected, duplicate, unit mismatch, missing value
            _make_obs("x1", "T1", "2025-02-10T00:00:00Z", 50.0),
            _make_obs("x2", "T1", "2025-01-15T00:00:00Z", 99.0, qa="REJECTED"),
            _make_obs("x3", "T1", "2025-01-12T00:00:00Z", 31.0),
            _make_obs("x4", "T1", "2025-01-20T00:00:00Z", 12.0, unit="NTU"),
            _make_obs("x5", "T1", "2025-01-21T00:00:00Z", None),
        ]
        res = op_evaluate({
            "parameterCode": "bod",
            "canonicalUnit": "mg/L",
            "observations": obs,
            "siteAssignments": {
                "T1": {"siteGroup": "TREATMENT"},
                "C1": {"siteGroup": "CONTROL"},
            },
            "studyPeriods": {
                "beforeStart": "2025-01-01T00:00:00Z",
                "beforeEnd": "2025-01-31T23:59:59Z",
                "afterStart": "2025-03-01T00:00:00Z",
                "afterEnd": "2025-03-31T23:59:59Z",
                "transitionPeriods": [{"startAt": "2025-02-01T00:00:00Z", "endAt": "2025-02-28T23:59:59Z", "label": "Construction"}],
            },
            "options": {"randomSeed": 77, "nPermutations": 300, "nBootstrap": 300},
        })
        self.assertAlmostEqual(res["groupSummaries"]["baciEstimate"], -10.0, places=6)
        self.assertAlmostEqual(res["models"]["OLS_DID_HC3"]["estimate"], -10.0, places=6)
        self.assertEqual(res["eligibilityCounts"]["included"], 16)
        self.assertEqual(res["eligibilityCounts"]["excluded"], 5)
        self.assertEqual(res["interpretationCategory"], "ASSOCIATED_IMPROVEMENT")
        self.assertEqual(res["causalQualification"], "QUASI_EXPERIMENTAL_ASSOCIATION_NOT_PROOF")

    def test_unit_conversion_ug_per_l_to_mg_per_l(self):
        obs = [
            _make_obs("t1", "T1", "2025-01-05T00:00:00Z", 5000.0, param="nitrate", unit="ug/L"),
            _make_obs("t2", "T1", "2025-01-12T00:00:00Z", 5200.0, param="nitrate", unit="ug/L"),
            _make_obs("t3", "T1", "2025-03-05T00:00:00Z", 2000.0, param="nitrate", unit="ug/L"),
            _make_obs("t4", "T1", "2025-03-12T00:00:00Z", 2200.0, param="nitrate", unit="ug/L"),
            _make_obs("c1", "C1", "2025-01-05T00:00:00Z", 5.0, param="nitrate", unit="mg/L"),
            _make_obs("c2", "C1", "2025-01-12T00:00:00Z", 5.2, param="nitrate", unit="mg/L"),
            _make_obs("c3", "C1", "2025-03-05T00:00:00Z", 5.0, param="nitrate", unit="mg/L"),
            _make_obs("c4", "C1", "2025-03-12T00:00:00Z", 5.2, param="nitrate", unit="mg/L"),
        ]
        res = op_evaluate({
            "parameterCode": "nitrate",
            "canonicalUnit": "mg/L",
            "observations": obs,
            "siteAssignments": {"T1": {"siteGroup": "TREATMENT"}, "C1": {"siteGroup": "CONTROL"}},
            "studyPeriods": {
                "beforeStart": "2025-01-01T00:00:00Z",
                "beforeEnd": "2025-01-31T23:59:59Z",
                "afterStart": "2025-03-01T00:00:00Z",
                "afterEnd": "2025-03-31T23:59:59Z",
            },
            "options": {"randomSeed": 42, "nPermutations": 200, "nBootstrap": 200},
        })
        self.assertAlmostEqual(res["groupSummaries"]["baciEstimate"], -3.0, places=6)

    def test_ph_uses_optimal_range_not_monotonic(self):
        obs = [
            _make_obs("t1", "T1", "2025-01-05T00:00:00Z", 5.5, param="ph", unit="pH"),
            _make_obs("t2", "T1", "2025-01-12T00:00:00Z", 5.6, param="ph", unit="pH"),
            _make_obs("t3", "T1", "2025-03-05T00:00:00Z", 7.1, param="ph", unit="pH"),
            _make_obs("t4", "T1", "2025-03-12T00:00:00Z", 7.2, param="ph", unit="pH"),
            _make_obs("c1", "C1", "2025-01-05T00:00:00Z", 7.0, param="ph", unit="pH"),
            _make_obs("c2", "C1", "2025-01-12T00:00:00Z", 7.1, param="ph", unit="pH"),
            _make_obs("c3", "C1", "2025-03-05T00:00:00Z", 7.0, param="ph", unit="pH"),
            _make_obs("c4", "C1", "2025-03-12T00:00:00Z", 7.1, param="ph", unit="pH"),
        ]
        res = op_evaluate({
            "parameterCode": "ph",
            "canonicalUnit": "pH",
            "observations": obs,
            "siteAssignments": {"T1": {"siteGroup": "TREATMENT"}, "C1": {"siteGroup": "CONTROL"}},
            "studyPeriods": {
                "beforeStart": "2025-01-01T00:00:00Z",
                "beforeEnd": "2025-01-31T23:59:59Z",
                "afterStart": "2025-03-01T00:00:00Z",
                "afterEnd": "2025-03-31T23:59:59Z",
            },
            "options": {"randomSeed": 42, "nPermutations": 200, "nBootstrap": 200},
        })
        self.assertEqual(res["ecologicalDirection"], "OPTIMAL_RANGE")
        self.assertEqual(res["interpretationCategory"], "STATISTICALLY_SUPPORTED_MOVEMENT_TOWARD_OPTIMAL_RANGE")

    def test_multisite_lmm_cr1_spillover_and_reproducibility(self):
        obs = []
        # 3 treatment sites, 3 control sites with distinct site intercepts and strong parallel pre-trend
        site_offsets = {"T1": 2.0, "T2": 5.0, "T3": 8.0, "C1": 1.0, "C2": 4.0, "C3": 7.0}
        for s_idx, (sid, off) in enumerate(site_offsets.items()):
            is_t = sid.startswith("T")
            # Pre-period: 4 dates
            for d_idx, dt in enumerate(["2025-01-04T00:00:00Z", "2025-01-11T00:00:00Z", "2025-01-18T00:00:00Z", "2025-01-25T00:00:00Z"]):
                val = 4.0 + 0.1 * off + 0.05 * d_idx + (0.05 if (s_idx + d_idx) % 2 == 0 else -0.05)
                obs.append(_make_obs(f"{sid}-pre-{d_idx}", sid, dt, round(val, 4), param="do", unit="mg/L"))
            # Post-period: 4 dates (treatment +2.0 mg/L DO jump)
            for d_idx, dt in enumerate(["2025-03-04T00:00:00Z", "2025-03-11T00:00:00Z", "2025-03-18T00:00:00Z", "2025-03-25T00:00:00Z"]):
                val = 4.0 + 0.1 * off + 0.25 + 0.05 * d_idx + (2.0 if is_t else 0.0) + (0.05 if (s_idx + d_idx) % 2 == 0 else -0.05)
                obs.append(_make_obs(f"{sid}-post-{d_idx}", sid, dt, round(val, 4), param="do", unit="mg/L"))

        payload = {
            "parameterCode": "do",
            "canonicalUnit": "mg/L",
            "observations": obs,
            "siteAssignments": {
                sid: {"siteGroup": "TREATMENT" if sid.startswith("T") else "CONTROL"} for sid in site_offsets
            },
            "studyPeriods": {
                "beforeStart": "2025-01-01T00:00:00Z",
                "beforeEnd": "2025-01-31T23:59:59Z",
                "afterStart": "2025-03-01T00:00:00Z",
                "afterEnd": "2025-03-31T23:59:59Z",
            },
            "connectivityContext": {"hasF04ConnectivityEvidence": True, "controlDownstreamOfTreatment": ["C2"]},
            "options": {"randomSeed": 2025, "nPermutations": 300, "nBootstrap": 300, "preferredModel": "LMM_RANDOM_INTERCEPT"},
        }
        r1 = op_evaluate(payload)
        r2 = op_evaluate(payload)
        self.assertEqual(r1["inputSnapshotSha256"], r2["inputSnapshotSha256"])
        self.assertAlmostEqual(r1["models"]["LMM_RANDOM_INTERCEPT"]["estimate"], r2["models"]["LMM_RANDOM_INTERCEPT"]["estimate"], places=10)
        self.assertEqual(r1["primaryModelType"], "LMM_RANDOM_INTERCEPT")
        self.assertEqual(r1["models"]["CLUSTER_ROBUST_DID"]["status"], "COMPUTED")
        self.assertAlmostEqual(r1["groupSummaries"]["baciEstimate"], 2.0, places=2)
        self.assertEqual(r1["causalQualification"], "OBSERVATIONAL_WITH_MAJOR_ASSUMPTION_CONCERNS")
        self.assertTrue(len(r1["sensitivityRuns"]) >= 5)

    def test_missing_cell_never_zero_filled(self):
        obs = [
            _make_obs("t1", "T1", "2025-01-05T00:00:00Z", 5.0),
            _make_obs("t2", "T1", "2025-01-12T00:00:00Z", 6.0),
            _make_obs("c1", "C1", "2025-01-05T00:00:00Z", 5.0),
            _make_obs("c2", "C1", "2025-03-05T00:00:00Z", 4.0),
        ]
        res = op_evaluate({
            "parameterCode": "bod",
            "canonicalUnit": "mg/L",
            "observations": obs,
            "siteAssignments": {"T1": {"siteGroup": "TREATMENT"}, "C1": {"siteGroup": "CONTROL"}},
            "studyPeriods": {
                "beforeStart": "2025-01-01T00:00:00Z",
                "beforeEnd": "2025-01-31T23:59:59Z",
                "afterStart": "2025-03-01T00:00:00Z",
                "afterEnd": "2025-03-31T23:59:59Z",
            },
        })
        self.assertIsNone(res["groupSummaries"]["baciEstimate"])
        self.assertEqual(res["interpretationCategory"], "INSUFFICIENT_DATA")
        self.assertIn("treatment_after", res["groupSummaries"]["missingCells"])

    def test_overlapping_windows_rejected(self):
        with self.assertRaises(ValueError):
            op_evaluate({
                "parameterCode": "bod",
                "canonicalUnit": "mg/L",
                "observations": [],
                "siteAssignments": {"T1": {"siteGroup": "TREATMENT"}, "C1": {"siteGroup": "CONTROL"}},
                "studyPeriods": {
                    "beforeStart": "2025-01-01T00:00:00Z",
                    "beforeEnd": "2025-02-15T00:00:00Z",
                    "afterStart": "2025-02-01T00:00:00Z",
                    "afterEnd": "2025-03-01T00:00:00Z",
                },
            })


if __name__ == "__main__":
    unittest.main()
