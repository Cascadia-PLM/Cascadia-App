# SPDX-License-Identifier: AGPL-3.0-or-later
# Copyright (c) 2026 Cascadia PLM LLC

"""Reads the routes out of a Specctra session (``.ses``) file. Pure.

The autorouter answers a Specctra DSN with a session file: per net, the wire
paths and vias it laid. ``pcbnew.ImportSpecctraSES`` exists but returns
``False`` without a reason on a board built in memory (KiCad 9.0.9), so the
board builder reads the session itself and adds the tracks — which also makes
the unit conversion something a test can pin.

Specctra coordinates are **Y up**; everything returned here is already in
KiCad page millimetres (**Y down**): ``y_kicad = -y_specctra``.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field

from . import sexpr

_VIA_SIZE = re.compile(r"_(\d+(?:\.\d+)?):(\d+(?:\.\d+)?)_(um|mm|mil)\b")
_UNIT_MM = {"um": 0.001, "mm": 1.0, "mil": 0.0254, "inch": 25.4, "cm": 10.0}


@dataclass
class Wire:
    net: str
    layer: str
    width_mm: float
    # [(x, y), ...] in KiCad page mm
    points: list = field(default_factory=list)


@dataclass
class Via:
    net: str
    x: float
    y: float
    padstack: str
    diameter_mm: float = 0.0
    drill_mm: float = 0.0


@dataclass
class Session:
    wires: list = field(default_factory=list)
    vias: list = field(default_factory=list)


def _scale(node: list) -> float:
    """mm per file unit, from ``(resolution um 10)``: 10 units per micron."""
    resolution = sexpr.child(node, "resolution")
    if resolution and len(resolution) >= 3:
        unit = _UNIT_MM.get(str(resolution[1]).lower(), 0.001)
        try:
            per_unit = float(resolution[2])
        except ValueError:
            per_unit = 1.0
        return unit / (per_unit or 1.0)
    return 0.0


def parse_ses(text: str) -> Session:
    tree = sexpr.parse(text)
    session = Session()
    if not isinstance(tree, list):
        return session
    routes = sexpr.child(tree, "routes")
    if routes is None:
        return session
    scale = _scale(routes) or 0.0001
    network = sexpr.child(routes, "network_out")
    for net in sexpr.children(network or [], "net"):
        name = str(net[1]) if len(net) > 1 else ""
        for wire in sexpr.children(net, "wire"):
            path = sexpr.child(wire, "path")
            if not path or len(path) < 7:
                continue
            numbers = [float(value) for value in path[3:] if not isinstance(value, list)]
            points = [
                (round(numbers[i] * scale, 6), round(-numbers[i + 1] * scale, 6))
                for i in range(0, len(numbers) - 1, 2)
            ]
            session.wires.append(
                Wire(net=name, layer=str(path[1]), width_mm=float(path[2]) * scale, points=points)
            )
        for via in sexpr.children(net, "via"):
            if len(via) < 4:
                continue
            padstack = str(via[1])
            item = Via(
                net=name,
                x=round(float(via[2]) * scale, 6),
                y=round(-float(via[3]) * scale, 6),
                padstack=padstack,
            )
            size = _VIA_SIZE.search(padstack)
            if size:
                unit = _UNIT_MM[size.group(3)]
                item.diameter_mm = float(size.group(1)) * unit
                item.drill_mm = float(size.group(2)) * unit
            session.vias.append(item)
    return session
