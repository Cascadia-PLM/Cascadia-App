# SPDX-License-Identifier: AGPL-3.0-or-later
# Copyright (c) 2026 Cascadia PLM LLC

"""``sim.script`` — run one calculation script in a child interpreter.

The script is checked statically (``script_guard.py``), then run by the
harness (``script_harness.py``) in a separate process with a scrubbed
environment, a private working directory, resource limits and a wall-clock
deadline. A script that raises, leaves no ``results`` or fails an assertion
is a completed job with ``ok: false``.
"""

from __future__ import annotations

import json
import os
import shutil
import signal
import sys
import tempfile
from typing import Any, Optional

from .config import settings
from .models import ScriptAssertionResult, ScriptPayload, ScriptResult
from .sandbox import run_child
from .script_guard import check_script
from .spice import evaluate_assertions

HARNESS_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), "script_harness.py")

# Time allowed for the interpreter to start and import numpy before the
# script's own budget begins to matter.
STARTUP_ALLOWANCE_S = 20.0


def _result(
    payload: ScriptPayload,
    *,
    results: dict[str, float],
    stdout: str = "",
    error: Optional[str] = None,
    tb: Optional[str] = None,
) -> ScriptResult:
    assertions = [
        ScriptAssertionResult(**a)
        for a in evaluate_assertions(payload.assertions, results, "name")
    ]
    if error is None:
        failed = next((a for a in assertions if not a.passed), None)
        if failed is not None:
            bounds = []
            if failed.min is not None:
                bounds.append(f"min {failed.min:g}")
            if failed.max is not None:
                bounds.append(f"max {failed.max:g}")
            if failed.value is None:
                error = (
                    f"assertion failed: `results` has no entry named '{failed.name}' "
                    f"(it has: {', '.join(sorted(results)) or 'nothing'})"
                )
            else:
                error = (
                    f"assertion failed: {failed.name} = {failed.value:g} "
                    f"({', '.join(bounds) or 'no bounds'})"
                )
    return ScriptResult(
        ok=error is None,
        results=results,
        assertions=assertions,
        stdout=stdout,
        errorMessage=error,
        traceback=tb,
    )


def run_script(payload: ScriptPayload, work_dir: Optional[str] = None) -> ScriptResult:
    """Run one script. Raises only for infrastructure faults."""
    violations = check_script(payload.script)
    if violations:
        return _result(
            payload,
            results={},
            error="script rejected: " + "; ".join(violations[:5]),
        )

    if not os.path.exists(HARNESS_PATH):
        raise RuntimeError(f"harness not found at {HARNESS_PATH}")

    timeout_ms = min(payload.timeoutMs or settings.script_timeout_ms, settings.max_script_timeout_ms)
    timeout_s = max(timeout_ms, 1000) / 1000.0

    own_dir = work_dir is None
    run_dir = work_dir or tempfile.mkdtemp(prefix="sim_script_")
    report: dict[str, Any] = {}
    try:
        script_path = os.path.join(run_dir, "calculation.py")
        report_path = os.path.join(run_dir, "report.json")
        with open(script_path, "w", encoding="utf-8") as fh:
            fh.write(payload.script)

        # -I: isolated mode — no PYTHON* variables, no user site, no cwd on
        # sys.path, so a file the script somehow left behind is never imported.
        outcome = run_child(
            [sys.executable, "-I", "-B", HARNESS_PATH],
            work_dir=run_dir,
            timeout_s=timeout_s + STARTUP_ALLOWANCE_S,
            env_extra={
                "SIM_SCRIPT_PATH": script_path,
                "SIM_SCRIPT_REPORT": report_path,
                "SIM_SCRIPT_BUDGET_S": f"{timeout_s:.3f}",
            },
            memory_mb=settings.script_memory_mb,
            file_mb=8,
            capture_chars=settings.output_capture_chars,
        )
        if os.path.exists(report_path):
            try:
                with open(report_path, "r", encoding="utf-8") as fh:
                    report = json.load(fh)
            except Exception:
                report = {}
    finally:
        if own_dir:
            shutil.rmtree(run_dir, ignore_errors=True)

    if outcome.spawn_error:
        raise RuntimeError(f"interpreter could not be started: {outcome.spawn_error}")

    # The harness arms SIGALRM for the script's budget; dying of it is the
    # ordinary way a runaway script ends.
    alarmed = not report and outcome.returncode == -int(getattr(signal, "SIGALRM", 14))
    if outcome.timed_out or alarmed:
        return _result(
            payload,
            results={},
            stdout=outcome.stdout,
            error=(
                f"the script exceeded its {timeout_s:.0f}s budget and was killed. "
                "Remove unbounded loops or reduce the problem size."
            ),
        )

    if not report:
        detail = (outcome.stderr or outcome.stdout).strip()[-400:] or "no output"
        return _result(
            payload,
            results={},
            stdout=outcome.stdout,
            error=(
                f"the script process ended (exit status {outcome.returncode}) without "
                f"a report — usually memory exhaustion or a crash in native code: {detail}"
            ),
        )

    results = {str(k): float(v) for k, v in (report.get("results") or {}).items()}
    if not report.get("ok"):
        issues = report.get("issues") or []
        message = report.get("errorMessage") or (issues[0] if issues else "the script failed")
        if len(issues) > 1:
            message = "; ".join(issues[:5])
        return _result(
            payload,
            results=results,
            stdout=outcome.stdout,
            error=message,
            tb=report.get("traceback"),
        )

    return _result(payload, results=results, stdout=outcome.stdout)
