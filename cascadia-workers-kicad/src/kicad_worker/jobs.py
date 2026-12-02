# SPDX-License-Identifier: AGPL-3.0-or-later
# Copyright (c) 2026 Cascadia PLM LLC

"""The three jobs, free of any queue or database.

Each ``run_*`` takes a validated payload and a scratch directory and returns
``(result, outputs)``: the result model, and the files it produced. Storing
those files (the vault, ``design_session_files``) is the caller's business —
the worker does it when ``persist`` is set, the CLI copies them to a folder.

The rule every function here keeps: a problem with the *design* (an unknown
symbol, ERC errors, a board that will not route) comes back as ``ok: false``
with ``issues``. Only a tool that cannot run raises.
"""

from __future__ import annotations

import logging
import os
from dataclasses import dataclass
from typing import Callable, Optional

from . import kicad_cli, schematic, search
from .circuit import ResolvedCircuit, pin_report, resolve_circuit
from .library import Library, get_library
from .models import (
    BoardBuildPayload,
    BoardBuildResult,
    CircuitRenderPayload,
    CircuitRenderResult,
    ComponentPin,
    ComponentReport,
    ErcItem,
    ErcReport,
    LibraryEntry,
    LibrarySearchPayload,
    LibrarySearchResult,
    PinInfo,
)

logger = logging.getLogger(__name__)

JOB_LIBRARY_SEARCH = "ecad.library.search"
JOB_CIRCUIT_RENDER = "ecad.circuit.render"
JOB_BOARD_BUILD = "ecad.board.build"
JOB_TYPES = (JOB_LIBRARY_SEARCH, JOB_CIRCUIT_RENDER, JOB_BOARD_BUILD)

DEFAULT_SEARCH_LIMIT = 10
MAX_SEARCH_LIMIT = 50
FULL_PINS_LIMIT = 5

Progress = Callable[[int, str], None]


@dataclass
class OutputFile:
    key: str  # the result's `files.<key>`
    path: str
    kind: str  # design_session_files.kind
    mime_type: str
    file_name: str


def _no_progress(percent: int, message: str) -> None:
    return None


# ---------------------------------------------------------------------------
# ecad.library.search
# ---------------------------------------------------------------------------


def run_library_search(
    payload: LibrarySearchPayload, library: Optional[Library] = None
) -> LibrarySearchResult:
    library = library or get_library()
    limit = max(1, min(payload.limit or DEFAULT_SEARCH_LIMIT, MAX_SEARCH_LIMIT))
    ranked = search.rank(library.entries(payload.kind), payload.query, limit)
    results: list = []
    for entry in ranked:
        if payload.kind == "symbol":
            symbol = library.get_symbol(entry.lib_id)
            if symbol is None:
                continue
            item = LibraryEntry(
                libId=symbol.lib_id,
                name=symbol.name,
                description=symbol.description,
                keywords=symbol.keywords,
                pinCount=len({p.number for p in symbol.pins}),
                footprintFilters=list(symbol.footprint_filters),
            )
            if limit <= FULL_PINS_LIMIT:
                seen: set = set()
                pins: list = []
                for pin in symbol.pins:
                    if pin.number not in seen:
                        seen.add(pin.number)
                        pins.append(
                            PinInfo(number=pin.number, name=pin.name, electricalType=pin.type)
                        )
                item.pins = pins
            results.append(item)
        else:
            footprint = library.get_footprint(entry.lib_id)
            if footprint is None:
                continue
            results.append(
                LibraryEntry(
                    libId=footprint.lib_id,
                    name=footprint.name,
                    description=footprint.description,
                    keywords=footprint.keywords,
                    padCount=len(footprint.pads),
                )
            )
    return LibrarySearchResult(ok=True, results=results)


# ---------------------------------------------------------------------------
# ecad.circuit.render
# ---------------------------------------------------------------------------


def _component_reports(resolved: ResolvedCircuit, actual: Optional[dict]) -> list:
    reports: list = []
    for component in resolved.components:
        per_pin = None
        if actual is not None:
            per_pin = {
                number: net for (ref, number), net in actual.items() if ref == component.ref
            }
        reports.append(
            ComponentReport(
                ref=component.ref,
                symbol=component.symbol.lib_id,
                footprint=component.footprint_id,
                pins=[ComponentPin(**row) for row in pin_report(component, per_pin)],
            )
        )
    return reports


def erc_issue(error: dict) -> str:
    """One ERC error as a line a model can act on."""
    items = "; ".join(item for item in error.get("items", []) if item)
    line = f"ERC {error.get('type', '')}: {error.get('message', '')}"
    if items:
        line += f" [{items}]"
    hint = ERC_HINTS.get(error.get("type", ""))
    return f"{line}. {hint}" if hint else line


ERC_HINTS = {
    "pin_not_connected": (
        "Put the pin in a net, or list it in noConnects if it is meant to be open"
    ),
    "power_pin_not_driven": (
        "No power-output pin drives this net; add its net name to powerFlags if it is "
        "fed from a connector or another passive source"
    ),
    "pin_not_driven": "An input on this net has no driver; connect one or mark the net's source",
    "pin_to_pin": "Two pins that must not be tied together share a net; check the net's connections",
    "no_connect_connected": "A pin in noConnects is also wired; remove one of the two",
}


def run_circuit_render(
    payload: CircuitRenderPayload,
    work_dir: str,
    library: Optional[Library] = None,
    progress: Progress = _no_progress,
) -> tuple:
    library = library or get_library()
    progress(5, "Validating circuit...")
    resolved = resolve_circuit(payload.circuit, library)
    if resolved.issues:
        return (
            CircuitRenderResult(
                ok=False,
                issues=list(resolved.issues),
                components=_component_reports(resolved, None),
            ),
            [],
        )

    progress(20, "Writing schematic...")
    power_flag = library.get_symbol("power:PWR_FLAG") if resolved.power_flags else None
    doc = schematic.build_schematic(resolved, library.embedded_symbol, power_flag)
    stem = schematic.safe_name(resolved.name)
    sch_path = os.path.join(work_dir, f"{stem}.kicad_sch")
    with open(sch_path, "w", encoding="utf-8", newline="\n") as fh:
        fh.write(doc.text)

    progress(35, "Running ERC...")
    errors, warnings = kicad_cli.erc(sch_path, work_dir)

    progress(55, "Exporting netlist...")
    net_path = os.path.join(work_dir, f"{stem}.net")
    kicad_cli.export_netlist(sch_path, net_path)
    with open(net_path, "r", encoding="utf-8") as fh:
        actual = kicad_cli.parse_netlist(fh.read())

    issues = [erc_issue(error) for error in errors]
    # The schematic is the worker's own drawing: if a pin did not land on the
    # net the circuit asked for, say so rather than hand back a wrong design.
    for component in resolved.components:
        for number, wanted in sorted(component.pin_nets.items()):
            got = actual.get((component.ref, number))
            if got != wanted:
                issues.append(
                    f"{component.ref} pin {number} should be on net '{wanted}' but the "
                    f"schematic has it on {repr(got) if got else 'no net'} (worker "
                    f"drawing fault, not a circuit error — report it)"
                )

    progress(70, "Plotting...")
    pdf_path = os.path.join(work_dir, f"{stem}.pdf")
    kicad_cli.export_schematic_pdf(sch_path, pdf_path)
    svg_path = kicad_cli.export_schematic_svg(sch_path, os.path.join(work_dir, "svg"))

    outputs = [
        OutputFile("schematic", sch_path, "schematic", "application/x-kicad-schematic", f"{stem}.kicad_sch"),
        OutputFile("netlist", net_path, "netlist", "application/x-kicad-netlist", f"{stem}.net"),
        OutputFile("pdf", pdf_path, "ecad_plot", "application/pdf", f"{stem}.pdf"),
    ]
    if svg_path:
        outputs.append(OutputFile("svg", svg_path, "ecad_plot", "image/svg+xml", f"{stem}.svg"))

    result = CircuitRenderResult(
        ok=not issues,
        issues=issues,
        erc=ErcReport(
            errors=[ErcItem(**e) for e in errors], warnings=[ErcItem(**w) for w in warnings]
        ),
        components=_component_reports(resolved, actual),
    )
    progress(90, "Reporting...")
    return result, outputs


# ---------------------------------------------------------------------------
# ecad.board.build
# ---------------------------------------------------------------------------


def run_board_build(
    payload: BoardBuildPayload,
    work_dir: str,
    library: Optional[Library] = None,
    progress: Progress = _no_progress,
) -> tuple:
    from .board import build_board

    return build_board(payload, work_dir, library or get_library(), progress)


def run_job(job_type: str, payload: dict, work_dir: str, progress: Progress = _no_progress) -> tuple:
    """Dispatch by job type: ``(result model, [OutputFile])``."""
    if job_type == JOB_LIBRARY_SEARCH:
        return run_library_search(LibrarySearchPayload(**payload)), []
    if job_type == JOB_CIRCUIT_RENDER:
        return run_circuit_render(CircuitRenderPayload(**payload), work_dir, progress=progress)
    if job_type == JOB_BOARD_BUILD:
        return run_board_build(BoardBuildPayload(**payload), work_dir, progress=progress)
    raise ValueError(f"Unexpected job type {job_type!r} on the KiCad worker queue")


__all__ = [
    "BoardBuildResult",
    "JOB_BOARD_BUILD",
    "JOB_CIRCUIT_RENDER",
    "JOB_LIBRARY_SEARCH",
    "JOB_TYPES",
    "OutputFile",
    "erc_issue",
    "run_board_build",
    "run_circuit_render",
    "run_job",
    "run_library_search",
]
