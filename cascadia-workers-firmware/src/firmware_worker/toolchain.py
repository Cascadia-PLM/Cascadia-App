# SPDX-License-Identifier: AGPL-3.0-or-later
# Copyright (c) 2026 Cascadia PLM LLC

"""What the image carries: the probe the health endpoint reports, and the
pre-warm the image build runs so a job never downloads a toolchain."""

from __future__ import annotations

import logging
import os
import shutil
import subprocess
import sys
import tempfile
from typing import Any, Optional

from .build import pio_command, run_target_build
from .config import settings
from .models import FirmwareProject, ProjectFile
from .project import BOARDS, NATIVE_ENV, materialize
from .sandbox import child_env, pio_env, run_sandboxed

logger = logging.getLogger(__name__)

_probe_cache: Optional[dict[str, Any]] = None

PREWARM_FILES = {
    "src/main.cpp": (
        "#include <Arduino.h>\n"
        "#include <blink.h>\n"
        "#ifndef LED_BUILTIN\n"
        "#define LED_BUILTIN 2\n"
        "#endif\n"
        "\n"
        "void setup() {\n"
        "  pinMode(LED_BUILTIN, OUTPUT);\n"
        "  Serial.begin(115200);\n"
        "}\n"
        "\n"
        "void loop() {\n"
        "  digitalWrite(LED_BUILTIN, blink_level(millis(), 500) ? HIGH : LOW);\n"
        "  Serial.println(analogRead(A0));\n"
        "  delay(10);\n"
        "}\n"
    ),
    "lib/blink/blink.h": (
        "#pragma once\n"
        "#include <stdint.h>\n"
        "bool blink_level(uint32_t now_ms, uint32_t half_period_ms);\n"
    ),
    "lib/blink/blink.cpp": (
        '#include "blink.h"\n'
        "bool blink_level(uint32_t now_ms, uint32_t half_period_ms) {\n"
        "  return (now_ms / half_period_ms) % 2 == 0;\n"
        "}\n"
    ),
    "test/test_blink/test_main.cpp": (
        "#include <unity.h>\n"
        "#include <blink.h>\n"
        "void setUp() {}\n"
        "void tearDown() {}\n"
        "void test_first_half_is_on() { TEST_ASSERT_TRUE(blink_level(10, 500)); }\n"
        "int main() {\n"
        "  UNITY_BEGIN();\n"
        "  RUN_TEST(test_first_half_is_on);\n"
        "  return UNITY_END();\n"
        "}\n"
    ),
}


def prewarm_project(board: str) -> FirmwareProject:
    return FirmwareProject(
        board=board,
        framework="arduino",
        files=[ProjectFile(path=path, content=content) for path, content in PREWARM_FILES.items()],
    )


def _version(argv: list[str]) -> Optional[str]:
    # A throwaway HOME: PlatformIO creates its core directory even to print
    # its version, and the worker's own home need not be writable (the
    # container may run under an arbitrary uid to match the vault's owner).
    try:
        with tempfile.TemporaryDirectory(prefix="fw_probe_") as home:
            completed = subprocess.run(
                argv,
                capture_output=True,
                text=True,
                timeout=60,
                stdin=subprocess.DEVNULL,
                env=child_env(home, {"PLATFORMIO_CORE_DIR": os.path.join(home, ".platformio")}),
            )
    except Exception:
        return None
    if completed.returncode != 0:
        return None
    lines = (completed.stdout or completed.stderr).strip().splitlines()
    return lines[-1].strip() if lines else None


def probe_toolchain(force: bool = False) -> dict[str, Any]:
    """Whether the tools a job needs are present, and their versions.

    Cached after the first call: the answer is a property of the image, and
    the health endpoint asks every thirty seconds.
    """
    global _probe_cache
    if _probe_cache is not None and not force:
        return _probe_cache

    versions = {
        "platformio": _version(pio_command("--version")),
        "cppcheck": _version([settings.cppcheck, "--version"]),
        "g++": _version(["g++", "-dumpfullversion"]),
    }
    missing = [name for name, version in versions.items() if not version]
    if not os.path.isfile(settings.avr_sim_harness):
        missing.append("avr-sim-harness (simavr)")
    platforms_dir = os.path.join(settings.pio_home, "platforms")
    installed = sorted(os.listdir(platforms_dir)) if os.path.isdir(platforms_dir) else []
    for platform in sorted({board.platform for board in BOARDS.values()} | {"native"}):
        if platform not in installed:
            missing.append(f"PlatformIO platform '{platform}'")

    _probe_cache = {
        "available": not missing,
        "versions": versions,
        "platforms": installed,
        "boards": sorted(BOARDS),
        "emulatedBoards": sorted(b.board for b in BOARDS.values() if b.simavr_mcu),
        "error": f"missing: {', '.join(missing)}" if missing else None,
    }
    return _probe_cache


def prewarm(boards: Optional[list[str]] = None) -> None:
    """Build a small sketch for each board, installing what that needs.

    Run by the image build as root with the core directory pointed at the
    image's (``install=True``): platforms, toolchains and frameworks land in
    ``PIO_HOME``, compiled core objects land in its build cache, and Unity is
    kept as the seed every job's native test environment is copied from.
    Raises if any build fails — a broken image must not ship.
    """
    for board in boards or sorted(BOARDS):
        with tempfile.TemporaryDirectory(prefix="fw_prewarm_") as work_dir:
            project_dir = os.path.join(work_dir, "project")
            home = os.path.join(work_dir, "home")
            materialize(prewarm_project(board), project_dir)
            report, outcome = run_target_build(project_dir, home, install=True)
            sys.stdout.write(outcome.output[-1500:] + "\n")
            if not report.ok:
                raise RuntimeError(f"pre-warm build for {board} failed")
            logger.info(
                "Pre-warmed %s in %d ms (flash %d bytes)",
                board,
                outcome.duration_ms,
                report.flashBytes,
            )

    with tempfile.TemporaryDirectory(prefix="fw_prewarm_") as work_dir:
        project_dir = os.path.join(work_dir, "project")
        home = os.path.join(work_dir, "home")
        materialize(prewarm_project("uno"), project_dir)
        outcome = run_sandboxed(
            pio_command("test", "-e", NATIVE_ENV, "-d", project_dir, "-v"),
            cwd=project_dir,
            home=home,
            timeout_s=settings.test_timeout_s,
            extra_env=pio_env(home, install=True),
            log_name="test",
        )
        sys.stdout.write(outcome.output[-1500:] + "\n")
        if outcome.exit_code != 0:
            raise RuntimeError("pre-warm native test failed")
        libdeps = os.path.join(project_dir, ".pio", "libdeps", NATIVE_ENV)
        seed = os.path.join(settings.pio_home, "seed", "libdeps", NATIVE_ENV)
        if os.path.isdir(seed):
            shutil.rmtree(seed)
        shutil.copytree(libdeps, seed)
        logger.info("Seeded Unity from %s", libdeps)
