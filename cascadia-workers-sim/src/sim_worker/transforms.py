# SPDX-License-Identifier: AGPL-3.0-or-later
# Copyright (c) 2026 Cascadia PLM LLC

"""Rigid transforms as 4x4 matrices — numpy only, no CAD kernel.

Placement convention (MUST match ``apply_placement_transform`` in
``cascadia-workers-cad-generator/src/cad_generator/assembly.py`` and
``cascadia-design-engine/src/cad-generation/assembly-script.ts``): rotate
about the GLOBAL X axis, then the global Y, then the global Z — each through
the origin, in degrees — then translate. As a matrix acting on column
vectors that is ``T · Rz · Ry · Rx``.

Joint convention: a joint value displaces the moving parts *from the pose
their placements give* (value 0), in the global frame — so the pose at value
``v`` is ``J(v) · P``. Revolute: ``v`` degrees about ``axis`` through
``origin``, right-handed. Prismatic: ``v`` millimetres along ``axis``.
"""

from __future__ import annotations

import math

import numpy as np


def _rotation_x(deg: float) -> np.ndarray:
    c, s = math.cos(math.radians(deg)), math.sin(math.radians(deg))
    m = np.eye(4)
    m[1, 1], m[1, 2], m[2, 1], m[2, 2] = c, -s, s, c
    return m


def _rotation_y(deg: float) -> np.ndarray:
    c, s = math.cos(math.radians(deg)), math.sin(math.radians(deg))
    m = np.eye(4)
    m[0, 0], m[0, 2], m[2, 0], m[2, 2] = c, s, -s, c
    return m


def _rotation_z(deg: float) -> np.ndarray:
    c, s = math.cos(math.radians(deg)), math.sin(math.radians(deg))
    m = np.eye(4)
    m[0, 0], m[0, 1], m[1, 0], m[1, 1] = c, -s, s, c
    return m


def translation_matrix(x: float, y: float, z: float) -> np.ndarray:
    m = np.eye(4)
    m[0, 3], m[1, 3], m[2, 3] = x, y, z
    return m


def placement_matrix(
    translation: tuple[float, float, float], rotation: tuple[float, float, float]
) -> np.ndarray:
    """The 4x4 matrix of a placement transform (see module docstring)."""
    rx, ry, rz = rotation
    return (
        translation_matrix(*translation)
        @ _rotation_z(rz)
        @ _rotation_y(ry)
        @ _rotation_x(rx)
    )


def unit(vector: tuple[float, float, float]) -> np.ndarray:
    """The vector normalised; raises ValueError for a zero vector."""
    v = np.asarray(vector, dtype=float)
    length = float(np.linalg.norm(v))
    if not math.isfinite(length) or length < 1e-12:
        raise ValueError("axis must be a non-zero vector")
    return v / length


def axis_rotation_matrix(
    origin: tuple[float, float, float], axis: tuple[float, float, float], deg: float
) -> np.ndarray:
    """Rotation by ``deg`` about the line through ``origin`` along ``axis``
    (Rodrigues' formula)."""
    k = unit(axis)
    theta = math.radians(deg)
    c, s = math.cos(theta), math.sin(theta)
    cross = np.array([[0, -k[2], k[1]], [k[2], 0, -k[0]], [-k[1], k[0], 0]])
    r3 = c * np.eye(3) + s * cross + (1 - c) * np.outer(k, k)
    m = np.eye(4)
    m[:3, :3] = r3
    o = np.asarray(origin, dtype=float)
    m[:3, 3] = o - r3 @ o
    return m


def joint_matrix(
    joint_type: str,
    origin: tuple[float, float, float],
    axis: tuple[float, float, float],
    value: float,
) -> np.ndarray:
    """The displacement a joint applies at ``value`` (identity at 0)."""
    if joint_type == "revolute":
        return axis_rotation_matrix(origin, axis, value)
    if joint_type == "prismatic":
        d = unit(axis) * value
        return translation_matrix(float(d[0]), float(d[1]), float(d[2]))
    raise ValueError(f"unknown joint type {joint_type!r}")


def apply_to_point(matrix: np.ndarray, point: tuple[float, float, float]) -> tuple[float, float, float]:
    p = matrix @ np.array([point[0], point[1], point[2], 1.0])
    return float(p[0]), float(p[1]), float(p[2])
