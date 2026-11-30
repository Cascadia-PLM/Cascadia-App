# SPDX-License-Identifier: AGPL-3.0-or-later
# Copyright (c) 2026 Cascadia PLM LLC

"""``firmware.emulate``: build the project and run the ELF in an emulator.

AVR boards run in simavr through the harness in ``native/avr_sim.c``, which
drives pins, UART and ADC through simavr's IRQ API and records every UART
byte and pin change against the simulator's cycle counter. Boards with no
emulator in the image are reported ``supported: false`` with the reason —
never as a pass.
"""

from __future__ import annotations

import json
import logging
import os
from typing import Optional

from . import avr
from .build import (
    InfrastructureError,
    Progress,
    Store,
    _noop_progress,
    find_firmware_elf,
    run_target_build,
)
from .config import settings
from .models import (
    EmulateFiles,
    FirmwareEmulatePayload,
    FirmwareEmulateResult,
    dump_result,
)
from .project import BOARDS, materialize, validate_project
from .sandbox import run_sandboxed

logger = logging.getLogger(__name__)

EMULATOR_NAME = "simavr"


def execute_emulate(
    payload: FirmwareEmulatePayload,
    *,
    work_dir: str,
    progress: Progress = _noop_progress,
    store: Optional[Store] = None,
) -> FirmwareEmulateResult:
    """Build, emulate, evaluate. ``work_dir`` must be private to this job."""
    project = payload.project
    problems = validate_project(project)
    if problems:
        return FirmwareEmulateResult(
            ok=False,
            supported=project.board in BOARDS and BOARDS[project.board].simavr_mcu is not None,
            reason="the project is not buildable as submitted; see buildErrors",
            buildErrors=problems,
        )

    board = BOARDS[project.board]
    if not board.simavr_mcu:
        return FirmwareEmulateResult(
            ok=False,
            supported=False,
            reason=f"emulation of '{board.board}' is not supported: {board.no_emulation_reason}",
        )

    stimuli = payload.stimuli or []
    try:
        stimuli_text = avr.compile_stimuli(stimuli)
    except avr.PinError as exc:
        return FirmwareEmulateResult(ok=False, supported=True, reason=str(exc), emulator=EMULATOR_NAME)

    project_dir = os.path.join(os.path.realpath(work_dir), "project")
    home = os.path.join(os.path.realpath(work_dir), "home")
    os.makedirs(home, exist_ok=True)
    materialize(project, project_dir)

    progress(10, f"Building for {board.board}...")
    build, _ = run_target_build(project_dir, home)
    if not build.ok:
        return FirmwareEmulateResult(
            ok=False,
            supported=True,
            reason="the firmware did not build; see buildErrors",
            buildErrors=build.errors,
            emulator=EMULATOR_NAME,
        )
    elf = find_firmware_elf(project_dir)
    if not elf:
        raise InfrastructureError("the build succeeded but produced no firmware.elf")

    duration_ms = min(payload.durationMs, settings.max_emulation_ms)
    stimuli_path = os.path.join(home, "stimuli.txt")
    events_path = os.path.join(home, "events.txt")
    with open(stimuli_path, "w", encoding="ascii") as fh:
        fh.write(stimuli_text)

    progress(60, f"Emulating {duration_ms} ms in simavr...")
    outcome = run_sandboxed(
        [
            settings.avr_sim_harness,
            elf,
            board.simavr_mcu,
            str(board.f_cpu),
            str(duration_ms),
            stimuli_path,
            events_path,
        ],
        cwd=home,
        home=home,
        timeout_s=settings.emulate_timeout_s,
        log_name="emulate",
    )
    if outcome.launch_error:
        raise InfrastructureError(outcome.launch_error)
    if outcome.exit_code not in (0, None) and not outcome.timed_out and not os.path.exists(events_path):
        raise InfrastructureError(
            f"the simavr harness exited with status {outcome.exit_code}: {outcome.output[-300:]}"
        )

    events_text = ""
    if os.path.exists(events_path):
        with open(events_path, "r", encoding="ascii", errors="replace") as fh:
            events_text = fh.read()
    trace = avr.parse_events(events_text, board.f_cpu)

    progress(90, "Checking expectations...")
    verdicts = avr.evaluate_expectations(payload.expectations, trace)

    reason: Optional[str] = None
    if trace.state == "crashed":
        reason = (
            f"the firmware crashed the emulated CPU at {trace.end_ms:.1f} ms (invalid "
            "opcode or a jump outside the program — typically a stack overflow or a "
            "call through a bad pointer)"
        )
    elif trace.state == "halted":
        reason = (
            f"the firmware halted at {trace.end_ms:.1f} ms: it went to sleep with "
            "interrupts disabled, so nothing could wake it"
        )
    elif trace.state == "incomplete" or outcome.timed_out:
        reason = (
            f"the emulator was stopped after {settings.emulate_timeout_s}s of real time, "
            f"having simulated {trace.end_ms:.0f} of {duration_ms} ms; expectations were "
            "checked against what ran"
        )
    if trace.pin_events_dropped:
        note = (
            f"{trace.pin_events_dropped} pin changes after the first 400000 were not "
            "recorded (a fast PWM or bit-banged pin); gpio expectations late in the run "
            "may be unreliable"
        )
        reason = f"{reason}; {note}" if reason else note

    result = FirmwareEmulateResult(
        ok=all(v.passed or v.unobservable for v in verdicts)
        and trace.state == "ok"
        and not outcome.timed_out,
        supported=True,
        reason=reason,
        uartLog=trace.uart_text(),
        expectations=verdicts,
        simulatedMs=int(round(trace.end_ms)),
        emulator=EMULATOR_NAME,
    )

    if store is not None:
        report_path = os.path.join(home, "simulation-report.json")
        pin_changes = {
            f"P{port}{bit}": [[round(ms, 3), level] for ms, level in events[:2000]]
            for (port, bit), events in sorted(trace.pins.items())
        }
        with open(report_path, "w", encoding="utf-8") as fh:
            json.dump(
                {
                    "board": board.board,
                    "emulator": EMULATOR_NAME,
                    "mcu": board.simavr_mcu,
                    "durationMs": duration_ms,
                    "stimuli": [s.model_dump() for s in stimuli],
                    "result": dump_result(result),
                    "pinChanges": pin_changes,
                },
                fh,
                indent=2,
            )
        result.files = EmulateFiles(
            simulationReport=store(
                "simulation_report",
                report_path,
                "simulation-report.json",
                "application/json",
                {"board": board.board, "emulator": EMULATOR_NAME, "ok": result.ok},
            )
        )
    return result
