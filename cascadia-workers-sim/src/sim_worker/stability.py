# SPDX-License-Identifier: AGPL-3.0-or-later
# Copyright (c) 2026 Cascadia PLM LLC

"""Tip-over geometry in the horizontal plane — pure Python, no CAD kernel.

Gravity is -Z. An assembly resting on a plane is statically stable while the
vertical through its centre of mass passes inside the *support polygon*: the
convex hull of its contact points. The margin is how far inside it is, and the
tip angle is how far the assembly can be tilted about the nearest edge before
the centre of mass passes over that edge.
"""

from __future__ import annotations

import math

Point = tuple[float, float]


def convex_hull(points: list[Point]) -> list[Point]:
    """Convex hull, counter-clockwise, without collinear points (Andrew's
    monotone chain). Returns 0, 1 or 2 points for degenerate input."""
    pts = sorted(set((float(x), float(y)) for x, y in points))
    if len(pts) <= 2:
        return pts

    def cross(o: Point, a: Point, b: Point) -> float:
        return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])

    # Scale-aware collinearity tolerance, so tessellation noise on a straight
    # edge does not leave slivers in the hull.
    span = max(pts[-1][0] - pts[0][0], max(p[1] for p in pts) - min(p[1] for p in pts), 1e-9)
    eps = 1e-9 * span * span

    lower: list[Point] = []
    for p in pts:
        while len(lower) >= 2 and cross(lower[-2], lower[-1], p) <= eps:
            lower.pop()
        lower.append(p)
    upper: list[Point] = []
    for p in reversed(pts):
        while len(upper) >= 2 and cross(upper[-2], upper[-1], p) <= eps:
            upper.pop()
        upper.append(p)
    hull = lower[:-1] + upper[:-1]
    return hull if len(hull) >= 2 else pts[:1]


def polygon_area(polygon: list[Point]) -> float:
    """Signed area (positive for counter-clockwise)."""
    total = 0.0
    for i, (x1, y1) in enumerate(polygon):
        x2, y2 = polygon[(i + 1) % len(polygon)]
        total += x1 * y2 - x2 * y1
    return total / 2.0


def _distance_to_segment(p: Point, a: Point, b: Point) -> float:
    ax, ay = b[0] - a[0], b[1] - a[1]
    length2 = ax * ax + ay * ay
    if length2 <= 0.0:
        return math.hypot(p[0] - a[0], p[1] - a[1])
    t = max(0.0, min(1.0, ((p[0] - a[0]) * ax + (p[1] - a[1]) * ay) / length2))
    return math.hypot(p[0] - (a[0] + t * ax), p[1] - (a[1] + t * ay))


def support_margin(point: Point, hull: list[Point]) -> float:
    """Signed distance from ``point`` to the boundary of a convex,
    counter-clockwise polygon: positive inside, negative outside.

    A degenerate hull (a point or a segment — a ball, a knife edge) has no
    inside: the margin is minus the distance to it, and zero on it.
    """
    if not hull:
        raise ValueError("support polygon is empty")
    if len(hull) == 1:
        return -math.hypot(point[0] - hull[0][0], point[1] - hull[0][1])
    if len(hull) == 2:
        return -_distance_to_segment(point, hull[0], hull[1])

    inside = True
    nearest = math.inf
    for i, a in enumerate(hull):
        b = hull[(i + 1) % len(hull)]
        ex, ey = b[0] - a[0], b[1] - a[1]
        length = math.hypot(ex, ey)
        if length <= 0.0:
            continue
        # Left of every edge means inside a counter-clockwise polygon.
        signed = (ex * (point[1] - a[1]) - ey * (point[0] - a[0])) / length
        if signed < 0.0:
            inside = False
        nearest = min(nearest, _distance_to_segment(point, a, b))
    return nearest if inside else -nearest


def tip_angle_deg(margin_mm: float, height_mm: float) -> float:
    """Tilt about the nearest support edge at which the centre of mass passes
    over it: atan(margin / height). Zero when already outside; 90 when the
    centre of mass is at or below the support plane."""
    if margin_mm <= 0.0:
        return 0.0
    if height_mm <= 0.0:
        return 90.0
    return math.degrees(math.atan2(margin_mm, height_mm))
