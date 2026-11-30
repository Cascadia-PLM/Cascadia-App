# SPDX-License-Identifier: AGPL-3.0-or-later
# Copyright (c) 2026 Cascadia PLM LLC

"""Entry point: CLI mode for running one job, or worker mode for RabbitMQ."""

from __future__ import annotations

import argparse
import json
import logging
import os
import shutil
import sys

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
    datefmt="%Y-%m-%d %H:%M:%S",
    stream=sys.stderr,
)
logger = logging.getLogger("sim_worker")


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Cascadia simulation worker — SPICE, FEA, motion, mass and calculation scripts",
    )
    subparsers = parser.add_subparsers(dest="command")

    # Worker mode (default)
    subparsers.add_parser("worker", help="Run as RabbitMQ worker")
    parser.add_argument(
        "--worker",
        action="store_true",
        help="Run as RabbitMQ worker (default if no command given)",
    )

    # CLI run mode — the same code path the worker takes, with no broker and
    # no database: a stepFileId is read as a path to a STEP file.
    run_parser = subparsers.add_parser(
        "run", help="Run one job from a payload file and print its result JSON"
    )
    run_parser.add_argument("payload", help="Path of the payload JSON")
    run_parser.add_argument(
        "--type",
        required=True,
        choices=["sim.spice", "sim.fea", "sim.motion", "sim.mass", "sim.script"],
        help="Job type",
    )
    run_parser.add_argument(
        "-o", "--output", default="./output",
        help="Directory reports are written to when the payload sets persist",
    )

    subparsers.add_parser("probe", help="Report whether the solvers are available")

    args = parser.parse_args()

    if args.command == "run":
        _run_once(args)
    elif args.command == "probe":
        _probe()
    else:
        _run_worker()


def _probe() -> None:
    from .tools import probe_tools

    result = probe_tools(force=True)
    print(json.dumps(result, indent=2))
    sys.exit(0 if result["available"] else 1)


def _run_once(args: argparse.Namespace) -> None:
    """Run one payload through the same path the worker takes.

    A ``stepFileId`` is a path here — absolute, or relative to the payload
    file's directory, the working directory or VAULT_ROOT. Exit status 0 when
    the result is ``ok``, 1 when the simulation ran and said no, 2 when the
    worker itself failed.
    """
    from .config import settings
    from .jobs import run_job
    from .models import dump_result

    payload_path = os.path.abspath(args.payload)
    with open(payload_path, "r", encoding="utf-8") as fh:
        payload = json.load(fh)
    output_dir = os.path.abspath(args.output)
    bases = [os.path.dirname(payload_path), os.getcwd(), settings.vault_root]

    def resolve_file(file_id: str):
        if os.path.isabs(file_id):
            return file_id if os.path.isfile(file_id) else None
        for base in bases:
            candidate = os.path.join(base, file_id)
            if os.path.isfile(candidate):
                return candidate
        return None

    def store_report(_payload, source: str, file_name: str, _metadata: dict) -> str:
        os.makedirs(output_dir, exist_ok=True)
        destination = os.path.join(output_dir, file_name)
        shutil.copy2(source, destination)
        return destination

    try:
        result = run_job(
            args.type,
            payload,
            resolve_file=resolve_file,
            store_report=store_report,
            progress=lambda pct, msg: logger.info("%3d%% %s", pct, msg),
        )
    except Exception as exc:
        logger.exception("Infrastructure failure: %s", exc)
        sys.exit(2)

    print(json.dumps(dump_result(result), indent=2))
    sys.exit(0 if getattr(result, "ok", False) else 1)


def _run_worker() -> None:
    """Run as RabbitMQ worker."""
    logger.info("Starting simulation worker...")
    from .worker import run_worker

    run_worker()


if __name__ == "__main__":
    main()
