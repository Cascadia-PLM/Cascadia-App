# SPDX-License-Identifier: AGPL-3.0-or-later
# Copyright (c) 2026 Cascadia PLM LLC

"""How the consumer settles a job, and what it stores.

The rule under test is the one the whole worker is built on: a design that is
wrong is a *completed* job with ``ok: false``; only a tool that could not run
fails one. Plus the storage contract — where the bytes go and what the
``design_session_files`` row says.

The settlement wiring itself (dead-letter, requeue, ack) is the FreeCAD
runner's, copied unchanged, and pinned there.
"""

from __future__ import annotations

import importlib.util
import json
import os
import sys
from types import ModuleType
from typing import Any
from unittest.mock import MagicMock

import pytest

# Importing the worker drags in pika and psycopg at import time. Stub ONLY
# what is genuinely absent so a plain `pip install pytest pydantic
# pydantic-settings` runs this file; an installed package always wins.


class _StubModule(ModuleType):
    def __getattr__(self, name: str) -> Any:
        return MagicMock(name=f"{self.__name__}.{name}")


class _StubLoader:
    def is_package(self, fullname: str) -> bool:
        return True

    def create_module(self, spec: Any) -> ModuleType:
        return _StubModule(spec.name)

    def exec_module(self, module: ModuleType) -> None:
        pass


class _StubFinder:
    def __init__(self, root: str) -> None:
        self._root = root
        self._prefix = f"{root}."

    def find_spec(self, fullname: str, path: Any = None, target: Any = None) -> Any:
        if fullname != self._root and not fullname.startswith(self._prefix):
            return None
        return importlib.util.spec_from_loader(fullname, _StubLoader())


for _root in ("pika", "psycopg"):
    if importlib.util.find_spec(_root) is None:
        sys.meta_path.append(_StubFinder(_root))

from kicad_worker import worker  # noqa: E402 — must follow the stubs above
from kicad_worker.jobs import OutputFile  # noqa: E402
from kicad_worker.kicad_cli import ToolError  # noqa: E402
from kicad_worker.models import (  # noqa: E402
    BoardBuildResult,
    CircuitRenderResult,
    ComponentPin,
    ComponentReport,
    JobRecord,
    LibrarySearchResult,
)

DELIVERY_TAG = 7
JOB_ID = "11111111-1111-4111-8111-111111111111"
SESSION_ID = "22222222-2222-4222-8222-222222222222"

PAYLOAD = {
    "sessionId": SESSION_ID,
    "nodeTempId": "node-7",
    "userId": "55555555-5555-4555-8555-555555555555",
    "persist": False,
    "circuit": {"name": "c", "components": [], "nets": []},
}


class FakeChannel:
    def __init__(self) -> None:
        self.is_open = True
        self.acks: list = []
        self.nacks: list = []

    def basic_ack(self, delivery_tag: int) -> None:
        self.acks.append(delivery_tag)

    def basic_nack(self, delivery_tag: int, requeue: bool) -> None:
        self.nacks.append((delivery_tag, requeue))


class FakeConnection:
    is_open = True

    def add_callback_threadsafe(self, callback) -> None:
        callback()


class Harness:
    def __init__(self) -> None:
        self.channel = FakeChannel()
        self.completions: list = []
        self.failures: list = []
        self.session_files: list = []

    def deliver(self, job_type: str) -> None:
        body = json.dumps(
            {"jobId": JOB_ID, "type": job_type, "priority": 5, "attemptNumber": 1}
        ).encode()
        worker._worker_slots.acquire()
        worker._run_job(self.channel, DELIVERY_TAG, body)


@pytest.fixture
def harness(monkeypatch: pytest.MonkeyPatch, tmp_path) -> Harness:
    h = Harness()
    monkeypatch.setattr(worker, "_connection", FakeConnection())
    monkeypatch.setattr(worker, "add_job_log", lambda *a, **k: None)
    monkeypatch.setattr(worker, "update_job_progress", lambda *a, **k: None)
    monkeypatch.setattr(
        worker, "mark_job_completed", lambda job_id, result: h.completions.append((job_id, result))
    )
    monkeypatch.setattr(
        worker, "mark_job_failed", lambda job_id, error: h.failures.append((job_id, error))
    )
    monkeypatch.setattr(worker, "compute_file_hash", lambda path: "hash-of-" + os.path.basename(path))

    def _insert(**kwargs: Any) -> str:
        h.session_files.append(kwargs)
        return f"file-{len(h.session_files)}"

    monkeypatch.setattr(worker, "insert_session_file", _insert)
    monkeypatch.setattr(worker, "start_job_watchdog", lambda **kwargs: MagicMock())
    monkeypatch.setattr(worker.settings, "vault_root", str(tmp_path / "vault"))
    return h


def claimed(monkeypatch, job_type: str, payload: dict) -> None:
    record = JobRecord(id=JOB_ID, type=job_type, status="running", payload=payload)
    monkeypatch.setattr(worker, "claim_job", lambda job_id: record)


def test_a_bad_circuit_is_a_completed_job_not_a_failed_one(harness, monkeypatch):
    claimed(monkeypatch, "ecad.circuit.render", PAYLOAD)
    bad = CircuitRenderResult(ok=False, issues=["U1: unknown symbol 'Nope:X'."])
    monkeypatch.setattr(worker, "run_job", lambda *a, **k: (bad, []))

    harness.deliver("ecad.circuit.render")

    assert harness.failures == []
    assert len(harness.completions) == 1
    result = harness.completions[0][1]
    assert result["ok"] is False
    assert result["issues"] == ["U1: unknown symbol 'Nope:X'."]
    assert harness.channel.acks == [DELIVERY_TAG]


def test_a_tool_that_cannot_run_fails_the_job(harness, monkeypatch):
    claimed(monkeypatch, "ecad.board.build", PAYLOAD)

    def boom(*args: Any, **kwargs: Any):
        raise ToolError("kicad-cli not found")

    monkeypatch.setattr(worker, "run_job", boom)

    harness.deliver("ecad.board.build")

    assert harness.completions == []
    assert harness.failures == [(JOB_ID, "kicad-cli not found")]
    assert harness.channel.acks == [DELIVERY_TAG]


def test_a_foreign_job_type_fails_rather_than_running(harness, monkeypatch):
    claimed(monkeypatch, "generation.cad.freecad", {})
    monkeypatch.setattr(worker, "run_job", lambda *a, **k: pytest.fail("must not run"))

    harness.deliver("generation.cad.freecad")

    assert harness.completions == []
    assert len(harness.failures) == 1 and "generation.cad.freecad" in harness.failures[0][1]


def test_optional_fields_are_absent_and_an_open_pins_net_is_null(harness, monkeypatch):
    """The TypeScript schema reads optional as *absent*; `net` alone is nullable."""
    claimed(monkeypatch, "ecad.circuit.render", PAYLOAD)
    result = CircuitRenderResult(
        ok=True,
        components=[
            ComponentReport(
                ref="R1", symbol="Device:R", footprint="R:0603",
                pins=[
                    ComponentPin(number="1", name="~", electricalType="passive", net="A"),
                    ComponentPin(number="2", name="~", electricalType="passive", net=None),
                ],
            )
        ],
    )
    monkeypatch.setattr(worker, "run_job", lambda *a, **k: (result, []))

    harness.deliver("ecad.circuit.render")

    stored = harness.completions[0][1]
    assert "files" not in stored
    assert stored["components"][0]["pins"][1] == {
        "number": "2", "name": "~", "electricalType": "passive", "net": None,
    }
    assert None not in json.loads(json.dumps(stored, default=str)).values()


def test_search_results_carry_no_nulls(harness, monkeypatch):
    from kicad_worker.models import LibraryEntry

    claimed(monkeypatch, "ecad.library.search", {"query": "r", "kind": "footprint"})
    result = LibrarySearchResult(
        ok=True, results=[LibraryEntry(libId="a:b", name="b", description="", keywords="", padCount=2)]
    )
    monkeypatch.setattr(worker, "run_job", lambda *a, **k: (result, []))

    harness.deliver("ecad.library.search")

    assert harness.completions[0][1]["results"] == [
        {"libId": "a:b", "name": "b", "description": "", "keywords": "", "padCount": 2}
    ]


def _outputs(tmp_path) -> list:
    pcb = tmp_path / "work.kicad_pcb"
    step = tmp_path / "work.step"
    pcb.write_text("(kicad_pcb)")
    step.write_text("ISO-10303-21;")
    return [
        OutputFile("pcb", str(pcb), "pcb", "application/x-kicad-pcb", "board.kicad_pcb"),
        OutputFile("step", str(step), "board_step", "application/step", "board.step"),
    ]


def test_persist_stores_bytes_under_the_vault_and_registers_session_files(
    harness, monkeypatch, tmp_path
):
    claimed(monkeypatch, "ecad.board.build", {**PAYLOAD, "persist": True})
    result = BoardBuildResult(ok=True)
    outputs = _outputs(tmp_path)
    monkeypatch.setattr(worker, "run_job", lambda *a, **k: (result, outputs))

    harness.deliver("ecad.board.build")

    stored = harness.completions[0][1]
    assert stored["files"] == {"pcb": "file-1", "step": "file-2"}
    rows = {row["file_name"]: row for row in harness.session_files}
    row = rows["board.step"]
    # storage_path is relative to the vault root, forward slashes.
    assert row["storage_path"] == f"session-output/{JOB_ID}/board.step"
    assert row["session_id"] == SESSION_ID
    assert row["node_temp_id"] == "node-7"
    assert row["kind"] == "board_step"
    assert row["mime_type"] == "application/step"
    assert row["file_size"] == len("ISO-10303-21;")
    on_disk = os.path.join(worker.settings.vault_root, row["storage_path"])
    assert open(on_disk).read() == "ISO-10303-21;"
    assert rows["board.kicad_pcb"]["kind"] == "pcb"


def test_without_persist_nothing_is_stored(harness, monkeypatch, tmp_path):
    claimed(monkeypatch, "ecad.board.build", PAYLOAD)
    monkeypatch.setattr(
        worker, "run_job", lambda *a, **k: (BoardBuildResult(ok=True), _outputs(tmp_path))
    )

    harness.deliver("ecad.board.build")

    assert harness.session_files == []
    assert "files" not in harness.completions[0][1]
    assert not os.path.exists(os.path.join(worker.settings.vault_root, "session-output"))


def test_a_design_with_issues_still_keeps_its_files_when_persisting(
    harness, monkeypatch, tmp_path
):
    """A schematic with ERC errors is exactly what a person wants to open."""
    claimed(monkeypatch, "ecad.board.build", {**PAYLOAD, "persist": True})
    result = BoardBuildResult(ok=False, issues=["U9: no room"], unplaced=["U9"])
    monkeypatch.setattr(worker, "run_job", lambda *a, **k: (result, _outputs(tmp_path)))

    harness.deliver("ecad.board.build")

    assert harness.failures == []
    assert harness.completions[0][1]["files"] == {"pcb": "file-1", "step": "file-2"}
    assert all(row["metadata"]["ok"] is False for row in harness.session_files)
