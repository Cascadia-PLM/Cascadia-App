# SPDX-License-Identifier: AGPL-3.0-or-later
# Copyright (c) 2026 Cascadia PLM LLC

"""Runs ``kicad-cli`` and reads what it writes.

KiCad is a separate program: every call here is a child process over files.
A call that cannot run at all (no binary, a crash, a timeout) raises
:class:`ToolError` — an infrastructure fault that fails the job. What KiCad
*reports* about a design (ERC and DRC violations) is data and is returned.
"""

from __future__ import annotations

import json
import logging
import os
import re
import struct
import subprocess
from typing import Optional

from . import sexpr
from .config import settings

logger = logging.getLogger(__name__)

_NET_IN_ITEM = re.compile(r"\[([^\]]+)\]")
_STL_VERTEX = re.compile(rb"vertex\s+(\S+)\s+(\S+)\s+(\S+)")


class ToolError(RuntimeError):
    """kicad-cli (or another child tool) could not do its job."""


def run(args: list, cwd: Optional[str] = None, timeout: Optional[int] = None) -> str:
    command = [settings.kicad_cli, *args]
    try:
        proc = subprocess.run(
            command,
            cwd=cwd,
            capture_output=True,
            text=True,
            timeout=timeout or settings.kicad_cli_timeout_seconds,
        )
    except FileNotFoundError as err:
        raise ToolError(f"kicad-cli not found ({settings.kicad_cli}): {err}") from err
    except subprocess.TimeoutExpired as err:
        raise ToolError(f"kicad-cli {' '.join(args[:3])} timed out after {err.timeout}s") from err
    if proc.returncode != 0:
        tail = (proc.stderr or proc.stdout or "").strip()[-1500:]
        raise ToolError(f"kicad-cli {' '.join(args[:3])} exited {proc.returncode}: {tail}")
    return proc.stdout


def version() -> str:
    return run(["version"], timeout=30).strip()


# ---------------------------------------------------------------------------
# Schematic
# ---------------------------------------------------------------------------


def parse_erc_report(report: dict) -> tuple:
    """``(errors, warnings)`` from kicad-cli's ERC JSON, each a list of dicts."""
    errors: list = []
    warnings: list = []
    for sheet in report.get("sheets", []):
        for violation in sheet.get("violations", []):
            entry = {
                "type": violation.get("type", ""),
                "message": violation.get("description", ""),
                "items": [
                    item.get("description", "") for item in violation.get("items", [])
                ],
            }
            if violation.get("severity") == "error":
                errors.append(entry)
            elif violation.get("severity") == "warning":
                warnings.append(entry)
    return errors, warnings


def erc(schematic: str, work_dir: str) -> tuple:
    output = os.path.join(work_dir, "erc.json")
    run(["sch", "erc", "--format", "json", "--severity-all", "-o", output, schematic], cwd=work_dir)
    with open(output, "r", encoding="utf-8") as fh:
        return parse_erc_report(json.load(fh))


def export_netlist(schematic: str, output: str) -> None:
    run(["sch", "export", "netlist", "--format", "kicadsexpr", "-o", output, schematic])


def parse_netlist(text: str) -> dict:
    """``(ref, pin number) -> net name`` from a KiCad s-expression netlist.

    A pin KiCad found unconnected sits on a net of its own named
    ``unconnected-(…)``; those are left out, so a missing key means "open".
    """
    tree = sexpr.parse(text)
    pins: dict = {}
    if not isinstance(tree, list):
        return pins
    nets = sexpr.child(tree, "nets")
    for net in sexpr.children(nets or [], "net"):
        name_node = sexpr.child(net, "name")
        name = str(name_node[1]) if name_node else ""
        if name.startswith("unconnected-("):
            continue
        for node in sexpr.children(net, "node"):
            ref = sexpr.child(node, "ref")
            pin = sexpr.child(node, "pin")
            if ref and pin:
                pins[(str(ref[1]), str(pin[1]))] = name
    return pins


def export_schematic_pdf(schematic: str, output: str) -> None:
    run(["sch", "export", "pdf", "-o", output, schematic])


def export_schematic_svg(schematic: str, out_dir: str) -> Optional[str]:
    """kicad-cli names the SVG after the sheet; return whatever it wrote."""
    os.makedirs(out_dir, exist_ok=True)
    run(["sch", "export", "svg", "-o", out_dir, schematic])
    found = sorted(f for f in os.listdir(out_dir) if f.lower().endswith(".svg"))
    return os.path.join(out_dir, found[0]) if found else None


# ---------------------------------------------------------------------------
# Board
# ---------------------------------------------------------------------------


def parse_drc_report(report: dict) -> dict:
    """Errors, warnings, unconnected count and the nets left unconnected."""
    errors: list = []
    warnings: list = []
    for violation in report.get("violations", []):
        items = "; ".join(
            item.get("description", "") for item in violation.get("items", [])
        )
        message = violation.get("description", "")
        entry = {
            "type": violation.get("type", ""),
            "message": f"{message} ({items})" if items else message,
        }
        if violation.get("severity") == "error":
            errors.append(entry)
        elif violation.get("severity") == "warning":
            warnings.append(entry)
    unconnected = report.get("unconnected_items", [])
    open_nets: set = set()
    for violation in unconnected:
        for item in violation.get("items", []):
            match = _NET_IN_ITEM.search(item.get("description", ""))
            if match:
                open_nets.add(match.group(1))
    return {
        "errors": errors,
        "warnings": warnings,
        "unconnectedCount": len(unconnected),
        "openNets": sorted(open_nets),
    }


def drc(board: str, work_dir: str) -> dict:
    output = os.path.join(work_dir, "drc.json")
    run(["pcb", "drc", "--format", "json", "--severity-all", "-o", output, board], cwd=work_dir)
    with open(output, "r", encoding="utf-8") as fh:
        return parse_drc_report(json.load(fh))


def _origin_args(origin_x: float, origin_y: float) -> list:
    return ["--user-origin", f"{origin_x:.4f}x{origin_y:.4f}mm"]


def export_step(board: str, output: str, origin_x: float, origin_y: float) -> None:
    run(
        [
            "pcb", "export", "step", "--force", "--subst-models", "--no-dnp",
            *_origin_args(origin_x, origin_y), "-o", output, board,
        ]
    )


def export_stl(
    board: str, output: str, origin_x: float, origin_y: float, board_only: bool = False
) -> None:
    args = ["pcb", "export", "stl", "--force", "--subst-models", "--no-dnp"]
    if board_only:
        args.append("--board-only")
    run([*args, *_origin_args(origin_x, origin_y), "-o", output, board])


def render_top(board: str, output: str) -> None:
    run(
        [
            "pcb", "render", "--side", "top", "--background", "opaque",
            "--width", "1600", "--height", "1200", "-o", output, board,
        ]
    )


def export_board_svg(board: str, output: str) -> None:
    run(
        [
            "pcb", "export", "svg", "--layers",
            "F.Cu,B.Cu,F.SilkS,F.Fab,F.CrtYd,Edge.Cuts",
            "--mode-single", "--page-size-mode", "2", "--exclude-drawing-sheet",
            "-o", output, board,
        ]
    )


def stl_bounding_box(path: str) -> Optional[dict]:
    """Axis-aligned extent of a binary STL, in the file's units (mm here).

    An STL is plain triangles in world coordinates, which is exactly what a
    measurement needs; a STEP assembly keeps each component in its own frame
    and cannot be measured without a CAD kernel.
    """
    with open(path, "rb") as fh:
        data = fh.read()
    low = [float("inf")] * 3
    high = [float("-inf")] * 3

    def take(axis: int, value: float) -> None:
        if value < low[axis]:
            low[axis] = value
        if value > high[axis]:
            high[axis] = value

    count = struct.unpack_from("<I", data, 80)[0] if len(data) >= 84 else 0
    if count and len(data) == 84 + count * 50:
        # Binary: 80-byte header, a count, then 50-byte facets.
        for index in range(count):
            floats = struct.unpack_from("<9f", data, 84 + index * 50 + 12)
            for position, value in enumerate(floats):
                take(position % 3, value)
    else:
        # ASCII, which is what kicad-cli 9 writes.
        for match in _STL_VERTEX.finditer(data):
            for axis in range(3):
                take(axis, float(match.group(axis + 1)))
    if low[0] == float("inf"):
        return None
    keys = ("minX", "minY", "minZ", "maxX", "maxY", "maxZ")
    # `+ 0.0` turns the -0.0 a rounded tiny negative leaves into 0.0.
    return {key: round(value, 3) + 0.0 for key, value in zip(keys, [*low, *high])}
