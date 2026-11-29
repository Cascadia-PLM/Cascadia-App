# SPDX-License-Identifier: AGPL-3.0-or-later
# Copyright (c) 2026 Cascadia PLM LLC

"""STEP solids through CadQuery/OCP: load, place, measure, intersect.

Imported only inside the compute child (``compute.py``): the worker process
itself never loads the CAD kernel, so a kernel crash or a boolean that never
returns costs one child, not the worker.
"""

from __future__ import annotations

import cadquery as cq
import numpy as np
from OCP.BRepBuilderAPI import BRepBuilderAPI_Transform
from OCP.BRepGProp import BRepGProp
from OCP.GProp import GProp_GProps
from OCP.gp import gp_Trsf

from .models import BoundingBox6


class GeometryError(Exception):
    """A STEP that cannot be used, with a message the agent can act on."""


def load_step(path: str, label: str) -> cq.Shape:
    """Everything in a STEP file as one shape (a solid, or a compound)."""
    try:
        workplane = cq.importers.importStep(path)
    except Exception as exc:
        raise GeometryError(f"{label}: the STEP file could not be read ({exc})") from exc
    shapes = [v for v in workplane.vals() if isinstance(v, cq.Shape)]
    if not shapes:
        raise GeometryError(f"{label}: the STEP file contains no geometry")
    shape = shapes[0] if len(shapes) == 1 else cq.Compound.makeCompound(shapes)
    if not shape.Solids():
        raise GeometryError(
            f"{label}: the STEP file contains no solid (surfaces only); "
            "a closed solid is needed"
        )
    return shape


def transform_shape(shape: cq.Shape, matrix: np.ndarray) -> cq.Shape:
    """A rigidly moved copy. Exact: the kernel re-locates the same geometry."""
    trsf = gp_Trsf()
    # Row-major 3x4: rotation and translation. SetValues re-orthogonalises,
    # which absorbs the last-bit error of sines and cosines.
    trsf.SetValues(*(float(matrix[i][j]) for i in range(3) for j in range(4)))
    moved = BRepBuilderAPI_Transform(shape.wrapped, trsf, True).Shape()
    return cq.Shape.cast(moved)


def volume_and_centroid(shape: cq.Shape) -> tuple[float, tuple[float, float, float]]:
    """Volume (mm³) and volume centroid of every solid in the shape."""
    props = GProp_GProps()
    BRepGProp.VolumeProperties_s(shape.wrapped, props)
    c = props.CentreOfMass()
    return float(props.Mass()), (float(c.X()), float(c.Y()), float(c.Z()))


def bounding_box(shape: cq.Shape) -> BoundingBox6:
    bb = shape.BoundingBox()
    return BoundingBox6(
        minX=bb.xmin, minY=bb.ymin, minZ=bb.zmin,
        maxX=bb.xmax, maxY=bb.ymax, maxZ=bb.zmax,
    )


def boxes_overlap(a: BoundingBox6, b: BoundingBox6, margin: float = 1e-6) -> bool:
    return (
        a.minX < b.maxX - margin and a.maxX > b.minX + margin
        and a.minY < b.maxY - margin and a.maxY > b.minY + margin
        and a.minZ < b.maxZ - margin and a.maxZ > b.minZ + margin
    )


def union_box(boxes: list[BoundingBox6]) -> BoundingBox6:
    return BoundingBox6(
        minX=min(b.minX for b in boxes), minY=min(b.minY for b in boxes),
        minZ=min(b.minZ for b in boxes), maxX=max(b.maxX for b in boxes),
        maxY=max(b.maxY for b in boxes), maxZ=max(b.maxZ for b in boxes),
    )


def overlap_volume(a: cq.Shape, b: cq.Shape) -> float:
    """Exact volume two solids share (mm³), by boolean intersection."""
    common = a.intersect(b)
    volume, _ = volume_and_centroid(common)
    return max(volume, 0.0)


def surface_points(shape: cq.Shape, tolerance: float = 0.1) -> np.ndarray:
    """Points on the shape's surface (a tessellation's vertices), N x 3."""
    vertices, _ = shape.tessellate(tolerance, 0.3)
    if not vertices:
        return np.zeros((0, 3))
    return np.array([[v.x, v.y, v.z] for v in vertices], dtype=float)
