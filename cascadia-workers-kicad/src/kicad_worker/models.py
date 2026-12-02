# SPDX-License-Identifier: AGPL-3.0-or-later
# Copyright (c) 2026 Cascadia PLM LLC

"""Pydantic models for job payloads and results.

Field names are camelCase because these are the JSON shapes the TypeScript
side declares in ``cascadia-design-engine/src/jobs/definitions/ecad/types.ts``;
the two must agree field for field. Results are stored with
``model_dump(exclude_none=True)``: the TypeScript schemas treat an optional
field as absent, never null. The one field that is *meant* to be null —
a pin's ``net`` when it is open — is restored after the dump, see
:meth:`CircuitRenderResult.to_wire`.
"""

from __future__ import annotations

from typing import Literal, Optional

from pydantic import BaseModel, Field

# Row shapes live in the shared workers package (JOBS-8); re-exported here so
# `from .models import JobRecord` resolves the way it does in the other workers.
from cascadia_worker_common.models import JobRecord  # noqa: F401


class JobMessage(BaseModel):
    """RabbitMQ message body — matches Node.js JobMessage type."""

    jobId: str
    type: str
    priority: int
    attemptNumber: int


# ---------------------------------------------------------------------------
# ecad.library.search
# ---------------------------------------------------------------------------


class LibrarySearchPayload(BaseModel):
    query: str
    kind: Literal["symbol", "footprint"]
    limit: Optional[int] = None


class PinInfo(BaseModel):
    number: str
    name: str
    electricalType: str


class LibraryEntry(BaseModel):
    libId: str
    name: str
    description: str
    keywords: str
    pinCount: Optional[int] = None
    pins: Optional[list[PinInfo]] = None
    footprintFilters: Optional[list[str]] = None
    padCount: Optional[int] = None


class LibrarySearchResult(BaseModel):
    ok: bool
    results: list[LibraryEntry] = Field(default_factory=list)

    def to_wire(self) -> dict:
        return self.model_dump(exclude_none=True)


# ---------------------------------------------------------------------------
# The circuit
# ---------------------------------------------------------------------------


class PinRef(BaseModel):
    ref: str
    pin: str


class Component(BaseModel):
    ref: str
    value: str = ""
    symbol: str
    footprint: str = ""
    description: Optional[str] = None
    fields: Optional[dict[str, str]] = None
    dnp: Optional[bool] = None


class Net(BaseModel):
    name: str
    connections: list[PinRef] = Field(default_factory=list)


class Circuit(BaseModel):
    name: str
    components: list[Component]
    nets: list[Net] = Field(default_factory=list)
    noConnects: Optional[list[PinRef]] = None
    powerFlags: Optional[list[str]] = None


# ---------------------------------------------------------------------------
# ecad.circuit.render
# ---------------------------------------------------------------------------


class CircuitRenderPayload(BaseModel):
    sessionId: str
    nodeTempId: str
    userId: str
    persist: bool
    circuit: Circuit


class ErcItem(BaseModel):
    type: str
    message: str
    items: list[str] = Field(default_factory=list)


class ErcReport(BaseModel):
    errors: list[ErcItem] = Field(default_factory=list)
    warnings: list[ErcItem] = Field(default_factory=list)


class ComponentPin(BaseModel):
    number: str
    name: str
    electricalType: str
    net: Optional[str] = None


class ComponentReport(BaseModel):
    ref: str
    symbol: str
    footprint: str
    pins: list[ComponentPin] = Field(default_factory=list)


class CircuitFiles(BaseModel):
    schematic: Optional[str] = None
    netlist: Optional[str] = None
    pdf: Optional[str] = None
    svg: Optional[str] = None


class CircuitRenderResult(BaseModel):
    ok: bool
    issues: list[str] = Field(default_factory=list)
    erc: ErcReport = Field(default_factory=ErcReport)
    components: list[ComponentReport] = Field(default_factory=list)
    files: Optional[CircuitFiles] = None

    def to_wire(self) -> dict:
        data = self.model_dump(exclude_none=True)
        # `net: string | null` is the one nullable in the contract: an open
        # pin says so explicitly rather than by omission.
        for component in data.get("components", []):
            for pin in component.get("pins", []):
                pin.setdefault("net", None)
        return data


# ---------------------------------------------------------------------------
# ecad.board.build
# ---------------------------------------------------------------------------


class MountingHole(BaseModel):
    x: float
    y: float
    diameterMm: float


class PlacementSpec(BaseModel):
    ref: str
    x: float
    y: float
    rotationDeg: float = 0.0
    side: Literal["top", "bottom"] = "top"


class DesignRules(BaseModel):
    trackWidthMm: float = 0.25
    clearanceMm: float = 0.2
    viaDiameterMm: float = 0.6
    viaDrillMm: float = 0.3


class BoardSpec(BaseModel):
    """Millimetres, origin at the board's lower-left corner, +Y up."""

    widthMm: float
    heightMm: float
    thicknessMm: Optional[float] = None
    cornerRadiusMm: Optional[float] = None
    mountingHoles: list[MountingHole] = Field(default_factory=list)
    placements: Optional[list[PlacementSpec]] = None
    route: Optional[bool] = None
    designRules: Optional[DesignRules] = None


class BoardBuildPayload(BaseModel):
    sessionId: str
    nodeTempId: str
    userId: str
    persist: bool
    circuit: Circuit
    board: BoardSpec


class PlacementReport(BaseModel):
    ref: str
    x: float
    y: float
    rotationDeg: float
    side: Literal["top", "bottom"]
    widthMm: float
    heightMm: float


class DrcItem(BaseModel):
    type: str
    message: str


class DrcReport(BaseModel):
    errors: list[DrcItem] = Field(default_factory=list)
    warnings: list[DrcItem] = Field(default_factory=list)
    unconnectedCount: int = 0


class RoutingReport(BaseModel):
    attempted: bool = False
    completed: bool = False
    routedNets: int = 0
    totalNets: int = 0
    note: Optional[str] = None


class BoundingBox6(BaseModel):
    minX: float = 0.0
    minY: float = 0.0
    minZ: float = 0.0
    maxX: float = 0.0
    maxY: float = 0.0
    maxZ: float = 0.0


class BoardFiles(BaseModel):
    pcb: Optional[str] = None
    step: Optional[str] = None
    render: Optional[str] = None


class BoardBuildResult(BaseModel):
    ok: bool
    issues: list[str] = Field(default_factory=list)
    placements: list[PlacementReport] = Field(default_factory=list)
    unplaced: list[str] = Field(default_factory=list)
    drc: DrcReport = Field(default_factory=DrcReport)
    routing: RoutingReport = Field(default_factory=RoutingReport)
    boundingBox: BoundingBox6 = Field(default_factory=BoundingBox6)
    # The bare PCB (no components), measured the same way. An addition to the
    # brief's shape: it is what shows Z = 0 is the board's bottom face when
    # through-hole leads take the populated box below zero.
    boardBoundingBox: Optional[BoundingBox6] = None
    files: Optional[BoardFiles] = None

    def to_wire(self) -> dict:
        return self.model_dump(exclude_none=True)
