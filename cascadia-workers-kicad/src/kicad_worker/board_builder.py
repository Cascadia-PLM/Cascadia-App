# SPDX-License-Identifier: AGPL-3.0-or-later
# Copyright (c) 2026 Cascadia PLM LLC

"""Builds a ``.kicad_pcb`` with KiCad's ``pcbnew`` Python API.

Run as its own interpreter process, one per board:

    python3 -m kicad_worker.board_builder <spec.json> <report.json>

It is the only module that imports ``pcbnew``. Keeping that out of the
long-running worker means a crash inside KiCad's C++ takes down one child,
not the consumer, and that pcbnew's process-wide state never sees two boards
or two threads.

Coordinates. The spec is in *board* coordinates: millimetres, origin at the
board's lower-left corner, +Y up. KiCad's page has its origin at the top-left
with **+Y down**, so a board point ``(x, y)`` is written at KiCad
``(originX + x, originY - y)``, where ``(originX, originY)`` is where the
board's lower-left corner sits on the page. Rotation is counter-clockwise
seen from the top in both systems, so angles pass through unchanged.
"""

from __future__ import annotations

import json
import math
import os
import subprocess
import sys
import time
import traceback

import pcbnew

from kicad_worker.placement import Board, Body, pack
from kicad_worker.ses import parse_ses

MM = pcbnew.FromMM


class Builder:
    def __init__(self, spec: dict) -> None:
        self.spec = spec
        self.ox = float(spec["originX"])
        self.oy = float(spec["originY"])
        self.width = float(spec["widthMm"])
        self.height = float(spec["heightMm"])
        self.issues: list = []
        self.board = pcbnew.CreateEmptyBoard()
        self.nets: dict = {}
        self.footprints: dict = {}
        # refs of auto-placed parts that carry a keep-out rule area
        self.with_keepout: list = []

    # -- coordinates -------------------------------------------------------

    def point(self, x: float, y: float) -> "pcbnew.VECTOR2I":
        """Board (Y up) -> KiCad page (Y down)."""
        return pcbnew.VECTOR2I(MM(self.ox + x), MM(self.oy - y))

    def to_board_box(self, box: "pcbnew.BOX2I", rel_x: float = 0.0, rel_y: float = 0.0) -> tuple:
        """A KiCad bounding box as (min_x, min_y, max_x, max_y), Y up, in mm,
        relative to the KiCad-page point ``(rel_x, rel_y)`` mm."""
        left = pcbnew.ToMM(box.GetLeft()) - rel_x
        right = pcbnew.ToMM(box.GetRight()) - rel_x
        top = pcbnew.ToMM(box.GetTop()) - rel_y
        bottom = pcbnew.ToMM(box.GetBottom()) - rel_y
        return (left, -bottom, right, -top)

    # -- board -------------------------------------------------------------

    def setup(self) -> None:
        rules = self.spec["rules"]
        settings = self.board.GetDesignSettings()
        settings.SetBoardThickness(MM(self.spec["thicknessMm"]))
        # Board minimums sit at or below the routing sizes so DRC reports real
        # violations, not the library's own features: the autorouter necks a
        # track down to 0.15 mm to enter a fine-pitch pad, and module
        # footprints carry 0.2 mm thermal vias.
        settings.m_TrackMinWidth = MM(min(rules["trackWidthMm"], 0.15))
        settings.m_MinClearance = MM(min(rules["clearanceMm"], 0.15))
        settings.m_ViasMinSize = MM(min(rules["viaDiameterMm"], 0.45))
        settings.m_MinThroughDrill = MM(min(rules["viaDrillMm"], 0.2))
        netclass = settings.m_NetSettings.GetDefaultNetclass()
        netclass.SetTrackWidth(MM(rules["trackWidthMm"]))
        netclass.SetClearance(MM(rules["clearanceMm"]))
        netclass.SetViaDiameter(MM(rules["viaDiameterMm"]))
        netclass.SetViaDrill(MM(rules["viaDrillMm"]))
        # Also the sizes an interactive router would start from.
        settings.SetCustomTrackWidth(MM(rules["trackWidthMm"]))
        settings.SetCustomViaSize(MM(rules["viaDiameterMm"]))
        settings.SetCustomViaDrill(MM(rules["viaDrillMm"]))

    def _edge(self, shape: "pcbnew.PCB_SHAPE") -> None:
        shape.SetLayer(pcbnew.Edge_Cuts)
        shape.SetWidth(MM(0.1))
        self.board.Add(shape)

    def outline(self) -> None:
        w, h = self.width, self.height
        r = min(float(self.spec.get("cornerRadiusMm") or 0.0), w / 2.0, h / 2.0)
        if r <= 0:
            rect = pcbnew.PCB_SHAPE(self.board, pcbnew.SHAPE_T_RECT)
            rect.SetStart(self.point(0, h))
            rect.SetEnd(self.point(w, 0))
            self._edge(rect)
            return
        for a, b in (
            ((r, 0), (w - r, 0)),
            ((w, r), (w, h - r)),
            ((w - r, h), (r, h)),
            ((0, h - r), (0, r)),
        ):
            seg = pcbnew.PCB_SHAPE(self.board, pcbnew.SHAPE_T_SEGMENT)
            seg.SetStart(self.point(*a))
            seg.SetEnd(self.point(*b))
            self._edge(seg)
        k = r * (1 - math.sqrt(0.5))
        # start, a point on the arc, end — per corner
        for start, mid, end in (
            ((0, r), (k, k), (r, 0)),
            ((w - r, 0), (w - k, k), (w, r)),
            ((w, h - r), (w - k, h - k), (w - r, h)),
            ((r, h), (k, h - k), (0, h - r)),
        ):
            arc = pcbnew.PCB_SHAPE(self.board, pcbnew.SHAPE_T_ARC)
            arc.SetArcGeometry(self.point(*start), self.point(*mid), self.point(*end))
            self._edge(arc)

    def mounting_holes(self) -> None:
        for index, hole in enumerate(self.spec.get("holes", []), start=1):
            diameter = float(hole["diameterMm"])
            fp = pcbnew.FOOTPRINT(self.board)
            fp.SetReference(f"H{index}")
            fp.SetValue(f"MountingHole_{diameter:g}mm")
            fp.Reference().SetVisible(False)
            fp.Value().SetVisible(False)
            fp.SetAttributes(
                pcbnew.FP_EXCLUDE_FROM_POS_FILES | pcbnew.FP_EXCLUDE_FROM_BOM | pcbnew.FP_BOARD_ONLY
            )
            pad = pcbnew.PAD(fp)
            pad.SetAttribute(pcbnew.PAD_ATTRIB_NPTH)
            pad.SetShape(pcbnew.F_Cu, pcbnew.PAD_SHAPE_CIRCLE)
            pad.SetSize(pcbnew.F_Cu, pcbnew.VECTOR2I(MM(diameter), MM(diameter)))
            pad.SetDrillSize(pcbnew.VECTOR2I(MM(diameter), MM(diameter)))
            pad.SetLayerSet(pcbnew.PAD.UnplatedHoleMask())
            fp.Add(pad)
            self.board.Add(fp)
            fp.SetPosition(self.point(hole["x"], hole["y"]))

    def net(self, name: str) -> "pcbnew.NETINFO_ITEM":
        found = self.nets.get(name)
        if found is None:
            found = pcbnew.NETINFO_ITEM(self.board, name)
            self.board.Add(found)
            self.nets[name] = found
        return found

    # -- footprints --------------------------------------------------------

    def load(self, component: dict) -> None:
        lib, _, name = component["footprint"].partition(":")
        path = os.path.join(self.spec["footprintDir"], f"{lib}.pretty")
        fp = None
        try:
            fp = pcbnew.FootprintLoad(path, name)
        except Exception as err:  # pcbnew raises IOError for a missing library
            self.issues.append(f"{component['ref']}: could not load footprint {component['footprint']}: {err}")
        if fp is None:
            if not any(component["ref"] in issue for issue in self.issues):
                self.issues.append(f"{component['ref']}: footprint {component['footprint']} not found in {path}")
            return
        fp.SetReference(component["ref"])
        fp.SetValue(component.get("value") or name)
        fp.SetFPID(pcbnew.LIB_ID(lib, name))
        if component.get("dnp"):
            fp.SetAttributes(fp.GetAttributes() | pcbnew.FP_DNP)
        self.board.Add(fp)
        fp.SetPosition(pcbnew.VECTOR2I(0, 0))
        pad_nets = component.get("padNets", {})
        for pad in fp.Pads():
            net_name = pad_nets.get(pad.GetNumber())
            if net_name:
                pad.SetNet(self.net(net_name))
        self.footprints[component["ref"]] = fp

    def _layer_box(self, fp: "pcbnew.FOOTPRINT", layers: tuple, pads: bool = False):
        box = None
        for item in fp.GraphicalItems():
            if item.GetLayer() in layers:
                item_box = item.GetBoundingBox()
                if box is None:
                    box = item_box
                else:
                    box.Merge(item_box)
        if pads:
            for pad in fp.Pads():
                pad_box = pad.GetBoundingBox()
                if box is None:
                    box = pad_box
                else:
                    box.Merge(pad_box)
        return box

    def courtyard(self, fp: "pcbnew.FOOTPRINT") -> "pcbnew.BOX2I":
        """The box a part is packed by: its courtyard, with two exceptions.

        No courtyard drawn -> the fabrication outline and copper. A footprint
        that carries a keep-out rule area -> its body: KiCad's RF modules draw
        the courtyard round the *antenna keep-out* (the ESP32-WROOM-32E's is
        48.5 x 41.6 mm round an 18 x 25.5 mm module), and packing by that
        would leave no ordinary board that fits one. The keep-out itself is
        handed to the packer separately (see :meth:`measure`).
        """
        yard = self._layer_box(fp, (pcbnew.F_CrtYd, pcbnew.B_CrtYd))
        body = self._layer_box(fp, (pcbnew.F_Fab, pcbnew.B_Fab), pads=True)
        if yard is None:
            return body if body is not None else fp.GetBoundingBox()
        if body is not None and self.keepout_boxes(fp):
            body.Inflate(MM(0.25))
            return body
        return yard

    def keepout_boxes(self, fp: "pcbnew.FOOTPRINT") -> list:
        return [zone.GetBoundingBox() for zone in fp.Zones() if zone.GetIsRuleArea()]

    def measure(self, fp: "pcbnew.FOOTPRINT", edge: bool = False) -> tuple:
        """What the packer needs, relative to the footprint origin, per rotation.

        Returns ``(boxes, keepouts, outward)``: the packing box; the keep-out
        areas the footprint carries; and, for a part with a keep-out, the
        direction from the body's centre to the keep-out's — the side that
        should face the board edge (an antenna).
        """
        boxes: dict = {}
        keepouts: dict = {}
        outward: dict = {}
        fp.SetPosition(pcbnew.VECTOR2I(0, 0))
        for rotation in (0, 90, 180, 270):
            fp.SetOrientationDegrees(rotation)
            box = self.to_board_box(self.courtyard(fp))
            boxes[rotation] = box
            zones = [self.to_board_box(zone) for zone in self.keepout_boxes(fp)]
            if zones:
                keepouts[rotation] = zones
                zone_cx = sum((z[0] + z[2]) / 2.0 for z in zones) / len(zones)
                zone_cy = sum((z[1] + z[3]) / 2.0 for z in zones) / len(zones)
                direction = (zone_cx - (box[0] + box[2]) / 2.0, zone_cy - (box[1] + box[3]) / 2.0)
                if math.hypot(*direction) > 1.0:
                    outward[rotation] = direction
            elif edge:
                # An edge-mount connector solders at its back and opens at its
                # front: the body's centre is displaced from the pads' towards
                # the mating face. A symmetric part (a vertical header) shows
                # no displacement and takes any edge.
                pads = self._layer_box(fp, (), pads=True)
                if pads is not None:
                    pad_box = self.to_board_box(pads)
                    direction = (
                        (box[0] + box[2]) / 2.0 - (pad_box[0] + pad_box[2]) / 2.0,
                        (box[1] + box[3]) / 2.0 - (pad_box[1] + pad_box[3]) / 2.0,
                    )
                    if math.hypot(*direction) > 0.75:
                        outward[rotation] = direction
        fp.SetOrientationDegrees(0)
        return boxes, keepouts, outward

    def put(self, fp: "pcbnew.FOOTPRINT", x: float, y: float, rotation: float, side: str) -> dict:
        fp.SetPosition(self.point(x, y))
        if side == "bottom" and not fp.IsFlipped():
            fp.Flip(fp.GetPosition(), pcbnew.FLIP_DIRECTION_LEFT_RIGHT)
        fp.SetOrientationDegrees(rotation)
        box = self.to_board_box(self.courtyard(fp), self.ox, self.oy)
        return {
            "ref": fp.GetReference(),
            "x": round(x, 3),
            "y": round(y, 3),
            "rotationDeg": round(float(rotation), 3) % 360,
            "side": side,
            "widthMm": round(box[2] - box[0], 3),
            "heightMm": round(box[3] - box[1], 3),
            "box": [round(v, 3) for v in box],
        }

    def place(self) -> tuple:
        spec = self.spec
        given = spec.get("placements", {})
        placements: list = []
        obstacles: list = []
        centres: dict = {}
        board = Board(
            width=self.width,
            height=self.height,
            corner_radius=float(spec.get("cornerRadiusMm") or 0.0),
            holes=[
                (h["x"], h["y"], h["diameterMm"] / 2.0 + spec["holeKeepoutMm"])
                for h in spec.get("holes", [])
            ],
        )

        bodies: list = []
        edge_refs = {c["ref"] for c in spec["components"] if c.get("edge")}
        for ref, fp in self.footprints.items():
            if ref in given:
                g = given[ref]
                report = self.put(fp, g["x"], g["y"], g.get("rotationDeg", 0.0), g.get("side", "top"))
                box = tuple(report["box"])
                if (
                    box[0] < -0.01
                    or box[1] < -0.01
                    or box[2] > self.width + 0.01
                    or box[3] > self.height + 0.01
                ):
                    self.issues.append(
                        f"{ref}: the given placement puts its courtyard outside the board "
                        f"outline (courtyard x {box[0]:.2f}..{box[2]:.2f}, y {box[1]:.2f}..{box[3]:.2f} "
                        f"on a {self.width:g} x {self.height:g} mm board)"
                    )
                for other in placements:
                    if other["side"] == report["side"] and _overlap(box, tuple(other["box"])):
                        self.issues.append(
                            f"{ref}: the given placement overlaps {other['ref']}'s courtyard"
                        )
                placements.append(report)
                if report["side"] == "top":
                    obstacles.append(box)
                centres[ref] = ((box[0] + box[2]) / 2.0, (box[1] + box[3]) / 2.0)
            else:
                boxes, keepouts, outward = self.measure(fp, edge=ref in edge_refs)
                if keepouts:
                    self.with_keepout.append(ref)
                bodies.append(
                    Body(
                        ref=ref,
                        boxes=boxes,
                        edge=ref in edge_refs,
                        keepouts=keepouts,
                        # Every rotation must agree on a side, or it is not
                        # an "antenna end" and the part is placed normally.
                        outward=outward if len(outward) == 4 else {},
                    )
                )

        board.obstacles = obstacles
        packed = pack(
            board,
            bodies,
            links=spec.get("links", {}),
            fixed_centres=centres,
            clearance=spec["courtyardClearanceMm"],
            edge_margin=spec["edgeMarginMm"],
        )
        for ref, (x, y, rotation) in packed.placed.items():
            placements.append(self.put(self.footprints[ref], x, y, rotation, "top"))
        for ref in packed.unplaced:
            fp = self.footprints.pop(ref)
            box = self.measure(fp)[0][0]
            self.board.Remove(fp)
            self.issues.append(
                f"{ref}: no room on the {self.width:g} x {self.height:g} mm board for its "
                f"{box[2] - box[0]:.1f} x {box[3] - box[1]:.1f} mm courtyard. Enlarge the "
                f"board, give placements (including the bottom side), or use smaller packages"
            )
        for ref in sorted(self.with_keepout):
            if ref in packed.unplaced:
                continue
            x, y, rotation = packed.placed[ref]
            self.issues.append(
                f"note: {ref} carries a keep-out area (antenna clearance); it was placed at "
                f"({x:g}, {y:g}) rotated {rotation} with that side on the board edge and the "
                f"area kept clear of other parts. Copper or holes still inside it show up as "
                f"'items_not_allowed' in DRC"
            )
        for placement in placements:
            placement.pop("box", None)
        placements.sort(key=lambda p: p["ref"])
        return placements, list(packed.unplaced)

    # -- routing -----------------------------------------------------------

    def total_nets(self) -> int:
        counts: dict = {}
        for fp in self.board.GetFootprints():
            for pad in fp.Pads():
                name = pad.GetNetname()
                if name:
                    counts[name] = counts.get(name, 0) + 1
        return sum(1 for count in counts.values() if count >= 2)

    def route(self) -> dict:
        router = self.spec["router"]
        dsn = self.spec["dsnPath"]
        ses = self.spec["sesPath"]
        report = {"attempted": False, "imported": False, "note": None, "seconds": 0.0}
        if not os.path.isfile(router["jar"]):
            report["note"] = f"Freerouting is not installed in this worker ({router['jar']})"
            return report
        try:
            exported = pcbnew.ExportSpecctraDSN(self.board, dsn)
        except Exception as err:
            exported = False
            report["note"] = f"Specctra DSN export failed: {err}"
        if not exported or not os.path.isfile(dsn):
            report["note"] = report["note"] or "Specctra DSN export failed"
            return report

        limit = int(router["timeoutSeconds"])
        soft = max(10, limit - 15)
        command = [
            router["java"],
            "-Djava.awt.headless=true",
            "-jar",
            router["jar"],
            "-de", dsn,
            "-do", ses,
            "-mp", str(router["maxPasses"]),
            "-da",  # no analytics: nothing about a design leaves the worker
            "--gui.enabled=false",
            "--api_server.enabled=false",
            "--logging.file.enabled=false",
            f"--user_data_path={os.path.join(os.path.dirname(dsn), 'freerouting')}",
            f"--router.job_timeout={soft // 3600:02d}:{soft % 3600 // 60:02d}:{soft % 60:02d}",
        ]
        report["attempted"] = True
        started = time.monotonic()
        try:
            proc = subprocess.run(
                command, capture_output=True, text=True, timeout=limit, cwd=os.path.dirname(dsn)
            )
            tail = (proc.stdout or "")[-4000:] + (proc.stderr or "")[-2000:]
            if proc.returncode != 0:
                report["note"] = f"Freerouting exited {proc.returncode}"
        except subprocess.TimeoutExpired as err:
            tail = ((err.stdout or b"")[-4000:]).decode("utf-8", "replace") if isinstance(err.stdout, bytes) else str(err.stdout or "")[-4000:]
            report["note"] = f"Freerouting was stopped at the {limit} s time limit"
        except OSError as err:
            tail = ""
            report["attempted"] = False
            report["note"] = f"Freerouting could not be started: {err}"
        report["seconds"] = round(time.monotonic() - started, 1)
        report["log"] = tail[-3000:]

        if os.path.isfile(ses) and os.path.getsize(ses) > 0:
            try:
                with open(ses, "r", encoding="utf-8") as fh:
                    added = self.add_routes(parse_ses(fh.read()))
                report["imported"] = added > 0
                if added == 0 and report["note"] is None:
                    report["note"] = "the autorouter's session file contains no routes"
            except Exception as err:
                report["note"] = f"reading the Specctra session failed: {err}"
        elif report["note"] is None:
            report["note"] = "Freerouting wrote no session file"
        report["tracks"] = len(self.board.GetTracks())
        return report

    def add_routes(self, session) -> int:
        """Add a session's wires and vias to the board; returns the item count.

        The session is already in KiCad page millimetres (see ses.py).
        """
        rules = self.spec["rules"]
        count = 0
        for wire in session.wires:
            net = self.nets.get(wire.net)
            layer = self.board.GetLayerID(wire.layer)
            if net is None or layer < 0:
                continue
            for start, end in zip(wire.points, wire.points[1:]):
                if start == end:
                    continue
                track = pcbnew.PCB_TRACK(self.board)
                track.SetStart(pcbnew.VECTOR2I(MM(start[0]), MM(start[1])))
                track.SetEnd(pcbnew.VECTOR2I(MM(end[0]), MM(end[1])))
                track.SetWidth(MM(wire.width_mm or rules["trackWidthMm"]))
                track.SetLayer(layer)
                track.SetNet(net)
                self.board.Add(track)
                count += 1
        for item in session.vias:
            net = self.nets.get(item.net)
            if net is None:
                continue
            via = pcbnew.PCB_VIA(self.board)
            via.SetViaType(pcbnew.VIATYPE_THROUGH)
            via.SetLayerPair(pcbnew.F_Cu, pcbnew.B_Cu)
            via.SetPosition(pcbnew.VECTOR2I(MM(item.x), MM(item.y)))
            via.SetWidth(pcbnew.F_Cu, MM(item.diameter_mm or rules["viaDiameterMm"]))
            via.SetDrill(MM(item.drill_mm or rules["viaDrillMm"]))
            via.SetNet(net)
            self.board.Add(via)
            count += 1
        return count


def _overlap(a: tuple, b: tuple) -> bool:
    return a[0] < b[2] and b[0] < a[2] and a[1] < b[3] and b[1] < a[3]


def build(spec: dict) -> dict:
    builder = Builder(spec)
    builder.setup()
    builder.outline()
    builder.mounting_holes()
    for component in spec["components"]:
        builder.load(component)
    load_failed = [c["ref"] for c in spec["components"] if c["ref"] not in builder.footprints]
    placements, unplaced = builder.place()
    unplaced = sorted(set(unplaced) | set(load_failed))
    total_nets = builder.total_nets()

    pcb_path = spec["pcbPath"]
    builder.board.BuildConnectivity()
    pcbnew.SaveBoard(pcb_path, builder.board)

    routing = {"attempted": False, "imported": False, "note": None}
    if spec.get("route"):
        if total_nets == 0:
            routing["note"] = "nothing to route: no net connects two pads"
        else:
            routing = builder.route()
            if routing.get("imported"):
                builder.board.BuildConnectivity()
                pcbnew.SaveBoard(pcb_path, builder.board)

    return {
        "ok": True,
        "issues": builder.issues,
        "placements": placements,
        "unplaced": unplaced,
        "totalNets": total_nets,
        "routing": routing,
        "pcbnew": pcbnew.Version(),
    }


def main() -> None:
    spec_path, report_path = sys.argv[1], sys.argv[2]
    with open(spec_path, "r", encoding="utf-8") as fh:
        spec = json.load(fh)
    try:
        report = build(spec)
    except Exception as err:
        report = {"ok": False, "error": f"{type(err).__name__}: {err}", "traceback": traceback.format_exc()[-4000:]}
    with open(report_path, "w", encoding="utf-8") as fh:
        json.dump(report, fh)
    sys.exit(0 if report.get("ok") else 1)


if __name__ == "__main__":
    main()
