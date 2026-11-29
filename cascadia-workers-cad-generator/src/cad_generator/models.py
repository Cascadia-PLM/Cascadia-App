# SPDX-License-Identifier: AGPL-3.0-or-later
# Copyright (c) 2026 Cascadia PLM LLC

"""Pydantic models for job payloads, results, and internal data."""

from __future__ import annotations

from typing import Any, Optional

from pydantic import BaseModel, Field


class ParametricSpec(BaseModel):
    """Template specification for parametric CAD generation."""

    shapeTemplate: str
    parameters: dict[str, float]
    units: str = "mm"


class ParametricGenerationPayload(BaseModel):
    """Payload stored in jobs.payload JSONB column.

    The STEP is registered against an item (``itemId`` + ``branchId``, a
    ``vault_files`` row) or against a design session's BOM node
    (``sessionId`` + ``nodeTempId``, a ``design_session_files`` row): a
    session has no items until it is materialized. One of the two is given.
    """

    partTempId: str
    partName: str
    itemId: Optional[str] = None
    branchId: Optional[str] = None
    sessionId: Optional[str] = None
    nodeTempId: Optional[str] = None
    userId: str
    spec: ParametricSpec


class BoundingBox6(BaseModel):
    """Axis-aligned bounding box with min/max coordinates."""

    minX: float
    minY: float
    minZ: float
    maxX: float
    maxY: float
    maxZ: float


class ParametricGenerationResult(BaseModel):
    """Result stored in jobs.result JSONB column."""

    partTempId: str
    # A design_session_files id when the job was session-targeted. The name
    # predates staging and is kept so stored results still read.
    vaultFileId: str
    fileName: str
    generationTimeMs: int
    boundingBox: Optional[BoundingBox6] = None


class JobMessage(BaseModel):
    """RabbitMQ message body — matches Node.js JobMessage type."""

    jobId: str
    type: str
    priority: int
    attemptNumber: int


# Row shapes live in the shared workers package (JOBS-8); re-exported here so
# every existing `from .models import JobRecord` keeps resolving.
from cascadia_worker_common.models import (  # noqa: E402,F401
    JobRecord,
    VaultFileRecord,
)


# ---------------------------------------------------------------------------
# Mechanism generation models
# ---------------------------------------------------------------------------


class MechanismPartMapping(BaseModel):
    """Maps a mechanism output role to a BOM node / PLM item."""

    role: str
    tempId: str
    # Absent on a session-targeted job, where the file is staged by tempId.
    itemId: Optional[str] = None


class MechanismGenerationPayload(BaseModel):
    """Payload for mechanism CAD generation jobs."""

    assemblyTempId: str
    assemblyName: str
    mechanismType: str
    parameters: dict[str, float]
    units: str = "mm"
    partMapping: list[MechanismPartMapping]
    # Item-targeted: branchId, with an itemId on every mapping.
    # Session-targeted: sessionId, each file staged under its mapping's tempId.
    branchId: Optional[str] = None
    sessionId: Optional[str] = None
    userId: str


class MechanismPartOutput(BaseModel):
    """Per-role output from a mechanism generator."""

    vaultFileId: str
    fileName: str
    boundingBox: Optional[BoundingBox6] = None


class MechanismGenerationResult(BaseModel):
    """Result for mechanism CAD generation jobs."""

    assemblyTempId: str
    mechanismType: str
    generationTimeMs: int
    outputs: dict[str, MechanismPartOutput]
    metadata: dict[str, Any]


# ---------------------------------------------------------------------------
# Assembly composition models
# ---------------------------------------------------------------------------


class Vector3(BaseModel):
    """3D vector — translation in mm or Euler rotation in degrees."""

    x: float
    y: float
    z: float


class PlacementTransform(BaseModel):
    """Child placement transform.

    Rotation is Euler XYZ in degrees, applied rotateX -> rotateY -> rotateZ
    about the GLOBAL origin, then translated — the same convention the
    TypeScript assembly script serializes
    (cascadia-design-engine/src/cad-generation/assembly-script.ts).
    """

    translation: Vector3
    rotation: Vector3


class AssemblyPlacement(BaseModel):
    """One child part placement within an assembly."""

    tempId: str
    partName: str
    # The child STEP: a vault_files id or a design_session_files id.
    stepFileKey: str
    transform: PlacementTransform
    quantity: int = 1


class AssemblyComposePayload(BaseModel):
    """Payload for assembly STEP composition jobs."""

    assemblyTempId: str
    assemblyName: str
    # Where the composed STEP is registered: an item (itemId + branchId) or a
    # design session's BOM node (sessionId + nodeTempId). A checkOnly run
    # stores nothing and carries neither.
    itemId: Optional[str] = None
    branchId: Optional[str] = None
    sessionId: Optional[str] = None
    nodeTempId: Optional[str] = None
    userId: str
    placements: list[AssemblyPlacement]
    # Place the parts and report where they landed and what collides, but
    # store nothing. The planner checks a candidate plan this way before the
    # run that stores the file.
    checkOnly: bool = False


class PlacedPart(BaseModel):
    """Where one placement ended up, in assembly coordinates."""

    tempId: str
    partName: str
    boundingBox: BoundingBox6
    volumeMm3: float


class Interference(BaseModel):
    """Two placed parts that occupy the same space."""

    aTempId: str
    aName: str
    bTempId: str
    bName: str
    volumeMm3: float
    # Share of the smaller part's volume that is inside the other part.
    fractionOfSmaller: float
    boundingBox: Optional[BoundingBox6] = None


class AssemblyComposeResult(BaseModel):
    """Result for assembly STEP composition jobs."""

    assemblyTempId: str
    # Absent on a checkOnly run, which stores nothing.
    vaultFileId: Optional[str] = None
    fileName: Optional[str] = None
    generationTimeMs: int
    boundingBox: Optional[BoundingBox6] = None
    placedParts: list[PlacedPart] = Field(default_factory=list)
    interferences: list[Interference] = Field(default_factory=list)
    # Pairs whose overlap could not be computed (a kernel failure), by name.
    uncheckedPairs: list[str] = Field(default_factory=list)
