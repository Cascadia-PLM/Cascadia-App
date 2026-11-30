# SPDX-License-Identifier: AGPL-3.0-or-later
# Copyright (c) 2026 Cascadia PLM LLC

"""A hand-built library for the suites: no KiCad, no index file."""

from __future__ import annotations

from typing import Optional

from kicad_worker import search
from kicad_worker.library import FootprintInfo, Pin, SymbolInfo


def pin(number, name, kind="passive", x=0.0, y=0.0, angle=0, unit=1, hidden=False, length=2.54):
    return Pin(
        number=number, name=name, type=kind, x=x, y=y, angle=angle, length=length,
        unit=unit, hidden=hidden,
    )


def symbol(lib_id, pins, extents=None, filters=(), power=False, default_footprint=""):
    return SymbolInfo(
        lib_id=lib_id,
        name=lib_id.split(":")[1],
        description=f"{lib_id} description",
        keywords="",
        reference="U",
        default_footprint=default_footprint,
        footprint_filters=tuple(filters),
        is_power=power,
        pins=tuple(pins),
        extents=extents or {1: (-5.08, -5.08, 5.08, 5.08)},
    )


RESISTOR = symbol(
    "Device:R",
    [pin("1", "~", y=3.81, angle=270), pin("2", "~", y=-3.81, angle=90)],
    extents={1: (-1.016, -3.81, 1.016, 3.81)},
    filters=("R_*",),
)

# A regulator: numbers and names, three sides.
REGULATOR = symbol(
    "Regulator_Linear:AMS1117-3.3",
    [
        pin("3", "VI", "power_in", x=-7.62, angle=0),
        pin("1", "GND", "power_in", y=-7.62, angle=90),
        pin("2", "VO", "power_out", x=7.62, angle=180),
    ],
    extents={1: (-7.62, -7.62, 7.62, 1.905)},
    filters=("SOT?223*TabPin2*",),
    default_footprint="Package_TO_SOT_SMD:SOT-223-3_TabPin2",
)

# A module the way KiCad draws one: four ground pads, one visible pin with
# three hidden ones stacked under it; a slash-named pin.
MODULE = symbol(
    "RF_Module:MOD",
    [
        pin("2", "VDD", "power_in", y=10.16, angle=270),
        pin("1", "GND", "power_in", y=-10.16, angle=90),
        pin("15", "GND", "passive", y=-10.16, angle=90, hidden=True),
        pin("38", "GND", "passive", y=-10.16, angle=90, hidden=True),
        pin("35", "TXD0/IO1", "bidirectional", x=10.16, y=2.54, angle=180),
        pin("24", "IO2", "bidirectional", x=10.16, y=0.0, angle=180),
        pin("3", "EN", "input", x=-10.16, y=2.54, angle=0),
    ],
    extents={1: (-10.16, -10.16, 10.16, 10.16)},
)

# A sensor with two ground pins in *different* places: a genuinely ambiguous name.
SENSOR = symbol(
    "Sensor:BME280",
    [
        pin("1", "GND", "power_in", x=-2.54, y=-7.62, angle=90),
        pin("7", "GND", "power_in", x=2.54, y=-7.62, angle=90),
        pin("8", "VDD", "power_in", x=2.54, y=7.62, angle=270),
        pin("3", "SDI", "bidirectional", x=7.62, y=0.0, angle=180),
    ],
)

POWER_FLAG = symbol(
    "power:PWR_FLAG",
    [pin("1", "~", "power_out", angle=90, length=0.0)],
    extents={1: (-1.016, 0.0, 1.016, 2.54)},
    power=True,
)

FOOTPRINTS = {
    "Resistor_SMD:R_0603_1608Metric": ("1", "2"),
    "Package_TO_SOT_SMD:SOT-223-3_TabPin2": ("1", "2", "3"),
    "Package_TO_SOT_SMD:SOT-23-5": ("1", "2", "3", "4", "5"),
    "Package_TO_SOT_SMD:SOT-23": ("1", "2", "3"),
    "RF_Module:MOD": ("1", "2", "3", "15", "24", "35", "38"),
    "Package_LGA:LGA-8": ("1", "3", "7", "8"),
    "Connector:Shielded_2pin": ("1", "2", "MP", "SH"),
}


class FakeLibrary:
    """The three calls validation makes on a library."""

    def __init__(self) -> None:
        self.symbols = {s.lib_id: s for s in (RESISTOR, REGULATOR, MODULE, SENSOR, POWER_FLAG)}
        self.footprints = {
            lib_id: FootprintInfo(
                lib_id=lib_id, name=lib_id.split(":")[1], description="", keywords="", pads=pads
            )
            for lib_id, pads in FOOTPRINTS.items()
        }

    def get_symbol(self, lib_id: str) -> Optional[SymbolInfo]:
        return self.symbols.get(lib_id)

    def get_footprint(self, lib_id: str) -> Optional[FootprintInfo]:
        return self.footprints.get(lib_id)

    def suggest(self, kind: str, lib_id: str, limit: int = 3) -> list:
        source = self.symbols if kind == "symbol" else self.footprints
        entries = [search.Entry(k, k.split(":")[0], k.split(":")[1]) for k in source]
        return search.closest(entries, lib_id, limit)

    def embedded_symbol(self, lib_id: str) -> Optional[str]:
        return f'(symbol "{lib_id}")' if lib_id in self.symbols else None
