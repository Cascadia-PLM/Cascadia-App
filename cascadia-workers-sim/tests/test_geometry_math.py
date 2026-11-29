# SPDX-License-Identifier: AGPL-3.0-or-later
# Copyright (c) 2026 Cascadia PLM LLC

"""Transform math, tip-over geometry and the clear-range computation.

No CAD kernel: these are the conventions the worker shares with the rest of
the design engine, and a silent drift in any of them produces confident,
wrong answers.
"""

from __future__ import annotations

import math

import numpy as np
import pytest

from sim_worker.mass import assess_tip_over, part_mass_kg, weighted_center
from sim_worker.motion import anchor_index, bisect_boundary, clear_run, sample_values
from sim_worker.stability import convex_hull, polygon_area, support_margin, tip_angle_deg
from sim_worker.transforms import (
    apply_to_point,
    axis_rotation_matrix,
    joint_matrix,
    placement_matrix,
)


def close(a, b, tol=1e-9):
    return all(abs(x - y) <= tol for x, y in zip(a, b))


# --- placement convention -----------------------------------------------------


def test_placement_rotates_about_global_x_then_y_then_z_then_translates():
    """The cad-generator's order, checked on a point where order matters.

    (1, 0, 0): Rx(90) leaves it; Ry(90) sends +X to -Z; Rz(90) leaves -Z;
    then translate. Any other order lands somewhere else.
    """
    m = placement_matrix((10, 20, 30), (90, 90, 90))

    assert close(apply_to_point(m, (1, 0, 0)), (10, 20, 29))
    # (0, 1, 0): Rx(90) -> +Z; Ry(90) -> +X; Rz(90) -> +Y.
    assert close(apply_to_point(m, (0, 1, 0)), (10, 21, 30))


def test_placement_matches_sequential_global_rotations():
    rx, ry, rz = 17.0, -42.0, 133.0
    m = placement_matrix((1, 2, 3), (rx, ry, rz))

    step = axis_rotation_matrix((0, 0, 0), (1, 0, 0), rx)
    step = axis_rotation_matrix((0, 0, 0), (0, 1, 0), ry) @ step
    step = axis_rotation_matrix((0, 0, 0), (0, 0, 1), rz) @ step
    expected = apply_to_point(step, (4, 5, 6))

    got = apply_to_point(m, (4, 5, 6))
    assert close(got, (expected[0] + 1, expected[1] + 2, expected[2] + 3))


def test_placement_is_rigid():
    m = placement_matrix((5, -3, 2), (30, 45, 60))

    r = m[:3, :3]
    assert np.allclose(r @ r.T, np.eye(3), atol=1e-12)
    assert math.isclose(float(np.linalg.det(r)), 1.0, abs_tol=1e-12)


def test_placement_matches_cadquery_rotate_translate():
    """The same chain the cad-generator's apply_placement_transform runs."""
    cq = pytest.importorskip("cadquery")
    rotation, translation = (25.0, -40.0, 70.0), (12.0, -7.0, 3.0)

    wp = cq.Workplane("XY").box(10, 4, 2, centered=False)
    wp = wp.rotate((0, 0, 0), (1, 0, 0), rotation[0])
    wp = wp.rotate((0, 0, 0), (0, 1, 0), rotation[1])
    wp = wp.rotate((0, 0, 0), (0, 0, 1), rotation[2])
    wp = wp.translate(translation)
    centre = wp.val().Center()

    expected = apply_to_point(placement_matrix(translation, rotation), (5, 2, 1))
    assert close((centre.x, centre.y, centre.z), expected, tol=1e-6)


# --- joints ---------------------------------------------------------------------


def test_revolute_is_right_handed_about_an_offset_axis():
    m = joint_matrix("revolute", (10, 0, 0), (0, 0, 2), 90)

    # A point 5 mm along +X from the axis swings to 5 mm along +Y from it.
    assert close(apply_to_point(m, (15, 0, 7)), (10, 5, 7))
    # A point on the axis does not move.
    assert close(apply_to_point(m, (10, 0, -3)), (10, 0, -3))


def test_prismatic_moves_along_the_normalised_axis():
    m = joint_matrix("prismatic", (99, 99, 99), (0, 3, 4), 10)

    assert close(apply_to_point(m, (1, 1, 1)), (1, 7, 9))


def test_a_joint_at_zero_is_the_identity():
    for kind in ("revolute", "prismatic"):
        assert np.allclose(joint_matrix(kind, (1, 2, 3), (1, 1, 0), 0.0), np.eye(4))


def test_a_zero_axis_is_refused():
    with pytest.raises(ValueError):
        joint_matrix("revolute", (0, 0, 0), (0, 0, 0), 10)


# --- sweep sampling and the clear range -------------------------------------------


def test_samples_include_both_ends():
    assert sample_values(-30, 90, 5) == [-30, 0, 30, 60, 90]


def test_zero_is_added_when_the_grid_steps_over_it():
    values = sample_values(-10, 20, 4)  # -10, 0, 10, 20 already has 0

    assert values == [-10, 0, 10, 20]
    assert sample_values(-10, 15, 2) == [-10, 0.0, 15]


def test_a_range_away_from_zero_anchors_on_its_nearest_sample():
    values = sample_values(10, 50, 5)

    assert 0.0 not in values
    assert anchor_index(values) == 0
    assert anchor_index(sample_values(-50, -10, 5)) == 4


def test_clear_run_is_the_free_interval_around_the_anchor():
    #          -30   -20    -10    0      10     20    30
    collided = [True, False, False, False, False, True, False]

    assert clear_run(collided, anchor=3) == (1, 4)


def test_clear_run_ignores_free_space_beyond_a_collision():
    """Samples that are clear but unreachable without passing a hit are not
    part of the range."""
    collided = [False, True, False, False, True, False, False]

    assert clear_run(collided, anchor=2) == (2, 3)


def test_clear_run_is_none_when_the_reference_pose_collides():
    assert clear_run([False, True, False], anchor=1) is None


def test_clear_run_spans_everything_when_nothing_collides():
    assert clear_run([False] * 5, anchor=2) == (0, 4)


def test_bisection_brackets_the_true_boundary():
    boundary = 20.684
    clear, hit = bisect_boundary(20.0, 25.0, lambda v: v >= boundary)

    assert clear < boundary <= hit
    assert hit - clear == pytest.approx(5.0 / 64)


# --- tip-over ---------------------------------------------------------------------


def test_hull_is_counter_clockwise_without_interior_or_collinear_points():
    points = [(0, 0), (10, 0), (10, 10), (0, 10), (5, 5), (5, 0), (10, 5), (0, 0)]

    hull = convex_hull(points)

    assert sorted(hull) == [(0, 0), (0, 10), (10, 0), (10, 10)]
    assert polygon_area(hull) == pytest.approx(100.0)  # positive: counter-clockwise


def test_margin_is_distance_to_the_nearest_edge_inside():
    square = convex_hull([(0, 0), (100, 0), (100, 100), (0, 100)])

    assert support_margin((81.5, 50), square) == pytest.approx(18.5)
    assert support_margin((50, 50), square) == pytest.approx(50)


def test_margin_is_negative_outside_and_measured_to_the_polygon():
    square = convex_hull([(0, 0), (100, 0), (100, 100), (0, 100)])

    assert support_margin((110, 50), square) == pytest.approx(-10)
    # Past a corner the distance is to the corner, not to an edge's line.
    assert support_margin((103, 104), square) == pytest.approx(-5)


def test_a_point_on_the_edge_has_no_margin():
    square = convex_hull([(0, 0), (10, 0), (10, 10), (0, 10)])

    assert support_margin((10, 5), square) == pytest.approx(0)


def test_degenerate_support_has_no_inside():
    assert support_margin((0, 3), [(0, 0)]) == pytest.approx(-3)
    assert support_margin((5, 4), [(0, 0), (10, 0)]) == pytest.approx(-4)


def test_tip_angle_is_atan_margin_over_height():
    assert tip_angle_deg(10, 10) == pytest.approx(45)
    assert tip_angle_deg(18.504, 48.307) == pytest.approx(20.96, abs=0.01)
    assert tip_angle_deg(-1, 10) == 0
    assert tip_angle_deg(5, 0) == 90


def test_assess_tip_over_on_a_hand_computed_case():
    # 0.27 kg plate centred (50, 50, 5) + 1 kg column centred (90, 50, 60).
    centre = weighted_center([(0.27, (50, 50, 5)), (1.0, (90, 50, 60))])
    assert centre == pytest.approx((81.4961, 50.0, 48.3071), abs=1e-4)

    tip, issues = assess_tip_over(centre, [(0, 0), (100, 0), (100, 100), (0, 100)], floor_z=0.0)

    assert issues == []
    assert tip.stable is True
    assert tip.marginMm == pytest.approx(18.504, abs=1e-3)
    assert tip.tipAngleDeg == pytest.approx(20.96, abs=0.01)


def test_a_centre_of_mass_outside_the_base_is_unstable_and_says_so():
    tip, issues = assess_tip_over((150, 50, 40), [(0, 0), (100, 0), (100, 100), (0, 100)], 0.0)

    assert tip.stable is False and tip.marginMm == pytest.approx(-50)
    assert tip.tipAngleDeg == 0
    assert issues


def test_a_line_contact_is_never_stable():
    tip, issues = assess_tip_over((5, 0, 10), [(0, 0), (10, 0)], 0.0)

    assert tip.stable is False
    assert issues


def test_mass_prefers_an_explicit_mass_then_density_and_never_guesses():
    assert part_mass_kg(1e6, 2.5, 7850) == 2.5
    assert part_mass_kg(1e6, None, 2700) == pytest.approx(2.7)  # 1 litre of aluminium
    assert part_mass_kg(1e6, None, None) is None
