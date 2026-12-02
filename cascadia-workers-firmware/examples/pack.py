# SPDX-License-Identifier: AGPL-3.0-or-later
# Copyright (c) 2026 Cascadia PLM LLC

"""Pack a project directory into a firmware job payload, for the CLI.

    python examples/pack.py examples/debounce --board uno > build.json
    python examples/pack.py examples/debounce --board uno --emulate examples/debounce.emulate.json > emu.json
    python -m firmware_worker.main run build.json --type firmware.build -o out
"""

from __future__ import annotations

import argparse
import json
import os
import sys

IDS = {
    "sessionId": "00000000-0000-4000-8000-000000000001",
    "nodeTempId": "firmware-1",
    "userId": "00000000-0000-4000-8000-000000000002",
}


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("project_dir")
    parser.add_argument("--board", required=True)
    parser.add_argument("--steps", default="build,unit_test,static_analysis")
    parser.add_argument("--persist", action="store_true")
    parser.add_argument("--emulate", help="JSON with durationMs, stimuli, expectations")
    args = parser.parse_args()

    files = []
    for top in ("src", "include", "lib", "test"):
        for root, _dirs, names in os.walk(os.path.join(args.project_dir, top)):
            for name in sorted(names):
                full = os.path.join(root, name)
                relative = os.path.relpath(full, args.project_dir).replace(os.sep, "/")
                with open(full, "r", encoding="utf-8") as fh:
                    files.append({"path": relative, "content": fh.read()})
    files.sort(key=lambda f: f["path"])

    payload = {**IDS, "project": {"board": args.board, "framework": "arduino", "files": files}}
    if args.emulate:
        with open(args.emulate, "r", encoding="utf-8") as fh:
            payload.update(json.load(fh))
        if args.persist:
            payload["persist"] = True
    else:
        payload["persist"] = args.persist
        payload["steps"] = args.steps.split(",")
    json.dump(payload, sys.stdout, indent=2)


if __name__ == "__main__":
    main()
