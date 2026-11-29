# SPDX-License-Identifier: AGPL-3.0-or-later
# Copyright (c) 2026 Cascadia PLM LLC

"""Each simulation against a case with a known answer.

These need the real solvers (ngspice, gmsh, CalculiX, CadQuery), so they run
inside the worker image and skip anywhere else:

    docker run --rm --entrypoint python delab-sim-worker -m pytest /app/tests

They are the validation the numbers in a result rest on: a cantilever against
beam theory, a swept arm against the angle trigonometry gives, a centre of
mass against the one computed by hand, an RC filter against 1/(2πRC).
"""

from __future__ import annotations

import importlib.util
import math
import os
import shutil

import numpy as np
import pytest

from sim_worker.jobs import run_job
from sim_worker.models import dump_result

HAVE_GEOMETRY = (
    os.name == "posix"
    and importlib.util.find_spec("cadquery") is not None
    and importlib.util.find_spec("gmsh") is not None
    and shutil.which("ccx") is not None
)
HAVE_SPICE = os.name == "posix" and shutil.which("ngspice") is not None

geometry = pytest.mark.skipif(not HAVE_GEOMETRY, reason="needs cadquery, gmsh and ccx (the worker image)")
spice = pytest.mark.skipif(not HAVE_SPICE, reason="needs ngspice (the worker image)")

ZERO = {"x": 0, "y": 0, "z": 0}
IDENTITY = {"translation": ZERO, "rotation": ZERO}
STEEL = {
    "name": "steel", "youngsModulusMPa": 210000, "poissonRatio": 0.3,
    "densityKgM3": 7850, "yieldStrengthMPa": 250,
}
SESSION = "00000000-0000-4000-8000-000000000001"
USER = "00000000-0000-4000-8000-000000000002"


def _run(job_type: str, payload: dict) -> dict:
    """Run through the same path the worker takes; a stepFileId is a path."""
    result = run_job(
        job_type, payload, resolve_file=lambda f: f if os.path.isfile(f) else None
    )
    return dump_result(result)


@pytest.fixture(scope="module")
def steps(tmp_path_factory) -> dict[str, str]:
    import cadquery as cq

    root = tmp_path_factory.mktemp("steps")

    def export(shape, name: str) -> str:
        path = str(root / name)
        cq.exporters.export(shape, path)
        return path

    return {
        # 100 x 10 x 10, along +X from the origin, section centred on the axis.
        "beam": export(cq.Workplane("XY").box(100, 10, 10, centered=(False, True, True)), "beam.step"),
        "arm": export(cq.Workplane("XY").box(50, 5, 5, centered=(False, True, False)), "arm.step"),
        "wall": export(
            cq.Workplane("XY").box(200, 10, 5, centered=(True, False, False)).translate((0, 20, 0)),
            "wall.step",
        ),
        "plate": export(cq.Workplane("XY").box(100, 100, 10, centered=False), "plate.step"),
        "column": export(cq.Workplane("XY").box(100, 20, 20, centered=False), "column.step"),
    }


# --- FEA: cantilever against beam theory ----------------------------------------

LENGTH, WIDTH, HEIGHT, FORCE = 100.0, 10.0, 10.0, 100.0
INERTIA = WIDTH * HEIGHT**3 / 12.0
E, NU = 210000.0, 0.3
EULER_TIP = FORCE * LENGTH**3 / (3 * E * INERTIA)  # 0.19048 mm
SHEAR_TIP = FORCE * LENGTH / ((5.0 / 6.0) * (E / (2 * (1 + NU))) * WIDTH * HEIGHT)
TIMOSHENKO_TIP = EULER_TIP + SHEAR_TIP  # 0.19196 mm
ROOT_STRESS = FORCE * LENGTH * (HEIGHT / 2) / INERTIA  # 60 MPa


def _beam_payload(step: str, **extra) -> dict:
    return {
        "sessionId": SESSION, "nodeTempId": "beam", "userId": USER, "persist": False,
        "stepFileId": step, "material": STEEL,
        "fixtures": [{"point": {"x": 0, "y": 0, "z": 0}}],
        "loads": [{"point": {"x": LENGTH, "y": 0, "z": 0}, "force": {"x": 0, "y": 0, "z": -FORCE}}],
        **extra,
    }


@geometry
def test_cantilever_tip_deflection_and_root_stress_match_beam_theory(steps):
    result = _run("sim.fea", _beam_payload(steps["beam"]))

    assert result["ok"] is True, result
    assert result["fixedFaces"] == 1 and result["loadedFaces"] == 1
    # Between Euler-Bernoulli and Timoshenko, within 1% of either.
    assert result["maxDisplacementMm"] == pytest.approx(TIMOSHENKO_TIP, rel=0.01)
    assert result["maxDisplacementMm"] == pytest.approx(EULER_TIP, rel=0.01)
    # The clamped corner is a mild singularity, so the peak sits a little
    # above the beam-theory root stress and creeps up with refinement.
    assert result["maxVonMisesMPa"] == pytest.approx(ROOT_STRESS, rel=0.05)
    assert result["safetyFactor"] == pytest.approx(250.0 / result["maxVonMisesMPa"], rel=1e-3)
    # The supports carry exactly what was applied.
    reaction = result["reactionForceN"]
    assert (reaction["x"], reaction["y"], reaction["z"]) == pytest.approx((0, 0, FORCE), abs=1e-3)


@geometry
def test_cantilever_bending_stress_at_mid_span(steps, tmp_path):
    """Away from the clamp there is no singularity: σxx = M·c/I to within 2%."""
    from sim_worker.fea import FeaOptions, compute_fea, parse_frd
    from sim_worker.models import FeaPayload

    result, _ = compute_fea(
        FeaPayload(**_beam_payload(steps["beam"])), steps["beam"], str(tmp_path), FeaOptions()
    )
    assert result.ok
    frd = parse_frd((tmp_path / "fea.frd").read_text())
    coords = dict(zip(frd.node_ids.tolist(), frd.coords))
    xyz = np.array([coords[n] for n in frd.stress_ids.tolist()])

    # Top-fibre nodes (z = +h/2) within 5 mm of mid-span.
    band = (np.abs(xyz[:, 0] - 50.0) < 5.0) & (np.abs(xyz[:, 2] - HEIGHT / 2) < 1e-6)
    assert band.sum() >= 5
    expected = FORCE * (LENGTH - xyz[band, 0]) * (HEIGHT / 2) / INERTIA  # tension on top
    measured = frd.stress[band, 0]

    assert np.max(np.abs(measured - expected) / expected) < 0.03
    assert float(np.mean(measured / expected)) == pytest.approx(1.0, abs=0.02)


@geometry
def test_stress_above_yield_is_a_completed_result_that_says_no(steps):
    payload = _beam_payload(steps["beam"])
    payload["loads"][0]["force"]["z"] = -1000.0

    result = _run("sim.fea", payload)

    assert result["ok"] is False
    assert result["safetyFactor"] < 1
    assert any("yield" in issue for issue in result["issues"])


@geometry
def test_a_fixture_point_off_the_part_stops_before_solving(steps):
    payload = _beam_payload(steps["beam"])
    payload["fixtures"] = [{"point": {"x": -8, "y": 0, "z": 0}}]

    result = _run("sim.fea", payload)

    assert result["ok"] is False
    assert result["fixedFaces"] == 0
    assert "maxVonMisesMPa" not in result
    assert any("8.00 mm" in issue for issue in result["issues"])


@geometry
def test_a_missing_step_is_an_issue_not_a_crash(steps):
    result = _run("sim.fea", _beam_payload("/nonexistent/part.step"))

    assert result["ok"] is False and result["issues"]


# --- motion: an arm swinging into a wall -------------------------------------------


@geometry
def test_the_sweep_finds_the_collision_angle_trigonometry_gives(steps):
    """Arm 50 x 5 about Z at the origin; wall face at y = 20.

    The arm's leading corner (50, 2.5) is at radius √(50² + 2.5²), and first
    reaches y = 20 at asin(20 / r) - atan(2.5 / 50) = 20.684°.
    """
    radius = math.hypot(50, 2.5)
    expected = math.degrees(math.asin(20 / radius) - math.atan2(2.5, 50))

    result = _run(
        "sim.motion",
        {
            "parts": [
                {"tempId": "arm", "name": "Arm", "stepFileId": steps["arm"], "transform": IDENTITY, "moving": True},
                {"tempId": "wall", "name": "Wall", "stepFileId": steps["wall"], "transform": IDENTITY, "moving": False},
            ],
            "joint": {"type": "revolute", "origin": ZERO, "axis": {"x": 0, "y": 0, "z": 1},
                      "min": -30, "max": 90, "steps": 25},
            "minVolumeMm3": 0.001,
        },
    )

    assert result["ok"] is False
    assert result["clearRange"]["min"] == -30
    # Bracketed to 1/64 of a 5° step.
    assert result["clearRange"]["max"] <= expected <= result["firstCollision"]["value"]
    assert result["firstCollision"]["value"] - result["clearRange"]["max"] == pytest.approx(5 / 64)
    assert (result["firstCollision"]["aName"], result["firstCollision"]["bName"]) == ("Arm", "Wall")
    # At 90° the arm crosses the wall squarely: 5 x 10 x 5 mm of overlap.
    last = result["steps"][-1]
    assert last["value"] == 90 and last["interferences"][0]["volumeMm3"] == pytest.approx(250, rel=1e-4)


@geometry
def test_an_ignored_pair_and_a_clear_range_pass(steps):
    parts = [
        {"tempId": "arm", "name": "Arm", "stepFileId": steps["arm"], "transform": IDENTITY, "moving": True},
        {"tempId": "wall", "name": "Wall", "stepFileId": steps["wall"], "transform": IDENTITY, "moving": False},
    ]
    joint = {"type": "revolute", "origin": ZERO, "axis": {"x": 0, "y": 0, "z": 1},
             "min": -20, "max": 20, "steps": 9}

    clear = _run("sim.motion", {"parts": parts, "joint": joint})
    assert clear["ok"] is True and clear["clearRange"] == {"min": -20, "max": 20}
    assert "firstCollision" not in clear

    ignored = _run(
        "sim.motion",
        {"parts": parts, "joint": {**joint, "max": 90}, "ignorePairs": [["wall", "arm"]]},
    )
    assert ignored["ok"] is True


@geometry
def test_a_colliding_reference_pose_has_no_clear_range(steps):
    result = _run(
        "sim.motion",
        {
            "parts": [
                {"tempId": "arm", "name": "Arm", "stepFileId": steps["arm"],
                 "transform": {"translation": {"x": 0, "y": 22, "z": 0}, "rotation": ZERO}, "moving": True},
                {"tempId": "wall", "name": "Wall", "stepFileId": steps["wall"], "transform": IDENTITY, "moving": False},
            ],
            "joint": {"type": "prismatic", "origin": ZERO, "axis": {"x": 1, "y": 0, "z": 0},
                      "min": 0, "max": 10, "steps": 3},
        },
    )

    assert result["ok"] is False
    assert result["clearRange"] is None  # present, and null
    assert result["firstCollision"]["value"] == 0


# --- mass and tip-over -------------------------------------------------------------


@geometry
def test_mass_centre_and_tip_margin_match_the_hand_calculation(steps):
    """A 100 x 100 x 10 aluminium plate (0.27 kg, centre (50, 50, 5)) and a
    1 kg column stood on it by a -90° rotation about Y (centre (90, 50, 60)).
    """
    result = _run(
        "sim.mass",
        {
            "parts": [
                {"tempId": "plate", "name": "Plate", "stepFileId": steps["plate"],
                 "transform": IDENTITY, "densityKgM3": 2700},
                {"tempId": "col", "name": "Column", "stepFileId": steps["column"],
                 "transform": {"translation": {"x": 100, "y": 40, "z": 10},
                               "rotation": {"x": 0, "y": -90, "z": 0}},
                 "massKg": 1.0},
            ]
        },
    )

    assert result["ok"] is True, result
    assert result["totalMassKg"] == pytest.approx(1.27)
    centre = result["centerOfMass"]
    assert (centre["x"], centre["y"], centre["z"]) == pytest.approx(
        ((0.27 * 50 + 90) / 1.27, 50.0, (0.27 * 5 + 60) / 1.27), abs=1e-3
    )
    column = result["parts"][1]["centerOfMass"]
    assert (column["x"], column["y"], column["z"]) == pytest.approx((90, 50, 60), abs=1e-6)
    tip = result["tipOver"]
    assert tip["stable"] is True
    assert tip["marginMm"] == pytest.approx(100 - centre["x"], abs=1e-3)
    assert tip["tipAngleDeg"] == pytest.approx(
        math.degrees(math.atan2(100 - centre["x"], centre["z"])), abs=0.01
    )
    assert result["boundingBox"]["maxZ"] == pytest.approx(110, abs=1e-6)


@geometry
def test_a_part_with_no_mass_or_density_is_listed_not_assumed(steps):
    result = _run(
        "sim.mass",
        {
            "parts": [
                {"tempId": "plate", "name": "Plate", "stepFileId": steps["plate"],
                 "transform": IDENTITY, "densityKgM3": 2700},
                {"tempId": "cover", "name": "Printed Cover", "stepFileId": steps["column"], "transform": IDENTITY},
            ]
        },
    )

    assert result["ok"] is False
    assert any("Printed Cover" in issue for issue in result["issues"])
    assert result["totalMassKg"] == pytest.approx(0.27)  # nothing was assumed for the cover
    assert "massKg" not in result["parts"][1]


# --- SPICE ---------------------------------------------------------------------------


@spice
def test_rc_low_pass_matches_its_time_constant_and_corner():
    result = _run(
        "sim.spice",
        {
            "deck": (
                "* RC low-pass: tau = 1 ms, fc = 159.155 Hz\n"
                "V1 in 0 DC 0 AC 1 PULSE(0 5 0 1u 1u 10m 20m)\n"
                "R1 in out 1k\nC1 out 0 1u\n.tran 10u 5m\n.ac dec 100 1 100k\n.end\n"
            ),
            "measures": [
                {"name": "t63", "statement": "tran t63 WHEN v(out)=3.1606 RISE=1"},
                {"name": "f3db", "statement": "ac f3db WHEN vdb(out)=-3.0103"},
            ],
            "assertions": [{"measure": "f3db", "min": 155, "max": 163}],
        },
    )

    assert result["ok"] is True, result
    assert result["measures"]["t63"] == pytest.approx(1e-3, rel=0.005)
    assert result["measures"]["f3db"] == pytest.approx(1 / (2 * math.pi * 1e3 * 1e-6), rel=0.002)
    assert result["assertions"][0]["pass"] is True


@spice
def test_a_failed_assertion_and_a_rejected_deck_are_completed_results():
    divider = _run(
        "sim.spice",
        {
            "deck": "V1 vcc 0 DC 5\nR1 vcc mid 10k\nR2 mid 0 10k\n.op\n",
            "measures": [{"name": "v_mid", "statement": "op v(mid)"}],
            "assertions": [{"measure": "v_mid", "min": 3.0}],
        },
    )
    assert divider["ok"] is False
    assert divider["measures"]["v_mid"] == pytest.approx(2.5)
    assert divider["assertions"][0]["pass"] is False

    rejected = _run(
        "sim.spice",
        {"deck": ".include /etc/passwd\nV1 a 0 1\n.op\n", "measures": []},
    )
    assert rejected["ok"] is False and "include" in rejected["errorMessage"]
