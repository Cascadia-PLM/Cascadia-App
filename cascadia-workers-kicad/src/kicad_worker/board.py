# SPDX-License-Identifier: AGPL-3.0-or-later
# Copyright (c) 2026 Cascadia PLM LLC

"""``ecad.board.build``: circuit + board outline -> draft PCB, DRC, STEP.

This side never imports pcbnew. It validates the circuit, writes a spec for
:mod:`.board_builder` (a child process), then drives ``kicad-cli`` over the
board that child saved.
"""

from __future__ import annotations

import json
import logging
import os
import subprocess
from collections import Counter
from typing import Callable

from . import kicad_cli, schematic
from .circuit import resolve_circuit
from .config import settings
from .jobs import OutputFile
from .kicad_cli import ToolError
from .library import Library
from .models import (
    BoardBuildPayload,
    BoardBuildResult,
    BoundingBox6,
    DesignRules,
    DrcItem,
    DrcReport,
    PlacementReport,
    RoutingReport,
)
from .placement import is_edge_part, net_links
from .probe import pcbnew_python

logger = logging.getLogger(__name__)

# Where the board's lower-left corner sits on the KiCad page (mm). KiCad's Y
# axis points down, so the corner's page Y is this plus the board height: the
# board then occupies page Y from PAGE_TOP to PAGE_TOP + height.
PAGE_LEFT = 100.0
PAGE_TOP = 100.0

DEFAULT_THICKNESS_MM = 1.6
HOLE_KEEPOUT_MM = 1.5  # round a mounting hole, for the screw head
COURTYARD_CLEARANCE_MM = 0.5
EDGE_MARGIN_MM = 1.0
MAX_LISTED = 8


def _spec_issues(payload: BoardBuildPayload) -> list:
    board = payload.board
    issues: list = []
    for index, hole in enumerate(board.mountingHoles, start=1):
        radius = hole.diameterMm / 2.0
        if (
            hole.x - radius < 0
            or hole.y - radius < 0
            or hole.x + radius > board.widthMm
            or hole.y + radius > board.heightMm
        ):
            issues.append(
                f"mounting hole {index} at ({hole.x:g}, {hole.y:g}) with diameter "
                f"{hole.diameterMm:g} is not inside the {board.widthMm:g} x {board.heightMm:g} mm "
                f"board (origin is the lower-left corner, +Y up)"
            )
    if board.cornerRadiusMm and board.cornerRadiusMm > min(board.widthMm, board.heightMm) / 2.0:
        issues.append(
            f"cornerRadiusMm {board.cornerRadiusMm:g} is more than half the board's shorter side"
        )
    refs = {c.ref for c in payload.circuit.components}
    seen: set = set()
    for placement in board.placements or []:
        if placement.ref not in refs:
            issues.append(f"placements names '{placement.ref}', which is not a component in the circuit")
        if placement.ref in seen:
            issues.append(f"placements lists '{placement.ref}' twice")
        seen.add(placement.ref)
    return issues


def _summarise(kind: str, items: list) -> str:
    counts = Counter(item["type"] for item in items)
    parts = ", ".join(f"{count} {name}" for name, count in counts.most_common(6))
    return f"{kind}: {len(items)} ({parts})"


def build_board(
    payload: BoardBuildPayload,
    work_dir: str,
    library: Library,
    progress: Callable[[int, str], None],
) -> tuple:
    board = payload.board
    progress(5, "Validating circuit...")
    resolved = resolve_circuit(payload.circuit, library)
    issues = list(resolved.issues) + _spec_issues(payload)
    if issues:
        return BoardBuildResult(ok=False, issues=issues), []

    rules = board.designRules or DesignRules()
    stem = schematic.safe_name(resolved.name)
    pcb_path = os.path.join(work_dir, f"{stem}.kicad_pcb")
    origin_x = PAGE_LEFT
    origin_y = PAGE_TOP + board.heightMm

    spec = {
        "name": resolved.name,
        "pcbPath": pcb_path,
        "dsnPath": os.path.join(work_dir, f"{stem}.dsn"),
        "sesPath": os.path.join(work_dir, f"{stem}.ses"),
        "footprintDir": settings.kicad9_footprint_dir,
        "originX": origin_x,
        "originY": origin_y,
        "widthMm": board.widthMm,
        "heightMm": board.heightMm,
        "thicknessMm": board.thicknessMm or DEFAULT_THICKNESS_MM,
        "cornerRadiusMm": board.cornerRadiusMm or 0.0,
        "holes": [h.model_dump() for h in board.mountingHoles],
        "holeKeepoutMm": HOLE_KEEPOUT_MM,
        "courtyardClearanceMm": COURTYARD_CLEARANCE_MM,
        "edgeMarginMm": EDGE_MARGIN_MM,
        "rules": rules.model_dump(),
        "components": [
            {
                "ref": c.ref,
                "value": c.value,
                "footprint": c.footprint_id,
                "dnp": c.dnp,
                "padNets": c.pin_nets,
                "edge": is_edge_part(c.ref, c.footprint_id),
            }
            for c in resolved.components
        ],
        "placements": {p.ref: p.model_dump() for p in board.placements or []},
        "links": net_links(resolved.nets),
        "route": bool(board.route),
        "router": {
            "java": settings.java_bin,
            "jar": settings.freerouting_jar,
            "timeoutSeconds": settings.freerouting_timeout_seconds,
            "maxPasses": settings.freerouting_max_passes,
        },
    }
    spec_path = os.path.join(work_dir, "board-spec.json")
    report_path = os.path.join(work_dir, "board-report.json")
    with open(spec_path, "w", encoding="utf-8") as fh:
        json.dump(spec, fh)

    progress(15, "Routing board..." if board.route else "Building board...")
    budget = settings.board_builder_timeout_seconds + (
        settings.freerouting_timeout_seconds + 20 if board.route else 0
    )
    try:
        proc = subprocess.run(
            [pcbnew_python(), "-m", "kicad_worker.board_builder", spec_path, report_path],
            capture_output=True,
            text=True,
            timeout=budget,
            cwd=work_dir,
        )
    except subprocess.TimeoutExpired as err:
        raise ToolError(f"the pcbnew board builder timed out after {budget}s") from err
    if not os.path.isfile(report_path):
        raise ToolError(
            f"the pcbnew board builder exited {proc.returncode} without a report: "
            f"{(proc.stderr or proc.stdout or '').strip()[-1500:]}"
        )
    with open(report_path, "r", encoding="utf-8") as fh:
        report = json.load(fh)
    if not report.get("ok"):
        raise ToolError(
            f"the pcbnew board builder failed: {report.get('error')}\n{report.get('traceback', '')}"
        )

    issues = list(report["issues"])
    unplaced = list(report["unplaced"])
    placements = [PlacementReport(**p) for p in report["placements"]]
    routing_raw = report["routing"]
    total_nets = int(report["totalNets"])

    progress(60, "Running DRC...")
    drc = kicad_cli.drc(pcb_path, work_dir)
    open_nets = drc["openNets"]
    routed_nets = max(0, total_nets - len(open_nets))
    attempted = bool(routing_raw.get("attempted"))
    completed = attempted and bool(routing_raw.get("imported")) and drc["unconnectedCount"] == 0
    note = routing_raw.get("note")
    if attempted and not completed and not note:
        note = "the autorouter finished without connecting every net"
    if attempted and routing_raw.get("seconds") is not None:
        timing = f"Freerouting ran {routing_raw['seconds']:g} s, {routing_raw.get('tracks', 0)} track segments"
        note = f"{note}; {timing}" if note else timing
    routing = RoutingReport(
        attempted=attempted,
        completed=completed,
        routedNets=routed_nets,
        totalNets=total_nets,
        note=note,
    )

    if drc["errors"]:
        issues.append(_summarise("DRC errors (draft layout, not fatal)", drc["errors"]))
    if attempted and not completed:
        shown = ", ".join(open_nets[:MAX_LISTED]) + (" …" if len(open_nets) > MAX_LISTED else "")
        issues.append(
            f"routing incomplete: {routed_nets} of {total_nets} nets routed, "
            f"{drc['unconnectedCount']} connections open ({shown}). Not fatal: move parts "
            f"apart, enlarge the board or relax designRules to help the autorouter"
        )

    progress(70, "Exporting STEP...")
    step_path = os.path.join(work_dir, f"{stem}.step")
    kicad_cli.export_step(pcb_path, step_path, origin_x, origin_y)

    progress(80, "Measuring...")
    populated_stl = os.path.join(work_dir, "populated.stl")
    bare_stl = os.path.join(work_dir, "bare.stl")
    kicad_cli.export_stl(pcb_path, populated_stl, origin_x, origin_y)
    kicad_cli.export_stl(pcb_path, bare_stl, origin_x, origin_y, board_only=True)
    populated_box = kicad_cli.stl_bounding_box(populated_stl)
    bare_box = kicad_cli.stl_bounding_box(bare_stl)
    if populated_box is None:
        raise ToolError("kicad-cli wrote an empty STL for the board; cannot measure it")
    if bare_box is not None:
        thickness = spec["thicknessMm"]
        expected = (0.0, 0.0, 0.0, board.widthMm, board.heightMm, thickness)
        got = tuple(bare_box[k] for k in ("minX", "minY", "minZ", "maxX", "maxY", "maxZ"))
        if any(abs(a - b) > 0.15 for a, b in zip(expected, got)):
            issues.append(
                "the exported bare board measures "
                f"x {got[0]:g}..{got[3]:g}, y {got[1]:g}..{got[4]:g}, z {got[2]:g}..{got[5]:g} mm; "
                f"expected 0..{board.widthMm:g}, 0..{board.heightMm:g}, 0..{thickness:g} "
                "(origin at the lower-left corner, Z = 0 at the bottom face)"
            )

    progress(90, "Rendering...")
    outputs = [
        OutputFile("pcb", pcb_path, "pcb", "application/x-kicad-pcb", f"{stem}.kicad_pcb"),
        OutputFile("step", step_path, "board_step", "application/step", f"{stem}.step"),
    ]
    png_path = os.path.join(work_dir, f"{stem}-top.png")
    try:
        kicad_cli.render_top(pcb_path, png_path)
        outputs.append(OutputFile("render", png_path, "ecad_plot", "image/png", f"{stem}-top.png"))
    except ToolError as err:
        # The raytracer is the one export that can be unavailable headless;
        # a flat plot of the same view is a fair substitute, not a failure.
        logger.warning("3D render failed (%s); falling back to an SVG plot", err)
        svg_path = os.path.join(work_dir, f"{stem}-top.svg")
        kicad_cli.export_board_svg(pcb_path, svg_path)
        outputs.append(OutputFile("render", svg_path, "ecad_plot", "image/svg+xml", f"{stem}-top.svg"))

    result = BoardBuildResult(
        ok=not unplaced,
        issues=issues,
        placements=placements,
        unplaced=unplaced,
        drc=DrcReport(
            errors=[DrcItem(**e) for e in drc["errors"]],
            warnings=[DrcItem(**w) for w in drc["warnings"]],
            unconnectedCount=drc["unconnectedCount"],
        ),
        routing=routing,
        boundingBox=BoundingBox6(**populated_box),
        boardBoundingBox=BoundingBox6(**bare_box) if bare_box else None,
    )
    return result, outputs
