# SPDX-License-Identifier: AGPL-3.0-or-later
# Copyright (c) 2026 Cascadia PLM LLC

"""Are the tools this worker drives actually there?

Asked at image build (so a broken image fails to build, not on its first
job), at worker start, and by the health endpoint. Cached, because the health
check polls and each probe starts three processes.
"""

from __future__ import annotations

import os
import subprocess
import sys
import threading
from typing import Optional

from .config import settings

_cache: Optional[dict] = None
_lock = threading.Lock()


def _run(command: list, timeout: int = 60) -> tuple:
    try:
        proc = subprocess.run(command, capture_output=True, text=True, timeout=timeout)
    except (OSError, subprocess.TimeoutExpired) as err:
        return False, str(err)
    output = (proc.stdout or proc.stderr or "").strip()
    return proc.returncode == 0, output


def pcbnew_python() -> str:
    return settings.pcbnew_python or sys.executable


def probe_tools(force: bool = False) -> dict:
    global _cache
    with _lock:
        if _cache is not None and not force:
            return _cache
        errors: list = []

        ok, out = _run([settings.kicad_cli, "version"])
        kicad_version = out.splitlines()[-1] if ok and out else None
        if not ok:
            errors.append(f"kicad-cli: {out}")

        ok, out = _run([pcbnew_python(), "-c", "import pcbnew; print(pcbnew.Version())"])
        pcbnew_version = out.splitlines()[-1] if ok and out else None
        if not ok:
            errors.append(f"pcbnew: {out[-400:]}")

        java_ok, out = _run([settings.java_bin, "-version"])
        java_version = out.splitlines()[0] if java_ok and out else None
        jar_ok = os.path.isfile(settings.freerouting_jar)
        # Routing is optional per job, so a missing router degrades one
        # feature rather than the worker: reported, not fatal.
        router_note = None
        if not java_ok:
            router_note = f"java not runnable ({settings.java_bin})"
        elif not jar_ok:
            router_note = f"freerouting jar not found ({settings.freerouting_jar})"

        library: dict = {}
        try:
            from .library import get_library

            library = get_library().counts()
        except Exception as err:
            errors.append(f"library index: {err}")

        _cache = {
            "available": not errors,
            "kicad": kicad_version,
            "pcbnew": pcbnew_version,
            "java": java_version,
            "freerouting": jar_ok and java_ok,
            "freeroutingNote": router_note,
            "library": library,
            "error": "; ".join(errors) or None,
        }
        return _cache
