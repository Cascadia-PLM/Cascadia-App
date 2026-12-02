# SPDX-License-Identifier: AGPL-3.0-or-later
# Copyright (c) 2026 Cascadia PLM LLC

"""Entry point: CLI mode for running one payload, or worker mode for RabbitMQ."""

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
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
    datefmt="%Y-%m-%d %H:%M:%S",
    stream=sys.stderr,
)
logger = logging.getLogger("firmware_worker")

JOB_TYPES = ("firmware.build", "firmware.emulate")


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Cascadia firmware worker — builds, tests, analyses and emulates firmware",
    )
    subparsers = parser.add_subparsers(dest="command")

    # Worker mode (default)
    subparsers.add_parser("worker", help="Run as RabbitMQ worker")
    parser.add_argument(
        "--worker",
        action="store_true",
        help="Run as RabbitMQ worker (default if no command given)",
    )

    # CLI run mode — the same code path the worker uses, for trying a payload
    # by hand without a broker or a database.
    run_parser = subparsers.add_parser(
        "run", help="Run one job payload and print its result JSON"
    )
    run_parser.add_argument("payload", help="Path of the job payload JSON")
    run_parser.add_argument("--type", required=True, choices=JOB_TYPES, help="Job type")
    run_parser.add_argument(
        "-o", "--output", default="./output", help="Directory output files are copied into"
    )

    subparsers.add_parser("probe", help="Report whether the toolchain is complete")
    prewarm_parser = subparsers.add_parser(
        "prewarm", help="Image build only: install toolchains by building a sketch per board"
    )
    prewarm_parser.add_argument("boards", nargs="*", help="Boards to pre-warm (default: all)")

    args = parser.parse_args()

    if args.command == "run":
        _run_once(args)
    elif args.command == "probe":
        _probe()
    elif args.command == "prewarm":
        from .toolchain import prewarm

        prewarm(args.boards or None)
    else:
        _run_worker()


def _probe() -> None:
    from .toolchain import probe_toolchain

    result = probe_toolchain(force=True)
    print(json.dumps(result, indent=2))
    sys.exit(0 if result["available"] else 1)


def _run_once(args: argparse.Namespace) -> None:
    """Run a payload exactly as the worker would, minus the database.

    Output files are copied into ``--output`` and named in ``result.files``
    (the worker puts ``design_session_files`` ids there). They are written
    whenever the payload's ``persist`` is true, as in the worker.

    Exit status: 0 ``ok``, 1 completed with ``ok: false``, 2 infrastructure.
    """
    from .build import InfrastructureError, execute_build
    from .emulate import execute_emulate
    from .models import FirmwareBuildPayload, FirmwareEmulatePayload, dump_result
    from .sandbox import harden_worker_process

    harden_worker_process()

    with open(args.payload, "r", encoding="utf-8") as fh:
        raw = json.load(fh)
    output_dir = os.path.abspath(args.output)

    def store(kind: str, source: str, file_name: str, mime: str, metadata: dict) -> str:
        os.makedirs(output_dir, exist_ok=True)
        shutil.copyfile(source, os.path.join(output_dir, file_name))
        return file_name

    def progress(percent: int, message: str) -> None:
        logger.info("[%3d%%] %s", percent, message)

    try:
        with tempfile.TemporaryDirectory(prefix="fw_") as work_dir:
            if args.type == "firmware.build":
                payload = FirmwareBuildPayload(**raw)
                result = execute_build(
                    payload,
                    work_dir=work_dir,
                    progress=progress,
                    store=store if payload.persist else None,
                )
            else:
                emulate_payload = FirmwareEmulatePayload(**raw)
                result = execute_emulate(
                    emulate_payload,
                    work_dir=work_dir,
                    progress=progress,
                    store=store if emulate_payload.persist else None,
                )
    except InfrastructureError as exc:
        logger.error("Infrastructure failure: %s", exc)
        sys.exit(2)

    print(json.dumps(dump_result(result), indent=2))
    sys.exit(0 if result.ok else 1)


def _run_worker() -> None:
    """Run as RabbitMQ worker."""
    logger.info("Starting firmware worker...")
    from .worker import run_worker

    run_worker()


if __name__ == "__main__":
    main()
