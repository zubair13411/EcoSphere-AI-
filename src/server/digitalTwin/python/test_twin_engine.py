import json
import os
import subprocess
import sys
import unittest

sys.path.insert(0, os.path.dirname(__file__))

from calibration_engine import compute_goodness_of_fit, run_calibration, run_independent_validation
from pollutant_engine import compute_pollutant_loading
from rainfall_processor import generate_hypothetical_hyetograph, process_rainfall_series
from spatial_validator import validate_drainage_topology, validate_spatial_inputs
from swmm_runner import run_swmm_simulation
import numpy as np


def _sample_network():
    nodes = [
        {"nodeCode": "J_UP", "nodeType": "JUNCTION", "lat": 23.75, "lng": 90.35, "invertElevM": 6.5, "maxDepthM": 3.0},
        {"nodeCode": "J_MID", "nodeType": "JUNCTION", "lat": 23.73, "lng": 90.37, "invertElevM": 4.5, "maxDepthM": 3.0},
        {"nodeCode": "OUT_1", "nodeType": "OUTFALL", "lat": 23.71, "lng": 90.39, "invertElevM": 2.0, "maxDepthM": 3.0, "boundaryCondition": "FREE"},
    ]
    conduits = [
        {"conduitCode": "C1", "fromNodeCode": "J_UP", "toNodeCode": "J_MID", "lengthM": 450.0, "shape": "CIRCULAR", "geom1M": 1.2, "roughness": 0.015},
        {"conduitCode": "C2", "fromNodeCode": "J_MID", "toNodeCode": "OUT_1", "lengthM": 500.0, "shape": "CIRCULAR", "geom1M": 1.4, "roughness": 0.015},
    ]
    subcatchments = [
        {"subcatchmentCode": "SUB_1", "outletNodeCode": "J_UP", "areaHa": 32.0, "imperviousPct": 55.0, "widthM": 220.0, "slopePct": 0.8, "curveNumber": 82.0},
        {"subcatchmentCode": "SUB_2", "outletNodeCode": "J_MID", "areaHa": 28.0, "imperviousPct": 68.0, "widthM": 200.0, "slopePct": 0.6, "curveNumber": 86.0},
    ]
    return nodes, conduits, subcatchments


class TestDigitalTwinPythonEngine(unittest.TestCase):
    def test_spatial_validator_wgs84_and_invalid_polygon(self):
        boundary = {
            "type": "Feature",
            "geometry": {
                "type": "Polygon",
                "coordinates": [[[90.34, 23.70], [90.40, 23.70], [90.40, 23.76], [90.34, 23.76], [90.34, 23.70]]],
            },
        }
        res = validate_spatial_inputs({"crsEpsg": 4326, "boundaryGeoJson": boundary, "f04WatershedId": "ws-1"})
        self.assertTrue(res["valid"])
        self.assertGreater(res["areaKm2"], 30.0)
        self.assertTrue(res["f04WatershedLinked"])

        bowtie = {
            "type": "Feature",
            "geometry": {
                "type": "Polygon",
                "coordinates": [[[90.34, 23.70], [90.40, 23.76], [90.40, 23.70], [90.34, 23.76], [90.34, 23.70]]],
            },
        }
        bad = validate_spatial_inputs({"crsEpsg": 4326, "boundaryGeoJson": bowtie})
        self.assertFalse(bad["valid"])
        self.assertTrue(any("invalid" in e.lower() for e in bad["errors"]))

    def test_drainage_topology_cycle_and_orphan_rejection(self):
        nodes, conduits, subs = _sample_network()
        ok = validate_drainage_topology({
            "nodes": nodes,
            "conduits": conduits,
            "subcatchments": subs,
            "originType": "DEM_DERIVED_DRAINAGE_NETWORK",
        })
        self.assertTrue(ok["valid"])
        self.assertFalse(ok["hasCycles"])

        # Add cyclic conduit
        cyc = conduits + [{"conduitCode": "C_BAD", "fromNodeCode": "J_MID", "toNodeCode": "J_UP", "lengthM": 100.0, "roughness": 0.015}]
        bad_cyc = validate_drainage_topology({"nodes": nodes, "conduits": cyc, "subcatchments": subs})
        self.assertFalse(bad_cyc["valid"])
        self.assertTrue(bad_cyc["hasCycles"])

        # Add disconnected orphan node
        nodes_orphan = nodes + [{"nodeCode": "J_ORPHAN", "nodeType": "JUNCTION", "lat": 23.74, "lng": 90.36, "invertElevM": 5.0, "maxDepthM": 2.0}]
        bad_orp = validate_drainage_topology({"nodes": nodes_orphan, "conduits": conduits, "subcatchments": subs})
        self.assertFalse(bad_orp["valid"])
        self.assertIn("J_ORPHAN", bad_orp["orphanNodeCodes"])

    def test_rainfall_depth_conversion_gap_refusal_and_interpolation(self):
        # 5 mm depth over 15 min -> 20 mm/hr
        depth_series = [
            {"timestamp": "2026-06-01T00:00:00Z", "value": 5.0},
            {"timestamp": "2026-06-01T00:15:00Z", "value": 10.0},
            {"timestamp": "2026-06-01T00:45:00Z", "value": 5.0},  # 00:30 missing!
        ]
        refused = process_rainfall_series({
            "records": depth_series,
            "unit": "mm",
            "temporalResolutionMin": 15,
            "allowInterpolation": False,
        })
        self.assertEqual(refused["canonicalUnit"], "mm/hr")
        self.assertAlmostEqual(refused["records"][0]["value"], 20.0, places=2)
        self.assertAlmostEqual(refused["records"][1]["value"], 40.0, places=2)
        self.assertEqual(refused["qualitySummary"]["missingIntervals"], 1)
        self.assertFalse(refused["qualitySummary"]["validForSimulation"])

        interp = process_rainfall_series({
            "records": depth_series,
            "unit": "mm",
            "temporalResolutionMin": 15,
            "allowInterpolation": True,
        })
        self.assertTrue(interp["qualitySummary"]["validForSimulation"])
        self.assertEqual(interp["qualitySummary"]["interpolatedCount"], 1)
        self.assertEqual(interp["qualitySummary"]["interpolationMethod"], "EXPLICIT_LINEAR_TEMPORAL_INTERPOLATION")

    def test_pollutant_dimensional_loading_and_missing_refusal(self):
        missing = compute_pollutant_loading({"flowCms": [1.0, 2.0], "concentrationMgL": [], "stepSeconds": 900})
        self.assertFalse(missing["evaluated"])
        self.assertIsNone(missing["totalLoadKg"])

        # 2.0 m3/s * 50 mg/L * 0.001 * 900 s = 90.0 kg per step -> 2 steps = 180.0 kg
        ok = compute_pollutant_loading({
            "flowCms": [2.0, 2.0],
            "concentrationMgL": [50.0, 50.0],
            "stepSeconds": 900,
            "firstOrderDecayPerDay": 0.0,
        })
        self.assertTrue(ok["evaluated"])
        self.assertAlmostEqual(ok["totalLoadKg"], 180.0, places=3)
        self.assertTrue(ok["massBalance"]["passed"])

    def test_real_swmm_simulation_reproducibility_and_interventions(self):
        nodes, conduits, subs = _sample_network()
        rain = generate_hypothetical_hyetograph(
            {"durationMinutes": 180, "stepMinutes": 15, "totalDepthMm": 60.0, "distributionProfile": "TRIANGULAR_CHICAGO"},
            "2026-06-01T00:00:00Z",
        )
        base_payload = {
            "model": {
                "name": "Buriganga_UnitTest",
                "config": {
                    "startIso": "2026-06-01T00:00:00Z",
                    "endIso": "2026-06-01T06:00:00Z",
                    "rainfallStepMin": 15,
                    "routingStepSec": 30,
                    "reportStepMin": 15,
                    "infiltrationMethod": "CURVE_NUMBER",
                    "flowRoutingMethod": "KINWAVE",
                    "allowPonding": True,
                    "massBalanceTolerancePct": 2.0,
                    "evaporationMmPerDay": 2.0,
                },
            },
            "scenario": {
                "parameterOverrides": {},
                "interventions": [],
                "pollutantConfig": {"pollutantCode": "TSS", "assumedEmcMgL": 120.0, "firstOrderDecayPerDay": 0.1, "useSwmmQualityRouting": True},
            },
            "subcatchments": subs,
            "nodes": nodes,
            "conduits": conduits,
            "rainfallRecords": rain,
            "pollutantRecords": [],
        }
        r1 = run_swmm_simulation(base_payload)
        r2 = run_swmm_simulation(base_payload)
        self.assertEqual(r1["results"]["summary"]["totalRunoffVolumeM3"], r2["results"]["summary"]["totalRunoffVolumeM3"])
        self.assertEqual(r1["results"]["summary"]["peakOutfallDischargeCms"], r2["results"]["summary"]["peakOutfallDischargeCms"])
        self.assertTrue(r1["results"]["massBalance"]["overallVerified"])
        self.assertTrue(r1["results"]["summary"]["pollutantEvaluated"])
        self.assertGreater(r1["results"]["summary"]["totalPollutantLoadKg"], 0.0)

        # Detention + impervious reduction intervention must attenuate peak flow & runoff
        interv_payload = {
            **base_payload,
            "scenario": {
                "parameterOverrides": {},
                "interventions": [
                    {"interventionType": "DETENTION_STORAGE", "targetId": "J_MID", "parameters": {"storageAreaM2": 4500.0, "extraDepthM": 2.0}},
                    {"interventionType": "IMPERVIOUS_REDUCTION", "targetId": "ALL", "parameters": {"imperviousReductionPct": 25.0, "curveNumberReduction": 8.0}},
                ],
                "pollutantConfig": {"pollutantCode": "TSS", "assumedEmcMgL": 120.0, "firstOrderDecayPerDay": 0.1, "useSwmmQualityRouting": True},
            },
        }
        r_int = run_swmm_simulation(interv_payload)
        self.assertLess(r_int["results"]["summary"]["peakOutfallDischargeCms"], r1["results"]["summary"]["peakOutfallDischargeCms"])
        self.assertLess(r_int["results"]["summary"]["totalRunoffVolumeM3"], r1["results"]["summary"]["totalRunoffVolumeM3"])

    def test_calibration_and_disjoint_validation(self):
        nodes, conduits, subs = _sample_network()
        rain = generate_hypothetical_hyetograph(
            {"durationMinutes": 180, "stepMinutes": 15, "totalDepthMm": 55.0, "distributionProfile": "TRIANGULAR_CHICAGO"},
            "2026-06-01T00:00:00Z",
        )
        sim_input = {
            "model": {
                "name": "CalibTest",
                "config": {
                    "startIso": "2026-06-01T00:00:00Z",
                    "endIso": "2026-06-01T05:00:00Z",
                    "rainfallStepMin": 15,
                    "routingStepSec": 30,
                    "reportStepMin": 15,
                    "infiltrationMethod": "CURVE_NUMBER",
                    "flowRoutingMethod": "KINWAVE",
                    "allowPonding": True,
                    "massBalanceTolerancePct": 2.0,
                    "evaporationMmPerDay": 1.0,
                },
            },
            "scenario": {"parameterOverrides": {}, "interventions": []},
            "subcatchments": subs,
            "nodes": nodes,
            "conduits": conduits,
            "rainfallRecords": rain,
            "pollutantRecords": [],
        }
        truth = run_swmm_simulation(sim_input)
        ts = truth["results"]["timeSeries"]["timestamps"]
        qs = truth["results"]["timeSeries"]["outfallDischargeCms"]
        obs = [{"timestamp": t, "value": q} for t, q in zip(ts[2:14], qs[2:14])]

        cal = run_calibration({
            "simulationInput": sim_input,
            "observationRecords": obs,
            "targetVariable": "OUTFALL_FLOW_CMS",
            "calibrateParameters": ["curveNumberDelta"],
            "calibrationPeriod": {"startIso": ts[2], "endIso": ts[8]},
            "maxIterations": 6,
        })
        self.assertEqual(cal["status"], "COMPLETED")
        self.assertIsNotNone(cal["metrics"]["rmse"])

        # Overlapping period must NOT be marked INDEPENDENTLY_VALIDATED
        overlap = run_independent_validation({
            "simulationInput": sim_input,
            "observationRecords": obs,
            "targetVariable": "OUTFALL_FLOW_CMS",
            "calibrationPeriod": {"startIso": ts[2], "endIso": ts[8]},
            "validationPeriod": {"startIso": ts[5], "endIso": ts[13]},
        })
        self.assertFalse(overlap["isDisjointFromCalibration"])
        self.assertEqual(overlap["status"], "INSUFFICIENT_OR_OVERLAPPING_DATA")

        # Disjoint period must succeed
        disjoint = run_independent_validation({
            "simulationInput": sim_input,
            "observationRecords": obs,
            "targetVariable": "OUTFALL_FLOW_CMS",
            "calibrationPeriod": {"startIso": ts[2], "endIso": ts[8]},
            "validationPeriod": {"startIso": ts[9], "endIso": ts[13]},
        })
        self.assertTrue(disjoint["isDisjointFromCalibration"])
        self.assertEqual(disjoint["status"], "INDEPENDENTLY_VALIDATED")

    def test_cli_health_check_dispatch(self):
        cli_path = os.path.join(os.path.dirname(__file__), "cli.py")
        proc = subprocess.run(
            [sys.executable, cli_path],
            input=json.dumps({"op": "health_check", "payload": {}}),
            text=True,
            capture_output=True,
            check=True,
        )
        parsed = json.loads(proc.stdout)
        self.assertTrue(parsed["ok"])
        self.assertTrue(parsed["result"]["swmmAvailable"])


if __name__ == "__main__":
    unittest.main()
