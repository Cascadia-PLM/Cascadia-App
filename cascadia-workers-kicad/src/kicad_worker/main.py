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
import tempfile

logging.basicConfig(
    level=logging.INFO,
    stream=sys.stderr,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
    datefmt="%Y-%m-%d %H:%M:%S",
)
logger = logging.getLogger("kicad_worker")


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Cascadia KiCad worker — schematics, ERC, draft boards and STEP from circuits",
    )
    subparsers = parser.add_subparsers(dest="command")

    # Worker mode (default)
    subparsers.add_parser("worker", help="Run as RabbitMQ worker")
    parser.add_argument(
        "--worker",
        action="store_true",
        help="Run as RabbitMQ worker (default if no command given)",
    )

    # CLI run mode — the same job functions the worker calls, with no broker
    # and no database: the result is printed, the files land in a folder.
    run_parser = subparsers.add_parser("run", help="Run one job locally and print its result")
    run_parser.add_argument("payload", help="Path of the job payload JSON")
    run_parser.add_argument(
        "--type",
        required=True,
        choices=["ecad.library.search", "ecad.circuit.render", "ecad.board.build"],
        help="Job type",
    )
    run_parser.add_argument(
        "-o", "--output", default="./output", help="Directory the output files are copied into"
    )

    subparsers.add_parser("probe", help="Report whether KiCad, pcbnew and Freerouting are usable")

    index_parser = subparsers.add_parser("build-index", help="(Re)build the library index")
    index_parser.add_argument("output", nargs="?", default=None)

    args = parser.parse_args()

    if args.command == "run":
        _run_once(args)
    elif args.command == "probe":
        _probe()
    elif args.command == "build-index":
        _build_index(args)
    else:
        _run_worker()


def _probe() -> None:
    from .probe import probe_tools

    result = probe_tools(force=True)
    print(json.dumps(result, indent=2))
    sys.exit(0 if result["available"] else 1)


def _build_index(args: argparse.Namespace) -> None:
    from .config import settings
    from .library_index import build_index

    print(json.dumps(build_index(args.output or settings.library_index_path)))


# What a hand-written payload may leave out: the CLI never touches a database,
# so the session identifiers are placeholders.
_CLI_DEFAULTS = {
    "sessionId": "00000000-0000-4000-8000-000000000000",
    "nodeTempId": "cli",
    "userId": "00000000-0000-4000-8000-000000000000",
    "persist": False,
}


def _run_once(args: argparse.Namespace) -> None:
    """Run one job through the same code path the worker uses."""
    from .jobs import JOB_LIBRARY_SEARCH, run_job
    from .kicad_cli import ToolError

    with open(args.payload, "r", encoding="utf-8") as fh:
        payload = json.load(fh)
    if args.type != JOB_LIBRARY_SEARCH:
        for key, value in _CLI_DEFAULTS.items():
            payload.setdefault(key, value)

    output_dir = os.path.abspath(args.output)

    def progress(percent: int, message: str) -> None:
        logger.info("[%3d%%] %s", percent, message)

    with tempfile.TemporaryDirectory(prefix="kicad_job_") as work_dir:
        try:
            result, outputs = run_job(args.type, payload, work_dir, progress)
        except ToolError as err:
            logger.error("Infrastructure fault (a worker would fail the job): %s", err)
            sys.exit(2)
        if outputs:
            os.makedirs(output_dir, exist_ok=True)
        for output in outputs:
            destination = os.path.join(output_dir, output.file_name)
            shutil.copyfile(output.path, destination)
            logger.info("%s (%s) -> %s", output.key, output.kind, destination)

    print(json.dumps(result.to_wire(), indent=2))
    sys.exit(0 if result.ok else 1)


def _run_worker() -> None:
    """Run as RabbitMQ worker."""
    logger.info("Starting KiCad worker...")
    from .worker import run_worker

    run_worker()


if __name__ == "__main__":
    main()
