# SPDX-License-Identifier: AGPL-3.0-or-later
# Copyright (c) 2026 Cascadia PLM LLC

"""Edge selection shared by the bracket templates."""

from __future__ import annotations

import cadquery as cq


def fillet_edges_at(
    workplane: cq.Workplane,
    xz_points: list[tuple[float, float]],
    radius: float,
    tolerance: float = 1e-6,
) -> cq.Workplane:
    """Fillet the edges running along Y that pass through the given (x, z)
    points of the profile — the named corners, and nothing else.

    Returns the workplane unchanged when the radius is not positive or no
    edge matches, rather than failing a part over a cosmetic feature.
    """
    if radius <= 0:
        return workplane
    solid = workplane.val()
    chosen = []
    for edge in workplane.edges("|Y").vals():
        centre = edge.Center()
        if any(
            abs(centre.x - x) < tolerance and abs(centre.z - z) < tolerance
            for x, z in xz_points
        ):
            chosen.append(edge)
    if not chosen:
        return workplane
    return cq.Workplane("XY").newObject([solid.fillet(radius, chosen)])
