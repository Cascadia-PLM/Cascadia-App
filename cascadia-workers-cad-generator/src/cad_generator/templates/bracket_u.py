# SPDX-License-Identifier: AGPL-3.0-or-later
# Copyright (c) 2026 Cascadia PLM LLC

"""U-bracket template — base with two upright legs."""

from __future__ import annotations

import cadquery as cq

from ._edges import fillet_edges_at


def make_bracket_u(params: dict[str, float]) -> cq.Workplane:
    bl = params["base_length"]
    lh = params["leg_height"]
    w = params["width"]
    t = params["thickness"]
    fr = params.get("fillet_radius")

    # Build U-profile as 2D sketch then extrude
    result = (
        cq.Workplane("XZ")
        .moveTo(0, 0)
        .lineTo(bl, 0)
        .lineTo(bl, lh)
        .lineTo(bl - t, lh)
        .lineTo(bl - t, t)
        .lineTo(t, t)
        .lineTo(t, lh)
        .lineTo(0, lh)
        .close()
        .extrude(w)
    )

    if fr and fr > 0:
        # The two inner corners only — see bracket_l for why not every edge.
        radius = min(fr, t * 0.9, (bl - 2 * t) / 2 * 0.95, lh - t)
        result = fillet_edges_at(result, [(t, t), (bl - t, t)], radius)

    return result
