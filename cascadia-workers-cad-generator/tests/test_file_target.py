# SPDX-License-Identifier: AGPL-3.0-or-later
# Copyright (c) 2026 Cascadia PLM LLC

"""Where a generated STEP is registered, and where a child STEP is read from.

Data-integrity gate. A design session has no PLM items until it is
materialized: its parts and assemblies must be staged against the session and
their BOM nodes, never written onto an item, and an assembly must be able to
compose from children that exist only as staged files. A job that names an
item still attaches to it, as it always has.

The three executors run for real here — templates, mechanisms and the OCCT
composition — with only the database calls replaced, so what is asserted is
the row each would have written, not a mock's echo.
"""

from __future__ import annotations

import os

import cadquery as cq
import pytest

from cad_generator import db, worker
from cad_generator.models import (
    AssemblyComposePayload,
    MechanismGenerationPayload,
    ParametricGenerationPayload,
)

JOB_ID = "11111111-1111-4111-8111-111111111111"
USER_ID = "22222222-2222-4222-8222-222222222222"
ITEM_ID = "33333333-3333-4333-8333-333333333333"
BRANCH_ID = "44444444-4444-4444-8444-444444444444"
SESSION_ID = "55555555-5555-4555-8555-555555555555"
CHILD_FILE_ID = "66666666-6666-4666-8666-666666666666"

SPEC = {
    "shapeTemplate": "bushing",
    "parameters": {"od": 20, "id": 10, "length": 30},
}


class Writes:
    """Every row either insert was asked for."""

    def __init__(self) -> None:
        self.vault: list[dict] = []
        self.session: list[dict] = []


@pytest.fixture
def writes(monkeypatch: pytest.MonkeyPatch, tmp_path) -> Writes:
    monkeypatch.setattr(worker.settings, "vault_root", str(tmp_path))
    monkeypatch.setattr(worker, "update_job_progress", lambda *a, **k: None)
    monkeypatch.setattr(worker, "add_job_log", lambda *a, **k: None)

    recorded = Writes()

    def insert_vault_file(**kwargs) -> str:
        recorded.vault.append(kwargs)
        return f"vault-{len(recorded.vault)}"

    def insert_session_file(**kwargs) -> str:
        recorded.session.append(kwargs)
        return f"staged-{len(recorded.session)}"

    # Patched where store_generated_step looks them up, so the routing under
    # test is the real one.
    monkeypatch.setattr(db, "insert_vault_file", insert_vault_file)
    monkeypatch.setattr(db, "insert_session_file", insert_session_file)
    return recorded


def _parametric(**target) -> ParametricGenerationPayload:
    return ParametricGenerationPayload(
        partTempId="part-1", partName="Bushing", userId=USER_ID, spec=SPEC, **target
    )


def test_a_session_part_is_staged_against_its_node_and_touches_no_item(
    writes: Writes, tmp_path
):
    result = worker._execute_generation(
        JOB_ID, _parametric(sessionId=SESSION_ID, nodeTempId="part-1")
    )

    assert writes.vault == []
    assert len(writes.session) == 1
    row = writes.session[0]
    assert (row["session_id"], row["node_temp_id"]) == (SESSION_ID, "part-1")
    assert row["kind"] == "part_step"
    # Stored where a vault file's bytes would be, with the metadata a vault
    # file would carry.
    stored = os.path.join(str(tmp_path), row["storage_path"])
    assert os.path.getsize(stored) == row["file_size"] > 0
    assert row["metadata"]["software"] == "cadquery"
    assert row["metadata"]["template"] == "bushing"
    assert "boundingBox" in row["metadata"]
    assert result.vaultFileId == "staged-1"


def test_an_item_part_still_writes_a_vault_file(writes: Writes):
    result = worker._execute_generation(
        JOB_ID, _parametric(itemId=ITEM_ID, branchId=BRANCH_ID)
    )

    assert writes.session == []
    assert len(writes.vault) == 1
    row = writes.vault[0]
    assert (row["item_id"], row["branch_id"]) == (ITEM_ID, BRANCH_ID)
    assert row["file_category"] == "cad_model"
    assert row["cad_metadata"]["template"] == "bushing"
    assert result.vaultFileId == "vault-1"


@pytest.mark.parametrize(
    "target",
    [{}, {"sessionId": SESSION_ID}, {"itemId": ITEM_ID}],
    ids=["no-target", "session-without-node", "item-without-branch"],
)
def test_a_part_with_nowhere_to_register_is_refused(writes: Writes, target):
    with pytest.raises(ValueError):
        worker._execute_generation(JOB_ID, _parametric(**target))

    assert writes.vault == [] and writes.session == []


def test_a_session_mechanism_stages_each_role_under_its_own_node(writes: Writes):
    payload = MechanismGenerationPayload(
        assemblyTempId="asm-1",
        assemblyName="Linear Drive",
        mechanismType="rack_and_pinion",
        parameters={
            "module": 2,
            "rack_length": 120,
            "rack_height": 15,
            "rack_thickness": 10,
            "pinion_teeth": 16,
            "pinion_face_width": 10,
        },
        partMapping=[
            {"role": "rack", "tempId": "node-rack"},
            {"role": "pinion", "tempId": "node-pinion"},
        ],
        sessionId=SESSION_ID,
        userId=USER_ID,
    )

    result = worker._execute_mechanism_generation(JOB_ID, payload)

    assert writes.vault == []
    staged_nodes = {row["node_temp_id"] for row in writes.session}
    assert staged_nodes == {"node-rack", "node-pinion"}
    assert {row["kind"] for row in writes.session} == {"part_step"}
    assert all(row["session_id"] == SESSION_ID for row in writes.session)
    # Each role reports the row that is its own.
    by_node = {row["node_temp_id"]: row for row in writes.session}
    assert by_node["node-rack"]["metadata"]["role"] == "rack"
    assert set(result.outputs) == {"rack", "pinion"}


@pytest.fixture
def staged_child(monkeypatch: pytest.MonkeyPatch, tmp_path) -> str:
    """A child STEP that exists only as a staged session file."""
    relative = os.path.join("cad-output", "earlier-job", "Block.step")
    absolute = os.path.join(str(tmp_path), relative)
    os.makedirs(os.path.dirname(absolute))
    cq.exporters.export(cq.Workplane("XY").box(10, 10, 10), absolute)

    def get_stored_file_path(file_id: str):
        # What the shared lookup returns for an id found in either table.
        return (relative, "Block.step") if file_id == CHILD_FILE_ID else None

    monkeypatch.setattr(worker, "get_stored_file_path", get_stored_file_path)
    return CHILD_FILE_ID


def _assembly(**extra) -> AssemblyComposePayload:
    return AssemblyComposePayload(
        assemblyTempId="asm-1",
        assemblyName="Stack",
        userId=USER_ID,
        placements=[
            {
                "tempId": "block",
                "partName": f"Block {index}",
                "stepFileKey": CHILD_FILE_ID,
                "transform": {
                    "translation": {"x": 0, "y": 0, "z": index * 20},
                    "rotation": {"x": 0, "y": 0, "z": 0},
                },
            }
            for index in range(2)
        ],
        **extra,
    )


def test_a_session_assembly_composes_from_staged_children_and_is_staged(
    writes: Writes, staged_child: str, tmp_path
):
    result = worker._execute_assembly_composition(
        JOB_ID, _assembly(sessionId=SESSION_ID, nodeTempId="asm-1")
    )

    assert writes.vault == []
    assert len(writes.session) == 1
    row = writes.session[0]
    assert (row["session_id"], row["node_temp_id"]) == (SESSION_ID, "asm-1")
    assert row["kind"] == "assembly_step"
    assert row["metadata"]["childCount"] == 2
    assert os.path.exists(os.path.join(str(tmp_path), row["storage_path"]))
    # Two 10 mm blocks, 20 mm apart: the children really were read and placed.
    assert len(result.placedParts) == 2
    assert result.boundingBox.maxZ - result.boundingBox.minZ == pytest.approx(30)


def test_a_check_only_run_needs_no_target_and_registers_nothing(
    writes: Writes, staged_child: str
):
    result = worker._execute_assembly_composition(JOB_ID, _assembly(checkOnly=True))

    assert result.vaultFileId is None
    assert writes.vault == [] and writes.session == []
    assert len(result.placedParts) == 2


def test_an_unknown_child_file_fails_the_composition(writes: Writes, staged_child: str):
    payload = _assembly(sessionId=SESSION_ID, nodeTempId="asm-1")
    payload.placements[0].stepFileKey = "77777777-7777-4777-8777-777777777777"

    with pytest.raises(ValueError):
        worker._execute_assembly_composition(JOB_ID, payload)

    assert writes.session == []
