# SPDX-License-Identifier: AGPL-3.0-or-later
# Copyright (c) 2026 Cascadia PLM LLC

"""Run one simulation job, whoever asked: the RabbitMQ worker or the CLI.

``run_job`` is the single path both take. What differs between them is
injected: how a file id becomes a path (the database in the worker; a path on
disk in the CLI) and where a report goes (the vault and a
``design_session_files`` row; an output directory).

The rule every branch keeps: a simulation that runs and finds a problem, or an
input the solver rejects, *returns* a result with ``ok: false``. Only an
infrastructure fault — a solver that is not installed, a harness that is
missing, a bug in this worker — raises, and the worker turns that into a
failed job.
"""

from __future__ import annotations

import json
import logging
import os
import sys
import tempfile
from typing import Any, Callable, Optional

from pydantic import BaseModel, ValidationError

from .config import settings
from .models import (
    FeaFiles,
    FeaPayload,
    FeaResult,
    MassPayload,
    MassResult,
    MotionPayload,
    MotionResult,
    ScriptPayload,
    ScriptResult,
    SpicePayload,
    SpiceResult,
)
from .sandbox import run_child

logger = logging.getLogger(__name__)

JOB_TYPES = ("sim.spice", "sim.fea", "sim.motion", "sim.mass", "sim.script")

# (file id) -> absolute path of a readable file, or None.
FileResolver = Callable[[str], Optional[str]]
# (payload, source path, file name, metadata) -> the stored file's id (or path).
ReportStore = Callable[[FeaPayload, str, str, dict], str]
Progress = Callable[[int, str], None]


def _validation_message(exc: ValidationError) -> list[str]:
    return [
        f"payload.{'.'.join(str(p) for p in err['loc'])}: {err['msg']}"
        for err in exc.errors()[:10]
    ]


def _python_path() -> str:
    """PYTHONPATH for the compute child: this package and the shared one."""
    import cascadia_worker_common  # noqa: PLC0415

    here = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    common = os.path.dirname(os.path.dirname(os.path.abspath(cascadia_worker_common.__file__)))
    return os.pathsep.join(dict.fromkeys([here, common]))


def _run_compute(
    job_type: str,
    payload: dict[str, Any],
    files: dict[str, str],
    budget_s: float,
    work_dir: str,
) -> tuple[Optional[dict[str, Any]], Optional[str]]:
    """Run the compute child. Returns (response, problem): exactly one is set.

    ``problem`` is a sentence for the agent — the child was killed at its
    deadline or the kernel crashed on this geometry. A response carrying
    ``error`` is a fault in the worker's own code and is raised instead.
    """
    request = {
        "type": job_type,
        "payload": payload,
        "files": files,
        "options": {
            "budgetS": budget_s,
            "maxNodes": settings.fea_max_nodes,
            "threads": settings.fea_threads,
        },
    }
    with open(os.path.join(work_dir, "request.json"), "w", encoding="utf-8") as fh:
        json.dump(request, fh)

    outcome = run_child(
        [sys.executable, "-m", "sim_worker.compute", "request.json", "response.json"],
        work_dir=work_dir,
        timeout_s=budget_s + 30.0,
        env_extra={"PYTHONPATH": _python_path()},
        memory_mb=settings.compute_memory_mb,
        file_mb=2048,
        capture_chars=settings.output_capture_chars,
    )
    if outcome.spawn_error:
        raise RuntimeError(f"compute process could not be started: {outcome.spawn_error}")
    if outcome.timed_out:
        return None, (
            f"the computation exceeded its {budget_s:.0f}s budget and was stopped. "
            "Simplify the geometry or ask for less (a coarser mesh, fewer steps, fewer parts)."
        )

    response_path = os.path.join(work_dir, "response.json")
    if not os.path.exists(response_path):
        detail = (outcome.stderr or outcome.stdout).strip()[-300:] or "no output"
        if "ModuleNotFoundError" in detail or "ImportError" in detail:
            raise RuntimeError(f"compute process could not import its modules: {detail}")
        return None, (
            f"the geometry kernel crashed on this input (exit status {outcome.returncode}). "
            "This usually means invalid or degenerate geometry in a STEP file; rebuild "
            f"the part as a clean solid. Last output: {detail}"
        )
    with open(response_path, "r", encoding="utf-8") as fh:
        response = json.load(fh)
    if response.get("error"):
        raise RuntimeError(f"compute process failed:\n{response['error']}")
    return response, None


def _resolve_all(ids: list[str], resolve_file: FileResolver) -> dict[str, str]:
    files: dict[str, str] = {}
    for file_id in dict.fromkeys(ids):
        path = resolve_file(file_id)
        if path:
            files[file_id] = path
    return files


def run_job(
    job_type: str,
    raw_payload: dict[str, Any],
    *,
    resolve_file: FileResolver,
    store_report: Optional[ReportStore] = None,
    progress: Optional[Progress] = None,
) -> BaseModel:
    """Run one job and return its result model. See the module docstring for
    what raises and what does not."""
    report_progress = progress or (lambda _pct, _msg: None)

    if job_type == "sim.spice":
        from .spice import run_spice  # noqa: PLC0415

        try:
            spice_payload = SpicePayload(**raw_payload)
        except ValidationError as exc:
            return SpiceResult(ok=False, errorMessage="; ".join(_validation_message(exc)))
        report_progress(10, "Running ngspice...")
        return run_spice(spice_payload)

    if job_type == "sim.script":
        from .script import run_script  # noqa: PLC0415

        try:
            script_payload = ScriptPayload(**raw_payload)
        except ValidationError as exc:
            return ScriptResult(ok=False, errorMessage="; ".join(_validation_message(exc)))
        report_progress(10, "Running script...")
        return run_script(script_payload)

    if job_type == "sim.fea":
        try:
            fea_payload = FeaPayload(**raw_payload)
        except ValidationError as exc:
            return FeaResult(ok=False, issues=_validation_message(exc))
        report_progress(5, "Resolving STEP file...")
        files = _resolve_all([fea_payload.stepFileId], resolve_file)
        with tempfile.TemporaryDirectory(prefix="sim_fea_") as work_dir:
            report_progress(10, "Meshing and solving...")
            response, problem = _run_compute(
                job_type, raw_payload, files, settings.fea_timeout_ms / 1000.0, work_dir
            )
            if problem or response is None:
                return FeaResult(ok=False, issues=[problem or "no result"])
            result = FeaResult(**response["result"])
            report_name = response.get("report")
            if fea_payload.persist and store_report and report_name:
                source = os.path.join(work_dir, os.path.basename(report_name))
                if os.path.exists(source):
                    report_progress(90, "Storing report...")
                    metadata = {
                        "simulation": "fea",
                        "ok": result.ok,
                        "maxVonMisesMPa": result.maxVonMisesMPa,
                        "maxDisplacementMm": result.maxDisplacementMm,
                        "safetyFactor": result.safetyFactor,
                        "material": fea_payload.material.name,
                        "stepFileId": fea_payload.stepFileId,
                    }
                    stored = store_report(
                        fea_payload,
                        source,
                        "fea-report.json",
                        {k: v for k, v in metadata.items() if v is not None},
                    )
                    result.files = FeaFiles(report=stored)
            return result

    if job_type == "sim.motion":
        try:
            motion_payload = MotionPayload(**raw_payload)
        except ValidationError as exc:
            return MotionResult(ok=False, issues=_validation_message(exc))
        report_progress(5, "Resolving STEP files...")
        files = _resolve_all([p.stepFileId for p in motion_payload.parts], resolve_file)
        with tempfile.TemporaryDirectory(prefix="sim_motion_") as work_dir:
            report_progress(10, "Sweeping the joint...")
            response, problem = _run_compute(
                job_type, raw_payload, files, settings.motion_timeout_ms / 1000.0, work_dir
            )
            if problem or response is None:
                return MotionResult(ok=False, issues=[problem or "no result"])
            return MotionResult(**response["result"])

    if job_type == "sim.mass":
        try:
            mass_payload = MassPayload(**raw_payload)
        except ValidationError as exc:
            return MassResult(ok=False, issues=_validation_message(exc))
        report_progress(5, "Resolving STEP files...")
        files = _resolve_all([p.stepFileId for p in mass_payload.parts], resolve_file)
        with tempfile.TemporaryDirectory(prefix="sim_mass_") as work_dir:
            report_progress(10, "Measuring parts...")
            response, problem = _run_compute(
                job_type, raw_payload, files, settings.mass_timeout_ms / 1000.0, work_dir
            )
            if problem or response is None:
                return MassResult(ok=False, issues=[problem or "no result"])
            return MassResult(**response["result"])

    raise ValueError(f"Unexpected job type {job_type!r} on the simulation queue")
