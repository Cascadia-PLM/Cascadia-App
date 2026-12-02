# SPDX-License-Identifier: AGPL-3.0-or-later
# Copyright (c) 2026 Cascadia PLM LLC

"""A deterministic component packer. Pure geometry: no KiCad.

Board coordinates throughout: millimetres, origin at the lower-left corner,
+Y up. A body is described by its courtyard box *relative to the footprint's
own origin* at each of the four right-angle rotations (the board builder
measures those with pcbnew, so this module never has to know how KiCad
rotates anything). The packer returns where each footprint origin goes.

It is a draft placer, not an optimiser:

- parts recognised as edge-mounted (connectors) go flush against the board
  edge, long side along it;
- everything else goes on the free grid point nearest the parts it shares
  nets with — so a decoupling capacitor lands beside its IC — largest first;
- what cannot be placed is returned, never overlapped or dropped silently.
"""

from __future__ import annotations

import math
from dataclasses import dataclass, field
from typing import Optional

ROTATIONS = (0, 90, 180, 270)
Box = tuple  # (min_x, min_y, max_x, max_y)


@dataclass
class Body:
    ref: str
    # rotation -> courtyard box relative to the footprint origin
    boxes: dict
    edge: bool = False
    # rotation -> [box]: keep-out areas the part carries with it, relative to
    # its origin (an RF module's antenna clearance). Nothing else may sit in
    # them; they may hang off the board, which is where an antenna belongs.
    keepouts: dict = field(default_factory=dict)
    # rotation -> (dx, dy): which way the part must face the board edge (the
    # antenna side). When set the part is placed on that edge.
    outward: dict = field(default_factory=dict)

    def area(self) -> float:
        box = self.boxes[0]
        return (box[2] - box[0]) * (box[3] - box[1])


@dataclass
class Board:
    width: float
    height: float
    corner_radius: float = 0.0
    # (x, y, keep-out radius)
    holes: list = field(default_factory=list)
    # absolute boxes already occupied (fixed placements)
    obstacles: list = field(default_factory=list)


@dataclass
class PackResult:
    # ref -> (x, y, rotation) of the footprint origin
    placed: dict = field(default_factory=dict)
    # ref -> absolute courtyard box
    boxes: dict = field(default_factory=dict)
    unplaced: list = field(default_factory=list)


def translate(box: Box, x: float, y: float) -> Box:
    return (box[0] + x, box[1] + y, box[2] + x, box[3] + y)


def inflate(box: Box, amount: float) -> Box:
    return (box[0] - amount, box[1] - amount, box[2] + amount, box[3] + amount)


def boxes_overlap(a: Box, b: Box) -> bool:
    eps = 1e-6
    return a[0] < b[2] - eps and b[0] < a[2] - eps and a[1] < b[3] - eps and b[1] < a[3] - eps


def box_hits_circle(box: Box, cx: float, cy: float, radius: float) -> bool:
    nearest_x = min(max(cx, box[0]), box[2])
    nearest_y = min(max(cy, box[1]), box[3])
    return math.hypot(cx - nearest_x, cy - nearest_y) < radius - 1e-6


def inside_outline(box: Box, board: Board, margin: float = 0.0) -> bool:
    """Is the box inside the (optionally round-cornered) board outline?"""
    eps = 1e-6
    if (
        box[0] < margin - eps
        or box[1] < margin - eps
        or box[2] > board.width - margin + eps
        or box[3] > board.height - margin + eps
    ):
        return False
    radius = board.corner_radius
    if radius <= 0:
        return True
    # A corner of the box inside a corner square of the board must also be
    # inside that corner's arc.
    for corner_x, centre_x in ((box[0], radius), (box[2], board.width - radius)):
        for corner_y, centre_y in ((box[1], radius), (box[3], board.height - radius)):
            in_square_x = corner_x < radius if centre_x == radius else corner_x > centre_x
            in_square_y = corner_y < radius if centre_y == radius else corner_y > centre_y
            if in_square_x and in_square_y:
                if math.hypot(corner_x - centre_x, corner_y - centre_y) > radius - margin + eps:
                    return False
    return True


def fits(
    box: Box,
    board: Board,
    occupied: list,
    clearance: float,
    margin: float,
    keepouts: Optional[list] = None,
    bodies: Optional[list] = None,
) -> bool:
    """Can ``box`` go here?

    ``occupied`` is everything the box must clear (other parts and their
    keep-outs). ``keepouts`` are this part's own keep-out areas, which must
    not swallow a part already placed (``bodies``).
    """
    if not inside_outline(box, board, margin):
        return False
    grown = inflate(box, clearance)
    for other in occupied:
        if boxes_overlap(grown, other):
            return False
    for cx, cy, radius in board.holes:
        if box_hits_circle(box, cx, cy, radius):
            return False
    for zone in keepouts or []:
        for other in bodies or []:
            if boxes_overlap(zone, other):
                return False
    return True


def clip_to_board(box: Box, board: Board) -> Optional[Box]:
    clipped = (
        max(box[0], 0.0),
        max(box[1], 0.0),
        min(box[2], board.width),
        min(box[3], board.height),
    )
    if clipped[0] >= clipped[2] or clipped[1] >= clipped[3]:
        return None
    return clipped


def box_centre(box: Box) -> tuple:
    return ((box[0] + box[2]) / 2.0, (box[1] + box[3]) / 2.0)


def _target(ref: str, links: dict, centres: dict, board: Board) -> tuple:
    """Weighted centroid of the already-placed parts this one shares nets with."""
    total = 0.0
    sum_x = 0.0
    sum_y = 0.0
    for other, weight in sorted(links.get(ref, {}).items()):
        if other in centres and weight > 0:
            total += weight
            sum_x += centres[other][0] * weight
            sum_y += centres[other][1] * weight
    if total <= 0:
        return (board.width / 2.0, board.height / 2.0)
    return (sum_x / total, sum_y / total)


def _frange(start: float, stop: float, step: float) -> list:
    values: list = []
    count = int(math.floor((stop - start) / step + 1e-9))
    for index in range(count + 1):
        values.append(round(start + index * step, 4))
    return values


def _place_free(
    body: Body, board: Board, occupied: list, target: tuple, clearance: float, margin: float, step: float
) -> Optional[tuple]:
    best: Optional[tuple] = None
    for rotation in (0, 90):
        rel = body.boxes[rotation]
        width = rel[2] - rel[0]
        height = rel[3] - rel[1]
        if width > board.width - 2 * margin or height > board.height - 2 * margin:
            continue
        centres_x = _frange(margin + width / 2.0, board.width - margin - width / 2.0, step)
        centres_y = _frange(margin + height / 2.0, board.height - margin - height / 2.0, step)
        candidates = sorted(
            (
                (math.hypot(cx - target[0], cy - target[1]), cy, cx)
                for cx in centres_x
                for cy in centres_y
            )
        )
        rel_cx, rel_cy = box_centre(rel)
        for distance, cy, cx in candidates:
            if best is not None and distance >= best[0]:
                break
            x = round(cx - rel_cx, 3)
            y = round(cy - rel_cy, 3)
            if fits(translate(rel, x, y), board, occupied, clearance, margin):
                best = (distance, x, y, rotation)
                break
    return (best[1], best[2], best[3]) if best else None


def _edge_runs(rel: Box, board: Board, step: float) -> list:
    """``(edge name, [box centres flush with that edge], long side along it?)``."""
    width = rel[2] - rel[0]
    height = rel[3] - rel[1]
    along_x = _frange(width / 2.0, board.width - width / 2.0, step)
    along_y = _frange(height / 2.0, board.height - height / 2.0, step)
    return [
        ("bottom", [(cx, height / 2.0) for cx in along_x], width >= height),
        ("top", [(cx, board.height - height / 2.0) for cx in along_x], width >= height),
        ("left", [(width / 2.0, cy) for cy in along_y], height >= width),
        ("right", [(board.width - width / 2.0, cy) for cy in along_y], height >= width),
    ]


def facing_edge(direction: tuple) -> Optional[str]:
    """The board edge a direction vector points at."""
    dx, dy = direction
    if abs(dx) < 1e-9 and abs(dy) < 1e-9:
        return None
    if abs(dy) >= abs(dx):
        return "top" if dy > 0 else "bottom"
    return "right" if dx > 0 else "left"


def _place_edge(
    body: Body,
    board: Board,
    occupied: list,
    placed_bodies: list,
    target: tuple,
    clearance: float,
    step: float,
) -> Optional[tuple]:
    """Flush against an edge.

    A part with an ``outward`` side (an antenna) only takes the edge that side
    faces. Any other edge part prefers its long side along the edge. Among
    equals the spot nearest ``target`` wins.
    """
    candidates: list = []
    for rotation in ROTATIONS:
        rel = body.boxes[rotation]
        rel_cx, rel_cy = box_centre(rel)
        wanted = facing_edge(body.outward[rotation]) if rotation in body.outward else None
        for edge, centres, parallel in _edge_runs(rel, board, step):
            if body.outward and edge != wanted:
                continue
            for cx, cy in centres:
                candidates.append(
                    (
                        0 if (parallel or body.outward) else 1,
                        round(math.hypot(cx - target[0], cy - target[1]), 4),
                        rotation,
                        cy,
                        cx,
                        round(cx - rel_cx, 3),
                        round(cy - rel_cy, 3),
                    )
                )
    candidates.sort()
    for _, _, rotation, _, _, x, y in candidates:
        zones = [translate(zone, x, y) for zone in body.keepouts.get(rotation, [])]
        if fits(
            translate(body.boxes[rotation], x, y),
            board,
            occupied,
            clearance,
            0.0,
            keepouts=zones,
            bodies=placed_bodies,
        ):
            return (x, y, rotation)
    return None


def pack(
    board: Board,
    bodies: list,
    links: Optional[dict] = None,
    fixed_centres: Optional[dict] = None,
    clearance: float = 0.5,
    edge_margin: float = 1.0,
    step: float = 0.5,
) -> PackResult:
    """Place every body, or say which could not be.

    ``links`` is ``ref -> {ref: weight}`` (shared nets); ``fixed_centres``
    gives the centres of parts already on the board (their boxes are in
    ``board.obstacles``) so the new ones can cluster round them.
    ``edge_margin`` keeps ordinary parts off the board edge; edge parts sit
    on it.

    Order: parts that must face an edge, then other edge parts, then the
    rest — each group largest first, so the parts with the fewest legal spots
    choose before the board fills up.
    """
    links = links or {}
    result = PackResult()
    occupied = list(board.obstacles)
    placed_bodies = list(board.obstacles)
    centres = dict(fixed_centres or {})

    ordered = sorted(
        bodies,
        key=lambda b: (0 if b.outward else 1 if b.edge else 2, -b.area(), b.ref),
    )
    for body in ordered:
        target = _target(body.ref, links, centres, board)
        spot = None
        if body.edge or body.outward:
            spot = _place_edge(body, board, occupied, placed_bodies, target, clearance, step)
        if spot is None:
            spot = _place_free(body, board, occupied, target, clearance, edge_margin, step)
        if spot is None:
            result.unplaced.append(body.ref)
            continue
        x, y, rotation = spot
        absolute = translate(body.boxes[rotation], x, y)
        occupied.append(absolute)
        placed_bodies.append(absolute)
        for zone in body.keepouts.get(rotation, []):
            clipped = clip_to_board(translate(zone, x, y), board)
            if clipped is not None:
                occupied.append(clipped)
        centres[body.ref] = box_centre(absolute)
        result.placed[body.ref] = (x, y, rotation)
        result.boxes[body.ref] = absolute
    return result


def is_edge_part(ref: str, footprint_id: str) -> bool:
    """Connectors and the like, which belong at the board edge."""
    lib = footprint_id.partition(":")[0].lower()
    name = footprint_id.partition(":")[2].lower()
    prefix = ref.rstrip("0123456789").upper()
    if lib.startswith("connector") and "pinheader" not in lib and "pinsocket" not in lib:
        return True
    if "horizontal" in name and (prefix in ("J", "P", "CN", "X", "USB", "SW") or "conn" in lib):
        return True
    return prefix in ("J", "P", "CN", "USB") and any(
        word in name for word in ("usb", "jack", "barrel", "rj45", "terminal")
    )


def net_links(nets: dict) -> dict:
    """``ref -> {ref: weight}`` from ``net -> [(ref, pin)]``.

    A net shared by ``n`` pins contributes ``1 / (n - 1)`` to each pair: a
    private signal binds two parts tightly, a ground net hardly at all.
    """
    links: dict = {}
    for members in nets.values():
        refs = sorted({ref for ref, _ in members})
        if len(refs) < 2:
            continue
        weight = 1.0 / (len(members) - 1)
        for a in refs:
            for b in refs:
                if a != b:
                    links.setdefault(a, {})[b] = links.get(a, {}).get(b, 0.0) + weight
    return links
