# SPDX-License-Identifier: AGPL-3.0-or-later
# Copyright (c) 2026 Cascadia PLM LLC

"""Results as stored: absent rather than null, and a project that cannot be
built is a completed ``ok: false`` without a toolchain ever starting."""

from __future__ import annotations

import json

from firmware_worker.build import execute_build
from firmware_worker.emulate import execute_emulate
from firmware_worker.models import (
    BuildReport,
    ExpectationResult,
    FirmwareBuildPayload,
    FirmwareBuildResult,
    FirmwareEmulatePayload,
    dump_result,
)

IDS = {"sessionId": "s", "nodeTempId": "n", "userId": "u"}


def test_results_never_carry_null() -> None:
    dumped = dump_result(FirmwareBuildResult(ok=True, build=BuildReport(ok=True)))
    assert "null" not in json.dumps(dumped)
    assert "unitTests" not in dumped and "files" not in dumped


def test_expectation_verdict_serialises_as_pass() -> None:
    dumped = dump_result(ExpectationResult(index=0, kind="uart_contains", passed=True, detail="d"))
    assert dumped == {"index": 0, "kind": "uart_contains", "pass": True, "detail": "d"}


def test_a_bad_path_is_a_completed_result_and_nothing_is_written(tmp_path) -> None:
    payload = FirmwareBuildPayload(
        **IDS,
        persist=True,
        steps=["build", "unit_test", "static_analysis"],
        project={"board": "uno", "files": [{"path": "../../etc/x.cpp", "content": "x"}]},
    )
    stored: list[str] = []
    result = execute_build(
        payload, work_dir=str(tmp_path / "w"), store=lambda *a: stored.append(a[0]) or "id"
    )
    assert result.ok is False
    assert result.projectErrors and result.projectErrors[0].file == "../../etc/x.cpp"
    assert result.build is None and not stored
    assert not (tmp_path / "w").exists()


def test_boards_without_an_emulator_are_unsupported_never_passed(tmp_path) -> None:
    for board in ("esp32dev", "pico"):
        payload = FirmwareEmulatePayload(
            **IDS,
            durationMs=100,
            expectations=[],
            project={"board": board, "files": [{"path": "src/main.cpp", "content": ""}]},
        )
        result = execute_emulate(payload, work_dir=str(tmp_path / board))
        assert result.ok is False and result.supported is False
        assert result.reason and board in result.reason
        assert result.expectations == []


def test_a_stimulus_on_a_missing_pin_is_reported_before_any_build(tmp_path) -> None:
    payload = FirmwareEmulatePayload(
        **IDS,
        durationMs=100,
        stimuli=[{"atMs": 0, "kind": "gpio", "pin": 77, "value": 1}],
        expectations=[],
        project={"board": "uno", "files": [{"path": "src/main.cpp", "content": ""}]},
    )
    result = execute_emulate(payload, work_dir=str(tmp_path / "w"))
    assert result.ok is False and result.supported is True
    assert "stimuli[0]" in (result.reason or "")
