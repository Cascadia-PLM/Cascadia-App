# SPDX-License-Identifier: AGPL-3.0-or-later
# Copyright (c) 2026 Cascadia PLM LLC

"""Thin shim over the shared workers db layer (JOBS-8).

The jobs/vault SQL lives once in ``cascadia_worker_common.db``, shared with
the CAD converter and the FreeCAD runner. This module binds it to the
generator's settings and preserves the generator's one historical
difference: ``get_vault_file`` reads soft-deleted rows too, because the
generator re-reads STEPs it previously produced.

``store_generated_step`` is the one place a generated STEP is registered:
against an item, or against a design session that has no items yet.
"""

from __future__ import annotations

from typing import Optional

from cascadia_worker_common import db as _shared
from cascadia_worker_common.db import (  # noqa: F401 — re-exports
    RETRY_DELAYS_MS,
    JobCancelled,
    add_job_log,
    claim_job,
    close_connection,
    compute_file_hash,
    get_connection,
    get_job,
    get_stored_file_path,
    insert_session_file,
    insert_vault_file,
    mark_job_completed,
    mark_job_failed,
    update_job_progress,
)
from cascadia_worker_common.models import VaultFileRecord

from .config import settings

_shared.configure(settings.database_url)


def get_vault_file(file_id: str) -> Optional[VaultFileRecord]:
    """Fetch a vault file record by ID (to read previously generated STEPs)."""
    return _shared.get_vault_file(file_id, include_deleted=True)


def store_generated_step(
    *,
    file_name: str,
    file_size: int,
    file_hash: str,
    storage_path: str,
    uploaded_by: str,
    metadata: dict,
    item_id: Optional[str] = None,
    branch_id: Optional[str] = None,
    session_id: Optional[str] = None,
    node_temp_id: Optional[str] = None,
    kind: str = "part_step",
) -> str:
    """Register a stored STEP and return the id of the row that names it.

    A session target wins when both are given: a design session stages its
    files until materialization attaches them, and an item id travelling with
    one would be a caller's mistake, not an instruction to write to the vault
    early. ``metadata`` is what ``cad_metadata`` carries on a vault file and
    is kept whole on a session file, so nothing is lost when the file is
    attached later.
    """
    if session_id:
        if not node_temp_id:
            raise ValueError("a session-targeted file needs nodeTempId")
        return insert_session_file(
            session_id=session_id,
            kind=kind,
            file_name=file_name,
            file_size=file_size,
            mime_type="application/step",
            file_hash=file_hash,
            storage_path=storage_path,
            node_temp_id=node_temp_id,
            metadata=metadata,
        )
    if not item_id or not branch_id:
        raise ValueError(
            "a generated file needs itemId with branchId, or sessionId with nodeTempId"
        )
    return insert_vault_file(
        item_id=item_id,
        branch_id=branch_id,
        file_name=file_name,
        original_file_name=file_name,
        file_size=file_size,
        mime_type="application/step",
        file_hash=file_hash,
        storage_path=storage_path,
        uploaded_by=uploaded_by,
        file_category="cad_model",
        cad_metadata=metadata,
    )
