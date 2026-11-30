# SPDX-License-Identifier: AGPL-3.0-or-later
# Copyright (c) 2026 Cascadia PLM LLC

"""``sim.fea`` — linear-static stress on one STEP solid.

The pipeline, all inside the compute child:

1. gmsh reads the STEP and meshes its surfaces. Fixtures and loads are
   matched to faces *on that mesh* — the face nearest each point, or every
   face within ``radiusMm`` — so a point that misses the part is reported
   before any volume meshing or solving is paid for.
2. gmsh meshes the volume with second-order tetrahedra, sized from the
   bounding box unless the payload says otherwise and coarsened until the
   model fits the node cap.
3. A CalculiX deck is written: fixed faces fully constrained, each load's
   total force spread over its faces as a uniform traction (consistent nodal
   forces), optional self-weight along -Z.
4. ``ccx`` runs as a separate program under its own deadline, and the
   ``.frd`` (displacements, nodal stresses) and ``.dat`` (reactions) are read
   back.

Units are mm / N / MPa / tonne, so density is converted from kg/m³ and
gravity is 9810 mm/s².

The parts that are pure arithmetic — face selection, point-to-triangle
distance, mesh sizing, consistent loads, the deck writer, the result parsers
— import neither gmsh nor a CAD kernel, and are what ``tests/`` covers.
"""

from __future__ import annotations

import math
import os
import re
import time
from dataclasses import dataclass, field
from typing import Any, Optional

import numpy as np

from .models import FeaPayload, FeaResult, Vector3
from .sandbox import run_child

# A fixture or load point further than this from every face is a mistake in
# the payload, not a rounding difference.
MAX_POINT_TO_FACE_MM = 2.0
GRAVITY_MM_S2 = 9810.0
# Nodes an automatically sized mesh aims to stay under; an explicit
# meshSizeMm may go up to the cap itself.
AUTO_TARGET_NODES = 60_000

# gmsh element type numbers.
_TRI6 = 9
_TET10 = 11
_TRI3 = 2


# ---------------------------------------------------------------------------
# Pure helpers
# ---------------------------------------------------------------------------


def point_triangle_distances(point: np.ndarray, tris: np.ndarray) -> np.ndarray:
    """Distance from one point to each triangle. ``tris`` is N x 3 x 3.

    Closest-point-on-triangle by region (Ericson, *Real-Time Collision
    Detection* §5.1.5), vectorised over the triangles.
    """
    a, b, c = tris[:, 0], tris[:, 1], tris[:, 2]
    ab, ac, ap = b - a, c - a, point - a
    d1 = np.einsum("ij,ij->i", ab, ap)
    d2 = np.einsum("ij,ij->i", ac, ap)
    bp = point - b
    d3 = np.einsum("ij,ij->i", ab, bp)
    d4 = np.einsum("ij,ij->i", ac, bp)
    cp = point - c
    d5 = np.einsum("ij,ij->i", ab, cp)
    d6 = np.einsum("ij,ij->i", ac, cp)

    vc = d1 * d4 - d3 * d2
    vb = d5 * d2 - d1 * d6
    va = d3 * d6 - d5 * d4

    with np.errstate(divide="ignore", invalid="ignore"):
        denom = va + vb + vc
        v_in = np.where(denom != 0, vb / denom, 0.0)
        w_in = np.where(denom != 0, vc / denom, 0.0)
        closest = a + ab * v_in[:, None] + ac * w_in[:, None]

        # Edge regions, then vertex regions (later assignments win, matching
        # the order of the scalar algorithm read backwards).
        t_bc = np.where((d4 - d3) + (d5 - d6) != 0, (d4 - d3) / ((d4 - d3) + (d5 - d6)), 0.0)
        on_bc = (va <= 0) & ((d4 - d3) >= 0) & ((d5 - d6) >= 0)
        closest = np.where(on_bc[:, None], b + (c - b) * t_bc[:, None], closest)

        t_ac = np.where(d2 - d6 != 0, d2 / (d2 - d6), 0.0)
        on_ac = (vb <= 0) & (d2 >= 0) & (d6 <= 0)
        closest = np.where(on_ac[:, None], a + ac * t_ac[:, None], closest)

        t_ab = np.where(d1 - d3 != 0, d1 / (d1 - d3), 0.0)
        on_ab = (vc <= 0) & (d1 >= 0) & (d3 <= 0)
        closest = np.where(on_ab[:, None], a + ab * t_ab[:, None], closest)

    at_c = (d6 >= 0) & (d5 <= d6)
    closest = np.where(at_c[:, None], c, closest)
    at_b = (d3 >= 0) & (d4 <= d3)
    closest = np.where(at_b[:, None], b, closest)
    at_a = (d1 <= 0) & (d2 <= 0)
    closest = np.where(at_a[:, None], a, closest)

    return np.linalg.norm(closest - point, axis=1)


def select_faces(
    distances: list[float],
    areas: list[float],
    radius_mm: Optional[float],
    what: str,
    max_distance: float = MAX_POINT_TO_FACE_MM,
) -> tuple[list[int], Optional[str]]:
    """Which faces a fixture or load point picks: (indices, issue).

    Without a radius: the nearest face — and when the point sits on an edge
    or a corner, where several faces are equally near, the largest of them.
    With a radius: every face within it. Either way the nearest face must be
    within ``max_distance`` of the point, or nothing is selected and the
    issue says how far off it was.
    """
    if not distances:
        return [], f"{what}: the part has no faces"
    nearest = min(distances)
    if nearest > max_distance:
        return [], (
            f"{what} is {nearest:.2f} mm from the nearest face (more than "
            f"{max_distance:g} mm): it does not touch the part. Give a point on "
            "the face meant, in the part's own coordinates."
        )
    if radius_mm is not None:
        reach = max(radius_mm, nearest)
        return [i for i, d in enumerate(distances) if d <= reach + 1e-9], None
    tied = [i for i, d in enumerate(distances) if d <= nearest + 1e-6]
    return [max(tied, key=lambda i: (areas[i], -i))], None


def estimate_nodes(volume_mm3: float, area_mm2: float, size_mm: float) -> float:
    """Rough node count of a second-order tet mesh at an element size.

    Calibrated on gmsh's Delaunay mesher: a tet of nominal edge s fills about
    0.2 s³, a second-order mesh carries about 1.4 nodes per tet, and each
    surface triangle adds about one more. The surface term is what keeps
    thin-walled parts, where the volume term alone undercounts, in range.
    It is an estimate — the mesh is counted after it is made, and coarsened
    again if it still exceeds the cap.
    """
    tets = volume_mm3 / (0.2 * size_mm**3)
    surface_tris = area_mm2 / (size_mm**2 * math.sqrt(3.0) / 4.0)
    return 1.4 * tets + 1.0 * surface_tris


def choose_mesh_size(
    diagonal_mm: float,
    volume_mm3: float,
    area_mm2: float,
    requested_mm: Optional[float],
    max_nodes: int,
) -> float:
    """Element size: the payload's, or 1/40 of the bounding-box diagonal —
    raised until the estimated model fits its node budget."""
    if requested_mm is not None and requested_mm > 0:
        size, budget = float(requested_mm), float(max_nodes) * 0.8
    else:
        size, budget = diagonal_mm / 40.0, float(min(AUTO_TARGET_NODES, max_nodes))
    size = max(size, diagonal_mm / 2000.0, 1e-3)
    for _ in range(60):
        if estimate_nodes(volume_mm3, area_mm2, size) <= budget:
            break
        size *= 1.1
    return size


def consistent_face_loads(
    tris: np.ndarray, coords: dict[int, np.ndarray], force: np.ndarray
) -> tuple[dict[int, np.ndarray], float]:
    """Nodal forces equivalent to ``force`` spread as a uniform traction over
    six-node triangles (N x 6 node tags: three corners, then the mid-sides).

    For a quadratic triangle under uniform traction the consistent load puts
    nothing on the corners and a third of the element's share on each
    mid-side node. Returns ({node: force vector}, total area); the nodal
    forces sum to ``force`` exactly.
    """
    areas = np.empty(len(tris))
    for i, tri in enumerate(tris):
        a, b, c = coords[int(tri[0])], coords[int(tri[1])], coords[int(tri[2])]
        areas[i] = 0.5 * float(np.linalg.norm(np.cross(b - a, c - a)))
    total = float(areas.sum())
    loads: dict[int, np.ndarray] = {}
    if total <= 0.0:
        return loads, 0.0
    for tri, area in zip(tris, areas):
        share = force * (area / total) / 3.0
        for node in tri[3:6]:
            key = int(node)
            loads[key] = loads.get(key, np.zeros(3)) + share
    return loads, total


def von_mises(stress: np.ndarray) -> np.ndarray:
    """Von Mises stress from N x 6 components (xx, yy, zz, xy, yz, zx)."""
    sxx, syy, szz, sxy, syz, szx = (stress[:, i] for i in range(6))
    return np.sqrt(
        0.5 * ((sxx - syy) ** 2 + (syy - szz) ** 2 + (szz - sxx) ** 2)
        + 3.0 * (sxy**2 + syz**2 + szx**2)
    )


def write_ccx_deck(
    *,
    node_ids: np.ndarray,
    node_xyz: np.ndarray,
    element_ids: np.ndarray,
    element_nodes: np.ndarray,
    fixed_nodes: list[int],
    nodal_loads: dict[int, np.ndarray],
    youngs_mpa: float,
    poisson: float,
    density_kg_m3: float,
    gravity: bool,
    iterative: bool = False,
) -> str:
    """A CalculiX input deck for one linear static step.

    ``element_nodes`` is N x 10 in CalculiX's C3D10 order (see
    :func:`gmsh_tet10_to_ccx`).
    """
    out: list[str] = ["*HEADING", "Cascadia sim.fea — linear static", "*NODE, NSET=NALL"]
    for tag, (x, y, z) in zip(node_ids, node_xyz):
        out.append(f"{int(tag)}, {x:.9e}, {y:.9e}, {z:.9e}")

    out.append("*ELEMENT, TYPE=C3D10, ELSET=EALL")
    for tag, nodes in zip(element_ids, element_nodes):
        out.append(f"{int(tag)}, " + ", ".join(str(int(n)) for n in nodes))

    out.append("*NSET, NSET=NFIX")
    ordered = sorted(set(int(n) for n in fixed_nodes))
    for start in range(0, len(ordered), 10):
        out.append(", ".join(str(n) for n in ordered[start:start + 10]))

    out.extend(
        [
            "*BOUNDARY",
            "NFIX, 1, 3",
            "*MATERIAL, NAME=MAT",
            "*ELASTIC",
            f"{youngs_mpa:.9e}, {poisson:.6f}",
            "*DENSITY",
            # kg/m³ -> tonne/mm³, the mass unit of an N-mm-MPa system.
            f"{density_kg_m3 * 1e-12:.9e}",
            "*SOLID SECTION, ELSET=EALL, MATERIAL=MAT",
            "*STEP",
            "*STATIC, SOLVER=ITERATIVE CHOLESKY" if iterative else "*STATIC",
        ]
    )
    if nodal_loads:
        out.append("*CLOAD")
        for node in sorted(nodal_loads):
            for dof, value in enumerate(nodal_loads[node], start=1):
                if value != 0.0:
                    out.append(f"{node}, {dof}, {float(value):.9e}")
    if gravity:
        out.extend(["*DLOAD", f"EALL, GRAV, {GRAVITY_MM_S2:.1f}, 0., 0., -1."])
    out.extend(
        [
            "*NODE FILE",
            "U",
            "*EL FILE",
            "S",
            "*NODE PRINT, NSET=NFIX, TOTALS=ONLY",
            "RF",
            "*END STEP",
        ]
    )
    return "\n".join(out) + "\n"


def gmsh_tet10_to_ccx(nodes: np.ndarray) -> np.ndarray:
    """Reorder N x 10 tet connectivity from gmsh's node order to CalculiX's.

    Both list the four corners, then mid-sides 0-1, 1-2, 2-0, 0-3; they
    differ in the last two: gmsh has 2-3 then 1-3, CalculiX 1-3 then 2-3.
    """
    return nodes[:, [0, 1, 2, 3, 4, 5, 6, 7, 9, 8]]


@dataclass
class FrdResults:
    node_ids: np.ndarray = field(default_factory=lambda: np.zeros(0, dtype=int))
    coords: np.ndarray = field(default_factory=lambda: np.zeros((0, 3)))
    disp_ids: np.ndarray = field(default_factory=lambda: np.zeros(0, dtype=int))
    disp: np.ndarray = field(default_factory=lambda: np.zeros((0, 3)))
    stress_ids: np.ndarray = field(default_factory=lambda: np.zeros(0, dtype=int))
    stress: np.ndarray = field(default_factory=lambda: np.zeros((0, 6)))


def _frd_floats(line: str, start: int, count: int) -> list[float]:
    """``count`` 12-character fields from a fixed-format .frd line. Fixed
    width matters: adjacent negative numbers have no space between them."""
    values: list[float] = []
    for i in range(count):
        chunk = line[start + 12 * i:start + 12 * (i + 1)].strip()
        if not chunk:
            break
        try:
            values.append(float(chunk))
        except ValueError:
            # Fortran drops the E from three-digit exponents: 1.0-100.
            fixed = re.sub(r"(?<=\d)([+-]\d{3})$", r"E\1", chunk)
            try:
                values.append(float(fixed))
            except ValueError:
                values.append(float("nan"))
    return values


def parse_frd(text: str) -> FrdResults:
    """Nodes, displacements and nodal stresses from a CalculiX ASCII .frd."""
    results = FrdResults()
    node_ids: list[int] = []
    coords: list[list[float]] = []
    blocks: dict[str, tuple[list[int], list[list[float]]]] = {}

    mode: Optional[str] = None  # "nodes" | block name | None
    width = 0
    for line in text.splitlines():
        key = line[:6]
        if line.startswith("    2C"):
            mode = "nodes"
            continue
        if line.startswith(" -4"):
            name = line[5:13].strip().upper()
            if name in ("DISP", "STRESS"):
                mode = name
                width = 3 if name == "DISP" else 6
                blocks[name] = ([], [])
            else:
                mode = None
            continue
        if line.startswith(" -3"):
            mode = None
            continue
        if not key.startswith(" -1") or mode is None:
            continue
        try:
            node = int(line[3:13])
        except ValueError:
            continue
        if mode == "nodes":
            values = _frd_floats(line, 13, 3)
            if len(values) == 3:
                node_ids.append(node)
                coords.append(values)
        else:
            values = _frd_floats(line, 13, width)
            if len(values) == width:
                blocks[mode][0].append(node)
                blocks[mode][1].append(values)

    results.node_ids = np.array(node_ids, dtype=int)
    results.coords = np.array(coords, dtype=float).reshape(-1, 3)
    if "DISP" in blocks:
        results.disp_ids = np.array(blocks["DISP"][0], dtype=int)
        results.disp = np.array(blocks["DISP"][1], dtype=float).reshape(-1, 3)
    if "STRESS" in blocks:
        results.stress_ids = np.array(blocks["STRESS"][0], dtype=int)
        results.stress = np.array(blocks["STRESS"][1], dtype=float).reshape(-1, 6)
    return results


_NUMBER = r"[-+]?\d+\.?\d*(?:[eE][-+]?\d+)?"
_TOTAL_FORCE = re.compile(
    rf"total force \(fx,fy,fz\) for set \S+.*?\n\s*\n?\s*({_NUMBER})\s+({_NUMBER})\s+({_NUMBER})",
    re.IGNORECASE | re.DOTALL,
)


def parse_dat_total_force(text: str) -> Optional[tuple[float, float, float]]:
    """The summed reaction force CalculiX prints for ``*NODE PRINT, TOTALS=ONLY``."""
    match = _TOTAL_FORCE.search(text)
    if not match:
        return None
    return float(match.group(1)), float(match.group(2)), float(match.group(3))


def first_ccx_error(log: str) -> Optional[str]:
    """The first ``*ERROR`` CalculiX printed, with the line after it."""
    lines = log.splitlines()
    for i, line in enumerate(lines):
        if "*ERROR" in line:
            follow = lines[i + 1].strip() if i + 1 < len(lines) else ""
            return (line.strip() + (" " + follow if follow else ""))[:300]
    return None


# ---------------------------------------------------------------------------
# Meshing and solving (compute child only)
# ---------------------------------------------------------------------------


@dataclass
class FeaOptions:
    max_nodes: int = 150_000
    threads: int = 4
    budget_s: float = 780.0
    capture_chars: int = 8000
    # Above this many nodes the iterative solver (ITERATIVE CHOLESKY) is used
    # instead of the direct one. Off by default: measured on a slender beam,
    # the direct solver took 35 s at 109k nodes and balanced the reactions
    # exactly, while the iterative one took 50 s at 86k and left a 0.5%
    # residual. It is here for bulky parts on a machine short of memory.
    iterative_above_nodes: int = 10**9


def _xyz(v: Vector3) -> np.ndarray:
    return np.array([v.x, v.y, v.z], dtype=float)


def compute_fea(
    payload: FeaPayload, step_path: Optional[str], work_dir: str, options: FeaOptions
) -> tuple[FeaResult, dict[str, Any]]:
    """Mesh, solve and summarise. Returns (result, report detail)."""
    started = time.monotonic()
    issues: list[str] = []
    detail: dict[str, Any] = {"material": payload.material.model_dump()}

    def done(result: FeaResult) -> tuple[FeaResult, dict[str, Any]]:
        result.runSeconds = round(time.monotonic() - started, 2)
        return result, detail

    material = payload.material
    if material.youngsModulusMPa <= 0 or material.yieldStrengthMPa <= 0 or material.densityKgM3 <= 0:
        issues.append("material: youngsModulusMPa, yieldStrengthMPa and densityKgM3 must be positive")
    if not 0.0 <= material.poissonRatio < 0.5:
        issues.append("material: poissonRatio must be at least 0 and below 0.5")
    if not payload.fixtures:
        issues.append(
            "no fixtures: the part is free to move, so there is nothing to solve. "
            "Fix at least one face (where it bolts or bonds to its neighbour)."
        )
    if not payload.loads and not payload.gravity:
        issues.append("no loads and no gravity: there is nothing to solve")
    for i, load in enumerate(payload.loads):
        if float(np.linalg.norm(_xyz(load.force))) == 0.0:
            issues.append(f"load {i + 1}: the force is zero")
    if not step_path:
        issues.append(f"STEP file {payload.stepFileId} was not found")
    if issues:
        return done(FeaResult(ok=False, issues=issues))

    import gmsh  # noqa: PLC0415 — only the compute child loads the mesher

    gmsh.initialize(readConfigFiles=False, interruptible=False)
    try:
        gmsh.option.setNumber("General.Terminal", 0)
        gmsh.option.setNumber("General.NumThreads", max(1, options.threads))
        gmsh.option.setString("Geometry.OCCTargetUnit", "MM")
        gmsh.model.add("fea")
        try:
            gmsh.model.occ.importShapes(step_path)
            gmsh.model.occ.synchronize()
        except Exception as exc:
            return done(FeaResult(ok=False, issues=[f"the STEP file could not be read: {exc}"]))

        volumes = [tag for _, tag in gmsh.model.getEntities(3)]
        surfaces = [tag for _, tag in gmsh.model.getEntities(2)]
        if not volumes:
            return done(
                FeaResult(
                    ok=False,
                    issues=["the STEP file contains no solid (surfaces only); FEA needs a closed solid"],
                )
            )
        if len(volumes) > 1:
            # Separate bodies would be meshed without shared nodes: each would
            # need its own fixtures, and the unfixed ones are a singular model.
            return done(
                FeaResult(
                    ok=False,
                    issues=[
                        f"the STEP file contains {len(volumes)} separate solids; FEA runs "
                        "on one connected solid. Fuse the bodies in the part script, or "
                        "analyse each part's STEP on its own."
                    ],
                )
            )

        xmin, ymin, zmin, xmax, ymax, zmax = gmsh.model.getBoundingBox(-1, -1)
        diagonal = math.dist((xmin, ymin, zmin), (xmax, ymax, zmax))
        volume = float(sum(gmsh.model.occ.getMass(3, tag) for tag in volumes))
        area = float(sum(gmsh.model.occ.getMass(2, tag) for tag in surfaces))
        if diagonal <= 0 or volume <= 0:
            return done(FeaResult(ok=False, issues=["the solid has no volume"]))
        detail["geometry"] = {
            "boundingBox": [xmin, ymin, zmin, xmax, ymax, zmax],
            "volumeMm3": volume,
            "surfaceAreaMm2": area,
            "faceCount": len(surfaces),
        }

        size = choose_mesh_size(diagonal, volume, area, payload.meshSizeMm, options.max_nodes)

        # Delaunay first: it is the fastest and gives the best elements. It is
        # also the one that gives up on a boundary it cannot recover ("PLC
        # Error: a segment and a facet intersect"), which printed enclosures
        # with thin ribs and vents provoke; `algorithm_3d` is switched by the
        # fallbacks below.
        algorithm_3d = {"value": 1}

        def configure(size_mm: float, straight: bool) -> None:
            gmsh.option.setNumber("Mesh.MeshSizeMax", size_mm)
            gmsh.option.setNumber("Mesh.MeshSizeMin", size_mm / 4.0)
            # Elements per full circle on curved faces: refines holes and
            # fillets, where the stress concentrates, down to MeshSizeMin.
            gmsh.option.setNumber("Mesh.MeshSizeFromCurvature", 12)
            gmsh.option.setNumber("Mesh.Algorithm3D", algorithm_3d["value"])
            gmsh.option.setNumber("Mesh.Optimize", 1)
            gmsh.option.setNumber("Mesh.SecondOrderLinear", 1 if straight else 0)
            gmsh.option.setNumber("Mesh.ElementOrder", 1)

        # --- surface mesh, then face selection --------------------------------
        configure(size, straight=False)
        try:
            gmsh.model.mesh.generate(2)
        except Exception as exc:
            return done(
                FeaResult(
                    ok=False,
                    issues=[
                        f"surface meshing failed ({_short(exc)}). The solid is probably "
                        "not watertight or has degenerate faces; rebuild it as one valid "
                        "solid (fuse, then removeSplitter/clean)."
                    ],
                )
            )

        node_tags, node_xyz, _ = gmsh.model.mesh.getNodes()
        lookup = dict(zip((int(t) for t in node_tags), np.asarray(node_xyz).reshape(-1, 3)))
        face_tris: list[np.ndarray] = []
        face_areas: list[float] = []
        for tag in surfaces:
            _, conn = gmsh.model.mesh.getElementsByType(_TRI3, tag)
            conn = np.asarray(conn, dtype=np.int64).reshape(-1, 3)
            tris = (
                np.array([[lookup[int(n)] for n in tri] for tri in conn])
                if len(conn)
                else np.zeros((0, 3, 3))
            )
            face_tris.append(tris)
            face_areas.append(float(gmsh.model.occ.getMass(2, tag)))

        def pick(point: Vector3, radius: Optional[float], what: str) -> tuple[list[int], list[float]]:
            p = _xyz(point)
            distances = [
                float(point_triangle_distances(p, tris).min()) if len(tris) else math.inf
                for tris in face_tris
            ]
            chosen, issue = select_faces(distances, face_areas, radius, what)
            if issue:
                issues.append(issue)
            return chosen, distances

        fixed_faces: set[int] = set()
        fixture_detail = []
        for i, fixture in enumerate(payload.fixtures):
            chosen, distances = pick(
                fixture.point, fixture.radiusMm,
                f"fixture {i + 1} at ({fixture.point.x:g}, {fixture.point.y:g}, {fixture.point.z:g})",
            )
            fixed_faces.update(chosen)
            fixture_detail.append(_face_detail(chosen, distances, face_areas, surfaces))
        load_faces: list[list[int]] = []
        load_detail = []
        for i, load in enumerate(payload.loads):
            chosen, distances = pick(
                load.point, load.radiusMm,
                f"load {i + 1} at ({load.point.x:g}, {load.point.y:g}, {load.point.z:g})",
            )
            load_faces.append(chosen)
            load_detail.append(_face_detail(chosen, distances, face_areas, surfaces))
            overlap = fixed_faces.intersection(chosen)
            if chosen and overlap and len(overlap) == len(chosen):
                issues.append(
                    f"load {i + 1} lands only on a fixed face, so it would go straight "
                    "into the support and stress nothing. Apply it to a different face."
                )
        detail["fixtures"] = fixture_detail
        detail["loads"] = load_detail

        loaded_faces = {f for faces in load_faces for f in faces}
        if issues:
            return done(
                FeaResult(
                    ok=False, issues=issues,
                    fixedFaces=len(fixed_faces), loadedFaces=len(loaded_faces),
                )
            )

        # --- volume mesh, within the node cap ----------------------------------
        straight = False
        attempt_log = []
        for attempt in range(4):
            failure = None
            gmsh.logger.start()
            try:
                if attempt:
                    gmsh.model.mesh.clear()
                    configure(size, straight)
                    gmsh.model.mesh.generate(2)
                gmsh.model.mesh.generate(3)
                gmsh.model.mesh.setOrder(2)
            except Exception as exc:
                failure = exc
            if failure is not None:
                # Before calling the solid unmeshable, try what usually gets
                # past a boundary-recovery failure: another tetrahedraliser
                # (HXT, then frontal), then a finer surface mesh under each.
                for algorithm, factor in ((10, 1.0), (4, 1.0), (1, 0.6), (10, 0.6), (4, 0.4)):
                    try:
                        algorithm_3d["value"] = algorithm
                        gmsh.model.mesh.clear()
                        configure(size * factor, straight)
                        gmsh.model.mesh.generate(2)
                        gmsh.model.mesh.generate(3)
                        gmsh.model.mesh.setOrder(2)
                        # The frontal mesher gives up without raising.
                        filled, _ = gmsh.model.mesh.getElementsByType(_TET10)
                        if len(filled) == 0:
                            continue
                    except Exception as exc:
                        failure = exc
                        continue
                    size *= factor
                    attempt_log.append({"fallback": {"algorithm3D": algorithm, "sizeFactor": factor}})
                    failure = None
                    break
            mesher_log = gmsh.logger.get()
            gmsh.logger.stop()
            if failure is not None:
                exc = failure
                defect = _mesh_defect_point(mesher_log)
                where = (
                    f" The mesher located the defect at ({defect.x:g}, {defect.y:g}, {defect.z:g}) mm"
                    " in the part's own coordinates."
                    if defect is not None
                    else ""
                )
                return done(
                    FeaResult(
                        ok=False,
                        meshable=False,
                        meshDefectAt=defect,
                        issues=[
                            f"The solid cannot be meshed ({_short(exc)}), with three meshers and "
                            f"element sizes down to {size * 0.4:.2f} mm.{where} This is a defect "
                            "of the geometry, not of the load case: faces that meet along a "
                            "line or at a point with no material between them (a boss tangent "
                            "to a wall, two features sharing only an edge), or a "
                            "self-intersection. Features must overlap by real volume where "
                            "they join, or be clearly separate."
                        ],
                        fixedFaces=len(fixed_faces), loadedFaces=len(loaded_faces),
                    )
                )
            tet_tags, tet_conn = gmsh.model.mesh.getElementsByType(_TET10)
            tet_conn = np.asarray(tet_conn, dtype=np.int64).reshape(-1, 10)
            used = np.unique(tet_conn)
            attempt_log.append({"meshSizeMm": size, "nodes": int(len(used)), "elements": int(len(tet_tags))})
            if len(tet_tags) == 0:
                return done(
                    FeaResult(
                        ok=False,
                        issues=["volume meshing produced no elements; the solid may be degenerate"],
                        fixedFaces=len(fixed_faces), loadedFaces=len(loaded_faces),
                    )
                )
            if len(used) > options.max_nodes:
                # Node count goes as 1/size³ at worst; step past the cap.
                size *= (len(used) / options.max_nodes) ** (1.0 / 3.0) * 1.15
                continue
            if not straight:
                # Curving the mid-side nodes onto the CAD surface can fold an
                # element inside out on tight radii; fall back to straight
                # edges rather than hand the solver a negative Jacobian.
                quality = gmsh.model.mesh.getElementQualities(list(tet_tags), "minSJ")
                if len(quality) and float(np.min(quality)) <= 0.02:
                    straight = True
                    continue
            break
        else:
            return done(
                FeaResult(
                    ok=False,
                    issues=[
                        f"the mesh could not be brought under {options.max_nodes} nodes "
                        "with valid elements; pass a larger meshSizeMm or simplify the part"
                    ],
                    fixedFaces=len(fixed_faces), loadedFaces=len(loaded_faces),
                )
            )
        detail["mesh"] = {"attempts": attempt_log, "straightSided": straight}

        node_tags, node_xyz, _ = gmsh.model.mesh.getNodes()
        node_tags = np.asarray(node_tags, dtype=np.int64)
        node_xyz = np.asarray(node_xyz, dtype=float).reshape(-1, 3)
        keep = np.isin(node_tags, used)
        node_tags, node_xyz = node_tags[keep], node_xyz[keep]
        lookup = dict(zip((int(t) for t in node_tags), node_xyz))

        fixed_nodes: set[int] = set()
        for index in fixed_faces:
            tags, _, _ = gmsh.model.mesh.getNodes(2, surfaces[index], includeBoundary=True)
            fixed_nodes.update(int(t) for t in tags)
        fixed_nodes &= set(lookup)

        nodal_loads: dict[int, np.ndarray] = {}
        applied = np.zeros(3)
        for load, faces in zip(payload.loads, load_faces):
            conn_parts = []
            for index in faces:
                _, conn = gmsh.model.mesh.getElementsByType(_TRI6, surfaces[index])
                conn_parts.append(np.asarray(conn, dtype=np.int64).reshape(-1, 6))
            tris = np.vstack(conn_parts) if conn_parts else np.zeros((0, 6), dtype=np.int64)
            force = _xyz(load.force)
            loads, _ = consistent_face_loads(tris, lookup, force)
            for node, vector in loads.items():
                nodal_loads[node] = nodal_loads.get(node, np.zeros(3)) + vector
            applied += force
        # A node that is both fixed and loaded carries its load straight into
        # the support; CalculiX would reject the conflicting definition.
        for node in fixed_nodes.intersection(nodal_loads):
            del nodal_loads[node]
        element_ids = np.asarray(tet_tags, dtype=np.int64)
        element_nodes = gmsh_tet10_to_ccx(tet_conn)
    finally:
        gmsh.finalize()

    if len(fixed_nodes) < 3:
        return done(
            FeaResult(
                ok=False,
                issues=["the fixed faces carry fewer than three nodes; the part is not restrained"],
                fixedFaces=len(fixed_faces), loadedFaces=len(loaded_faces),
            )
        )

    # --- solve -----------------------------------------------------------------
    iterative = len(node_tags) > options.iterative_above_nodes
    deck = write_ccx_deck(
        node_ids=node_tags, node_xyz=node_xyz,
        element_ids=element_ids, element_nodes=element_nodes,
        fixed_nodes=sorted(fixed_nodes), nodal_loads=nodal_loads,
        youngs_mpa=material.youngsModulusMPa, poisson=material.poissonRatio,
        density_kg_m3=material.densityKgM3, gravity=bool(payload.gravity),
        iterative=iterative,
    )
    with open(os.path.join(work_dir, "fea.inp"), "w", encoding="utf-8") as fh:
        fh.write(deck)

    remaining = options.budget_s - (time.monotonic() - started) - 15.0
    if remaining < 10.0:
        return done(
            FeaResult(
                ok=False,
                issues=["meshing used the whole time budget; pass a larger meshSizeMm"],
                nodeCount=int(len(node_tags)), elementCount=int(len(element_ids)),
                fixedFaces=len(fixed_faces), loadedFaces=len(loaded_faces),
                meshSizeMm=round(size, 4),
            )
        )
    threads = str(max(1, options.threads))
    solve_started = time.monotonic()
    outcome = run_child(
        ["ccx", "-i", "fea"],
        work_dir=work_dir,
        timeout_s=remaining,
        env_extra={
            "OMP_NUM_THREADS": threads,
            "CCX_NPROC_EQUATION_SOLVER": threads,
            "CCX_NPROC_RESULTS": threads,
            "CCX_NPROC_STIFFNESS": threads,
        },
        file_mb=2048,
        capture_chars=options.capture_chars,
    )
    detail["solver"] = {
        "program": "CalculiX ccx",
        "iterative": iterative,
        "seconds": round(time.monotonic() - solve_started, 2),
        "exitCode": outcome.returncode,
    }
    if outcome.spawn_error:
        raise RuntimeError(f"ccx could not be started: {outcome.spawn_error}")

    base = FeaResult(
        ok=False,
        nodeCount=int(len(node_tags)), elementCount=int(len(element_ids)),
        fixedFaces=len(fixed_faces), loadedFaces=len(loaded_faces),
        meshSizeMm=round(size, 4),
    )
    solver_log = outcome.stdout + "\n" + outcome.stderr
    if outcome.timed_out:
        base.issues = [
            f"the solver exceeded its {remaining:.0f}s budget on {len(node_tags)} nodes "
            "and was stopped; pass a larger meshSizeMm"
        ]
        return done(base)

    frd_path = os.path.join(work_dir, "fea.frd")
    frd = FrdResults()
    if os.path.exists(frd_path):
        with open(frd_path, "r", encoding="utf-8", errors="replace") as fh:
            frd = parse_frd(fh.read())
    error = first_ccx_error(solver_log)
    if len(frd.disp) == 0 or len(frd.stress) == 0 or not np.isfinite(frd.disp).all() \
            or not np.isfinite(frd.stress).all():
        base.issues = [
            "the solver did not converge to a solution"
            + (f": {error}" if error else f" (exit status {outcome.returncode})")
            + ". This usually means the part is not fully restrained by its fixtures, "
            "or the mesh has invalid elements."
        ]
        detail["solver"]["logTail"] = solver_log[-2000:]
        return done(base)

    magnitude = np.linalg.norm(frd.disp, axis=1)
    peak_disp = int(np.argmax(magnitude))
    mises = von_mises(frd.stress)
    peak_stress = int(np.argmax(mises))
    max_disp = float(magnitude[peak_disp])
    max_mises = float(mises[peak_stress])

    if max_disp > diagonal:
        base.issues = [
            f"the solution is not physical: a displacement of {max_disp:.3g} mm on a "
            f"part {diagonal:.0f} mm across. The fixtures do not restrain the part, or "
            "the load is orders of magnitude too large (forces are newtons)."
        ]
        return done(base)

    result = base
    result.maxVonMisesMPa = round(max_mises, 4)
    result.maxDisplacementMm = round(max_disp, 6)
    result.safetyFactor = round(material.yieldStrengthMPa / max_mises, 3) if max_mises > 0 else None
    result.maxDisplacementAt = _locate(lookup, int(frd.disp_ids[peak_disp]))
    result.maxVonMisesAt = _locate(lookup, int(frd.stress_ids[peak_stress]))

    dat_path = os.path.join(work_dir, "fea.dat")
    if os.path.exists(dat_path):
        with open(dat_path, "r", encoding="utf-8", errors="replace") as fh:
            reaction = parse_dat_total_force(fh.read())
        if reaction:
            result.reactionForceN = Vector3(
                x=round(reaction[0], 4), y=round(reaction[1], 4), z=round(reaction[2], 4)
            )
            weight = (
                volume * material.densityKgM3 * 1e-12 * GRAVITY_MM_S2 if payload.gravity else 0.0
            )
            expected = applied + np.array([0.0, 0.0, -weight])
            residual = float(np.linalg.norm(np.array(reaction) + expected))
            scale = float(np.linalg.norm(expected))
            detail["equilibrium"] = {"appliedN": expected.tolist(), "residualN": residual}
            if scale > 0 and residual > 0.02 * scale + 1e-6:
                issues.append(
                    f"the reactions ({reaction[0]:.3g}, {reaction[1]:.3g}, {reaction[2]:.3g}) N "
                    "do not balance the applied load; part of a load fell on a fixed face"
                )

    if max_mises >= material.yieldStrengthMPa:
        issues.append(
            f"peak von Mises stress {max_mises:.1f} MPa exceeds the yield strength "
            f"{material.yieldStrengthMPa:g} MPa of {material.name} (safety factor "
            f"{material.yieldStrengthMPa / max_mises:.2f}) near "
            f"({result.maxVonMisesAt.x:.1f}, {result.maxVonMisesAt.y:.1f}, "
            f"{result.maxVonMisesAt.z:.1f}). Thicken that section, add a fillet or rib, "
            "or choose a stronger material."
        )
    if max_disp > 0.1 * diagonal:
        issues.append(
            f"the peak displacement {max_disp:.2f} mm is more than a tenth of the part's "
            "size: a linear analysis is no longer accurate, and the part is very flexible"
        )

    result.issues = issues
    result.ok = not issues
    return done(result)


_DEFECT_POINT = re.compile(
    r"intersect at point \(\s*([-+0-9.eE]+)\s*,\s*([-+0-9.eE]+)\s*,\s*([-+0-9.eE]+)\s*\)"
)


def _mesh_defect_point(log: list) -> Optional[Vector3]:
    """The first point at which the mesher said the boundary intersects itself."""
    for line in log:
        match = _DEFECT_POINT.search(str(line))
        if match:
            try:
                return Vector3(x=float(match.group(1)), y=float(match.group(2)), z=float(match.group(3)))
            except ValueError:
                return None
    return None


def _short(exc: Exception) -> str:
    return str(exc).strip().splitlines()[-1][:200] if str(exc).strip() else type(exc).__name__


def _locate(lookup: dict[int, np.ndarray], node: int) -> Optional[Vector3]:
    xyz = lookup.get(node)
    if xyz is None:
        return None
    return Vector3(x=round(float(xyz[0]), 3), y=round(float(xyz[1]), 3), z=round(float(xyz[2]), 3))


def _face_detail(
    chosen: list[int], distances: list[float], areas: list[float], surfaces: list[int]
) -> list[dict[str, Any]]:
    return [
        {
            "surface": int(surfaces[i]),
            "areaMm2": round(areas[i], 3),
            "distanceMm": round(distances[i], 4),
        }
        for i in chosen
    ]
