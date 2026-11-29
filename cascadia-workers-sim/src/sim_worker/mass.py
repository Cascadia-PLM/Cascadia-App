# SPDX-License-Identifier: AGPL-3.0-or-later
# Copyright (c) 2026 Cascadia PLM LLC

"""``sim.mass`` — mass, centre of mass and tip-over margin of placed parts.

A part's mass is ``massKg`` when the payload gives one (a purchased motor),
else its measured volume times ``densityKgM3``. A part with neither is *not*
given a default density: it is listed in ``issues``, left out of the totals,
and the result is ``ok: false`` — a silently assumed 1240 kg/m³ would make a
steel shaft weigh what a printed one does.

Tip-over (gravity along -Z): the centre of mass is compared with the support
polygon — the payload's, or the convex hull of the geometry within 0.5 mm of
the lowest Z. The geometry behind it is in ``stability.py``.
"""

from __future__ import annotations

from typing import Optional

from .models import (
    BoundingBox6,
    MassPartResult,
    MassPayload,
    MassResult,
    Point2,
    TipOver,
    Vector3,
)
from .stability import convex_hull, polygon_area, support_margin, tip_angle_deg

# Geometry this close to the lowest point is taken to be resting on the floor.
CONTACT_BAND_MM = 0.5
MM3_PER_M3 = 1e9


def part_mass_kg(
    volume_mm3: float, mass_kg: Optional[float], density_kg_m3: Optional[float]
) -> Optional[float]:
    """Mass from an explicit mass, else volume x density, else None."""
    if mass_kg is not None:
        return float(mass_kg)
    if density_kg_m3 is not None:
        return volume_mm3 / MM3_PER_M3 * float(density_kg_m3)
    return None


def weighted_center(
    items: list[tuple[float, tuple[float, float, float]]]
) -> Optional[tuple[float, float, float]]:
    """Centre of (weight, point) pairs, or None when the weights sum to zero."""
    total = sum(w for w, _ in items)
    if total <= 0.0:
        return None
    return (
        sum(w * p[0] for w, p in items) / total,
        sum(w * p[1] for w, p in items) / total,
        sum(w * p[2] for w, p in items) / total,
    )


def assess_tip_over(
    center: tuple[float, float, float],
    support: list[tuple[float, float]],
    floor_z: float,
) -> tuple[TipOver, list[str]]:
    """Margin and tip angle of a centre of mass over a support polygon."""
    issues: list[str] = []
    hull = convex_hull(support)
    margin = support_margin((center[0], center[1]), hull)
    degenerate = len(hull) < 3 or abs(polygon_area(hull)) < 1e-6
    if degenerate:
        issues.append(
            "the support footprint is a point or a line (the assembly rests on an "
            "edge, a point or a curved surface), so it has no stable base; give it "
            "a flat base or pass supportPolygon"
        )
    stable = margin > 0.0 and not degenerate
    if not stable and not degenerate:
        issues.append(
            f"the centre of mass is {abs(margin):.1f} mm outside the support polygon: "
            "the assembly tips over as placed. Widen the base or move mass inward."
        )
    tip = TipOver(
        stable=stable,
        marginMm=round(margin, 3),
        tipAngleDeg=round(tip_angle_deg(margin, center[2] - floor_z), 2) if stable else 0.0,
        supportPolygon=[Point2(x=round(x, 3), y=round(y, 3)) for x, y in hull],
    )
    return tip, issues


def compute_mass(payload: MassPayload, paths: dict[str, str]) -> MassResult:
    """Measure every part. ``paths`` maps stepFileId to a readable STEP file."""
    import numpy as np  # noqa: PLC0415

    from . import geometry  # noqa: PLC0415 — kernel stays out of the worker
    from .transforms import placement_matrix  # noqa: PLC0415

    issues: list[str] = []
    loaded: dict[str, object] = {}
    parts: list[MassPartResult] = []
    boxes: list[BoundingBox6] = []
    weighted: list[tuple[float, tuple[float, float, float]]] = []
    by_volume: list[tuple[float, tuple[float, float, float]]] = []
    surface: list[np.ndarray] = []
    unweighed: list[str] = []
    total = 0.0

    for part in payload.parts:
        label = f"{part.name} ({part.tempId})"
        path = paths.get(part.stepFileId)
        if not path:
            issues.append(f"{label}: STEP file {part.stepFileId} was not found")
            continue
        try:
            if part.stepFileId not in loaded:
                loaded[part.stepFileId] = geometry.load_step(path, label)
        except geometry.GeometryError as exc:
            issues.append(str(exc))
            continue
        matrix = placement_matrix(
            (part.transform.translation.x, part.transform.translation.y, part.transform.translation.z),
            (part.transform.rotation.x, part.transform.rotation.y, part.transform.rotation.z),
        )
        shape = geometry.transform_shape(loaded[part.stepFileId], matrix)
        volume, centroid = geometry.volume_and_centroid(shape)
        if volume <= 0.0:
            issues.append(f"{label}: the solid has no volume (open or inverted geometry)")
            continue
        boxes.append(geometry.bounding_box(shape))
        surface.append(geometry.surface_points(shape))
        mass = part_mass_kg(volume, part.massKg, part.densityKgM3)
        by_volume.append((volume, centroid))
        if mass is None:
            unweighed.append(part.name)
        else:
            total += mass
            weighted.append((mass, centroid))
        parts.append(
            MassPartResult(
                tempId=part.tempId,
                name=part.name,
                volumeMm3=round(volume, 3),
                massKg=None if mass is None else round(mass, 6),
                centerOfMass=_vec(centroid),
            )
        )

    if unweighed:
        issues.append(
            "no massKg or densityKgM3 for: " + ", ".join(unweighed) + ". They are left "
            "out of totalMassKg and centerOfMass — give each a density (e.g. 1240 for "
            "PLA, 2700 for aluminium, 7850 for steel) or a known mass."
        )

    if not parts:
        return MassResult(ok=False, issues=issues or ["no part could be measured"])

    center = weighted_center(weighted)
    if center is None:
        # Nothing has a mass: the volume centroid is still worth reporting.
        center = weighted_center(by_volume)

    box = geometry.union_box(boxes)
    tip: Optional[TipOver] = None
    if center is not None:
        points = np.vstack(surface) if surface else np.zeros((0, 3))
        floor_z = float(points[:, 2].min()) if len(points) else box.minZ
        if payload.supportPolygon:
            support = [(p.x, p.y) for p in payload.supportPolygon]
        else:
            near = points[points[:, 2] <= floor_z + CONTACT_BAND_MM]
            support = [(float(x), float(y)) for x, y, _ in near]
        if support:
            tip, tip_issues = assess_tip_over(center, support, floor_z)
            issues.extend(tip_issues)

    return MassResult(
        ok=not issues,
        issues=issues,
        totalMassKg=round(total, 6),
        centerOfMass=None if center is None else _vec(center),
        parts=parts,
        boundingBox=box,
        tipOver=tip,
    )


def _vec(p: tuple[float, float, float]) -> Vector3:
    return Vector3(x=round(p[0], 4), y=round(p[1], 4), z=round(p[2], 4))
