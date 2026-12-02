# SPDX-License-Identifier: AGPL-3.0-or-later
# Copyright (c) 2026 Cascadia PLM LLC

"""The arithmetic around the FEA solve — no mesher, no solver.

Face selection decides *where* a load goes, the consistent-load and deck
code decide *how much*, and the parsers decide what is read back; a mistake
in any of them yields a plausible number for the wrong problem.
"""

from __future__ import annotations

import math

import numpy as np
import pytest

from sim_worker.fea import (
    choose_mesh_size,
    consistent_face_loads,
    estimate_nodes,
    first_ccx_error,
    gmsh_tet10_to_ccx,
    parse_dat_total_force,
    parse_frd,
    point_triangle_distances,
    select_faces,
    von_mises,
    write_ccx_deck,
)

# --- face selection -------------------------------------------------------------


def test_the_nearest_face_is_selected():
    chosen, issue = select_faces([5.0, 0.2, 9.0], [1, 1, 1], None, "load 1")

    assert (chosen, issue) == ([1], None)


def test_a_point_on_an_edge_takes_the_larger_face():
    """Two faces are equally near at an edge; the big one is what was meant."""
    chosen, _ = select_faces([0.0, 0.0, 4.0], [10.0, 400.0, 50.0], None, "fixture 1")

    assert chosen == [1]


def test_a_radius_selects_every_face_within_it():
    chosen, issue = select_faces([0.0, 2.5, 3.0, 12.0], [1, 1, 1, 1], 3.0, "fixture 1")

    assert (chosen, issue) == ([0, 1, 2], None)


def test_a_point_more_than_2mm_from_every_face_selects_nothing():
    chosen, issue = select_faces([2.01, 7.0], [1, 1], None, "fixture 1 at (0, 0, 9)")

    assert chosen == []
    assert "2.01 mm" in issue and "fixture 1" in issue


def test_a_radius_does_not_excuse_a_point_that_misses_the_part():
    chosen, issue = select_faces([8.0, 9.0], [1, 1], 50.0, "load 2")

    assert chosen == [] and issue


def test_exactly_2mm_is_still_on_the_part():
    chosen, issue = select_faces([2.0], [1], None, "load 1")

    assert (chosen, issue) == ([0], None)


def test_a_small_radius_still_keeps_the_nearest_face():
    chosen, _ = select_faces([1.5, 6.0], [1, 1], 0.5, "load 1")

    assert chosen == [0]


# --- point to triangle ------------------------------------------------------------

TRI = np.array([[[0.0, 0.0, 0.0], [10.0, 0.0, 0.0], [0.0, 10.0, 0.0]]])


@pytest.mark.parametrize(
    "point, expected",
    [
        ((2, 2, 0), 0.0),  # on the face
        ((2, 2, 3), 3.0),  # above the interior
        ((5, -4, 0), 4.0),  # beside edge AB
        ((-3, 5, 0), 3.0),  # beside edge AC
        ((10, 10, 0), math.sqrt(50)),  # beside the hypotenuse
        ((-3, -4, 0), 5.0),  # beyond vertex A
        ((13, -4, 0), 5.0),  # beyond vertex B
        ((-3, 14, 12), 13.0),  # beyond vertex C, off the plane
    ],
)
def test_point_triangle_distance_in_every_region(point, expected):
    got = point_triangle_distances(np.array(point, dtype=float), TRI)

    assert got[0] == pytest.approx(expected, abs=1e-9)


def test_point_triangle_distance_is_per_triangle():
    tris = np.concatenate([TRI, TRI + np.array([0, 0, 7.0])])

    got = point_triangle_distances(np.array([1.0, 1.0, 0.0]), tris)

    assert got == pytest.approx([0.0, 7.0])


# --- mesh sizing -------------------------------------------------------------------


def test_auto_size_is_a_fortieth_of_the_diagonal_when_that_fits():
    assert choose_mesh_size(100.0, 10_000.0, 4_200.0, None, 150_000) == pytest.approx(2.5)


def test_auto_size_is_coarsened_until_the_model_fits_its_budget():
    # A 300 mm solid cube: 1/40 of the diagonal would be millions of nodes.
    diagonal, volume, area = 300 * math.sqrt(3), 300.0**3, 6 * 300.0**2

    size = choose_mesh_size(diagonal, volume, area, None, 150_000)

    assert size > diagonal / 40
    assert estimate_nodes(volume, area, size) <= 60_000


def test_a_requested_size_is_honoured_but_capped_by_the_node_limit():
    assert choose_mesh_size(100.0, 10_000.0, 4_200.0, 1.5, 150_000) == pytest.approx(1.5)

    capped = choose_mesh_size(520.0, 300.0**3, 6 * 300.0**2, 0.5, 150_000)
    assert capped > 0.5
    assert estimate_nodes(300.0**3, 6 * 300.0**2, capped) <= 150_000


# --- loads and the deck --------------------------------------------------------------


def _two_triangle_face():
    """A 10 x 10 square in the XY plane as two six-node triangles."""
    coords = {
        1: np.array([0.0, 0.0, 0.0]), 2: np.array([10.0, 0.0, 0.0]),
        3: np.array([10.0, 10.0, 0.0]), 4: np.array([0.0, 10.0, 0.0]),
        5: np.array([5.0, 0.0, 0.0]), 6: np.array([10.0, 5.0, 0.0]),
        7: np.array([5.0, 5.0, 0.0]), 8: np.array([5.0, 10.0, 0.0]),
        9: np.array([0.0, 5.0, 0.0]),
    }
    tris = np.array([[1, 2, 3, 5, 6, 7], [1, 3, 4, 7, 8, 9]])
    return tris, coords


def test_nodal_loads_sum_to_the_force_and_sit_on_midside_nodes():
    tris, coords = _two_triangle_face()
    force = np.array([3.0, -40.0, 100.0])

    loads, area = consistent_face_loads(tris, coords, force)

    assert area == pytest.approx(100.0)
    assert np.allclose(sum(loads.values()), force)
    assert set(loads) == {5, 6, 7, 8, 9}  # no corner node carries load
    # The shared mid-side node takes a share from both triangles.
    assert np.allclose(loads[7], 2 * loads[5])


def test_the_force_is_shared_by_area():
    coords = {
        1: np.array([0.0, 0.0, 0.0]), 2: np.array([2.0, 0.0, 0.0]), 3: np.array([0.0, 2.0, 0.0]),
        4: np.array([1.0, 0.0, 0.0]), 5: np.array([1.0, 1.0, 0.0]), 6: np.array([0.0, 1.0, 0.0]),
        11: np.array([10.0, 0.0, 0.0]), 12: np.array([16.0, 0.0, 0.0]), 13: np.array([10.0, 2.0, 0.0]),
        14: np.array([13.0, 0.0, 0.0]), 15: np.array([13.0, 1.0, 0.0]), 16: np.array([10.0, 1.0, 0.0]),
    }
    tris = np.array([[1, 2, 3, 4, 5, 6], [11, 12, 13, 14, 15, 16]])  # areas 2 and 6

    loads, _ = consistent_face_loads(tris, coords, np.array([0.0, 0.0, 8.0]))

    small = sum(loads[n][2] for n in (4, 5, 6))
    large = sum(loads[n][2] for n in (14, 15, 16))
    assert (small, large) == pytest.approx((2.0, 6.0))


def test_tet_connectivity_swaps_only_the_last_two_midside_nodes():
    gmsh_order = np.array([[1, 2, 3, 4, 12, 23, 31, 41, 34, 24]])

    assert gmsh_tet10_to_ccx(gmsh_order).tolist() == [[1, 2, 3, 4, 12, 23, 31, 41, 24, 34]]


def test_the_deck_states_the_problem_in_n_mm_mpa_units():
    deck = write_ccx_deck(
        node_ids=np.array([1, 2]),
        node_xyz=np.array([[0.0, 0.0, 0.0], [1.0, 2.0, 3.0]]),
        element_ids=np.array([7]),
        element_nodes=np.array([[1, 2, 3, 4, 5, 6, 7, 8, 9, 10]]),
        fixed_nodes=[2, 1, 2],
        nodal_loads={5: np.array([0.0, 0.0, -12.5])},
        youngs_mpa=210000.0,
        poisson=0.3,
        density_kg_m3=7850.0,
        gravity=True,
    )
    lines = deck.splitlines()

    assert "*ELEMENT, TYPE=C3D10, ELSET=EALL" in lines
    assert lines[lines.index("*NSET, NSET=NFIX") + 1] == "1, 2"
    assert lines[lines.index("*BOUNDARY") + 1] == "NFIX, 1, 3"
    # kg/m3 -> tonne/mm3
    assert float(lines[lines.index("*DENSITY") + 1]) == pytest.approx(7.85e-9)
    # Only the non-zero component is written.
    cload = lines[lines.index("*CLOAD") + 1]
    assert cload.startswith("5, 3, ") and float(cload.split(",")[2]) == -12.5
    assert lines[lines.index("*CLOAD") + 2] == "*DLOAD"
    assert "9810.0" in lines[lines.index("*DLOAD") + 1] and lines[lines.index("*DLOAD") + 1].endswith("-1.")


def test_no_gravity_card_unless_asked():
    deck = write_ccx_deck(
        node_ids=np.array([1]), node_xyz=np.zeros((1, 3)), element_ids=np.array([1]),
        element_nodes=np.arange(1, 11).reshape(1, 10), fixed_nodes=[1], nodal_loads={},
        youngs_mpa=1.0, poisson=0.3, density_kg_m3=1.0, gravity=False,
    )

    assert "*DLOAD" not in deck and "*CLOAD" not in deck


# --- results -----------------------------------------------------------------------


def test_von_mises_of_uniaxial_and_pure_shear():
    stress = np.array([[100.0, 0, 0, 0, 0, 0], [0, 0, 0, 50.0, 0, 0], [7.0, 7.0, 7.0, 0, 0, 0]])

    assert von_mises(stress) == pytest.approx([100.0, 50.0 * math.sqrt(3), 0.0])


FRD = """\
    1C
    2C                             3                                     1
 -1         1 0.00000E+00 0.00000E+00 0.00000E+00
 -1         2 1.00000E+02 0.00000E+00-5.00000E+00
 -1         3 1.00000E+02 5.00000E+00 5.00000E+00
 -3
    1PSTEP                         1           1           1
  100CL  101 1.000000000           3                     0    1           1
 -4  DISP        4    1
 -5  D1          1    2    1    0
 -5  D2          1    2    2    0
 -5  D3          1    2    3    0
 -5  ALL         1    2    0    0    1ALL
 -1         1 0.00000E+00 0.00000E+00 0.00000E+00
 -1         2 1.50000E-03-2.50000E-04-1.90476E-01
 -1         3-1.50000E-03 2.50000E-04-1.90470E-01
 -3
    1PSTEP                         2           1           1
  100CL  101 1.000000000           3                     0    1           1
 -4  STRESS      6    1
 -5  SXX         1    4    1    1
 -5  SYY         1    4    2    2
 -5  SZZ         1    4    3    3
 -5  SXY         1    4    1    2
 -5  SYZ         1    4    2    3
 -5  SZX         1    4    3    1
 -1         1 6.00000E+01-1.00000E+00-1.00000E+00 0.00000E+00 0.00000E+00-2.00000E+00
 -1         2 0.00000E+00 0.00000E+00 0.00000E+00 0.00000E+00 0.00000E+00 0.00000E+00
 -1         3-3.00000E+01 0.00000E+00 0.00000E+00 0.00000E+00 0.00000E+00 0.00000E+00
 -3
 9999
"""


def test_frd_fields_are_read_by_column_not_by_whitespace():
    """Adjacent negative numbers touch: `5.0E+00-5.0E+00` is two fields."""
    frd = parse_frd(FRD)

    assert frd.node_ids.tolist() == [1, 2, 3]
    assert frd.coords[1].tolist() == [100.0, 0.0, -5.0]
    assert frd.disp_ids.tolist() == [1, 2, 3]
    assert frd.disp[1].tolist() == [1.5e-3, -2.5e-4, -1.90476e-1]
    assert frd.stress.shape == (3, 6)
    assert frd.stress[0].tolist() == [60.0, -1.0, -1.0, 0.0, 0.0, -2.0]
    assert frd.stress[2][0] == -30.0


def test_frd_without_results_is_empty_not_an_error():
    frd = parse_frd("    1C\n    2C\n -1         1 0.00000E+00 0.00000E+00 0.00000E+00\n -3\n")

    assert len(frd.node_ids) == 1 and len(frd.disp) == 0 and len(frd.stress) == 0


DAT = """

 total force (fx,fy,fz) for set NFIX and time  0.1000000E+01

       -1.234500E+00  2.500000E-12  1.000000E+02
"""


def test_total_reaction_is_read_from_the_dat():
    assert parse_dat_total_force(DAT) == pytest.approx((-1.2345, 2.5e-12, 100.0))
    assert parse_dat_total_force("nothing here") is None


def test_the_first_solver_error_is_quoted_with_its_explanation():
    log = "reading the input deck\n *ERROR in e_c3d: nonpositive jacobian\n         determinant in element 12\n"

    assert first_ccx_error(log) == "*ERROR in e_c3d: nonpositive jacobian determinant in element 12"
    assert first_ccx_error("Job finished") is None
