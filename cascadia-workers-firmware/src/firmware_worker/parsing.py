# SPDX-License-Identifier: AGPL-3.0-or-later
# Copyright (c) 2026 Cascadia PLM LLC

"""Parsers for what the toolchain prints. Pure functions over text.

The report an agent reads is built from these, so each one prefers a precise
``file``/``line`` over a paragraph of log: GCC diagnostics, linker errors,
PlatformIO's size summary, Unity's per-test lines and cppcheck's template
output.
"""

from __future__ import annotations

import re
from typing import Optional

from .models import SourceDiagnostic, StaticFinding, UnitTestCase

_ANSI_RE = re.compile(r"\x1b\[[0-9;]*[A-Za-z]")

# src/main.cpp:12:5: error: 'foo' was not declared in this scope
_GCC_RE = re.compile(
    r"^(?P<file>(?:[A-Za-z]:)?[^:\n]+?):(?P<line>\d+):(?:(?P<col>\d+):)?\s*"
    r"(?P<sev>fatal error|error|warning):\s*(?P<msg>.+)$"
)
# main.cpp:14: undefined reference to `missing()'
# /usr/bin/ld: .pio/build/native/src/x.o: in function `f': ... (skipped)
_LD_LINE_RE = re.compile(
    r"^(?:.*?\bld(?:\.bfd|\.exe)?:\s*)?(?P<file>[^\s:]+\.(?:c|cc|cpp|cxx|ino|h|hpp|S)):"
    r"(?P<line>\d+):\s*(?P<msg>(?:undefined reference to|multiple definition of).+)$"
)
_LD_NOLINE_RE = re.compile(
    r"^(?:.*?\bld(?:\.bfd|\.exe)?:\s*)?(?P<file>[^\s:]+?)(?::\([^)]*\))?:\s*"
    r"(?P<msg>(?:undefined reference to|multiple definition of).+)$"
)
_PIO_ERROR_RE = re.compile(r"^(?:Error|\w*Error|\w+Exception):\s*(?P<msg>.+)$")
_SIZE_RE = re.compile(
    r"^(?P<kind>RAM|Flash):\s+\[[= ]*\]\s+(?P<pct>[\d.]+)%\s+"
    r"\(used (?P<used>\d+) bytes from (?P<total>\d+) bytes\)"
)
# test/test_debounce/test_main.cpp:31:test_press_is_debounced:FAIL: Expected 1 Was 0
_UNITY_RE = re.compile(
    r"^(?P<file>(?:[A-Za-z]:)?[^:\n]+):(?P<line>\d+):(?P<name>[^:\s]+):"
    r"(?P<status>PASS|FAIL|IGNORE)(?::\s*(?P<msg>.*))?$"
)
_UNITY_SUMMARY_RE = re.compile(r"^(\d+) Tests (\d+) Failures (\d+) Ignored")


def strip_ansi(text: str) -> str:
    return _ANSI_RE.sub("", text)


def tail(text: str, chars: int) -> str:
    if len(text) <= chars:
        return text
    return "…" + text[-chars:]


def relativize(path: str, project_dir: Optional[str]) -> str:
    """A path as the agent wrote it: relative to the project, forward slashes."""
    cleaned = path.strip().replace("\\", "/")
    if project_dir:
        root = project_dir.replace("\\", "/").rstrip("/") + "/"
        if cleaned.startswith(root):
            cleaned = cleaned[len(root) :]
    while cleaned.startswith("./"):
        cleaned = cleaned[2:]
    return cleaned


def parse_compiler_output(
    output: str, project_dir: Optional[str] = None
) -> tuple[list[SourceDiagnostic], int]:
    """``(errors, warning_count)`` from a build's interleaved output.

    Errors are GCC ``error``/``fatal error`` diagnostics and linker
    ``undefined reference``/``multiple definition`` lines, de-duplicated and
    in the order printed. Warnings are only counted.
    """
    errors: list[SourceDiagnostic] = []
    seen: set[tuple[str, int, str]] = set()
    warnings: set[tuple[str, int, str]] = set()

    def add(file: str, line: int, column: Optional[int], message: str) -> None:
        key = (file, line, message)
        if key in seen:
            return
        seen.add(key)
        errors.append(SourceDiagnostic(file=file, line=line, column=column, message=message))

    for raw in strip_ansi(output).splitlines():
        line = raw.rstrip()
        match = _GCC_RE.match(line)
        if match:
            file = relativize(match.group("file"), project_dir)
            number = int(match.group("line"))
            message = match.group("msg").strip()
            if match.group("sev") == "warning":
                # Only the project's own: a framework header that warns on
                # every build is not something the agent can fix.
                if not file.startswith("/") and not re.match(r"^[A-Za-z]:", file):
                    warnings.add((file, number, message))
            else:
                column = int(match.group("col")) if match.group("col") else None
                add(file, number, column, message)
            continue
        match = _LD_LINE_RE.match(line)
        if match:
            add(
                relativize(match.group("file"), project_dir),
                int(match.group("line")),
                None,
                match.group("msg").strip(),
            )
            continue
        if "undefined reference to" in line or "multiple definition of" in line:
            match = _LD_NOLINE_RE.match(line)
            if match:
                add(_object_source(match.group("file"), project_dir), 0, None, match.group("msg").strip())
    return errors, len(warnings)


_OBJECT_RE = re.compile(r"^(?:.*/)?\.pio/build/[^/]+/(?P<source>.+)\.o$")
LINKER_FILE = "(linker)"


def _object_source(name: str, project_dir: Optional[str]) -> str:
    """Best source file for a linker message that names only an object.

    ``.pio/build/target/src/main.cpp.o`` is ``src/main.cpp``. With LTO the
    linker names ``<artificial>`` or a temporary ``.ltrans.o`` instead; the
    symbol in the message is then the only lead, and the file is reported as
    :data:`LINKER_FILE` rather than as a path that does not exist.
    """
    cleaned = relativize(name, project_dir)
    match = _OBJECT_RE.match(cleaned)
    if match:
        return match.group("source")
    if cleaned.startswith("<") or cleaned.endswith(".o") or cleaned.startswith("/"):
        return LINKER_FILE
    return cleaned


def parse_tool_errors(output: str) -> list[SourceDiagnostic]:
    """PlatformIO's own complaints (unknown library, bad option), for a build
    that failed without a single compiler diagnostic."""
    found: list[SourceDiagnostic] = []
    for raw in strip_ansi(output).splitlines():
        match = _PIO_ERROR_RE.match(raw.strip())
        if match and "[target]" not in raw:
            found.append(
                SourceDiagnostic(file="platformio.ini", line=0, message=match.group("msg").strip())
            )
    return found[:10]


def parse_flash_capacity(output: str) -> int:
    """The board's flash size from the size summary, or 0."""
    for raw in strip_ansi(output).splitlines():
        match = _SIZE_RE.match(raw.strip())
        if match and match.group("kind") == "Flash":
            return int(match.group("total"))
    return 0


def parse_size(output: str) -> dict[str, float]:
    """Flash and RAM use from PlatformIO's size summary; zeros when absent."""
    sizes = {"flashBytes": 0, "flashPercent": 0.0, "ramBytes": 0, "ramPercent": 0.0}
    for raw in strip_ansi(output).splitlines():
        match = _SIZE_RE.match(raw.strip())
        if not match:
            continue
        prefix = "ram" if match.group("kind") == "RAM" else "flash"
        sizes[f"{prefix}Bytes"] = int(match.group("used"))
        sizes[f"{prefix}Percent"] = float(match.group("pct"))
    return sizes


def parse_unity_output(
    output: str, project_dir: Optional[str] = None
) -> tuple[list[UnitTestCase], Optional[tuple[int, int, int]]]:
    """Unity's per-test lines, and the sum of its ``N Tests`` summaries.

    One line per test: ``file:line:name:PASS|FAIL|IGNORE[: message]``. A
    program that crashes mid-run prints cases and no summary, which is why
    the summary is returned separately rather than trusted for the counts.
    """
    cases: list[UnitTestCase] = []
    summary: Optional[tuple[int, int, int]] = None
    status_names = {"PASS": "passed", "FAIL": "failed", "IGNORE": "ignored"}
    for raw in strip_ansi(output).splitlines():
        line = raw.strip()
        match = _UNITY_RE.match(line)
        if match:
            message = (match.group("msg") or "").strip() or None
            cases.append(
                UnitTestCase(
                    name=match.group("name"),
                    status=status_names[match.group("status")],
                    message=message,
                    file=relativize(match.group("file"), project_dir),
                    line=int(match.group("line")),
                )
            )
            continue
        match = _UNITY_SUMMARY_RE.match(line)
        if match:
            tests, failures, ignored = (int(g) for g in match.groups())
            previous = summary or (0, 0, 0)
            summary = (previous[0] + tests, previous[1] + failures, previous[2] + ignored)
    return cases, summary


CPPCHECK_TEMPLATE = "CPPCHECK\t{file}\t{line}\t{severity}\t{id}\t{message}"


def parse_cppcheck_output(output: str, project_dir: Optional[str] = None) -> list[StaticFinding]:
    """Findings from cppcheck run with :data:`CPPCHECK_TEMPLATE`.

    ``information`` messages (missing includes, unmatched suppressions) are
    cppcheck talking about itself, not about the code, and are dropped.
    """
    findings: list[StaticFinding] = []
    seen: set[tuple[str, int, str]] = set()
    for raw in output.splitlines():
        if not raw.startswith("CPPCHECK\t"):
            continue
        parts = raw.rstrip("\r\n").split("\t", 5)
        if len(parts) != 6:
            continue
        _, file, line, severity, finding_id, message = parts
        if severity == "information" or not file:
            continue
        try:
            number = int(line)
        except ValueError:
            number = 0
        relative = relativize(file, project_dir)
        key = (relative, number, finding_id)
        if key in seen:
            continue
        seen.add(key)
        findings.append(
            StaticFinding(
                file=relative, line=number, severity=severity, id=finding_id, message=message
            )
        )
    return findings
