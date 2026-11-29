# SPDX-License-Identifier: AGPL-3.0-or-later
# Copyright (c) 2026 Cascadia PLM LLC

"""Pydantic models for the firmware job payloads and results.

Field names are camelCase on purpose: these are the JSON the TypeScript side
validates (``cascadia-design-engine/src/jobs/definitions/firmware/types.ts``),
and results are stored with ``model_dump(exclude_none=True)`` — the zod
schemas declare optional fields, which admits "absent" and not JSON null.
"""

from __future__ import annotations

from typing import Annotated, Literal, Optional, Union

from cascadia_worker_common.models import JobRecord  # noqa: F401 — re-export
from pydantic import BaseModel, Field

# ---------------------------------------------------------------------------
# Project
# ---------------------------------------------------------------------------


class ProjectFile(BaseModel):
    path: str
    content: str


class FirmwareProject(BaseModel):
    """A PlatformIO project minus ``platformio.ini``, which the worker writes."""

    board: str
    framework: Optional[Literal["arduino"]] = None
    files: list[ProjectFile]
    libDeps: Optional[list[str]] = None
    buildFlags: Optional[list[str]] = None


class SourceDiagnostic(BaseModel):
    """One compiler, linker or project-validation message."""

    file: str
    line: int
    column: Optional[int] = None
    message: str


# ---------------------------------------------------------------------------
# firmware.build
# ---------------------------------------------------------------------------

BuildStep = Literal["build", "unit_test", "static_analysis"]


class FirmwareBuildPayload(BaseModel):
    sessionId: str
    nodeTempId: str
    userId: str
    persist: bool
    project: FirmwareProject
    steps: list[BuildStep]


class BuildReport(BaseModel):
    ok: bool
    errors: list[SourceDiagnostic] = Field(default_factory=list)
    warningCount: int = 0
    flashBytes: int = 0
    flashPercent: float = 0.0
    ramBytes: int = 0
    ramPercent: float = 0.0
    outputTail: str = ""
    durationMs: Optional[int] = None


class UnitTestCase(BaseModel):
    name: str
    status: Literal["passed", "failed", "ignored"]
    message: Optional[str] = None
    file: Optional[str] = None
    line: Optional[int] = None


class SkippedSuite(BaseModel):
    suite: str
    reason: str


class UnitTestReport(BaseModel):
    ok: bool
    passed: int = 0
    failed: int = 0
    cases: list[UnitTestCase] = Field(default_factory=list)
    outputTail: str = ""
    # Compile or link errors of the test programs themselves.
    errors: Optional[list[SourceDiagnostic]] = None
    # Suites that include Arduino headers and so cannot run on the host.
    skippedSuites: Optional[list[SkippedSuite]] = None
    # Why ``ok`` is false when no case failed, and other advice.
    notes: Optional[list[str]] = None
    durationMs: Optional[int] = None


class StaticFinding(BaseModel):
    file: str
    line: int
    severity: str
    id: str
    message: str


class StaticAnalysisReport(BaseModel):
    findings: list[StaticFinding] = Field(default_factory=list)
    durationMs: Optional[int] = None


class BuildFiles(BaseModel):
    """Stored outputs: ``design_session_files`` ids from the worker, file
    names inside the output directory from the CLI."""

    firmwareBinary: Optional[str] = None
    sourceArchive: Optional[str] = None


class FirmwareBuildResult(BaseModel):
    ok: bool
    # The project itself was unusable (bad path, unknown board): no step ran.
    projectErrors: Optional[list[SourceDiagnostic]] = None
    build: Optional[BuildReport] = None
    unitTests: Optional[UnitTestReport] = None
    staticAnalysis: Optional[StaticAnalysisReport] = None
    files: Optional[BuildFiles] = None


# ---------------------------------------------------------------------------
# firmware.emulate
# ---------------------------------------------------------------------------

Pin = Union[int, str]


class GpioStimulus(BaseModel):
    atMs: int = Field(ge=0)
    kind: Literal["gpio"]
    pin: Pin
    value: Literal[0, 1]


class UartRxStimulus(BaseModel):
    atMs: int = Field(ge=0)
    kind: Literal["uart_rx"]
    text: str


class AdcStimulus(BaseModel):
    atMs: int = Field(ge=0)
    kind: Literal["adc"]
    channel: int = Field(ge=0)
    millivolts: float = Field(ge=0)


Stimulus = Annotated[
    Union[GpioStimulus, UartRxStimulus, AdcStimulus], Field(discriminator="kind")
]


class UartContainsExpectation(BaseModel):
    kind: Literal["uart_contains"]
    text: str
    withinMs: Optional[int] = Field(default=None, ge=0)


class GpioLevelExpectation(BaseModel):
    kind: Literal["gpio_level"]
    pin: Pin
    value: Literal[0, 1]
    atMs: int = Field(ge=0)


class GpioTogglesExpectation(BaseModel):
    kind: Literal["gpio_toggles"]
    pin: Pin
    minCount: int = Field(ge=0)
    withinMs: int = Field(ge=0)


Expectation = Annotated[
    Union[UartContainsExpectation, GpioLevelExpectation, GpioTogglesExpectation],
    Field(discriminator="kind"),
]


class FirmwareEmulatePayload(BaseModel):
    sessionId: str
    nodeTempId: str
    userId: str
    project: FirmwareProject
    durationMs: int = Field(gt=0)
    stimuli: Optional[list[Stimulus]] = None
    expectations: list[Expectation]
    # Not in the first contract: store the run's log as a 'simulation_report'
    # session file. Absent means false.
    persist: Optional[bool] = None


class ExpectationResult(BaseModel):
    index: int
    kind: str
    # 'pass' is a Python keyword only as a statement; as a field name it is
    # legal, and it is what the consumer's schema calls it.
    passed: bool = Field(serialization_alias="pass", validation_alias="pass")
    detail: str
    # True when the emulator could not observe what the expectation is about
    # (a pin driven by hardware PWM). Neither met nor unmet.
    unobservable: Optional[bool] = None

    model_config = {"populate_by_name": True}


class EmulateFiles(BaseModel):
    simulationReport: Optional[str] = None


class FirmwareEmulateResult(BaseModel):
    ok: bool
    supported: bool
    reason: Optional[str] = None
    uartLog: str = ""
    expectations: list[ExpectationResult] = Field(default_factory=list)
    buildErrors: Optional[list[SourceDiagnostic]] = None
    # Simulated time actually run, and why the run ended early if it did.
    simulatedMs: Optional[int] = None
    emulator: Optional[str] = None
    files: Optional[EmulateFiles] = None


def dump_result(result: BaseModel) -> dict:
    """The one way a result becomes JSON: absent, never null, and ``pass``."""
    return result.model_dump(exclude_none=True, by_alias=True)


# ---------------------------------------------------------------------------
# Queue message
# ---------------------------------------------------------------------------


class JobMessage(BaseModel):
    """RabbitMQ message body — matches Node.js JobMessage type."""

    jobId: str
    type: str
    priority: int
    attemptNumber: int
