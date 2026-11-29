# SPDX-License-Identifier: AGPL-3.0-or-later
# Copyright (c) 2026 Cascadia PLM LLC

"""Read side of the library index (see :mod:`.library_index` for the build).

One :class:`Library` per process, opened lazily. The searchable columns are
loaded into memory on first use (~40 k short rows) so a search is a scan over
Python objects; pins and symbol text are fetched per symbol.
"""

from __future__ import annotations

import json
import os
import sqlite3
import threading
import zlib
from dataclasses import dataclass
from typing import Callable, Optional

from . import search, sexpr


@dataclass(frozen=True)
class Pin:
    number: str
    name: str
    type: str
    x: float
    y: float
    angle: int
    length: float
    unit: int
    hidden: bool = False


@dataclass(frozen=True)
class SymbolInfo:
    lib_id: str
    name: str
    description: str
    keywords: str
    reference: str
    default_footprint: str
    footprint_filters: tuple
    is_power: bool
    pins: tuple
    # unit -> (min_x, min_y, max_x, max_y) in library coordinates (Y up)
    extents: dict
    root: str = ""

    @property
    def units(self) -> list:
        return sorted(self.extents)

    def pins_of_unit(self, unit: int) -> list:
        """Pins drawn with ``unit``; unit-0 (common) pins ride the first unit."""
        first = self.units[0] if self.units else 1
        return [p for p in self.pins if p.unit == unit or (p.unit == 0 and unit == first)]


@dataclass(frozen=True)
class FootprintInfo:
    lib_id: str
    name: str
    description: str
    keywords: str
    pads: tuple
    attr: str = ""


class LibraryUnavailable(RuntimeError):
    """The index is missing: an image fault, not a bad payload."""


class Library:
    def __init__(self, path: str) -> None:
        self._path = path
        self._lock = threading.Lock()
        self._local = threading.local()
        self._entries: dict = {}

    def _conn(self) -> sqlite3.Connection:
        conn = getattr(self._local, "conn", None)
        if conn is None:
            if not os.path.exists(self._path):
                raise LibraryUnavailable(
                    f"library index not found at {self._path}; build it with "
                    "`python3 -m kicad_worker.library_index build <path>`"
                )
            conn = sqlite3.connect(f"file:{self._path}?mode=ro", uri=True)
            self._local.conn = conn
        return conn

    def counts(self) -> dict:
        rows = dict(self._conn().execute("SELECT key, value FROM meta").fetchall())
        return {
            "symbols": int(rows.get("symbols", 0)),
            "footprints": int(rows.get("footprints", 0)),
        }

    def entries(self, kind: str) -> list:
        with self._lock:
            cached = self._entries.get(kind)
            if cached is None:
                table = "symbols" if kind == "symbol" else "footprints"
                cached = [
                    search.Entry(*row)
                    for row in self._conn().execute(
                        f"SELECT lib_id, lib, name, description, keywords FROM {table}"
                    )
                ]
                self._entries[kind] = cached
            return cached

    def get_symbol(self, lib_id: str) -> Optional[SymbolInfo]:
        row = self._conn().execute(
            "SELECT lib_id, name, description, keywords, reference, default_footprint, "
            "fp_filters, is_power, root, data FROM symbols WHERE lib_id = ?",
            (lib_id,),
        ).fetchone()
        if not row:
            return None
        data = json.loads(row[9])
        return SymbolInfo(
            lib_id=row[0],
            name=row[1],
            description=row[2],
            keywords=row[3],
            reference=row[4],
            default_footprint=row[5],
            footprint_filters=tuple(json.loads(row[6])),
            is_power=bool(row[7]),
            root=row[8],
            pins=tuple(Pin(**pin) for pin in data["pins"]),
            extents={int(unit): tuple(box) for unit, box in data["extents"].items()},
        )

    def get_footprint(self, lib_id: str) -> Optional[FootprintInfo]:
        row = self._conn().execute(
            "SELECT lib_id, name, description, keywords, pads, attr FROM footprints "
            "WHERE lib_id = ?",
            (lib_id,),
        ).fetchone()
        if not row:
            return None
        return FootprintInfo(
            lib_id=row[0],
            name=row[1],
            description=row[2],
            keywords=row[3],
            pads=tuple(json.loads(row[4])),
            attr=row[5],
        )

    def suggest(self, kind: str, lib_id: str, limit: int = 3) -> list:
        return search.closest(self.entries(kind), lib_id, limit)

    def _raw(self, lib: str, name: str) -> Optional[list]:
        row = self._conn().execute(
            "SELECT raw FROM symbols WHERE lib_id = ?", (f"{lib}:{name}",)
        ).fetchone()
        if not row:
            return None
        tree = sexpr.parse(zlib.decompress(row[0]).decode("utf-8"))
        return tree if isinstance(tree, list) else None

    def embedded_symbol(self, lib_id: str) -> Optional[str]:
        """The symbol as a schematic's ``lib_symbols`` entry (see flatten_symbol)."""
        lib, _, name = lib_id.partition(":")
        tree = self._raw(lib, name)
        if tree is None:
            return None
        return sexpr.dump(
            flatten_symbol(tree, lib_id, lambda parent: self._raw(lib, parent))
        )


def flatten_symbol(
    tree: list, lib_id: str, load_parent: Callable[[str], Optional[list]]
) -> list:
    """Resolve ``extends`` and rename the symbol to its full library id.

    A schematic carries a flat copy of every symbol it uses, named by its full
    library id. A derived symbol is flattened the way KiCad does on save: the
    root's graphics and pins, renamed, under the derived symbol's own
    properties.
    """
    name = str(tree[1])
    chain = [tree]
    seen = {name}
    while True:
        extends = sexpr.child(chain[-1], "extends")
        if not extends:
            break
        parent_name = str(extends[1])
        if parent_name in seen:
            break
        parent = load_parent(parent_name)
        if parent is None:
            break
        seen.add(parent_name)
        chain.append(parent)
    root = chain[-1]
    root_name = str(root[1])

    def is_node(node: object, *heads: str) -> bool:
        return isinstance(node, list) and bool(node) and node[0] in heads

    out: list = ["symbol", sexpr.QStr(lib_id)]
    own_props = {str(node[1]) for node in tree if is_node(node, "property")}
    # The root's settings (pin_names, in_bom, …) first, then the properties:
    # the derived symbol's own win, the root fills in what it does not restate.
    for node in root[2:]:
        if not is_node(node, "symbol", "property", "extends"):
            out.append(node)
    for node in tree[2:]:
        if is_node(node, "property"):
            out.append(node)
    if root is not tree:
        for node in root[2:]:
            if is_node(node, "property") and str(node[1]) not in own_props:
                out.append(node)
    for node in root[2:]:
        if is_node(node, "symbol"):
            sub_name = str(node[1])
            if sub_name.startswith(root_name):
                sub_name = name + sub_name[len(root_name):]
            out.append(["symbol", sexpr.QStr(sub_name), *node[2:]])
    return out


_library: Optional[Library] = None
_library_lock = threading.Lock()


def get_library() -> Library:
    global _library
    with _library_lock:
        if _library is None:
            from .config import settings

            _library = Library(settings.library_index_path)
        return _library
