# SPDX-License-Identifier: AGPL-3.0-or-later
# Copyright (c) 2026 Cascadia PLM LLC

"""Run one program in a separate, limited process and collect what it printed.

Everything this worker executes on behalf of a job — ngspice on a
model-written deck, the interpreter on a model-written script, the geometry
and meshing code, CalculiX — goes through :func:`run_child`. The reasons are
the FreeCAD runner's (see its ``runner.py``), and they apply twice over here:

- SPICE decks and calculation scripts are untrusted, model-written text. A
  child process gets an environment built from scratch (no database or broker
  credentials), a working directory of its own, resource limits, and a hard
  wall-clock deadline the parent enforces by killing the whole process group.
- The solvers and the CAD kernel are native code. A boolean that never
  returns, a mesher that segfaults or a solver that eats the machine takes
  down one child, and the job is reported with the reason.
"""

from __future__ import annotations

import logging
import math
import os
import signal
import subprocess
import time
from dataclasses import dataclass
from typing import Optional

logger = logging.getLogger(__name__)

# Passed through from the worker's own environment when set. Deliberately a
# short allowlist: DATABASE_URL and RABBITMQ_URL must never reach a child.
_PASSTHROUGH = ("PATH", "SYSTEMROOT", "PATHEXT", "COMSPEC", "LD_LIBRARY_PATH")


@dataclass
class ChildOutcome:
    returncode: Optional[int]
    stdout: str
    stderr: str
    duration_s: float
    timed_out: bool = False
    # Set when the program could not be started at all (missing binary).
    spawn_error: Optional[str] = None


def child_env(work_dir: str, extra: Optional[dict[str, str]] = None) -> dict[str, str]:
    """A minimal environment for a child, built from scratch rather than
    copied from the worker's."""
    env: dict[str, str] = {
        "HOME": work_dir,
        "TMPDIR": work_dir,
        "TEMP": work_dir,
        "TMP": work_dir,
        "LANG": "C.UTF-8",
        "LC_ALL": "C.UTF-8",
        "PYTHONDONTWRITEBYTECODE": "1",
        "PYTHONUNBUFFERED": "1",
        "PYTHONIOENCODING": "utf-8",
        # One thread unless the caller says otherwise: BLAS thread pools
        # multiply a runaway job's cost and gain a small calculation nothing.
        "OMP_NUM_THREADS": "1",
        "OPENBLAS_NUM_THREADS": "1",
        "MKL_NUM_THREADS": "1",
    }
    for name in _PASSTHROUGH:
        value = os.environ.get(name)
        if value:
            env[name] = value
    if extra:
        env.update(extra)
    return env


def _posix_limits(timeout_s: float, memory_mb: int, file_mb: int):
    """A ``preexec_fn`` applying resource limits to the child (POSIX only)."""
    import resource  # noqa: PLC0415 — POSIX-only import

    def apply() -> None:
        # No core dumps: a segfaulting solver must not fill the disk.
        resource.setrlimit(resource.RLIMIT_CORE, (0, 0))
        size = file_mb * 1024 * 1024
        resource.setrlimit(resource.RLIMIT_FSIZE, (size, size))
        # CPU time as a backstop behind the wall-clock kill. Multi-threaded
        # solvers accumulate CPU time across threads, hence the factor.
        cpu = int(math.ceil(timeout_s)) * 8 + 30
        resource.setrlimit(resource.RLIMIT_CPU, (cpu, cpu + 10))
        if memory_mb > 0:
            limit = memory_mb * 1024 * 1024
            resource.setrlimit(resource.RLIMIT_AS, (limit, limit))
        # Its own session, so the whole process group can be killed at once.
        os.setsid()

    return apply


def tail(text: str, chars: int) -> str:
    if len(text) <= chars:
        return text
    return "…" + text[-chars:]


def _kill(proc: subprocess.Popen) -> None:
    """Kill the child and, on POSIX, everything it spawned."""
    try:
        if os.name == "posix":
            os.killpg(proc.pid, signal.SIGKILL)
        else:
            proc.kill()
    except ProcessLookupError:
        pass
    except Exception as exc:  # pragma: no cover — best effort
        logger.warning("Could not kill child process %s: %s", proc.pid, exc)


def run_child(
    argv: list[str],
    *,
    work_dir: str,
    timeout_s: float,
    env_extra: Optional[dict[str, str]] = None,
    memory_mb: int = 0,
    file_mb: int = 512,
    capture_chars: int = 8000,
) -> ChildOutcome:
    """Run ``argv`` in ``work_dir`` under the limits above.

    ``work_dir`` must exist and be private to this run: it is the child's
    working directory, its HOME and its temp directory.
    """
    started = time.monotonic()
    popen_kwargs: dict = {
        "cwd": work_dir,
        "env": child_env(work_dir, env_extra),
        "stdin": subprocess.DEVNULL,
        "stdout": subprocess.PIPE,
        "stderr": subprocess.PIPE,
        "text": True,
        "encoding": "utf-8",
        "errors": "replace",
    }
    if os.name == "posix":
        popen_kwargs["preexec_fn"] = _posix_limits(timeout_s, memory_mb, file_mb)

    try:
        proc = subprocess.Popen(argv, **popen_kwargs)
    except (FileNotFoundError, PermissionError) as exc:
        return ChildOutcome(
            returncode=None, stdout="", stderr="", duration_s=0.0, spawn_error=str(exc)
        )

    timed_out = False
    try:
        stdout, stderr = proc.communicate(timeout=timeout_s)
    except subprocess.TimeoutExpired:
        timed_out = True
        _kill(proc)
        try:
            stdout, stderr = proc.communicate(timeout=10)
        except Exception:
            stdout, stderr = "", ""

    return ChildOutcome(
        returncode=proc.returncode,
        stdout=tail(stdout or "", capture_chars),
        stderr=tail(stderr or "", capture_chars),
        duration_s=time.monotonic() - started,
        timed_out=timed_out,
    )
