# SPDX-License-Identifier: AGPL-3.0-or-later
# Copyright (c) 2026 Cascadia PLM LLC

"""Builds the library index: one sqlite file over KiCad's symbol and
footprint libraries.

Run at image build (``python3 -m kicad_worker.library_index build <path>``).
It imports nothing but the standard library and :mod:`.sexpr`, so the image
can build the index in a layer that survives edits to the rest of the worker.

What a row carries:

- ``symbols`` — the searchable text, the pins (number, name, electrical type,
  position, orientation, unit) and each unit's body extent, plus the symbol's
  own library text (zlib) so a schematic can embed it without re-reading a
  20 MB ``.kicad_sym``. A derived symbol (``extends``) gets its pins and
  extents from its root and remembers the root's name.
- ``footprints`` — the searchable text and the distinct pad numbers.
"""

from __future__ import annotations

import glob
import json
import math
import os
import re
import sqlite3
import sys
import time
import zlib
from multiprocessing import Pool
from typing import Optional

from . import sexpr

SCHEMA_VERSION = 1

_SYMBOL_START = re.compile(r'^\t\(symbol "((?:[^"\\]|\\.)*)"', re.MULTILINE)
_UNIT_SUFFIX = re.compile(r"_(\d+)_(\d+)$")

_FP_DESCR = re.compile(r'\(descr "((?:[^"\\]|\\.)*)"\)')
_FP_TAGS = re.compile(r'\(tags "((?:[^"\\]|\\.)*)"\)')
_FP_ATTR = re.compile(r"\(attr ([a-z_ ]+)\)")
_FP_PAD = re.compile(r'\(pad "((?:[^"\\]|\\.)*)" (\w+)')

SCHEMA = """
CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE symbols (
    lib_id TEXT PRIMARY KEY,
    lib TEXT NOT NULL,
    name TEXT NOT NULL,
    description TEXT NOT NULL,
    keywords TEXT NOT NULL,
    reference TEXT NOT NULL,
    default_footprint TEXT NOT NULL,
    fp_filters TEXT NOT NULL,
    is_power INTEGER NOT NULL,
    pin_count INTEGER NOT NULL,
    root TEXT NOT NULL,
    data TEXT NOT NULL,
    raw BLOB NOT NULL
);
CREATE TABLE footprints (
    lib_id TEXT PRIMARY KEY,
    lib TEXT NOT NULL,
    name TEXT NOT NULL,
    description TEXT NOT NULL,
    keywords TEXT NOT NULL,
    pad_count INTEGER NOT NULL,
    pads TEXT NOT NULL,
    attr TEXT NOT NULL
);
"""


# ---------------------------------------------------------------------------
# Symbols
# ---------------------------------------------------------------------------


def split_symbol_chunks(text: str) -> list[tuple[str, str]]:
    """Split a ``.kicad_sym`` into ``(name, text)`` per top-level symbol.

    Relies on KiCad's own formatter (one tab before a top-level ``(symbol``),
    which every library the image ships is written with. Parsing the whole
    file as one tree instead costs minutes over the full library set.
    """
    starts = [(m.start() + 1, sexpr._unescape(m.group(1))) for m in _SYMBOL_START.finditer(text)]
    chunks: list[tuple[str, str]] = []
    for index, (start, name) in enumerate(starts):
        end = starts[index + 1][0] if index + 1 < len(starts) else len(text)
        chunks.append((name, text[start:end]))
    return chunks


def _property(tree: list, key: str) -> str:
    for prop in sexpr.children(tree, "property"):
        if len(prop) > 2 and prop[1] == key:
            return str(prop[2])
    return ""


def _num(value: object) -> float:
    try:
        return float(value)  # type: ignore[arg-type]
    except (TypeError, ValueError):
        return 0.0


def _is_hidden(node: list) -> bool:
    if "hide" in node:
        return True
    hide = sexpr.child(node, "hide")
    return bool(hide and len(hide) > 1 and hide[1] == "yes")


def parse_pins(tree: list) -> list[dict]:
    """Pins of a parsed top-level symbol, alternate (De Morgan) bodies skipped."""
    pins: list[dict] = []
    for sub in sexpr.children(tree, "symbol"):
        match = _UNIT_SUFFIX.search(str(sub[1]))
        unit, style = (int(match.group(1)), int(match.group(2))) if match else (1, 1)
        if style > 1:
            continue
        for pin in sexpr.children(sub, "pin"):
            at = sexpr.child(pin, "at") or ["at", "0", "0", "0"]
            length = sexpr.child(pin, "length")
            name = sexpr.child(pin, "name")
            number = sexpr.child(pin, "number")
            pins.append(
                {
                    "number": str(number[1]) if number else "",
                    "name": str(name[1]) if name else "",
                    "type": str(pin[1]),
                    "x": _num(at[1]),
                    "y": _num(at[2]),
                    "angle": int(_num(at[3])) % 360 if len(at) > 3 else 0,
                    "length": _num(length[1]) if length else 0.0,
                    "unit": unit,
                    "hidden": _is_hidden(pin),
                }
            )
    return pins


def _extent_points(node: list) -> list[tuple[float, float]]:
    head = node[0]
    points: list[tuple[float, float]] = []
    if head == "rectangle":
        for key in ("start", "end"):
            found = sexpr.child(node, key)
            if found:
                points.append((_num(found[1]), _num(found[2])))
    elif head in ("polyline", "bezier"):
        pts = sexpr.child(node, "pts")
        if pts:
            points.extend((_num(xy[1]), _num(xy[2])) for xy in sexpr.children(pts, "xy"))
    elif head == "circle":
        center = sexpr.child(node, "center")
        radius = sexpr.child(node, "radius")
        if center and radius:
            cx, cy, r = _num(center[1]), _num(center[2]), _num(radius[1])
            points.extend([(cx - r, cy - r), (cx + r, cy + r)])
    elif head == "arc":
        for key in ("start", "mid", "end"):
            found = sexpr.child(node, key)
            if found:
                points.append((_num(found[1]), _num(found[2])))
    return points


def parse_unit_extents(tree: list, pins: list[dict]) -> dict[str, list[float]]:
    """Body extent per unit in library coordinates (Y up), pins included.

    Unit 0 graphics and pins are common to every unit, so they are folded into
    each. A symbol with no geometry at all gets a small box round its origin.
    """
    per_unit: dict[int, list[tuple[float, float]]] = {}
    for sub in sexpr.children(tree, "symbol"):
        match = _UNIT_SUFFIX.search(str(sub[1]))
        unit, style = (int(match.group(1)), int(match.group(2))) if match else (1, 1)
        if style > 1:
            continue
        bucket = per_unit.setdefault(unit, [])
        for node in sub:
            if isinstance(node, list) and node:
                bucket.extend(_extent_points(node))
    for pin in pins:
        bucket = per_unit.setdefault(pin["unit"], [])
        rad = math.radians(pin["angle"])
        bucket.append((pin["x"], pin["y"]))
        bucket.append(
            (pin["x"] + pin["length"] * math.cos(rad), pin["y"] + pin["length"] * math.sin(rad))
        )
    common = per_unit.pop(0, [])
    units = sorted(per_unit) or [1]
    extents: dict[str, list[float]] = {}
    for unit in units:
        points = per_unit.get(unit, []) + common
        if not points:
            points = [(-2.54, -2.54), (2.54, 2.54)]
        xs = [p[0] for p in points]
        ys = [p[1] for p in points]
        extents[str(unit)] = [min(xs), min(ys), max(xs), max(ys)]
    return extents


def index_symbol_file(path: str) -> list[tuple]:
    lib = os.path.splitext(os.path.basename(path))[0]
    with open(path, "r", encoding="utf-8") as fh:
        text = fh.read()
    # The last chunk runs to the end of the file and so includes the library's
    # own closing parenthesis; sexpr.parse stops at the symbol's, which is why
    # the stored text is re-serialised from the tree rather than sliced.
    parsed: dict[str, tuple[list, str]] = {}
    for name, chunk in split_symbol_chunks(text):
        try:
            tree = sexpr.parse(chunk)
        except ValueError:
            continue
        if isinstance(tree, list):
            parsed[name] = (tree, chunk)

    rows: list[tuple] = []
    for name, (tree, _chunk) in parsed.items():
        root_name = name
        root_tree = tree
        seen = {name}
        while True:
            extends = sexpr.child(root_tree, "extends")
            if not extends:
                break
            parent = str(extends[1])
            if parent in seen or parent not in parsed:
                root_tree = None  # type: ignore[assignment]
                break
            seen.add(parent)
            root_name = parent
            root_tree = parsed[parent][0]
        if root_tree is None:
            continue
        pins = parse_pins(root_tree)
        extents = parse_unit_extents(root_tree, pins)
        filters = _property(tree, "ki_fp_filters").split()
        data = {"pins": pins, "extents": extents}
        rows.append(
            (
                f"{lib}:{name}",
                lib,
                name,
                _property(tree, "Description") or _property(tree, "ki_description"),
                _property(tree, "ki_keywords"),
                _property(tree, "Reference"),
                _property(tree, "Footprint"),
                json.dumps(filters),
                1 if sexpr.child(root_tree, "power") is not None else 0,
                len({p["number"] for p in pins}),
                root_name,
                json.dumps(data, separators=(",", ":")),
                zlib.compress(sexpr.dump(tree).encode("utf-8"), 6),
            )
        )
    return rows


# ---------------------------------------------------------------------------
# Footprints
# ---------------------------------------------------------------------------


def parse_footprint_text(text: str) -> dict:
    """Description, tags, attribute and distinct pad numbers of a ``.kicad_mod``."""
    descr = _FP_DESCR.search(text)
    tags = _FP_TAGS.search(text)
    attr = _FP_ATTR.search(text)
    pads: list[str] = []
    seen: set[str] = set()
    for match in _FP_PAD.finditer(text):
        number = sexpr._unescape(match.group(1))
        if number and number not in seen:
            seen.add(number)
            pads.append(number)
    return {
        "description": sexpr._unescape(descr.group(1)) if descr else "",
        "keywords": sexpr._unescape(tags.group(1)) if tags else "",
        "attr": attr.group(1).split()[0] if attr else "",
        "pads": pads,
    }


def index_footprint_lib(path: str) -> list[tuple]:
    lib = os.path.basename(path)[: -len(".pretty")]
    rows: list[tuple] = []
    for file_path in sorted(glob.glob(os.path.join(path, "*.kicad_mod"))):
        name = os.path.basename(file_path)[: -len(".kicad_mod")]
        with open(file_path, "r", encoding="utf-8") as fh:
            info = parse_footprint_text(fh.read())
        rows.append(
            (
                f"{lib}:{name}",
                lib,
                name,
                info["description"],
                info["keywords"],
                len(info["pads"]),
                json.dumps(info["pads"]),
                info["attr"],
            )
        )
    return rows


# ---------------------------------------------------------------------------
# Build
# ---------------------------------------------------------------------------


def build_index(
    output: str,
    symbol_dir: Optional[str] = None,
    footprint_dir: Optional[str] = None,
    processes: Optional[int] = None,
) -> dict:
    symbol_dir = symbol_dir or os.environ.get("KICAD9_SYMBOL_DIR", "/usr/share/kicad/symbols")
    footprint_dir = footprint_dir or os.environ.get(
        "KICAD9_FOOTPRINT_DIR", "/usr/share/kicad/footprints"
    )
    started = time.monotonic()
    symbol_files = sorted(glob.glob(os.path.join(symbol_dir, "*.kicad_sym")))
    footprint_libs = sorted(glob.glob(os.path.join(footprint_dir, "*.pretty")))
    if not symbol_files or not footprint_libs:
        raise RuntimeError(
            f"no KiCad libraries found under {symbol_dir} / {footprint_dir}"
        )

    tmp = output + ".tmp"
    if os.path.exists(tmp):
        os.remove(tmp)
    os.makedirs(os.path.dirname(os.path.abspath(output)), exist_ok=True)
    conn = sqlite3.connect(tmp)
    conn.executescript(SCHEMA)
    symbol_count = 0
    footprint_count = 0
    with Pool(processes=processes) as pool:
        # Largest files first so the pool is not left waiting on one 20 MB
        # library at the end.
        ordered = sorted(symbol_files, key=os.path.getsize, reverse=True)
        for rows in pool.imap_unordered(index_symbol_file, ordered):
            conn.executemany(
                "INSERT OR REPLACE INTO symbols VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)", rows
            )
            symbol_count += len(rows)
        for rows in pool.imap_unordered(index_footprint_lib, footprint_libs):
            conn.executemany(
                "INSERT OR REPLACE INTO footprints VALUES (?,?,?,?,?,?,?,?)", rows
            )
            footprint_count += len(rows)
    conn.executemany(
        "INSERT INTO meta VALUES (?, ?)",
        [
            ("schema_version", str(SCHEMA_VERSION)),
            ("symbols", str(symbol_count)),
            ("footprints", str(footprint_count)),
            ("symbol_dir", symbol_dir),
            ("footprint_dir", footprint_dir),
        ],
    )
    conn.commit()
    conn.execute("VACUUM")
    conn.close()
    os.replace(tmp, output)
    return {
        "symbols": symbol_count,
        "footprints": footprint_count,
        "seconds": round(time.monotonic() - started, 1),
        "bytes": os.path.getsize(output),
    }


if __name__ == "__main__":
    if len(sys.argv) != 3 or sys.argv[1] != "build":
        print("usage: python3 -m kicad_worker.library_index build <output.sqlite>", file=sys.stderr)
        sys.exit(2)
    print(json.dumps(build_index(sys.argv[2])))
