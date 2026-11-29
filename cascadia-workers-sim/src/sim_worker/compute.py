# SPDX-License-Identifier: AGPL-3.0-or-later
# Copyright (c) 2026 Cascadia PLM LLC

"""The compute child — geometry jobs run here, never in the worker process.

``jobs.py`` spawns ``python -m sim_worker.compute request.json response.json``
for every ``sim.fea``, ``sim.motion`` and ``sim.mass`` job, under the limits
in ``sandbox.py``. This process loads the CAD kernel and the mesher; the
worker that spawned it loads neither, holds the database connection, and
kills this process at its deadline. File ids are resolved to paths by the
parent, so this process never needs — and is never given — database access.

The response file is the source of truth: ``{"result": …, "report": …}`` on
completion (whether or not the simulation passed), ``{"error": traceback}``
when the code itself failed, and nothing at all when the kernel took the
process down.
"""

from __future__ import annotations

import json
import os
import sys
import traceback
from typing import Any


def _run(request: dict[str, Any], work_dir: str) -> dict[str, Any]:
    job_type = request["type"]
    payload = request["payload"]
    files: dict[str, str] = request.get("files") or {}
    options = request.get("options") or {}

    if job_type == "sim.fea":
        from .fea import FeaOptions, compute_fea  # noqa: PLC0415
        from .models import FeaPayload, dump_result  # noqa: PLC0415

        parsed = FeaPayload(**payload)
        result, detail = compute_fea(
            parsed,
            files.get(parsed.stepFileId),
            work_dir,
            FeaOptions(
                max_nodes=int(options.get("maxNodes", 150_000)),
                threads=int(options.get("threads", 4)),
                budget_s=float(options.get("budgetS", 780.0)),
            ),
        )
        report = {
            "kind": "sim.fea",
            "nodeTempId": parsed.nodeTempId,
            "stepFileId": parsed.stepFileId,
            "units": {"length": "mm", "force": "N", "stress": "MPa"},
            "result": dump_result(result),
            **detail,
        }
        with open(os.path.join(work_dir, "fea-report.json"), "w", encoding="utf-8") as fh:
            json.dump(report, fh, indent=2)
        return {"result": result.model_dump(), "report": "fea-report.json"}

    if job_type == "sim.motion":
        from .models import MotionPayload  # noqa: PLC0415
        from .motion import compute_motion  # noqa: PLC0415

        result = compute_motion(
            MotionPayload(**payload), files, float(options.get("budgetS", 600.0))
        )
        return {"result": result.model_dump()}

    if job_type == "sim.mass":
        from .mass import compute_mass  # noqa: PLC0415
        from .models import MassPayload  # noqa: PLC0415

        return {"result": compute_mass(MassPayload(**payload), files).model_dump()}

    raise ValueError(f"unknown geometry job type {job_type!r}")


def main() -> None:
    request_path, response_path = sys.argv[1], sys.argv[2]
    with open(request_path, "r", encoding="utf-8") as fh:
        request = json.load(fh)
    try:
        response = _run(request, os.path.dirname(os.path.abspath(response_path)))
    except BaseException:  # noqa: BLE001 — everything is reported, then re-raised by the parent
        response = {"error": traceback.format_exc()}
    tmp = f"{response_path}.tmp"
    with open(tmp, "w", encoding="utf-8") as fh:
        json.dump(response, fh)
        fh.flush()
        os.fsync(fh.fileno())
    os.replace(tmp, response_path)
    sys.stdout.flush()
    # Leave without running native destructors: the kernel's teardown must not
    # be able to turn a written response into a crash.
    os._exit(0)


if __name__ == "__main__":
    main()
