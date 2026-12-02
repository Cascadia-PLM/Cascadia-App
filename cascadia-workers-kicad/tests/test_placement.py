# SPDX-License-Identifier: AGPL-3.0-or-later
# Copyright (c) 2026 Cascadia PLM LLC

"""The packer's invariants: nothing overlaps, nothing leaves the board,
nothing is dropped silently, and the same input gives the same board."""

from __future__ import annotations

import math

from kicad_worker.placement import (
    Board,
    Body,
    boxes_overlap,
    box_hits_circle,
    facing_edge,
    inflate,
    inside_outline,
    is_edge_part,
    net_links,
    pack,
)


def rect(width: float, height: float, dx: float = 0.0, dy: float = 0.0) -> dict:
    """Boxes for a part whose courtyard centre is offset (dx, dy) from its origin."""

    def box(w, h, cx, cy):
        return (cx - w / 2, cy - h / 2, cx + w / 2, cy + h / 2)

    return {
        0: box(width, height, dx, dy),
        90: box(height, width, -dy, dx),
        180: box(width, height, -dx, -dy),
        270: box(height, width, dy, -dx),
    }


def body(ref, width, height, **kwargs) -> Body:
    return Body(ref=ref, boxes=rect(width, height), **kwargs)


def assert_legal(board: Board, result, clearance: float) -> None:
    boxes = list(result.boxes.items())
    for index, (ref, box) in enumerate(boxes):
        assert inside_outline(box, board), ref
        for cx, cy, radius in board.holes:
            assert not box_hits_circle(box, cx, cy, radius), ref
        for obstacle in board.obstacles:
            assert not boxes_overlap(inflate(box, clearance), obstacle), ref
        for other_ref, other in boxes[index + 1:]:
            assert not boxes_overlap(inflate(box, clearance - 1e-6), other), (ref, other_ref)


def test_everything_fits_without_overlap_or_leaving_the_board():
    board = Board(
        width=50, height=40, corner_radius=2,
        holes=[(3.5, 3.5, 3.1), (46.5, 3.5, 3.1), (3.5, 36.5, 3.1), (46.5, 36.5, 3.1)],
    )
    bodies = [body("U1", 18, 25.5), body("U2", 7, 7), body("J1", 9, 7.5, edge=True)] + [
        body(f"C{i}", 3, 1.5) for i in range(1, 13)
    ]
    result = pack(board, bodies, clearance=0.5)
    assert result.unplaced == []
    assert set(result.placed) == {b.ref for b in bodies}
    assert_legal(board, result, 0.5)


def test_the_reported_origin_reproduces_the_box_for_an_off_centre_part():
    board = Board(width=30, height=30)
    part = Body(ref="J1", boxes=rect(8, 4, dx=0.0, dy=3.0))
    result = pack(board, [part])
    x, y, rotation = result.placed["J1"]
    rel = part.boxes[rotation]
    assert result.boxes["J1"] == (rel[0] + x, rel[1] + y, rel[2] + x, rel[3] + y)


def test_packing_is_deterministic():
    board = Board(width=40, height=30, holes=[(5, 5, 3)])
    bodies = [body(f"R{i}", 3, 1.5) for i in range(20)] + [body("U1", 10, 10)]
    first = pack(board, bodies, links={"R1": {"U1": 1.0}})
    second = pack(board, list(reversed(bodies)), links={"R1": {"U1": 1.0}})
    assert first.placed == second.placed


def test_what_does_not_fit_is_reported_not_overlapped():
    board = Board(width=20, height=10)
    bodies = [body("U1", 12, 8), body("U2", 12, 8), body("U3", 30, 30)]
    result = pack(board, bodies)
    assert "U3" in result.unplaced
    assert len(result.placed) == 1  # the two 12 x 8 parts cannot share a 20 x 10 board
    assert sorted(result.unplaced + list(result.placed)) == ["U1", "U2", "U3"]
    assert_legal(board, result, 0.5)


def test_fixed_parts_are_obstacles():
    board = Board(width=20, height=20, obstacles=[(0, 0, 20, 12)])
    result = pack(board, [body("U1", 6, 6)], edge_margin=0.5)
    assert result.boxes["U1"][1] >= 12.5 - 1e-6


def test_an_edge_part_sits_flush_with_its_long_side_along_the_edge():
    board = Board(width=50, height=40)
    result = pack(board, [body("J1", 4, 10, edge=True)])
    box = result.boxes["J1"]
    on_edge = (
        math.isclose(box[0], 0, abs_tol=1e-6)
        or math.isclose(box[1], 0, abs_tol=1e-6)
        or math.isclose(box[2], 50, abs_tol=1e-6)
        or math.isclose(box[3], 40, abs_tol=1e-6)
    )
    assert on_edge
    width, height = box[2] - box[0], box[3] - box[1]
    along_horizontal_edge = math.isclose(box[1], 0, abs_tol=1e-6) or math.isclose(box[3], 40, abs_tol=1e-6)
    assert (width > height) == along_horizontal_edge


def test_a_part_with_an_outward_side_takes_the_edge_that_side_faces():
    board = Board(width=50, height=40)
    # At rotation 0 its front faces +Y; rotating turns the front with it.
    outward = {0: (0, 1), 90: (-1, 0), 180: (0, -1), 270: (1, 0)}
    part = Body(ref="U1", boxes=rect(18, 25), outward=outward)
    result = pack(board, [part])
    x, y, rotation = result.placed["U1"]
    box = result.boxes["U1"]
    edge = facing_edge(outward[rotation])
    flush = {"top": box[3] == 40, "bottom": box[1] == 0, "left": box[0] == 0, "right": box[2] == 50}
    assert flush[edge]


def test_a_keep_out_stays_clear_of_other_parts_but_may_leave_the_board():
    board = Board(width=50, height=40)
    # A module whose keep-out spans 48 mm across its top 6 mm and 15 mm beyond.
    boxes = rect(18, 25)
    keepouts = {
        rotation: [(-24.0, 6.5, 24.0, 27.5)] if rotation == 0 else [(-27.5, -24.0, -6.5, 24.0)]
        for rotation in (0, 90)
    }
    keepouts[180] = [(-24.0, -27.5, 24.0, -6.5)]
    keepouts[270] = [(6.5, -24.0, 27.5, 24.0)]
    outward = {0: (0, 1), 90: (-1, 0), 180: (0, -1), 270: (1, 0)}
    module = Body(ref="U1", boxes=boxes, keepouts=keepouts, outward=outward)
    others = [body(f"C{i}", 3, 1.5) for i in range(10)]
    result = pack(board, [module] + others)
    assert result.unplaced == []
    x, y, rotation = result.placed["U1"]
    zone = keepouts[rotation][0]
    zone = (zone[0] + x, zone[1] + y, zone[2] + x, zone[3] + y)
    for ref, box in result.boxes.items():
        if ref != "U1":
            assert not boxes_overlap(zone, box), ref


def test_small_parts_land_near_what_they_connect_to():
    board = Board(width=80, height=60)
    bodies = [body("U1", 10, 10), body("U2", 10, 10), body("C1", 2, 1), body("C2", 2, 1)]
    links = {"C1": {"U1": 1.0}, "C2": {"U2": 1.0}, "U1": {"C1": 1.0}, "U2": {"C2": 1.0}}
    result = pack(board, bodies, links=links, fixed_centres={})

    def centre(ref):
        box = result.boxes[ref]
        return ((box[0] + box[2]) / 2, (box[1] + box[3]) / 2)

    def distance(a, b):
        return math.dist(centre(a), centre(b))

    assert distance("C1", "U1") < distance("C1", "U2")
    assert distance("C2", "U2") < distance("C2", "U1")


def test_rounded_corners_exclude_the_corner():
    board = Board(width=20, height=20, corner_radius=5)
    assert not inside_outline((0, 0, 2, 2), board)
    assert inside_outline((5, 0, 8, 2), board)
    assert inside_outline((2, 2, 4, 4), board)  # inside the arc


def test_edge_part_recognition():
    assert is_edge_part("J1", "Connector_USB:USB_C_Receptacle_GCT_USB4125-xx-x_6P_TopMnt_Horizontal")
    assert is_edge_part("J3", "Connector_JST:JST_PH_S2B-PH-K_1x02_P2.00mm_Horizontal")
    assert not is_edge_part("J2", "Connector_PinHeader_2.54mm:PinHeader_1x04_P2.54mm_Vertical")
    assert not is_edge_part("R1", "Resistor_SMD:R_0603_1608Metric")
    assert not is_edge_part("U1", "RF_Module:ESP32-WROOM-32E")


def test_a_private_net_binds_tighter_than_a_shared_one():
    links = net_links(
        {
            "SIG": [("U1", "1"), ("R1", "1")],
            "GND": [("U1", "2"), ("R1", "2"), ("C1", "2"), ("C2", "2"), ("C3", "2")],
        }
    )
    assert links["R1"]["U1"] == 1.0 + 0.25
    assert links["C1"]["U1"] == 0.25
