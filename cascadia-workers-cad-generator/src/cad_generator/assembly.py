# SPDX-License-Identifier: AGPL-3.0-or-later
# Copyright (c) 2026 Cascadia PLM LLC

"""Assembly composition — position child STEP shapes and export one STEP assembly.

Rotation convention (MUST match
cascadia-design-engine/src/cad-generation/assembly-script.ts):
rotateX, then rotateY, then rotateZ — each about the GLOBAL axis through the
origin, in degrees — followed by translation. Transforms are baked into each
shape before it is added to the cq.Assembly with an identity location, so the
exported XDE structure carries per-part names that the cad-converter worker's
decomposer reads back.
"""

from __future__ import annotations

import cadquery as cq

from .models import BoundingBox6, Interference, PlacedPart, PlacementTransform

# An overlap smaller than both of these is contact, not a collision: mating
# faces and a pin in its hole meet with numerical noise, and a press fit
# overlaps by design.
_MIN_INTERFERENCE_MM3 = 1.0
_MIN_INTERFERENCE_FRACTION = 0.002
# Pairwise booleans are quadratic; past this many parts only the largest are
# checked and the rest are reported as unchecked rather than silently passed.
_MAX_PARTS_CHECKED = 40


def apply_placement_transform(
    workplane: cq.Workplane, transform: PlacementTransform
) -> cq.Workplane:
    """Apply a placement transform: Euler XYZ rotation about the global
    origin (degrees), then translation. Order matters and must match the
    assembly script serialization exactly."""
    r = transform.rotation
    t = transform.translation

    if r.x != 0:
        workplane = workplane.rotate((0, 0, 0), (1, 0, 0), r.x)
    if r.y != 0:
        workplane = workplane.rotate((0, 0, 0), (0, 1, 0), r.y)
    if r.z != 0:
        workplane = workplane.rotate((0, 0, 0), (0, 0, 1), r.z)

    if t.x != 0 or t.y != 0 or t.z != 0:
        workplane = workplane.translate((t.x, t.y, t.z))

    return workplane


def compose_assembly(
    assembly_name: str,
    parts: list[tuple[str, cq.Workplane]],
) -> cq.Assembly:
    """Build a structured assembly from (name, already-transformed workplane)
    pairs. Names are deduplicated so the XDE document stays unambiguous."""
    assembly = cq.Assembly(name=_sanitize_name(assembly_name) or "assembly")

    seen: dict[str, int] = {}
    for part_name, workplane in parts:
        name = _sanitize_name(part_name) or "part"
        if name in seen:
            seen[name] += 1
            name = f"{name}_{seen[name]}"
        else:
            seen[name] = 0
        assembly.add(workplane, name=name)

    return assembly


def compute_assembly_bounding_box(assembly: cq.Assembly) -> BoundingBox6:
    """Axis-aligned bounding box of the composed assembly."""
    bb = assembly.toCompound().BoundingBox()
    return BoundingBox6(
        minX=bb.xmin,
        minY=bb.ymin,
        minZ=bb.zmin,
        maxX=bb.xmax,
        maxY=bb.ymax,
        maxZ=bb.zmax,
    )


def _bounds_of(workplane: cq.Workplane) -> BoundingBox6:
    bb = workplane.val().BoundingBox()
    return BoundingBox6(
        minX=bb.xmin, minY=bb.ymin, minZ=bb.zmin,
        maxX=bb.xmax, maxY=bb.ymax, maxZ=bb.zmax,
    )


def _boxes_overlap(a: BoundingBox6, b: BoundingBox6, margin: float = 1e-6) -> bool:
    return (
        a.minX < b.maxX - margin and a.maxX > b.minX + margin
        and a.minY < b.maxY - margin and a.maxY > b.minY + margin
        and a.minZ < b.maxZ - margin and a.maxZ > b.minZ + margin
    )


def describe_placed_parts(
    placed: list[tuple[str, str, cq.Workplane]],
) -> list[PlacedPart]:
    """Bounding box and volume of every placement, in assembly coordinates."""
    out: list[PlacedPart] = []
    for temp_id, name, workplane in placed:
        try:
            volume = float(workplane.val().Volume())
        except Exception:
            volume = 0.0
        out.append(
            PlacedPart(
                tempId=temp_id,
                partName=name,
                boundingBox=_bounds_of(workplane),
                volumeMm3=volume,
            )
        )
    return out


def find_interferences(
    placed: list[tuple[str, str, cq.Workplane]],
) -> tuple[list[Interference], list[str]]:
    """Exact overlap volume for every pair of placed parts whose boxes meet.

    The planner's own check compared axis-aligned boxes at their unrotated
    size and only warned; this intersects the real solids, so an L-bracket
    nested around a motor is not a collision and a plate passing through a
    post is. Returns (interferences, pairs that could not be checked).
    """
    described = describe_placed_parts(placed)
    order = sorted(range(len(placed)), key=lambda i: -described[i].volumeMm3)
    checked = order[:_MAX_PARTS_CHECKED]
    unchecked: list[str] = [
        f"{described[i].partName} (not checked: more than {_MAX_PARTS_CHECKED} parts)"
        for i in order[_MAX_PARTS_CHECKED:]
    ]

    found: list[Interference] = []
    for position, i in enumerate(checked):
        for j in checked[position + 1:]:
            a, b = described[i], described[j]
            if not _boxes_overlap(a.boundingBox, b.boundingBox):
                continue
            try:
                common = placed[i][2].val().intersect(placed[j][2].val())
                volume = float(common.Volume())
            except Exception:
                unchecked.append(f"{a.partName} / {b.partName}")
                continue
            smaller = min(a.volumeMm3, b.volumeMm3)
            fraction = volume / smaller if smaller > 0 else 0.0
            if volume < _MIN_INTERFERENCE_MM3 or fraction < _MIN_INTERFERENCE_FRACTION:
                continue
            box: BoundingBox6 | None
            try:
                cb = common.BoundingBox()
                box = BoundingBox6(
                    minX=cb.xmin, minY=cb.ymin, minZ=cb.zmin,
                    maxX=cb.xmax, maxY=cb.ymax, maxZ=cb.zmax,
                )
            except Exception:
                box = None
            found.append(
                Interference(
                    aTempId=a.tempId, aName=a.partName,
                    bTempId=b.tempId, bName=b.partName,
                    volumeMm3=volume, fractionOfSmaller=fraction, boundingBox=box,
                )
            )
    found.sort(key=lambda item: -item.volumeMm3)
    return found, unchecked


def _sanitize_name(name: str) -> str:
    """Sanitize a part/assembly name for use as an XDE component name."""
    cleaned = "".join(ch if ch.isalnum() or ch in "_-" else "_" for ch in name)
    while "__" in cleaned:
        cleaned = cleaned.replace("__", "_")
    return cleaned.strip("_")[:100]
