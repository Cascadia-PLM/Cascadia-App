# SPDX-License-Identifier: AGPL-3.0-or-later
# Copyright (c) 2026 Cascadia PLM LLC

"""``firmware.build``: compile for the board, test on the host, run cppcheck.

No database and no broker here. The worker and the CLI both call
:func:`execute_build` and differ only in the ``store`` callable they pass,
which is what turns a file in the job's working directory into a session
file (worker) or a file in an output directory (CLI).

An :class:`InfrastructureError` is the only thing that fails a job: the
toolchain is missing or a tool could not be started. Everything the project
can get wrong comes back as a result with ``ok: false``.
"""

from __future__ import annotations

import glob
import logging
import os
import shutil
import sys
from typing import Callable, Optional

from .config import settings
from .models import (
    BuildFiles,
    BuildReport,
    FirmwareBuildPayload,
    FirmwareBuildResult,
    FirmwareProject,
    SkippedSuite,
    SourceDiagnostic,
    StaticAnalysisReport,
    UnitTestReport,
)
from .parsing import (
    CPPCHECK_TEMPLATE,
    parse_compiler_output,
    parse_cppcheck_output,
    parse_flash_capacity,
    parse_size,
    parse_tool_errors,
    parse_unity_output,
    tail,
)
from .project import (
    NATIVE_ENV,
    TARGET_ENV,
    arduino_dependent_suites,
    materialize,
    suite_names,
    validate_project,
    zip_project,
)
from .sandbox import RunOutcome, pio_env, run_sandboxed

logger = logging.getLogger(__name__)

Progress = Callable[[int, str], None]
# store(kind, source_path, file_name, mime_type, metadata) -> id or name
Store = Callable[[str, str, str, str, dict], str]

# Preference order for "the" firmware binary of a build.
_BINARY_CANDIDATES = (
    ("firmware.uf2", "application/octet-stream"),
    ("firmware.bin", "application/octet-stream"),
    ("firmware.hex", "text/plain"),
)


class InfrastructureError(RuntimeError):
    """The environment failed, not the project. Fails the job."""


def _noop_progress(percent: int, message: str) -> None:
    pass


def pio_command(*args: str) -> list[str]:
    return [sys.executable, "-m", "platformio", *args]


def _check_launch(outcome: RunOutcome) -> None:
    if outcome.launch_error:
        raise InfrastructureError(outcome.launch_error)
    if "No module named platformio" in outcome.output:
        raise InfrastructureError("PlatformIO is not installed in this worker")
    # PlatformIO itself fell over (a lock it could not take, a package it
    # could not read). No edit to the project fixes that, so it must not be
    # handed to the agent as a build error.
    for marker in ("PermissionError:", "Read-only file system", "SConsLockFailure"):
        if marker in outcome.output and "platformio/__main__.py" in outcome.output:
            raise InfrastructureError(
                f"PlatformIO failed internally ({marker.rstrip(':')}): "
                f"{outcome.output.strip()[-400:]}"
            )


def seed_unity(project_dir: str) -> None:
    """Put the image's copy of Unity where ``pio test`` would download it."""
    seed = os.path.join(settings.pio_home, "seed", "libdeps", NATIVE_ENV)
    destination = os.path.join(project_dir, ".pio", "libdeps", NATIVE_ENV)
    if os.path.isdir(seed) and not os.path.exists(destination):
        shutil.copytree(seed, destination)


def run_target_build(
    project_dir: str, home: str, *, install: bool = False
) -> tuple[BuildReport, RunOutcome]:
    """``pio run`` for the board. Returns the report and the raw outcome."""
    outcome = run_sandboxed(
        pio_command("run", "-e", TARGET_ENV, "-d", project_dir),
        cwd=project_dir,
        home=home,
        timeout_s=settings.build_timeout_s,
        extra_env=pio_env(home, install=install),
        log_name="build",
    )
    _check_launch(outcome)
    errors, warning_count = parse_compiler_output(outcome.output, project_dir)
    ok = outcome.exit_code == 0 and not outcome.timed_out
    if outcome.timed_out:
        errors.insert(
            0,
            SourceDiagnostic(
                file="platformio.ini",
                line=0,
                message=(
                    f"the build exceeded its {settings.build_timeout_s}s budget and was "
                    "killed. Remove unused lib_deps or reduce template-heavy code."
                ),
            ),
        )
    elif not ok and not errors:
        errors = parse_tool_errors(outcome.output) or [
            SourceDiagnostic(
                file="platformio.ini",
                line=0,
                message=(
                    f"the build failed (exit status {outcome.exit_code}) without a "
                    "compiler diagnostic; see outputTail"
                ),
            )
        ]
    sizes = parse_size(outcome.output) if ok else {}
    if ok:
        # The Mbed core's size summary counts a fraction of the image (4 kB
        # for a 75 kB Pico binary). The flashed image is the better number
        # whenever it is the larger one.
        image = os.path.join(project_dir, ".pio", "build", TARGET_ENV, "firmware.bin")
        capacity = parse_flash_capacity(outcome.output)
        if os.path.isfile(image) and os.path.getsize(image) > sizes["flashBytes"]:
            sizes["flashBytes"] = os.path.getsize(image)
            if capacity:
                sizes["flashPercent"] = round(100.0 * sizes["flashBytes"] / capacity, 1)
    report = BuildReport(
        ok=ok,
        errors=[] if ok else errors,
        warningCount=warning_count,
        outputTail=tail(outcome.output, settings.output_tail_chars),
        durationMs=outcome.duration_ms,
        **sizes,
    )
    return report, outcome


def run_unit_tests(project: FirmwareProject, project_dir: str, home: str) -> UnitTestReport:
    """``pio test -e native`` over every suite that can run on the host."""
    suites = suite_names(project)
    if not suites:
        return UnitTestReport(
            ok=False,
            notes=[
                "the project has no test/test_<name>/ directory. Add e.g. "
                "test/test_logic/test_main.cpp with Unity tests of the hardware-free "
                "code in lib/."
            ],
        )

    blocked = arduino_dependent_suites(project)
    skipped = [SkippedSuite(suite=name, reason=reason) for name, reason in blocked.items()]
    runnable = [name for name in suites if name not in blocked]
    if not runnable:
        return UnitTestReport(
            ok=False,
            skippedSuites=skipped,
            notes=[
                "no test suite can run on the host: every one includes Arduino "
                "headers. Unit tests run natively (PlatformIO 'native' platform), "
                "so they can only cover code that does not need the board."
            ],
        )

    seed_unity(project_dir)
    argv = pio_command("test", "-e", NATIVE_ENV, "-d", project_dir, "-v")
    for name in blocked:
        argv += ["-i", name]
    outcome = run_sandboxed(
        argv,
        cwd=project_dir,
        home=home,
        timeout_s=settings.test_timeout_s,
        extra_env=pio_env(home),
        log_name="test",
    )
    _check_launch(outcome)

    cases, _summary = parse_unity_output(outcome.output, project_dir)
    passed = sum(1 for case in cases if case.status == "passed")
    failed = sum(1 for case in cases if case.status == "failed")
    errors, _warnings = parse_compiler_output(outcome.output, project_dir)
    notes: list[str] = []
    if outcome.timed_out:
        notes.append(
            f"the tests exceeded their {settings.test_timeout_s}s budget and were "
            "killed; a test probably loops forever."
        )
    if any("Arduino.h" in err.message and "No such file" in err.message for err in errors):
        notes.append(
            "a file compiled for the host includes <Arduino.h>, which exists only "
            "for the target board. Keep Arduino includes out of lib/ code that "
            "tests use, or guard them with #ifndef UNIT_TEST."
        )
    ok = (
        outcome.exit_code == 0
        and not outcome.timed_out
        and failed == 0
        and passed > 0
        and not errors
    )
    if not ok and not failed and not errors and not notes:
        if passed == 0:
            notes.append(
                "no test case ran. A suite needs a main() (or setup()) that calls "
                "UNITY_BEGIN(), RUN_TEST(...) and UNITY_END(); a crash before the "
                "first test also looks like this — see outputTail."
            )
        else:
            notes.append(
                f"the test run exited with status {outcome.exit_code}; a test program "
                "probably crashed after its last reported case — see outputTail."
            )
    return UnitTestReport(
        ok=ok,
        passed=passed,
        failed=failed,
        cases=cases,
        outputTail=tail(outcome.output, settings.output_tail_chars),
        errors=errors or None,
        skippedSuites=skipped or None,
        notes=notes or None,
        durationMs=outcome.duration_ms,
    )


def run_static_analysis(project_dir: str, home: str) -> StaticAnalysisReport:
    """cppcheck over ``src/``, ``include/`` and ``lib/`` (not the tests)."""
    targets = [d for d in ("src", "lib", "include") if os.path.isdir(os.path.join(project_dir, d))]
    if not targets:
        return StaticAnalysisReport(findings=[])
    argv = [
        settings.cppcheck,
        "--enable=warning,style,performance,portability",
        "--inline-suppr",
        "--std=c++17",
        "--language=c++",
        "--quiet",
        "--suppress=missingIncludeSystem",
        "--suppress=missingInclude",
        "--suppress=unusedFunction",
        f"--template={CPPCHECK_TEMPLATE}",
        f"--cppcheck-build-dir={home}",
    ]
    include_dirs = ["include"] if os.path.isdir(os.path.join(project_dir, "include")) else []
    for lib_dir in sorted(glob.glob(os.path.join(project_dir, "lib", "*"))):
        if os.path.isdir(lib_dir):
            name = os.path.basename(lib_dir)
            include_dirs.append(f"lib/{name}")
            if os.path.isdir(os.path.join(lib_dir, "src")):
                include_dirs.append(f"lib/{name}/src")
    for include_dir in include_dirs:
        argv += ["-I", include_dir]
    argv += [d for d in targets if d != "include"] or targets

    outcome = run_sandboxed(
        argv,
        cwd=project_dir,
        home=home,
        timeout_s=settings.analysis_timeout_s,
        log_name="cppcheck",
    )
    if outcome.launch_error:
        raise InfrastructureError(outcome.launch_error)
    findings = parse_cppcheck_output(outcome.output, project_dir)
    if outcome.timed_out or (outcome.exit_code not in (0, 1) and not findings):
        raise InfrastructureError(
            f"cppcheck did not finish (exit status {outcome.exit_code}, "
            f"timed out: {outcome.timed_out}): {outcome.output[-300:]}"
        )
    return StaticAnalysisReport(findings=findings, durationMs=outcome.duration_ms)


def find_firmware_binary(project_dir: str) -> Optional[tuple[str, str, str]]:
    """``(path, file_name, mime_type)`` of the built image, if there is one."""
    build_dir = os.path.join(project_dir, ".pio", "build", TARGET_ENV)
    for name, mime in _BINARY_CANDIDATES:
        path = os.path.join(build_dir, name)
        if os.path.isfile(path):
            return path, name, mime
    return None


def find_firmware_elf(project_dir: str) -> Optional[str]:
    path = os.path.join(project_dir, ".pio", "build", TARGET_ENV, "firmware.elf")
    return path if os.path.isfile(path) else None


def execute_build(
    payload: FirmwareBuildPayload,
    *,
    work_dir: str,
    progress: Progress = _noop_progress,
    store: Optional[Store] = None,
) -> FirmwareBuildResult:
    """Run the requested steps. ``work_dir`` must be private to this job."""
    project = payload.project
    problems = validate_project(project)
    if problems:
        return FirmwareBuildResult(ok=False, projectErrors=problems)

    project_dir = os.path.join(os.path.realpath(work_dir), "project")
    home = os.path.join(os.path.realpath(work_dir), "home")
    os.makedirs(home, exist_ok=True)
    materialize(project, project_dir)

    steps = list(dict.fromkeys(payload.steps))
    result = FirmwareBuildResult(ok=True)

    if "build" in steps:
        progress(10, f"Building for {project.board}...")
        result.build, _ = run_target_build(project_dir, home)
        result.ok = result.ok and result.build.ok

    if "unit_test" in steps:
        progress(55, "Running unit tests on the host...")
        result.unitTests = run_unit_tests(project, project_dir, home)
        result.ok = result.ok and result.unitTests.ok

    if "static_analysis" in steps:
        progress(80, "Running static analysis...")
        result.staticAnalysis = run_static_analysis(project_dir, home)
        if any(f.severity == "error" for f in result.staticAnalysis.findings):
            result.ok = False

    if store is not None and result.ok:
        progress(90, "Storing outputs...")
        files = BuildFiles()
        metadata = {"board": project.board, "framework": project.framework or "arduino"}
        archive_path = os.path.join(home, "project.zip")
        zip_project(project, archive_path)
        files.sourceArchive = store(
            "firmware_source", archive_path, "firmware-source.zip", "application/zip", metadata
        )
        binary = find_firmware_binary(project_dir) if "build" in steps else None
        if binary and result.build:
            path, name, mime = binary
            files.firmwareBinary = store(
                "firmware_binary",
                path,
                name,
                mime,
                {
                    **metadata,
                    "flashBytes": result.build.flashBytes,
                    "ramBytes": result.build.ramBytes,
                },
            )
        result.files = files

    return result
