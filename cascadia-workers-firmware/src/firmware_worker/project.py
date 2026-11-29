# SPDX-License-Identifier: AGPL-3.0-or-later
# Copyright (c) 2026 Cascadia PLM LLC

"""Turn a payload's ``project`` into a PlatformIO project on disk.

Pure functions apart from :func:`materialize` and :func:`zip_project`. The
worker writes ``platformio.ini`` itself, from the board table below, so a
model-written project can never bring its own ``extra_scripts``, platform
URL or upload settings.
"""

from __future__ import annotations

import os
import re
import zipfile
from dataclasses import dataclass
from typing import Optional

from .models import FirmwareProject, SourceDiagnostic

TARGET_ENV = "target"
NATIVE_ENV = "native"


@dataclass(frozen=True)
class Board:
    """A board the image has a toolchain for."""

    board: str
    platform: str
    # What simavr calls the MCU, when simavr can run this board at all.
    simavr_mcu: Optional[str] = None
    f_cpu: int = 0
    # Why emulation is unavailable, for boards with no ``simavr_mcu``.
    no_emulation_reason: Optional[str] = None


_NO_RENODE = (
    "the image carries no emulator for this board. simavr is AVR-only, and "
    "Renode is not installed: it has no model that boots an Arduino-framework "
    "{what} binary (ROM bootloader, flash and peripherals are missing), so a "
    "run would report on a simulation that is not this firmware. Build, "
    "unit-test and static-analyse the project with firmware.build instead, "
    "and keep hardware-independent logic in lib/ where native tests cover it."
)

BOARDS: dict[str, Board] = {
    b.board: b
    for b in (
        Board("uno", "atmelavr", simavr_mcu="atmega328p", f_cpu=16_000_000),
        Board("nanoatmega328", "atmelavr", simavr_mcu="atmega328p", f_cpu=16_000_000),
        Board("nanoatmega328new", "atmelavr", simavr_mcu="atmega328p", f_cpu=16_000_000),
        Board(
            "esp32dev",
            "espressif32",
            no_emulation_reason=_NO_RENODE.format(what="ESP32 (Xtensa LX6)"),
        ),
        Board(
            "pico",
            "raspberrypi",
            no_emulation_reason=_NO_RENODE.format(what="RP2040 (Arduino-Mbed)"),
        ),
    )
}

ALLOWED_TOP_DIRS = ("src", "include", "lib", "test")
MAX_FILES = 300
MAX_FILE_BYTES = 512 * 1024
MAX_TOTAL_BYTES = 4 * 1024 * 1024
MAX_PATH_CHARS = 200

_SEGMENT_RE = re.compile(r"^[A-Za-z0-9_.+\- ]+$")
_ARDUINO_INCLUDE_RE = re.compile(
    r'^\s*#\s*include\s*[<"](Arduino|Wire|SPI|EEPROM|WiFi|Servo|SoftwareSerial)\.h[>"]',
    re.MULTILINE,
)


def validate_path(path: str) -> Optional[str]:
    """Why ``path`` is not acceptable as a project file, or None if it is.

    Relative, forward slashes, no ``..``, and under one of the four
    directories PlatformIO builds from. Anything else — a ``platformio.ini``,
    a script beside it, a path that climbs out — is refused before a byte is
    written.
    """
    if not isinstance(path, str) or not path:
        return "path is empty"
    if len(path) > MAX_PATH_CHARS:
        return f"path is longer than {MAX_PATH_CHARS} characters"
    if "\x00" in path or any(ord(ch) < 32 for ch in path):
        return "path contains control characters"
    if "\\" in path:
        return "path uses backslashes; use forward slashes"
    if path.startswith("/") or re.match(r"^[A-Za-z]:", path):
        return "path is absolute; paths must be relative to the project root"
    segments = path.split("/")
    if any(seg == ".." for seg in segments):
        return "path contains '..'"
    if any(seg in ("", ".") for seg in segments):
        return "path contains an empty or '.' segment"
    for seg in segments:
        if not _SEGMENT_RE.match(seg) or seg.startswith("-"):
            return f"path segment {seg!r} has characters outside [A-Za-z0-9_.+- ]"
    if segments[0] not in ALLOWED_TOP_DIRS:
        return (
            f"path must be under one of {', '.join(d + '/' for d in ALLOWED_TOP_DIRS)} "
            "(platformio.ini is written by the worker)"
        )
    if len(segments) < 2:
        return "path names a directory, not a file"
    return None


def _validate_option(kind: str, value: str) -> Optional[str]:
    if not isinstance(value, str) or not value.strip():
        return f"{kind} entry is empty"
    if any(ord(ch) < 32 for ch in value):
        # A newline here would be a new platformio.ini line the model wrote.
        return f"{kind} entry {value!r} contains a control character or newline"
    if len(value) > 300:
        return f"{kind} entry is longer than 300 characters"
    stripped = value.strip()
    if kind == "buildFlags":
        if not stripped.startswith("-"):
            return (
                f"buildFlags entry {value!r} must start with '-' "
                "(shell-expanded '!cmd' flags are not allowed)"
            )
    else:
        lowered = stripped.lower()
        if lowered.startswith(("file:", "symlink:")) or stripped.startswith(("/", ".", "!", "~")):
            return f"libDeps entry {value!r} must be a registry name or an https URL, not a local path"
    if "${" in value:
        return f"{kind} entry {value!r} uses ${{...}} interpolation, which is not allowed"
    return None


def validate_project(project: FirmwareProject) -> list[SourceDiagnostic]:
    """Everything wrong with the project that needs no compiler to see."""
    problems: list[SourceDiagnostic] = []

    def add(file: str, message: str) -> None:
        problems.append(SourceDiagnostic(file=file, line=0, message=message))

    if project.board not in BOARDS:
        add(
            "platformio.ini",
            f"board {project.board!r} is not available in this worker; "
            f"supported boards: {', '.join(sorted(BOARDS))}",
        )
    if not project.files:
        add("src/main.cpp", "the project has no files")
    if len(project.files) > MAX_FILES:
        add("platformio.ini", f"the project has more than {MAX_FILES} files")

    seen: set[str] = set()
    total = 0
    for entry in project.files[:MAX_FILES]:
        reason = validate_path(entry.path)
        if reason:
            add(str(entry.path)[:MAX_PATH_CHARS], reason)
            continue
        key = entry.path.lower()
        if key in seen:
            add(entry.path, "duplicate path")
        seen.add(key)
        size = len(entry.content.encode("utf-8"))
        total += size
        if size > MAX_FILE_BYTES:
            add(entry.path, f"file is larger than {MAX_FILE_BYTES} bytes")
    if total > MAX_TOTAL_BYTES:
        add("platformio.ini", f"the project is larger than {MAX_TOTAL_BYTES} bytes in total")

    for value in project.libDeps or []:
        reason = _validate_option("libDeps", value)
        if reason:
            add("platformio.ini", reason)
    for value in project.buildFlags or []:
        reason = _validate_option("buildFlags", value)
        if reason:
            add("platformio.ini", reason)
    return problems


def _ini_list(values: list[str]) -> str:
    return "".join(f"\n    {value.strip()}" for value in values)


def native_build_flags(build_flags: Optional[list[str]]) -> list[str]:
    """The flags the host test build gets: the project's ``-D`` defines only.

    A target flag such as ``-mmcu=...`` or ``-Os -flto`` means nothing to the
    host compiler, and one that it rejects would fail every test.
    """
    flags = ["-std=gnu++17", "-DUNIT_TEST"]
    for flag in build_flags or []:
        stripped = flag.strip()
        if stripped.startswith("-D") and stripped not in flags:
            flags.append(stripped)
    return flags


def generate_platformio_ini(project: FirmwareProject) -> str:
    """The ``platformio.ini`` for a validated project.

    Two environments: ``target`` builds ``src/`` for the board, ``native``
    builds each ``test/test_*`` suite with whatever ``lib/`` code it includes
    and runs it on the host. ``lib_deps`` go to the target only — registry
    libraries almost always need the Arduino core.
    """
    board = BOARDS[project.board]
    lines = [
        "; Written by the Cascadia firmware worker. Not part of the project.",
        "[platformio]",
        f"default_envs = {TARGET_ENV}",
        "",
        f"[env:{TARGET_ENV}]",
        f"platform = {board.platform}",
        f"board = {board.board}",
        f"framework = {project.framework or 'arduino'}",
    ]
    if project.libDeps:
        lines.append(f"lib_deps ={_ini_list(project.libDeps)}")
    if project.buildFlags:
        lines.append(f"build_flags ={_ini_list(project.buildFlags)}")
    lines += [
        "",
        f"[env:{NATIVE_ENV}]",
        "platform = native",
        "test_framework = unity",
        "lib_compat_mode = off",
        f"build_flags ={_ini_list(native_build_flags(project.buildFlags))}",
        "",
    ]
    return "\n".join(lines)


def suite_names(project: FirmwareProject) -> list[str]:
    """Names of the ``test/<suite>/`` directories, in first-seen order."""
    suites: list[str] = []
    for entry in project.files:
        parts = entry.path.split("/")
        if len(parts) >= 3 and parts[0] == "test" and parts[1] not in suites:
            suites.append(parts[1])
    return suites


def arduino_dependent_suites(project: FirmwareProject) -> dict[str, str]:
    """Suites that cannot run on the host, with the reason for each.

    A suite is host-runnable when neither its own files nor the ``lib/``
    headers it includes pull in the Arduino core. Only direct includes are
    followed one level into ``lib/``; a deeper chain shows up as a compile
    error naming the missing header, which the report explains.
    """
    by_path = {entry.path: entry.content for entry in project.files}
    lib_headers: dict[str, str] = {}
    for path, content in by_path.items():
        if path.startswith("lib/") and path.endswith((".h", ".hpp")):
            lib_headers.setdefault(path.rsplit("/", 1)[-1], path)

    include_re = re.compile(r'^\s*#\s*include\s*[<"]([^>"]+)[>"]', re.MULTILINE)
    reasons: dict[str, str] = {}
    for suite in suite_names(project):
        prefix = f"test/{suite}/"
        for path, content in by_path.items():
            if not path.startswith(prefix) or suite in reasons:
                continue
            match = _ARDUINO_INCLUDE_RE.search(content)
            if match:
                reasons[suite] = (
                    f"{path} includes <{match.group(1)}.h>, which exists only for the "
                    "target board; this suite cannot run on the host. Move the logic "
                    "under test into lib/<name>/ with no Arduino includes and test that."
                )
                break
            for included in include_re.findall(content):
                header_path = lib_headers.get(included.rsplit("/", 1)[-1])
                if not header_path:
                    continue
                inner = _ARDUINO_INCLUDE_RE.search(by_path[header_path])
                if inner:
                    reasons[suite] = (
                        f"{path} includes {header_path}, which includes "
                        f"<{inner.group(1)}.h>; this suite cannot run on the host. "
                        "Keep Arduino includes out of the library's headers (pass "
                        "pin states and timestamps in as arguments)."
                    )
                    break
    return reasons


def materialize(project: FirmwareProject, project_dir: str) -> None:
    """Write a *validated* project, and its ``platformio.ini``, to disk."""
    root = os.path.realpath(project_dir)
    os.makedirs(root, exist_ok=True)
    for entry in project.files:
        destination = os.path.realpath(os.path.join(root, *entry.path.split("/")))
        # Belt and braces behind validate_path: never write outside the root.
        if os.path.commonpath([root, destination]) != root:
            raise ValueError(f"refusing to write outside the project: {entry.path}")
        os.makedirs(os.path.dirname(destination), exist_ok=True)
        with open(destination, "w", encoding="utf-8", newline="\n") as fh:
            fh.write(entry.content)
    with open(os.path.join(root, "platformio.ini"), "w", encoding="utf-8", newline="\n") as fh:
        fh.write(generate_platformio_ini(project))


def zip_project(project: FirmwareProject, destination: str) -> None:
    """A reproducible archive of the project as built, ini included."""
    entries = sorted((entry.path, entry.content) for entry in project.files)
    entries.append(("platformio.ini", generate_platformio_ini(project)))
    with zipfile.ZipFile(destination, "w", zipfile.ZIP_DEFLATED) as archive:
        for path, content in entries:
            info = zipfile.ZipInfo(path, date_time=(2026, 1, 1, 0, 0, 0))
            info.compress_type = zipfile.ZIP_DEFLATED
            info.external_attr = 0o644 << 16
            archive.writestr(info, content)
