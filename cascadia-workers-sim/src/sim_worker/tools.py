# SPDX-License-Identifier: AGPL-3.0-or-later
# Copyright (c) 2026 Cascadia PLM LLC

"""Whether the solvers this worker drives are present, and their versions.

Asked by the image build (``main.py probe``), by the worker at start-up and by
the health endpoint. Each tool is probed the way a job would reach it: the
programs by name on PATH, the Python modules in a child interpreter — the
worker process itself never imports the CAD kernel or the mesher.
"""

from __future__ import annotations

import re
import subprocess
import sys
import tempfile
from typing import Any, Optional

from .sandbox import child_env

_cache: Optional[dict[str, Any]] = None

_MODULE_PROBE = (
    "import json, gmsh, cadquery, numpy, OCP\n"
    "print(json.dumps({'gmsh': gmsh.__version__, 'cadquery': cadquery.__version__, "
    "'numpy': numpy.__version__}))\n"
)


def _run(argv: list[str], timeout: float = 60.0) -> tuple[bool, str]:
    try:
        completed = subprocess.run(
            argv,
            capture_output=True,
            text=True,
            timeout=timeout,
            stdin=subprocess.DEVNULL,
            env=child_env(tempfile.gettempdir()),
        )
    except Exception as exc:  # missing binary, timeout
        return False, str(exc)
    return True, (completed.stdout or "") + (completed.stderr or "")


def probe_tools(force: bool = False) -> dict[str, Any]:
    """``{"available": bool, "ngspice": …, "ccx": …, "gmsh": …, "cadquery": …,
    "errors": […]}``. Cached: the answer is a property of the image."""
    global _cache
    if _cache is not None and not force:
        return _cache

    result: dict[str, Any] = {"errors": []}

    ran, text = _run(["ngspice", "-v"])
    match = re.search(r"ngspice-(\S+)", text) if ran else None
    result["ngspice"] = match.group(1) if match else None
    if not match:
        result["errors"].append(f"ngspice: {text.strip()[-200:] or 'not found'}")

    # ccx prints its version and exits non-zero when given no job; either is fine.
    ran, text = _run(["ccx", "-v"])
    match = re.search(r"Version\s+(\S+)", text) if ran else None
    result["ccx"] = match.group(1) if match else None
    if not match:
        result["errors"].append(f"ccx: {text.strip()[-200:] or 'not found'}")

    ran, text = _run([sys.executable, "-c", _MODULE_PROBE], timeout=120.0)
    versions: dict[str, str] = {}
    if ran:
        import json  # noqa: PLC0415

        for line in reversed(text.strip().splitlines()):
            try:
                versions = json.loads(line)
                break
            except ValueError:
                continue
    for name in ("gmsh", "cadquery", "numpy"):
        result[name] = versions.get(name)
    if not versions:
        result["errors"].append(f"python modules: {text.strip()[-300:] or 'import failed'}")

    result["available"] = not result["errors"]
    _cache = result
    return result
