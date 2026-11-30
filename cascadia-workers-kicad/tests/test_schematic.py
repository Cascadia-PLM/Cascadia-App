# SPDX-License-Identifier: AGPL-3.0-or-later
# Copyright (c) 2026 Cascadia PLM LLC

"""Pin geometry and sheet layout.

The schematic is connected by a label at the end of each pin, so a label a
hair off its pin is an open circuit that still looks right on the page. The
real check is KiCad's own netlist (the worker compares every pin against it);
these pin the arithmetic that has to be right for that to pass.
"""

from __future__ import annotations

import re

import pytest

from kicad_worker import schematic
from kicad_worker.circuit import resolve_circuit
from kicad_worker.models import Circuit
from kicad_worker.schematic import (
    Cell,
    cell_extent,
    label_angle,
    label_justify,
    layout_cells,
    pin_endpoint,
    pin_outward,
    stub_end,
)

from .fakes import POWER_FLAG, REGULATOR, FakeLibrary


def test_library_y_is_up_and_sheet_y_is_down():
    # A pin 3.81 above the symbol origin is 3.81 *less* in sheet Y.
    assert pin_endpoint(100.0, 50.0, 0.0, 3.81) == (100.0, 46.19)
    assert pin_endpoint(100.0, 50.0, -7.62, -2.54) == (92.38, 52.54)


@pytest.mark.parametrize(
    "angle, outward",
    [
        (0, (-1.0, 0.0)),  # pin runs right into the body: it is on the left side
        (180, (1.0, 0.0)),  # on the right side
        (270, (0.0, -1.0)),  # pin runs down into the body: on top, away is up (-Y)
        (90, (0.0, 1.0)),  # on the bottom, away is down (+Y)
    ],
)
def test_outward_points_away_from_the_body(angle, outward):
    assert pin_outward(angle) == pytest.approx(outward)


def test_a_stub_ends_one_grid_step_beyond_the_pin_on_the_grid():
    # Regulator VI: library (-7.62, 0), angle 0, symbol at (50.8, 50.8).
    point = pin_endpoint(50.8, 50.8, -7.62, 0.0)
    assert point == (43.18, 50.8)
    assert stub_end(point, 0) == (40.64, 50.8)
    # GND at the bottom: library (0, -7.62), angle 90 -> stub goes down the sheet.
    bottom = pin_endpoint(50.8, 50.8, 0.0, -7.62)
    assert stub_end(bottom, 90) == (50.8, 60.96)


@pytest.mark.parametrize(
    "angle, text_angle, justify",
    [(0, 180, "right"), (180, 0, "left"), (270, 90, "left"), (90, 270, "right")],
)
def test_labels_read_away_from_the_body(angle, text_angle, justify):
    assert label_angle(angle) == text_angle
    assert label_justify(text_angle) == justify


def test_a_cell_grows_to_hold_its_labels_on_the_side_they_are_on():
    bare = cell_extent(REGULATOR, 1, {})
    labelled = cell_extent(REGULATOR, 1, {"3": "A_LONG_NET_NAME"})  # pin 3 is on the left
    assert labelled[0] < bare[0] - 15  # grew left by the label
    assert labelled[2] == bare[2]  # and not right
    assert labelled[1] == bare[1]


def overlap(a: Cell, b: Cell) -> bool:
    return (
        a.x + a.left < b.x + b.right
        and b.x + b.left < a.x + a.right
        and a.y + a.top < b.y + b.bottom
        and b.y + b.top < a.y + a.bottom
    )


def test_layout_never_overlaps_and_keeps_origins_on_the_grid():
    cells = [
        Cell(f"c{i}", f"c{i}", 1, -3.0 - i, -4.0 - (i % 3) * 5, 6.0 + i * 2, 5.0 + (i % 4) * 7)
        for i in range(14)
    ]
    width, height = layout_cells(cells, max_width=120.0)
    assert width <= 120.0 + 2.54
    for index, cell in enumerate(cells):
        assert round(cell.x / 2.54, 6) == round(cell.x / 2.54)
        assert round(cell.y / 2.54, 6) == round(cell.y / 2.54)
        assert cell.x + cell.left >= -1e-6 and cell.y + cell.top >= -1e-6
        for other in cells[index + 1:]:
            assert not overlap(cell, other), (cell, other)
    assert height > 0


def build(nets, power_flags=None):
    circuit = Circuit(
        name="Layout test",
        components=[
            {"ref": "U1", "value": "LDO", "symbol": "Regulator_Linear:AMS1117-3.3",
             "footprint": "Package_TO_SOT_SMD:SOT-223-3_TabPin2"},
            {"ref": "R1", "value": "1k", "symbol": "Device:R",
             "footprint": "Resistor_SMD:R_0603_1608Metric"},
        ],
        nets=[
            {"name": n, "connections": [{"ref": r, "pin": p} for r, p in conns]}
            for n, conns in nets
        ],
        noConnects=[{"ref": "R1", "pin": "2"}],
        powerFlags=power_flags,
    )
    library = FakeLibrary()
    resolved = resolve_circuit(circuit, library)
    assert resolved.ok, resolved.issues
    flag = POWER_FLAG if power_flags else None
    return resolved, schematic.build_schematic(resolved, library.embedded_symbol, flag)


def test_every_connected_pin_gets_a_wire_from_its_exact_endpoint_to_a_label():
    resolved, doc = build([("VIN", [("U1", "VI"), ("R1", "1")])])
    for ref, number in (("U1", "3"), ("R1", "1")):
        x, y = doc.pin_points[(ref, number)]
        start = f"(wire (pts (xy {schematic.fmt(x)} {schematic.fmt(y)}) "
        assert start in doc.text, (ref, number)
        end = re.search(re.escape(start) + r"\(xy (\S+) (\S+)\)\)", doc.text)
        assert end is not None
        assert f'(global_label "VIN" (shape passive) (at {end.group(1)} {end.group(2)} ' in doc.text
    assert doc.text.count('(global_label "VIN"') == 2


def test_a_no_connect_marker_sits_on_the_pin():
    _, doc = build([("VIN", [("U1", "VI"), ("R1", "1")])])
    x, y = doc.pin_points[("R1", "2")]
    assert f"(no_connect (at {schematic.fmt(x)} {schematic.fmt(y)})" in doc.text


def test_power_flag_is_drawn_on_its_net_and_kept_off_the_board():
    _, doc = build([("VIN", [("U1", "VI"), ("R1", "1")])], power_flags=["VIN"])
    assert '(reference "#FLG01")' in doc.text
    assert doc.text.count('(global_label "VIN"') == 3
    flag = doc.text[doc.text.index('(symbol (lib_id "power:PWR_FLAG")'):]
    assert "(on_board no)" in flag.split("\n")[0]


def test_output_is_deterministic():
    assert build([("A", [("U1", "VO"), ("R1", "1")])])[1].text == build(
        [("A", [("U1", "VO"), ("R1", "1")])]
    )[1].text


def test_satellites_follow_the_part_they_hang_off():
    library = FakeLibrary()
    circuit = Circuit(
        name="order",
        components=[
            {"ref": "R1", "value": "", "symbol": "Device:R", "footprint": "Resistor_SMD:R_0603_1608Metric"},
            {"ref": "U2", "value": "", "symbol": "RF_Module:MOD", "footprint": "RF_Module:MOD"},
            {"ref": "R2", "value": "", "symbol": "Device:R", "footprint": "Resistor_SMD:R_0603_1608Metric"},
            {"ref": "R3", "value": "", "symbol": "Device:R", "footprint": "Resistor_SMD:R_0603_1608Metric"},
        ],
        nets=[
            {"name": "EN", "connections": [{"ref": "U2", "pin": "EN"}, {"ref": "R2", "pin": "1"}]},
            {"name": "X", "connections": [{"ref": "R1", "pin": "1"}, {"ref": "R3", "pin": "1"}]},
        ],
    )
    resolved = resolve_circuit(circuit, library)
    assert schematic.order_components(resolved) == ["U2", "R2", "R1", "R3"]
