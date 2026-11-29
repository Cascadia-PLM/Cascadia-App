# SPDX-License-Identifier: AGPL-3.0-or-later
# Copyright (c) 2026 Cascadia PLM LLC

"""Writes a ``.kicad_sch`` from a resolved circuit.

The schematic is connected by *labels*, not drawn wires: every connected pin
gets a short stub and a global label carrying its net name. That is a normal
KiCad idiom for dense sheets, it never produces a wrong connection from a
routing mistake, and it lets the layout be a simple grid.

Coordinates. A library symbol is drawn with **Y up**; a schematic sheet has
**Y down**. Symbols are always placed unrotated and unmirrored, so a pin whose
library position is ``(px, py)`` on a symbol placed at ``(sx, sy)`` connects at
``(sx + px, sy - py)``. A pin's ``angle`` is the direction it runs *from its
connection point towards the body*; the stub and label go the other way.
"""

from __future__ import annotations

import math
import uuid
from dataclasses import dataclass, field
from typing import Callable, Optional

from .circuit import ResolvedCircuit, ResolvedComponent
from .library import SymbolInfo
from .sexpr import fmt, quote

GRID = 2.54
STUB = 2.54
CHAR_WIDTH = 1.15  # advance of one 1.27 mm character, generously
LABEL_PAD = 3.0  # the global-label outline round its text
TEXT_BAND = 5.5  # room above a symbol for its reference and value
CELL_GAP = 7.62
SHEET_MARGIN = 15.24
TITLE_BLOCK_HEIGHT = 40.0
FONT = "(effects (font (size 1.27 1.27)))"
FONT_HIDDEN = "(effects (font (size 1.27 1.27)) (hide yes))"

# Landscape ISO sheets KiCad knows by name: (name, width, height) in mm.
PAPERS = [
    ("A4", 297.0, 210.0),
    ("A3", 420.0, 297.0),
    ("A2", 594.0, 420.0),
    ("A1", 841.0, 594.0),
    ("A0", 1189.0, 841.0),
]

_NAMESPACE = uuid.UUID("6f0f8a52-3f0f-4a55-9a37-1f6f2f1d7c10")


# ---------------------------------------------------------------------------
# Pin geometry (pure)
# ---------------------------------------------------------------------------


def pin_endpoint(sym_x: float, sym_y: float, pin_x: float, pin_y: float) -> tuple:
    """Sheet position of a pin's connection point (library Y up -> sheet Y down)."""
    return (round(sym_x + pin_x, 4), round(sym_y - pin_y, 4))


def pin_outward(angle: int) -> tuple:
    """Unit vector, in sheet coordinates, pointing away from the symbol body.

    Library angle 0 means the pin runs towards +X from its connection point,
    so the body is to the right and "away" is -X. In library space away is
    ``(-cos a, -sin a)``; flipping Y for the sheet gives ``(-cos a, +sin a)``.
    """
    rad = math.radians(angle)
    return (round(-math.cos(rad), 6) + 0.0, round(math.sin(rad), 6) + 0.0)


def label_angle(angle: int) -> int:
    """Text angle for a label that reads away from the body.

    KiCad label angles: 0 text runs right, 180 left, 90 up, 270 down (sheet).
    """
    return (angle + 180) % 360


def label_justify(text_angle: int) -> str:
    return "right" if text_angle in (180, 270) else "left"


def stub_end(endpoint: tuple, angle: int, length: float = STUB) -> tuple:
    dx, dy = pin_outward(angle)
    return (round(endpoint[0] + dx * length, 4), round(endpoint[1] + dy * length, 4))


def snap(value: float, grid: float = GRID) -> float:
    return round(math.ceil(value / grid - 1e-9) * grid, 4)


# ---------------------------------------------------------------------------
# Layout (pure)
# ---------------------------------------------------------------------------


@dataclass
class Cell:
    """One symbol unit to place: its footprint on the sheet, origin-relative."""

    key: str
    ref: str
    unit: int
    left: float
    top: float
    right: float
    bottom: float
    x: float = 0.0
    y: float = 0.0

    @property
    def width(self) -> float:
        return self.right - self.left

    @property
    def height(self) -> float:
        return self.bottom - self.top


def cell_extent(symbol: SymbolInfo, unit: int, labels: dict) -> tuple:
    """``(left, top, right, bottom)`` of a unit and its labels, origin-relative.

    ``labels`` maps pin number to the label text drawn at that pin ('' for a
    no-connect marker, absent for an untouched pin).
    """
    min_x, min_y, max_x, max_y = symbol.extents.get(unit, (-2.54, -2.54, 2.54, 2.54))
    left, right = min_x, max_x
    top, bottom = -max_y, -min_y
    for pin in symbol.pins_of_unit(unit):
        if pin.number not in labels:
            continue
        text = labels[pin.number]
        ex, ey = pin_endpoint(0.0, 0.0, pin.x, pin.y)
        dx, dy = pin_outward(pin.angle)
        reach = STUB + (len(text) * CHAR_WIDTH + LABEL_PAD if text else 1.0)
        tx, ty = ex + dx * reach, ey + dy * reach
        half = 1.5
        left = min(left, ex, tx - (half if dx == 0 else 0))
        right = max(right, ex, tx + (half if dx == 0 else 0))
        top = min(top, ey, ty - (half if dy == 0 else 0))
        bottom = max(bottom, ey, ty + (half if dy == 0 else 0))
    return (left, top - TEXT_BAND, right, bottom)


def layout_cells(cells: list, max_width: float, gap: float = CELL_GAP) -> tuple:
    """Shelf-pack cells left to right, top to bottom, origins on the grid.

    Mutates each cell's ``x``/``y`` (its symbol origin, relative to the
    packing area's top-left) and returns the area used ``(width, height)``.
    Order is preserved: the caller sorts cells so related parts are adjacent.
    """
    cursor_x = 0.0
    cursor_y = 0.0
    row_height = 0.0
    used_width = 0.0
    for cell in cells:
        if cursor_x > 0 and cursor_x + cell.width > max_width:
            cursor_x = 0.0
            cursor_y += row_height + gap
            row_height = 0.0
        cell.x = snap(cursor_x - cell.left)
        cell.y = snap(cursor_y - cell.top)
        # Snapping moves the origin by up to one grid step; account for it so
        # neighbours never overlap.
        right_edge = cell.x + cell.right
        bottom_edge = cell.y + cell.bottom
        cursor_x = right_edge + gap
        row_height = max(row_height, bottom_edge - cursor_y)
        used_width = max(used_width, right_edge)
    return (used_width, cursor_y + row_height)


def order_components(resolved: ResolvedCircuit) -> list:
    """Refs ordered so each small part follows the larger part it hangs off.

    Affinity between two components is the sum over shared nets of
    ``1 / (pins on the net - 1)``: a private signal binds tightly, GND barely.
    Hubs (the parts with the most pins) are laid out largest first, each
    followed by the satellites whose strongest affinity is to it.
    """
    affinity: dict = {}
    for members in resolved.nets.values():
        refs = sorted({ref for ref, _ in members})
        if len(refs) < 2:
            continue
        weight = 1.0 / (len(members) - 1)
        for a in refs:
            for b in refs:
                if a != b:
                    affinity.setdefault(a, {})[b] = affinity.get(a, {}).get(b, 0.0) + weight

    def pin_count(component: ResolvedComponent) -> int:
        return len({p.number for p in component.symbol.pins})

    by_size = sorted(resolved.components, key=lambda c: (-pin_count(c), _ref_key(c.ref)))
    hubs = [c.ref for c in by_size if pin_count(c) > 4]
    if not hubs and by_size:
        hubs = [by_size[0].ref]
    hub_set = set(hubs)
    satellites: dict = {hub: [] for hub in hubs}
    loose: list = []
    for component in by_size:
        if component.ref in hub_set:
            continue
        links = affinity.get(component.ref, {})
        best = max(hubs, key=lambda hub: (links.get(hub, 0.0), -hubs.index(hub)), default=None)
        if best is not None and links.get(best, 0.0) > 0:
            satellites[best].append(component.ref)
        else:
            loose.append(component.ref)
    ordered: list = []
    for hub in hubs:
        ordered.append(hub)
        ordered.extend(sorted(satellites[hub], key=_ref_key))
    ordered.extend(sorted(loose, key=_ref_key))
    return ordered


def _ref_key(ref: str) -> tuple:
    prefix = ref.rstrip("0123456789")
    digits = ref[len(prefix):]
    return (prefix, int(digits) if digits else 0)


def choose_paper(cells: list) -> tuple:
    """Smallest landscape sheet the cells pack onto: ``(paper sexpr, w, h)``."""
    for name, width, height in PAPERS:
        used_w, used_h = layout_cells(cells, width - 2 * SHEET_MARGIN)
        if (
            used_w <= width - 2 * SHEET_MARGIN
            and used_h <= height - 2 * SHEET_MARGIN - TITLE_BLOCK_HEIGHT
        ):
            return (f'(paper "{name}")', width, height)
    width = PAPERS[-1][1]
    used_w, used_h = layout_cells(cells, width - 2 * SHEET_MARGIN)
    width = max(width, used_w + 2 * SHEET_MARGIN)
    height = used_h + 2 * SHEET_MARGIN + TITLE_BLOCK_HEIGHT
    return (f'(paper "User" {fmt(width)} {fmt(height)})', width, height)


# ---------------------------------------------------------------------------
# Writer
# ---------------------------------------------------------------------------


@dataclass
class SchematicDoc:
    text: str
    paper: str
    # (ref, unit) -> symbol origin on the sheet
    origins: dict = field(default_factory=dict)
    # (ref, pin number) -> connection point on the sheet
    pin_points: dict = field(default_factory=dict)


class _Ids:
    def __init__(self, seed: str) -> None:
        self._seed = seed

    def __call__(self, *parts: object) -> str:
        return str(uuid.uuid5(_NAMESPACE, "/".join([self._seed, *map(str, parts)])))


def _property(name: str, value: str, x: float, y: float, hidden: bool, justify: str = "") -> str:
    effects = "(effects (font (size 1.27 1.27))"
    if justify:
        effects += f" (justify {justify})"
    if hidden:
        effects += " (hide yes)"
    effects += ")"
    return f"(property {quote(name)} {quote(value)} (at {fmt(x)} {fmt(y)} 0) {effects})"


def build_schematic(
    resolved: ResolvedCircuit,
    embedded_symbol: Callable[[str], Optional[str]],
    power_flag: Optional[SymbolInfo] = None,
) -> SchematicDoc:
    """Lay the circuit out and serialise it.

    ``embedded_symbol`` returns the ``lib_symbols`` text for a library id.
    ``power_flag`` is the ``power:PWR_FLAG`` symbol; required when the circuit
    names any ``powerFlags``.
    """
    ids = _Ids(resolved.name)
    root_uuid = ids("root")
    project = _project_name(resolved.name)

    # What is drawn at each pin: a net label, or '' for a no-connect marker.
    drawn: dict = {}
    for component in resolved.components:
        labels: dict = {}
        for number, net in component.pin_nets.items():
            labels[number] = net
        for number in component.no_connects:
            labels[number] = ""
        drawn[component.ref] = labels

    by_ref = {c.ref: c for c in resolved.components}
    cells: list = []
    for ref in order_components(resolved):
        component = by_ref[ref]
        for unit in component.symbol.units:
            left, top, right, bottom = cell_extent(component.symbol, unit, drawn[ref])
            cells.append(Cell(f"{ref}:{unit}", ref, unit, left, top, right, bottom))

    flags: list = []
    if power_flag is not None:
        for index, net in enumerate(resolved.power_flags, start=1):
            flag_ref = f"#FLG{index:02d}"
            pin = power_flag.pins[0]
            left, top, right, bottom = cell_extent(power_flag, 1, {pin.number: net})
            cell = Cell(f"{flag_ref}:1", flag_ref, 1, left, top + TEXT_BAND - 1.0, right, bottom)
            cells.append(cell)
            flags.append((flag_ref, net, cell))

    paper, _, _ = choose_paper(cells)
    for cell in cells:
        cell.x = snap(cell.x + SHEET_MARGIN)
        cell.y = snap(cell.y + SHEET_MARGIN)

    lib_ids: list = []
    for component in resolved.components:
        if component.symbol.lib_id not in lib_ids:
            lib_ids.append(component.symbol.lib_id)
    if flags and power_flag is not None:
        lib_ids.append(power_flag.lib_id)

    out: list = [
        "(kicad_sch",
        "(version 20250114)",
        '(generator "cascadia_kicad_worker")',
        '(generator_version "9.0")',
        f'(uuid "{root_uuid}")',
        paper,
        f"(title_block (title {quote(resolved.name)}) "
        f'(comment 1 "Generated by the Cascadia design engine - draft"))',
        "(lib_symbols",
    ]
    for lib_id in lib_ids:
        text = embedded_symbol(lib_id)
        if text is None:
            raise RuntimeError(f"library index has no symbol text for {lib_id}")
        out.append(text)
    out.append(")")

    doc = SchematicDoc(text="", paper=paper)
    cell_by_key = {cell.key: cell for cell in cells}

    def draw_pins(ref: str, symbol: SymbolInfo, unit: int, cell: Cell, labels: dict) -> None:
        done: set = set()
        for pin in symbol.pins_of_unit(unit):
            point = pin_endpoint(cell.x, cell.y, pin.x, pin.y)
            doc.pin_points[(ref, pin.number)] = point
            if pin.number not in labels:
                continue
            text = labels[pin.number]
            if (point, text) in done:  # stacked pins share one stub
                continue
            done.add((point, text))
            if text == "":
                out.append(
                    f'(no_connect (at {fmt(point[0])} {fmt(point[1])}) '
                    f'(uuid "{ids(ref, pin.number, "nc")}"))'
                )
                continue
            end = stub_end(point, pin.angle)
            angle = label_angle(pin.angle)
            out.append(
                f"(wire (pts (xy {fmt(point[0])} {fmt(point[1])}) "
                f"(xy {fmt(end[0])} {fmt(end[1])})) (stroke (width 0) (type default)) "
                f'(uuid "{ids(ref, pin.number, "wire")}"))'
            )
            out.append(
                f"(global_label {quote(text)} (shape passive) "
                f"(at {fmt(end[0])} {fmt(end[1])} {angle}) "
                f"(effects (font (size 1.27 1.27)) (justify {label_justify(angle)})) "
                f'(uuid "{ids(ref, pin.number, "label")}") '
                f'(property "Intersheetrefs" "${{INTERSHEET_REFS}}" (at 0 0 0) {FONT_HIDDEN}))'
            )

    def symbol_instance(
        ref: str,
        symbol: SymbolInfo,
        unit: int,
        cell: Cell,
        value: str,
        footprint: str,
        description: str,
        fields: dict,
        dnp: bool,
        on_board: bool,
    ) -> None:
        text_x = cell.x + cell.left
        text_y = cell.y + cell.top
        doc.origins[(ref, unit)] = (cell.x, cell.y)
        parts = [
            f"(symbol (lib_id {quote(symbol.lib_id)}) (at {fmt(cell.x)} {fmt(cell.y)} 0) "
            f"(unit {unit}) (exclude_from_sim no) (in_bom {'yes' if on_board else 'no'}) "
            f"(on_board {'yes' if on_board else 'no'}) (dnp {'yes' if dnp else 'no'}) "
            f'(uuid "{ids(ref, unit, "symbol")}")',
            _property("Reference", ref, text_x, text_y + 1.6, not on_board, "left"),
            _property("Value", value, text_x, text_y + 3.9, False, "left"),
            _property("Footprint", footprint, cell.x, cell.y, True),
            _property("Datasheet", "~", cell.x, cell.y, True),
            _property("Description", description, cell.x, cell.y, True),
        ]
        for name, field_value in fields.items():
            if name in ("Reference", "Value", "Footprint", "Datasheet", "Description"):
                continue
            parts.append(_property(name, field_value, cell.x, cell.y, True))
        for pin in symbol.pins_of_unit(unit):
            parts.append(f'(pin {quote(pin.number)} (uuid "{ids(ref, unit, pin.number, "pin")}"))')
        parts.append(
            f"(instances (project {quote(project)} (path \"/{root_uuid}\" "
            f"(reference {quote(ref)}) (unit {unit})))))"
        )
        out.append(" ".join(parts))

    for component in resolved.components:
        for unit in component.symbol.units:
            cell = cell_by_key[f"{component.ref}:{unit}"]
            symbol_instance(
                component.ref,
                component.symbol,
                unit,
                cell,
                component.value or component.symbol.name,
                component.footprint_id,
                component.description or component.symbol.description,
                component.fields,
                component.dnp,
                True,
            )
            draw_pins(component.ref, component.symbol, unit, cell, drawn[component.ref])

    if power_flag is not None:
        for flag_ref, net, cell in flags:
            symbol_instance(
                flag_ref, power_flag, 1, cell, "PWR_FLAG", "", power_flag.description, {}, False, False
            )
            draw_pins(flag_ref, power_flag, 1, cell, {power_flag.pins[0].number: net})

    out.append('(sheet_instances (path "/" (page "1")))')
    out.append("(embedded_fonts no)")
    out.append(")")
    doc.text = "\n".join(out) + "\n"
    return doc


def _project_name(name: str) -> str:
    cleaned = "".join(ch if ch.isalnum() or ch in "_-" else "_" for ch in name)
    while "__" in cleaned:
        cleaned = cleaned.replace("__", "_")
    return cleaned.strip("_")[:80] or "circuit"


safe_name = _project_name
