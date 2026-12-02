# SPDX-License-Identifier: AGPL-3.0-or-later
# Copyright (c) 2026 Cascadia PLM LLC

"""The file formats the worker reads and writes by hand: KiCad's
s-expressions, the symbol index's view of a library, a Specctra session, an
STL, and kicad-cli's JSON reports. No KiCad needed for any of it."""

from __future__ import annotations

import struct

from kicad_worker import sexpr
from kicad_worker.kicad_cli import (
    parse_drc_report,
    parse_erc_report,
    parse_netlist,
    stl_bounding_box,
)
from kicad_worker.library import flatten_symbol
from kicad_worker.library_index import (
    parse_footprint_text,
    parse_pins,
    parse_unit_extents,
    split_symbol_chunks,
)
from kicad_worker.ses import parse_ses

LIBRARY = """(kicad_symbol_lib
\t(version 20241209)
\t(symbol "BASE"
\t\t(pin_names
\t\t\t(offset 0.254)
\t\t)
\t\t(property "Reference" "U"
\t\t\t(at 0 0 0)
\t\t)
\t\t(property "Value" "BASE"
\t\t\t(at 0 0 0)
\t\t)
\t\t(property "Description" "base \\"quoted\\" part"
\t\t\t(at 0 0 0)
\t\t)
\t\t(symbol "BASE_0_1"
\t\t\t(rectangle
\t\t\t\t(start -5.08 5.08)
\t\t\t\t(end 5.08 -5.08)
\t\t\t)
\t\t)
\t\t(symbol "BASE_1_1"
\t\t\t(pin power_in line
\t\t\t\t(at -7.62 2.54 0)
\t\t\t\t(length 2.54)
\t\t\t\t(name "VI"
\t\t\t\t\t(effects (font (size 1.27 1.27)))
\t\t\t\t)
\t\t\t\t(number "3"
\t\t\t\t\t(effects (font (size 1.27 1.27)))
\t\t\t\t)
\t\t\t)
\t\t\t(pin passive line
\t\t\t\t(at 0 -7.62 90)
\t\t\t\t(length 2.54)
\t\t\t\t(hide yes)
\t\t\t\t(name "GND")
\t\t\t\t(number "1")
\t\t\t)
\t\t)
\t\t(symbol "BASE_1_2"
\t\t\t(pin input line
\t\t\t\t(at 0 0 0)
\t\t\t\t(length 2.54)
\t\t\t\t(name "DEMORGAN")
\t\t\t\t(number "9")
\t\t\t)
\t\t)
\t)
\t(symbol "DERIVED"
\t\t(extends "BASE")
\t\t(property "Value" "DERIVED"
\t\t\t(at 0 0 0)
\t\t)
\t)
)
"""


def test_quoted_and_bare_atoms_survive_a_round_trip():
    text = '(property "Value" "a \\"b\\" (c)" (at 1.27 -2.54 0) hide)'
    tree = sexpr.parse(text)
    assert tree[1] == "Value" and isinstance(tree[1], sexpr.QStr)
    assert tree[2] == 'a "b" (c)'
    assert not isinstance(tree[4], sexpr.QStr)
    assert sexpr.dump(tree) == text


def test_coordinates_are_written_without_noise():
    assert sexpr.fmt(2.5400000001) == "2.54"
    assert sexpr.fmt(-0.00001) == "0"
    assert sexpr.fmt(100.0) == "100"


def test_a_library_splits_into_its_top_level_symbols():
    chunks = split_symbol_chunks(LIBRARY)
    assert [name for name, _ in chunks] == ["BASE", "DERIVED"]
    # The last chunk carries the library's closing parenthesis; parse stops
    # at the symbol's own.
    assert sexpr.parse(chunks[1][1])[1] == "DERIVED"


def test_pins_carry_position_orientation_and_hidden_and_skip_de_morgan():
    tree = sexpr.parse(split_symbol_chunks(LIBRARY)[0][1])
    pins = parse_pins(tree)
    assert [(p["number"], p["name"], p["type"]) for p in pins] == [
        ("3", "VI", "power_in"),
        ("1", "GND", "passive"),
    ]
    assert (pins[0]["x"], pins[0]["y"], pins[0]["angle"], pins[0]["hidden"]) == (-7.62, 2.54, 0, False)
    assert pins[1]["hidden"] is True and pins[1]["angle"] == 90


def test_extents_cover_the_body_and_the_pins():
    tree = sexpr.parse(split_symbol_chunks(LIBRARY)[0][1])
    extents = parse_unit_extents(tree, parse_pins(tree))
    assert extents == {"1": [-7.62, -7.62, 5.08, 5.08]}


def test_a_derived_symbol_is_flattened_onto_its_root():
    chunks = dict(split_symbol_chunks(LIBRARY))
    trees = {name: sexpr.parse(text) for name, text in chunks.items()}
    flat = flatten_symbol(trees["DERIVED"], "Lib:DERIVED", trees.get)
    assert flat[1] == "Lib:DERIVED"
    assert sexpr.child(flat, "extends") is None
    assert sexpr.child(flat, "pin_names") is not None  # the root's settings
    props = {str(p[1]): str(p[2]) for p in sexpr.children(flat, "property")}
    assert props["Value"] == "DERIVED"  # its own
    assert props["Reference"] == "U"  # the root's, not restated
    # Sub-symbols are renamed after the derived symbol, without the library.
    assert [str(s[1]) for s in sexpr.children(flat, "symbol")] == [
        "DERIVED_0_1", "DERIVED_1_1", "DERIVED_1_2",
    ]


def test_footprint_pads_are_distinct_numbered_pads():
    text = (
        '(footprint "SOT-223-3_TabPin2" (descr "module CMS SOT223 4 pins") (tags "CMS SOT")'
        ' (attr smd) (pad "1" smd roundrect (at 0 0)) (pad "2" smd roundrect (at 1 0))'
        ' (pad "2" smd roundrect (at 2 0)) (pad "3" smd roundrect (at 3 0))'
        ' (pad "" np_thru_hole circle (at 4 0)))'
    )
    info = parse_footprint_text(text)
    assert info["pads"] == ["1", "2", "3"]
    assert info["description"] == "module CMS SOT223 4 pins"
    assert info["attr"] == "smd"


SESSION = """(session "b"
  (base_design "b")
  (placement (resolution um 10) (component "R" (place R1 1242550 -1184950 front 90)))
  (routes
    (resolution um 10)
    (parser (host_cad "KiCad's Pcbnew"))
    (library_out (padstack "Via[0-1]_600:300_um"))
    (network_out
      (net GND
        (wire (path F.Cu 2500 1205750 -1368750 1292150 -1368750 1292150 -1330750))
        (via "Via[0-1]_600:300_um" 1253950 -1284719)
      )
      (net "LED_A"
        (wire (path B.Cu 1500 10000 -20000 30000 -20000))
      )
    )
  )
)
"""


def test_a_session_is_read_in_kicad_page_millimetres_with_y_flipped():
    session = parse_ses(SESSION)
    assert [(w.net, w.layer, round(w.width_mm, 4)) for w in session.wires] == [
        ("GND", "F.Cu", 0.25),
        ("LED_A", "B.Cu", 0.15),
    ]
    # 10 units per micron: 1205750 -> 120.575 mm; Specctra Y up -> KiCad Y down.
    assert session.wires[0].points == [(120.575, 136.875), (129.215, 136.875), (129.215, 133.075)]
    via = session.vias[0]
    assert (via.net, via.x, via.y) == ("GND", 125.395, 128.4719)
    assert (via.diameter_mm, via.drill_mm) == (0.6, 0.3)


def test_a_session_without_routes_is_empty():
    assert parse_ses('(session "b" (base_design "b"))').wires == []


def test_stl_bounding_box_ascii_and_binary(tmp_path):
    ascii_path = tmp_path / "a.stl"
    ascii_path.write_text(
        "solid \n facet normal 0 0 1\n  outer loop\n"
        "   vertex  0.000000e+00  0.000000e+00  0.000000e+00\n"
        "   vertex  5.000000e+01  0.000000e+00  1.600000e+00\n"
        "   vertex  5.000000e+01  4.000000e+01 -1.405000e+00\n"
        "  endloop\n endfacet\nendsolid\n"
    )
    expected = {"minX": 0.0, "minY": 0.0, "minZ": -1.405, "maxX": 50.0, "maxY": 40.0, "maxZ": 1.6}
    assert stl_bounding_box(str(ascii_path)) == expected

    binary_path = tmp_path / "b.stl"
    facet = struct.pack("<12fH", 0, 0, 1, 0, 0, 0, 50, 0, 1.6, 50, 40, -1.405, 0)
    binary_path.write_bytes(b"\0" * 80 + struct.pack("<I", 1) + facet)
    assert stl_bounding_box(str(binary_path)) == expected

    empty = tmp_path / "e.stl"
    empty.write_text("solid \nendsolid\n")
    assert stl_bounding_box(str(empty)) is None


def test_erc_report_splits_by_severity_and_keeps_what_each_is_about():
    errors, warnings = parse_erc_report(
        {
            "sheets": [
                {
                    "path": "/",
                    "violations": [
                        {
                            "type": "pin_not_connected",
                            "severity": "error",
                            "description": "Pin not connected",
                            "items": [{"description": "Symbol U1 Pin 3 [EN, Input, Line]"}],
                        },
                        {"type": "pin_to_pin", "severity": "warning", "description": "w", "items": []},
                        {"type": "x", "severity": "exclusion", "description": "", "items": []},
                    ],
                }
            ]
        }
    )
    assert errors == [
        {"type": "pin_not_connected", "message": "Pin not connected",
         "items": ["Symbol U1 Pin 3 [EN, Input, Line]"]}
    ]
    assert [w["type"] for w in warnings] == ["pin_to_pin"]


def test_drc_report_names_the_nets_left_open():
    report = parse_drc_report(
        {
            "violations": [
                {"type": "clearance", "severity": "error", "description": "Clearance violation",
                 "items": [{"description": "Track [SDA] on F.Cu"}, {"description": "Pad 1 [GND] of C1"}]},
                {"type": "silk_overlap", "severity": "warning", "description": "Silk", "items": []},
            ],
            "unconnected_items": [
                {"type": "unconnected_items", "severity": "error", "description": "Missing connection",
                 "items": [{"description": "Pad 2 [GND] of C1 on F.Cu"}, {"description": "Pad 1 [GND] of U2 on F.Cu"}]},
                {"type": "unconnected_items", "severity": "error", "description": "Missing connection",
                 "items": [{"description": "Pad 1 [+3V3] of C2 on F.Cu"}, {"description": "Pad 2 [+3V3] of U2 on F.Cu"}]},
            ],
        }
    )
    assert report["unconnectedCount"] == 2
    assert report["openNets"] == ["+3V3", "GND"]
    assert report["errors"] == [
        {"type": "clearance", "message": "Clearance violation (Track [SDA] on F.Cu; Pad 1 [GND] of C1)"}
    ]
    assert len(report["warnings"]) == 1


def test_netlist_maps_pins_to_nets_and_leaves_open_pins_out():
    text = """(export (version "E")
      (nets
        (net (code "1") (name "GND") (class "Default")
          (node (ref "C1") (pin "2") (pintype "passive"))
          (node (ref "U1") (pin "1") (pinfunction "GND") (pintype "power_in")))
        (net (code "2") (name "unconnected-(U1-IO0-Pad25)") (class "Default")
          (node (ref "U1") (pin "25") (pintype "bidirectional")))))"""
    assert parse_netlist(text) == {("C1", "2"): "GND", ("U1", "1"): "GND"}
