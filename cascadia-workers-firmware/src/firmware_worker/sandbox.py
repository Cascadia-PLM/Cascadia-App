# SPDX-License-Identifier: AGPL-3.0-or-later
# Copyright (c) 2026 Cascadia PLM LLC

"""Run a toolchain step in a child process the worker can afford to distrust.

Everything a job runs goes through :func:`run_sandboxed`, because every step
executes model-written code one way or another: a native unit test *is* the
model's code, a library's ``library.json`` can name a build script, and a
``lib_deps`` entry can bring anyone's. Same reasoning, and the same shape, as
the FreeCAD runner's ``runner.py``:

- an environment built from scratch — ``DATABASE_URL`` and ``RABBITMQ_URL``
  never reach the child;
- a working directory and ``HOME`` private to the job;
- resource limits, and its own session so the whole process group dies at the
  wall-clock deadline the parent enforces;
- output to a file under the file-size limit, not a pipe into the worker's
  memory.

What it is not: a network or filesystem jail. ``lib_deps`` needs the network,
and the child runs as the worker's user. The image compensates where it can:
the toolchains under ``PIO_HOME`` belong to root, so a job can read a
compiler but not replace it, and :func:`harden_worker_process` closes
``/proc/<pid>/environ``. The vault mount stays writable to a child.
"""

from __future__ import annotations

import logging
import math
import os
import shutil
import signal
import subprocess
import time
from dataclasses import dataclass
from typing import Optional

from .config import settings

logger = logging.getLogger(__name__)

# How much of a step's output file is ever read back into the worker.
MAX_OUTPUT_READ_BYTES = 2 * 1024 * 1024
MAX_CHILD_FILE_BYTES = 1024 * 1024 * 1024

# Names that must never be handed to a child, whatever a caller passes.
_FORBIDDEN_ENV = ("DATABASE_URL", "RABBITMQ_URL", "TEST_DATABASE_URL")


@dataclass
class RunOutcome:
    exit_code: Optional[int]
    output: str
    timed_out: bool
    duration_ms: int
    # The step could not be started at all (missing executable): the
    # environment's fault, never the project's.
    launch_error: Optional[str] = None


def pio_env(home: str, *, install: bool = False) -> dict[str, str]:
    """PlatformIO's directory settings for a job (or for the image build).

    With ``install=True`` — the image build's pre-warm, run as root — every
    directory is the image's, so what gets downloaded and compiled stays.

    A job gets everything under its private ``HOME`` instead, and only
    *reads* the image:

    - ``platforms`` and ``packages`` are symlinks to the image's root-owned
      directories. PlatformIO takes a ``<dir>.lock`` beside each on every
      run; through the symlink that lock lands in the job's own directory,
      and the toolchains themselves stay unwritable.
    - the compile cache is a private copy of the image's (a few megabytes of
      Arduino-core objects). SCons locks and writes its cache, and a shared
      writable one would let one job's build plant objects in the next's.
    """
    pio_home = settings.pio_home
    env = {
        "PLATFORMIO_SETTING_ENABLE_TELEMETRY": "No",
        "PLATFORMIO_SETTING_CHECK_PLATFORMIO_INTERVAL": "9999",
        "PLATFORMIO_SETTING_CHECK_PRUNE_SYSTEM_THRESHOLD": "0",
        "PLATFORMIO_NO_ANSI": "true",
        "CI": "true",
    }
    if install:
        env.update(
            PLATFORMIO_CORE_DIR=pio_home,
            PLATFORMIO_PLATFORMS_DIR=os.path.join(pio_home, "platforms"),
            PLATFORMIO_PACKAGES_DIR=os.path.join(pio_home, "packages"),
            PLATFORMIO_BUILD_CACHE_DIR=os.path.join(pio_home, "build-cache"),
        )
        return env

    private = os.path.join(home, "pio")
    os.makedirs(private, exist_ok=True)
    for name in ("platforms", "packages"):
        link = os.path.join(private, name)
        source = os.path.join(pio_home, name)
        if not os.path.lexists(link) and os.path.isdir(source):
            try:
                os.symlink(source, link, target_is_directory=True)
            except OSError as exc:  # a host without symlinks: not the image
                logger.warning("Could not link %s: %s", link, exc)
    cache = os.path.join(private, "build-cache")
    seed_cache = os.path.join(pio_home, "build-cache")
    if not os.path.exists(cache):
        if os.path.isdir(seed_cache):
            shutil.copytree(seed_cache, cache)
        else:
            os.makedirs(cache)
    env.update(
        PLATFORMIO_CORE_DIR=os.path.join(home, ".platformio"),
        PLATFORMIO_PLATFORMS_DIR=os.path.join(private, "platforms"),
        PLATFORMIO_PACKAGES_DIR=os.path.join(private, "packages"),
        PLATFORMIO_BUILD_CACHE_DIR=cache,
    )
    return env


def child_env(home: str, extra: Optional[dict[str, str]] = None) -> dict[str, str]:
    """A minimal environment for a child process, built rather than copied."""
    env: dict[str, str] = {
        "HOME": home,
        "TMPDIR": home,
        "TEMP": home,
        "TMP": home,
        "LANG": "C.UTF-8",
        "LC_ALL": "C.UTF-8",
        "PYTHONDONTWRITEBYTECODE": "1",
        "PYTHONUNBUFFERED": "1",
        "PYTHONIOENCODING": "utf-8",
    }
    for name in ("PATH", "SYSTEMROOT", "PATHEXT", "COMSPEC"):
        value = os.environ.get(name)
        if value:
            env[name] = value
    env.update(extra or {})
    for name in _FORBIDDEN_ENV:
        env.pop(name, None)
    return env


def _posix_limits(timeout_s: float):
    """A ``preexec_fn`` applying resource limits to the child (POSIX only)."""
    import resource  # noqa: PLC0415 — POSIX-only import

    def apply() -> None:
        resource.setrlimit(resource.RLIMIT_CORE, (0, 0))
        resource.setrlimit(
            resource.RLIMIT_FSIZE, (MAX_CHILD_FILE_BYTES, MAX_CHILD_FILE_BYTES)
        )
        # CPU time as a backstop behind the wall-clock kill. Generous: a
        # parallel compile spends several CPU-seconds per wall-second, but the
        # limit is per process, not per group.
        cpu = int(math.ceil(timeout_s)) + 30
        resource.setrlimit(resource.RLIMIT_CPU, (cpu, cpu + 10))
        if settings.child_memory_mb > 0:
            limit = settings.child_memory_mb * 1024 * 1024
            resource.setrlimit(resource.RLIMIT_AS, (limit, limit))
        # Its own session, so the whole process group can be killed at once.
        os.setsid()

    return apply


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


def _read_tail(path: str, limit: int) -> str:
    try:
        size = os.path.getsize(path)
        with open(path, "rb") as fh:
            if size > limit:
                fh.seek(size - limit)
            data = fh.read()
    except OSError:
        return ""
    return data.decode("utf-8", errors="replace")


def run_sandboxed(
    argv: list[str],
    *,
    cwd: str,
    home: str,
    timeout_s: float,
    extra_env: Optional[dict[str, str]] = None,
    log_name: str = "step",
) -> RunOutcome:
    """Run ``argv`` to completion or to its deadline; never raises for either.

    ``home`` must be private to the job. stdout and stderr are interleaved
    into one file there, which is what a person would have seen in a terminal
    and what the parsers expect.
    """
    os.makedirs(home, exist_ok=True)
    started = time.monotonic()
    log_path = os.path.join(home, f"{log_name}.log")
    popen_kwargs: dict = {
        "cwd": cwd,
        "env": child_env(home, extra_env),
        "stdin": subprocess.DEVNULL,
        "stderr": subprocess.STDOUT,
    }
    if os.name == "posix":
        popen_kwargs["preexec_fn"] = _posix_limits(timeout_s)

    timed_out = False
    with open(log_path, "wb") as log:
        try:
            proc = subprocess.Popen(argv, stdout=log, **popen_kwargs)
        except OSError as exc:
            return RunOutcome(
                exit_code=None,
                output="",
                timed_out=False,
                duration_ms=0,
                launch_error=f"could not start {argv[0]}: {exc}",
            )
        try:
            proc.wait(timeout=timeout_s)
        except subprocess.TimeoutExpired:
            timed_out = True
            _kill(proc)
            try:
                proc.wait(timeout=10)
            except Exception:
                pass
        finally:
            # A step that exits leaving grandchildren behind must not keep
            # them: the group dies with the step either way.
            if os.name == "posix":
                try:
                    os.killpg(proc.pid, signal.SIGKILL)
                except (ProcessLookupError, PermissionError):
                    pass

    return RunOutcome(
        exit_code=proc.returncode,
        output=_read_tail(log_path, MAX_OUTPUT_READ_BYTES),
        timed_out=timed_out,
        duration_ms=int((time.monotonic() - started) * 1000),
    )


def harden_worker_process() -> None:
    """Make this process's ``/proc/<pid>/environ`` unreadable to its children.

    A child runs as the same user, and Linux lets a user read the environment
    of its own processes — which would hand a native test the credentials the
    scrubbed environment withheld. Clearing the dumpable flag makes those
    files root-owned. The flag resets on ``execve``, so children are
    unaffected. Best effort: absent on non-Linux hosts, where nothing here
    runs model code anyway.
    """
    try:
        import ctypes  # noqa: PLC0415

        libc = ctypes.CDLL(None, use_errno=True)
        PR_SET_DUMPABLE = 4
        if libc.prctl(PR_SET_DUMPABLE, 0, 0, 0, 0) != 0:
            logger.warning("prctl(PR_SET_DUMPABLE, 0) failed")
    except Exception as exc:
        logger.info("Process hardening unavailable: %s", exc)
