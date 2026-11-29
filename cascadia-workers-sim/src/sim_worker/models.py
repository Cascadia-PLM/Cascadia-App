# SPDX-License-Identifier: AGPL-3.0-or-later
# Copyright (c) 2026 Cascadia PLM LLC

"""Pydantic models for job payloads and results.

Field names are camelCase because these are the JSON shapes the TypeScript
side declares in
``cascadia-design-engine/src/jobs/definitions/simulation/types.ts``; the two
must agree byte for byte. Results are stored with
``model_dump(exclude_none=True)``: the zod schemas declare optional fields,
which admit "absent" and not JSON null.

Units throughout: millimetres, newtons, megapascals, kilograms, degrees.
"""

from __future__ import annotations

from typing import Literal, Optional

from pydantic import BaseModel, Field

# Row shapes live in the shared workers package (JOBS-8).
from cascadia_worker_common.models import JobRecord  # noqa: F401

# ---------------------------------------------------------------------------
# Shared shapes
# ---------------------------------------------------------------------------


class Vector3(BaseModel):
    x: float
    y: float
    z: float


class Point2(BaseModel):
    x: float
    y: float


class PlacementTransform(BaseModel):
    """Rotate about the GLOBAL X, then Y, then Z axes through the origin
    (degrees), then translate — identical to ``apply_placement_transform`` in
    the CAD generator."""

    translation: Vector3 = Field(default_factory=lambda: Vector3(x=0, y=0, z=0))
    rotation: Vector3 = Field(default_factory=lambda: Vector3(x=0, y=0, z=0))


class BoundingBox6(BaseModel):
    minX: float
    minY: float
    minZ: float
    maxX: float
    maxY: float
    maxZ: float


# ---------------------------------------------------------------------------
# sim.spice
# ---------------------------------------------------------------------------


class SpiceMeasure(BaseModel):
    name: str
    statement: str


class SpiceAssertion(BaseModel):
    measure: str
    min: Optional[float] = None
    max: Optional[float] = None


class SpicePayload(BaseModel):
    deck: str
    measures: list[SpiceMeasure] = Field(default_factory=list)
    assertions: list[SpiceAssertion] = Field(default_factory=list)
    timeoutMs: Optional[int] = None


class SpiceAssertionResult(BaseModel):
    measure: str
    # Absent when the measure did not resolve (the assertion then fails).
    value: Optional[float] = None
    min: Optional[float] = None
    max: Optional[float] = None
    # `pass` is a Python keyword; the alias carries the JSON name.
    passed: bool = Field(serialization_alias="pass")


class SpiceResult(BaseModel):
    ok: bool
    measures: dict[str, float] = Field(default_factory=dict)
    assertions: list[SpiceAssertionResult] = Field(default_factory=list)
    errorMessage: Optional[str] = None
    logTail: str = ""


# ---------------------------------------------------------------------------
# sim.script
# ---------------------------------------------------------------------------


class ScriptAssertion(BaseModel):
    name: str
    min: Optional[float] = None
    max: Optional[float] = None


class ScriptPayload(BaseModel):
    script: str
    assertions: list[ScriptAssertion] = Field(default_factory=list)
    timeoutMs: Optional[int] = None


class ScriptAssertionResult(BaseModel):
    name: str
    value: Optional[float] = None
    min: Optional[float] = None
    max: Optional[float] = None
    passed: bool = Field(serialization_alias="pass")


class ScriptResult(BaseModel):
    ok: bool
    results: dict[str, float] = Field(default_factory=dict)
    assertions: list[ScriptAssertionResult] = Field(default_factory=list)
    stdout: str = ""
    errorMessage: Optional[str] = None
    traceback: Optional[str] = None


# ---------------------------------------------------------------------------
# sim.fea
# ---------------------------------------------------------------------------


class FeaMaterial(BaseModel):
    name: str
    youngsModulusMPa: float
    poissonRatio: float
    densityKgM3: float
    yieldStrengthMPa: float


class FeaFixture(BaseModel):
    point: Vector3
    radiusMm: Optional[float] = None


class FeaLoad(BaseModel):
    point: Vector3
    # Total force on the selected face(s), newtons, in the part's own frame.
    force: Vector3
    radiusMm: Optional[float] = None


class FeaPayload(BaseModel):
    sessionId: str
    nodeTempId: str
    userId: str
    persist: bool
    stepFileId: str
    material: FeaMaterial
    fixtures: list[FeaFixture] = Field(default_factory=list)
    loads: list[FeaLoad] = Field(default_factory=list)
    # Self-weight along -Z of the part's own frame.
    gravity: Optional[bool] = None
    meshSizeMm: Optional[float] = None


class FeaFiles(BaseModel):
    # design_session_files id of the JSON report (a path in CLI mode).
    report: str


class FeaResult(BaseModel):
    ok: bool
    issues: list[str] = Field(default_factory=list)
    # The numbers below are absent when the run stopped before a solution
    # existed (bad face selection, mesh failure, solver failure).
    maxVonMisesMPa: Optional[float] = None
    maxDisplacementMm: Optional[float] = None
    safetyFactor: Optional[float] = None
    nodeCount: Optional[int] = None
    elementCount: Optional[int] = None
    fixedFaces: int = 0
    loadedFaces: int = 0
    reactionForceN: Optional[Vector3] = None
    # Where the peaks are, so a failing part can be reinforced in the right place.
    maxVonMisesAt: Optional[Vector3] = None
    maxDisplacementAt: Optional[Vector3] = None
    # The element size actually meshed with (after the node cap).
    meshSizeMm: Optional[float] = None
    # False when no mesher could fill the solid: a defect of the geometry
    # itself (faces meeting along a line, a self-intersection), and so a
    # finding about the part rather than a check that failed to run.
    meshable: Optional[bool] = None
    # Where the mesher reported the defect, when it said.
    meshDefectAt: Optional[Vector3] = None
    runSeconds: float = 0.0
    files: Optional[FeaFiles] = None


# ---------------------------------------------------------------------------
# sim.motion
# ---------------------------------------------------------------------------


class MotionPart(BaseModel):
    tempId: str
    name: str
    stepFileId: str
    transform: PlacementTransform = Field(default_factory=PlacementTransform)
    moving: bool


class MotionJoint(BaseModel):
    type: Literal["revolute", "prismatic"]
    origin: Vector3
    axis: Vector3
    # Degrees about `axis` through `origin` (revolute) or mm along it (prismatic).
    min: float
    max: float
    # Number of evenly spaced sample positions from min to max, both included.
    steps: int


class MotionPayload(BaseModel):
    parts: list[MotionPart]
    joint: MotionJoint
    ignorePairs: list[tuple[str, str]] = Field(default_factory=list)
    minVolumeMm3: Optional[float] = None


class MotionInterference(BaseModel):
    aTempId: str
    aName: str
    bTempId: str
    bName: str
    volumeMm3: float


class MotionStep(BaseModel):
    value: float
    interferences: list[MotionInterference] = Field(default_factory=list)


class MotionRange(BaseModel):
    min: float
    max: float


class MotionFirstCollision(BaseModel):
    value: float
    aName: str
    bName: str
    volumeMm3: float


class MotionResult(BaseModel):
    ok: bool
    steps: list[MotionStep] = Field(default_factory=list)
    # null when the reference position itself collides. Serialized explicitly
    # as null by the worker (the one field exclude_none must not drop).
    clearRange: Optional[MotionRange] = None
    firstCollision: Optional[MotionFirstCollision] = None
    # Inputs that could not be checked (missing STEP, failed boolean, budget).
    issues: list[str] = Field(default_factory=list)


# ---------------------------------------------------------------------------
# sim.mass
# ---------------------------------------------------------------------------


class MassPart(BaseModel):
    tempId: str
    name: str
    stepFileId: str
    transform: PlacementTransform = Field(default_factory=PlacementTransform)
    densityKgM3: Optional[float] = None
    massKg: Optional[float] = None


class MassPayload(BaseModel):
    parts: list[MassPart]
    supportPolygon: Optional[list[Point2]] = None


class MassPartResult(BaseModel):
    tempId: str
    name: str
    volumeMm3: float
    # Absent for a part given neither massKg nor densityKgM3 (see issues).
    massKg: Optional[float] = None
    centerOfMass: Vector3


class TipOver(BaseModel):
    stable: bool
    marginMm: float
    tipAngleDeg: float
    # The polygon the margin was measured against (convex, counter-clockwise).
    supportPolygon: list[Point2] = Field(default_factory=list)


class MassResult(BaseModel):
    ok: bool
    issues: list[str] = Field(default_factory=list)
    totalMassKg: float = 0.0
    centerOfMass: Optional[Vector3] = None
    parts: list[MassPartResult] = Field(default_factory=list)
    boundingBox: Optional[BoundingBox6] = None
    tipOver: Optional[TipOver] = None


# ---------------------------------------------------------------------------
# Wire
# ---------------------------------------------------------------------------


class JobMessage(BaseModel):
    """RabbitMQ message body — matches Node.js JobMessage type."""

    jobId: str
    type: str
    priority: int
    attemptNumber: int


def dump_result(result: BaseModel) -> dict:
    """The JSON a result is stored and printed as: camelCase names (``pass``
    included), absent rather than null — except ``clearRange``, whose null is
    itself the answer."""
    data = result.model_dump(exclude_none=True, by_alias=True)
    if isinstance(result, MotionResult) and result.clearRange is None:
        data["clearRange"] = None
    return data
