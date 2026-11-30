# SPDX-License-Identifier: AGPL-3.0-or-later
# Copyright (c) 2026 Cascadia PLM LLC

"""The calculation-script harness — runs inside the child interpreter.

``script.py`` spawns this file as a separate process (``python -I``) for
every script. It imports nothing from ``sim_worker`` except the static guard,
which it loads from its own directory. Everything it needs arrives in
environment variables:

    SIM_SCRIPT_PATH     path of the script to run
    SIM_SCRIPT_REPORT   path to write the JSON report to
    SIM_SCRIPT_BUDGET_S seconds the script itself may run

The report file is the source of truth; the exit code and the captured output
are diagnostics. The harness writes the report and leaves through
``os._exit``, so a script's stray thread cannot turn a finished run into a
hung one.

Three fences, none of which is the wall (the process limits in ``sandbox.py``
and the container are):

- the static scan from ``script_guard.py``, repeated here so the harness
  never depends on its caller having run it;
- builtins with file, interpreter and attribute-by-string access removed;
- an ``__import__`` that admits only the allowlisted modules and hands out
  *facades* of them — copies with every attribute that is itself a module
  (``statistics.sys``), private, or file-touching (``numpy.load``) left out.
"""

from __future__ import annotations

import builtins
import json
import math
import os
import signal
import sys
import time
import traceback
import types
from typing import Any

SCRIPT_FILENAME = "calculation.py"
MAX_RESULTS = 500

_EXIT_OK = 0
_EXIT_SCRIPT_FAILED = 1

# numpy submodules a facade keeps (as facades themselves).
_SUBMODULES: dict[str, frozenset[str]] = {
    "numpy": frozenset({"linalg", "random", "fft", "polynomial"}),
}


def _write_report(path: str, report: dict[str, Any]) -> None:
    tmp = f"{path}.tmp"
    with open(tmp, "w", encoding="utf-8") as fh:
        json.dump(report, fh)
        fh.flush()
        os.fsync(fh.fileno())
    os.replace(tmp, path)


def _finish(report_path: str, report: dict[str, Any], code: int) -> None:
    try:
        sys.stdout.flush()
        sys.stderr.flush()
    except Exception:
        pass
    _write_report(report_path, report)
    os._exit(code)


def _facade(module: types.ModuleType, forbidden: frozenset[str], root: str) -> types.ModuleType:
    """A copy of ``module`` holding only what a calculation may touch."""
    keep_children = _SUBMODULES.get(root, frozenset()) if module.__name__ == root else frozenset()
    copy = types.ModuleType(module.__name__, module.__doc__)
    for name in dir(module):
        if name.startswith("_") or name in forbidden:
            continue
        try:
            value = getattr(module, name)
        except Exception:
            continue
        if isinstance(value, types.ModuleType):
            if name in keep_children:
                copy.__dict__[name] = _facade(value, forbidden, root)
            continue
        copy.__dict__[name] = value
    return copy


def _restricted_builtins(
    allowed_roots: frozenset[str], forbidden_names: Any, forbidden_attrs: frozenset[str]
) -> dict[str, Any]:
    safe = dict(vars(builtins))
    for name in forbidden_names:
        safe.pop(name, None)

    real_import = builtins.__import__
    facades: dict[str, types.ModuleType] = {}

    def guarded_import(name, globals=None, locals=None, fromlist=(), level=0):  # noqa: A002
        root = name.split(".")[0] if name else ""
        if level != 0 or root not in allowed_roots:
            raise ImportError(
                f"import of '{root or name}' is not allowed in a calculation script. "
                f"Available: {', '.join(sorted(allowed_roots))}"
            )
        if root not in facades:
            real_import(root)
            facades[root] = _facade(sys.modules[root], forbidden_attrs, root)
        target = facades[root]
        if not fromlist:
            # `import a.b` binds `a`; make sure a.b exists on the facade.
            walk = target
            for part in name.split(".")[1:]:
                if not hasattr(walk, part):
                    raise ImportError(f"'{name}' is not available in a calculation script")
                walk = walk.__dict__[part]
            return target
        for part in name.split(".")[1:]:
            if part not in target.__dict__:
                raise ImportError(f"'{name}' is not available in a calculation script")
            target = target.__dict__[part]
        return target

    safe["__import__"] = guarded_import
    return safe


def _script_traceback(exc: BaseException) -> str:
    """The traceback with the harness's own frames removed."""
    frames = traceback.extract_tb(exc.__traceback__)
    script_frames = [f for f in frames if f.filename == SCRIPT_FILENAME]
    shown = script_frames if script_frames else frames[-1:]
    lines = ["Traceback (most recent call last):"]
    lines.extend(traceback.format_list(shown))
    lines.extend(traceback.format_exception_only(type(exc), exc))
    return "".join(line if line.endswith("\n") else f"{line}\n" for line in lines)


def _collect_results(value: Any) -> tuple[dict[str, float], list[str]]:
    """Validate what the script left in ``results``: (numbers, problems)."""
    if value is None:
        return {}, [
            "the script did not assign `results`. Assign a dict of name -> number, "
            "e.g. results = {'torque_nm': 1.2}"
        ]
    if not isinstance(value, dict):
        return {}, [f"`results` must be a dict of name -> number, not {type(value).__name__}"]
    if len(value) > MAX_RESULTS:
        return {}, [f"`results` has {len(value)} entries; the limit is {MAX_RESULTS}"]

    numbers: dict[str, float] = {}
    problems: list[str] = []
    for key, raw in value.items():
        name = str(key)
        if isinstance(raw, (str, bytes, list, tuple, dict, set)) or raw is None:
            problems.append(
                f"results['{name}'] is {type(raw).__name__}; every value must be one number"
            )
            continue
        try:
            number = float(raw)
        except Exception:
            problems.append(
                f"results['{name}'] is {type(raw).__name__}; every value must be one number"
            )
            continue
        if not math.isfinite(number):
            problems.append(f"results['{name}'] is {number}; every value must be finite")
            continue
        numbers[name] = number
    return numbers, problems


def main() -> None:
    started = time.monotonic()
    script_path = os.environ["SIM_SCRIPT_PATH"]
    report_path = os.environ["SIM_SCRIPT_REPORT"]

    here = os.path.dirname(os.path.abspath(__file__))
    sys.path.insert(0, here)
    import script_guard  # noqa: PLC0415 — loaded by path, see module docstring

    sys.path.remove(here)

    report: dict[str, Any] = {
        "ok": False,
        "results": {},
        "issues": [],
        "errorMessage": None,
        "traceback": None,
        "harnessTimeMs": 0,
    }

    def fail(message: str, issues: list[str], tb: str | None = None) -> None:
        report["errorMessage"] = message
        report["issues"] = issues
        report["traceback"] = tb
        report["harnessTimeMs"] = int((time.monotonic() - started) * 1000)
        _finish(report_path, report, _EXIT_SCRIPT_FAILED)

    with open(script_path, "r", encoding="utf-8") as fh:
        source = fh.read()

    violations = script_guard.check_script(source)
    if violations:
        fail(violations[0], violations)
        return

    namespace: dict[str, Any] = {
        "__name__": "__cascadia_calculation__",
        "__builtins__": _restricted_builtins(
            script_guard.ALLOWED_IMPORT_ROOTS,
            script_guard.FORBIDDEN_NAMES,
            script_guard.FORBIDDEN_ATTRIBUTES | script_guard.FACADE_HIDDEN,
        ),
    }

    # The script's own deadline. SIGALRM's default action ends the process;
    # the script cannot import `signal` to change that, and the runner reads
    # the signal off the exit status. The parent's kill stays the backstop.
    budget = float(os.environ.get("SIM_SCRIPT_BUDGET_S", "0") or 0)
    if budget > 0 and hasattr(signal, "setitimer"):
        signal.setitimer(signal.ITIMER_REAL, budget)

    try:
        code = compile(source, SCRIPT_FILENAME, "exec")
        exec(code, namespace)  # noqa: S102 — this is the whole point of the harness
    except BaseException as exc:  # SystemExit included: a script must not end the harness
        message = f"{type(exc).__name__}: {exc}"
        fail(message, [message], _script_traceback(exc))
        return

    if hasattr(signal, "setitimer"):
        signal.setitimer(signal.ITIMER_REAL, 0)

    numbers, problems = _collect_results(namespace.get("results"))
    report["results"] = numbers
    if problems:
        fail(problems[0], problems)
        return

    report["ok"] = True
    report["harnessTimeMs"] = int((time.monotonic() - started) * 1000)
    _finish(report_path, report, _EXIT_OK)


if __name__ == "__main__":
    main()
