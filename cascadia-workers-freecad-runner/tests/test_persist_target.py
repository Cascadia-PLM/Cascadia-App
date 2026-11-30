# SPDX-License-Identifier: AGPL-3.0-or-later
# Copyright (c) 2026 Cascadia PLM LLC

"""Where a persisted STEP is registered.

Data-integrity gate. A design session has no PLM items until it is
materialized, so its accepted STEP must be staged against the session and the
BOM node — never written onto an item — while a part page's run still attaches
to its item as it always has. Run end to end through ``_execute_script_job``
with the fake FreeCAD, so the routing is tested with a real exported file and
real metadata rather than against a mock of the function under test.
"""

from __future__ import annotations

import os
import sys

import pytest

from freecad_runner import runner, worker
from freecad_runner.models import FreecadScriptPayload

FAKE_LIB = os.path.join(os.path.dirname(os.path.abspath(__file__)), "fake_freecad")

JOB_ID = "11111111-1111-4111-8111-111111111111"
USER_ID = "22222222-2222-4222-8222-222222222222"
ITEM_ID = "33333333-3333-4333-8333-333333333333"
BRANCH_ID = "44444444-4444-4444-8444-444444444444"
SESSION_ID = "55555555-5555-4555-8555-555555555555"
SCRIPT = "import Part\nresult = Part.makeBox(40, 20, 5)\n"


class Writes:
    """Every row either insert was asked for."""

    def __init__(self) -> None:
        self.vault: list[dict] = []
        self.session: list[dict] = []


@pytest.fixture
def writes(monkeypatch: pytest.MonkeyPatch, tmp_path) -> Writes:
    monkeypatch.setattr(runner.settings, "freecad_python", sys.executable)
    monkeypatch.setattr(runner.settings, "freecad_lib_dir", FAKE_LIB)
    monkeypatch.setattr(worker.settings, "vault_root", str(tmp_path))
    monkeypatch.setattr(worker, "update_job_progress", lambda *a, **k: None)
    monkeypatch.setattr(worker, "add_job_log", lambda *a, **k: None)

    recorded = Writes()

    def insert_vault_file(**kwargs) -> str:
        recorded.vault.append(kwargs)
        return "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"

    def insert_session_file(**kwargs) -> str:
        recorded.session.append(kwargs)
        return "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"

    monkeypatch.setattr(worker, "insert_vault_file", insert_vault_file)
    monkeypatch.setattr(worker, "insert_session_file", insert_session_file)
    return recorded


def _payload(**target) -> FreecadScriptPayload:
    return FreecadScriptPayload(
        script=SCRIPT, partName="Base Plate", userId=USER_ID, persist=True, **target
    )


def test_a_session_run_is_staged_against_its_node_and_touches_no_item(
    writes: Writes, tmp_path
):
    result = worker._execute_script_job(
        JOB_ID, _payload(sessionId=SESSION_ID, nodeTempId="part-1")
    )

    assert result.ok is True
    assert writes.vault == []
    assert len(writes.session) == 1
    row = writes.session[0]
    assert row["session_id"] == SESSION_ID
    assert row["node_temp_id"] == "part-1"
    assert row["kind"] == "part_step"
    # The bytes are stored exactly where a vault file's would be...
    stored = os.path.join(str(tmp_path), row["storage_path"])
    assert os.path.getsize(stored) == row["file_size"] > 0
    # ...and the staged row keeps what cad_metadata carries, so the vault file
    # materialization makes of it loses nothing.
    assert row["metadata"]["software"] == "freecad"
    assert row["metadata"]["script"] == SCRIPT
    assert row["metadata"]["boundingBox"]["maxX"] == 40
    # The id comes back in the field the agent already reads.
    assert result.vaultFileId == "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"


def test_an_item_run_still_writes_a_vault_file(writes: Writes):
    result = worker._execute_script_job(
        JOB_ID, _payload(itemId=ITEM_ID, branchId=BRANCH_ID)
    )

    assert result.ok is True
    assert writes.session == []
    assert len(writes.vault) == 1
    row = writes.vault[0]
    assert row["item_id"] == ITEM_ID
    assert row["branch_id"] == BRANCH_ID
    assert row["file_category"] == "cad_model"
    assert row["cad_metadata"]["script"] == SCRIPT
    assert result.vaultFileId == "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"


@pytest.mark.parametrize(
    "target",
    [{}, {"sessionId": SESSION_ID}, {"branchId": BRANCH_ID}],
    ids=["no-target", "session-without-node", "branch-without-item"],
)
def test_a_persisting_run_with_nowhere_to_register_stores_nothing(
    writes: Writes, tmp_path, target
):
    with pytest.raises(ValueError):
        worker._execute_script_job(JOB_ID, _payload(**target))

    assert writes.vault == [] and writes.session == []
    # Refused before a byte was written: no orphaned blob under the vault root.
    assert list(tmp_path.rglob("*.step")) == []


def test_an_iterating_run_registers_nothing_whatever_its_target(writes: Writes):
    payload = FreecadScriptPayload(
        script=SCRIPT,
        partName="Base Plate",
        userId=USER_ID,
        persist=False,
        sessionId=SESSION_ID,
        nodeTempId="part-1",
    )

    result = worker._execute_script_job(JOB_ID, payload)

    assert result.ok is True
    assert result.vaultFileId is None
    assert writes.vault == [] and writes.session == []
