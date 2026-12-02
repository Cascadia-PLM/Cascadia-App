# SPDX-License-Identifier: AGPL-3.0-or-later
# Copyright (c) 2026 Cascadia PLM LLC

"""Toolchain output becomes file/line diagnostics an agent can act on."""

from __future__ import annotations

from firmware_worker.parsing import (
    parse_compiler_output,
    parse_cppcheck_output,
    parse_flash_capacity,
    parse_size,
    parse_tool_errors,
    parse_unity_output,
    relativize,
)

PROJECT = "/tmp/fw_abc/project"

GCC_OUTPUT = f"""Compiling .pio/build/target/src/main.cpp.o
src/main.cpp: In function 'void loop()':
src/main.cpp:14:3: error: 'undefinedFunction' was not declared in this scope
   14 |   undefinedFunction();
      |   ^~~~~~~~~~~~~~~~~
{PROJECT}/lib/debounce/debounce.cpp:7:12: warning: unused variable 'x' [-Wunused-variable]
{PROJECT}/lib/debounce/debounce.cpp:7:12: warning: unused variable 'x' [-Wunused-variable]
include/pins.h:3:10: fatal error: missing.h: No such file or directory
src/main.cpp:14:3: error: 'undefinedFunction' was not declared in this scope
*** [.pio/build/target/src/main.cpp.o] Error 1
"""


def test_gcc_errors_keep_file_line_column_and_are_deduplicated() -> None:
    errors, warnings = parse_compiler_output(GCC_OUTPUT, PROJECT)
    assert [(e.file, e.line, e.column) for e in errors] == [
        ("src/main.cpp", 14, 3),
        ("include/pins.h", 3, 10),
    ]
    assert "undefinedFunction" in errors[0].message
    assert "missing.h" in errors[1].message
    assert warnings == 1


def test_linker_errors_are_reported_with_the_source_line_when_known() -> None:
    output = (
        "/opt/pio/packages/toolchain-atmelavr/bin/../lib/gcc/avr/7.3.0/../../../../avr/bin/ld: "
        ".pio/build/target/src/main.cpp.o: in function `loop':\n"
        "/tmp/fw_abc/project/src/main.cpp:21: undefined reference to "
        "`debounce_update(Debounce&, bool, unsigned long)'\n"
        "main.cpp.o:(.text.setup+0x4): undefined reference to `missing_symbol'\n"
        "collect2: error: ld returned 1 exit status\n"
    )
    errors, _ = parse_compiler_output(output, PROJECT)
    assert (errors[0].file, errors[0].line) == ("src/main.cpp", 21)
    assert "undefined reference to `debounce_update" in errors[0].message
    assert errors[1].line == 0 and "missing_symbol" in errors[1].message


def test_ansi_colour_does_not_hide_a_diagnostic() -> None:
    output = "\x1b[31msrc/main.cpp:3:1: error: expected ';'\x1b[0m\n"
    errors, _ = parse_compiler_output(output, PROJECT)
    assert [(e.file, e.line) for e in errors] == [("src/main.cpp", 3)]


def test_clean_output_has_no_errors() -> None:
    assert parse_compiler_output("Linking .pio/build/target/firmware.elf\n", PROJECT) == ([], 0)


def test_tool_errors_cover_a_build_that_never_reached_the_compiler() -> None:
    output = (
        "Library Manager: Installing nobody/NoSuchLib\n"
        "UnknownPackageError: Could not find the package with 'nobody/NoSuchLib' "
        "requirements for your system 'linux_x86_64'\n"
    )
    found = parse_tool_errors(output)
    assert found[0].file == "platformio.ini" and "nobody/NoSuchLib" in found[0].message


def test_size_summary_is_parsed_and_absent_summary_is_zero() -> None:
    output = (
        "RAM:   [=         ]   9.9% (used 203 bytes from 2048 bytes)\n"
        "Flash: [=         ]   8.1% (used 2616 bytes from 32256 bytes)\n"
    )
    assert parse_size(output) == {
        "ramBytes": 203,
        "ramPercent": 9.9,
        "flashBytes": 2616,
        "flashPercent": 8.1,
    }
    assert parse_size("nothing")["flashBytes"] == 0


UNITY_OUTPUT = """test/test_debounce/test_main.cpp:40:test_starts_released:PASS
test/test_debounce/test_main.cpp:22:test_bounce_is_ignored:FAIL: Expected 0 Was 1
test/test_debounce/test_main.cpp:41:test_long_press:IGNORE: not yet
-----------------------
3 Tests 1 Failures 1 Ignored
FAIL
"""


def test_unity_cases_carry_status_message_and_location() -> None:
    cases, summary = parse_unity_output(UNITY_OUTPUT, PROJECT)
    assert [(c.name, c.status) for c in cases] == [
        ("test_starts_released", "passed"),
        ("test_bounce_is_ignored", "failed"),
        ("test_long_press", "ignored"),
    ]
    failed = cases[1]
    assert failed.file == "test/test_debounce/test_main.cpp" and failed.line == 22
    assert failed.message == "Expected 0 Was 1"
    assert cases[0].message is None
    assert summary == (3, 1, 1)


def test_unity_summaries_of_several_suites_add_up() -> None:
    _, summary = parse_unity_output(
        "2 Tests 0 Failures 0 Ignored\nOK\n3 Tests 1 Failures 0 Ignored\nFAIL\n"
    )
    assert summary == (5, 1, 0)


def test_a_crashed_test_program_yields_cases_but_no_summary() -> None:
    cases, summary = parse_unity_output("test/test_a/t.cpp:5:test_one:PASS\nSegmentation fault\n")
    assert len(cases) == 1 and summary is None


def test_cppcheck_findings_drop_information_and_duplicates() -> None:
    row = "CPPCHECK\tsrc/main.cpp\t12\terror\tarrayIndexOutOfBounds\tArray 'buf[4]' accessed at index 4, which is out of bounds.\n"
    output = (
        "Checking src/main.cpp ...\n"
        + row
        + row
        + "CPPCHECK\tlib/a/a.cpp\t3\tstyle\tunreadVariable\tVariable 'x' is assigned a value that is never used.\n"
        + "CPPCHECK\t\t0\tinformation\tmissingInclude\tCppcheck cannot find all the include files\n"
    )
    findings = parse_cppcheck_output(output, PROJECT)
    assert [(f.file, f.line, f.severity, f.id) for f in findings] == [
        ("src/main.cpp", 12, "error", "arrayIndexOutOfBounds"),
        ("lib/a/a.cpp", 3, "style", "unreadVariable"),
    ]
    assert "out of bounds" in findings[0].message


def test_relativize_strips_only_the_project_prefix() -> None:
    assert relativize(f"{PROJECT}/src/main.cpp", PROJECT) == "src/main.cpp"
    assert relativize("./src/main.cpp", PROJECT) == "src/main.cpp"
    assert relativize("/opt/pio/packages/x/Arduino.h", PROJECT) == "/opt/pio/packages/x/Arduino.h"


def test_lto_linker_errors_do_not_invent_a_source_file() -> None:
    output = (
        "/tmp/fw_x/home/ccxHKU40.ltrans0.ltrans.o: In function `main':\n"
        "<artificial>:(.text.startup+0x2b8): undefined reference to `missingSymbol()'\n"
        ".pio/build/target/src/main.cpp.o:(.text+0x10): undefined reference to `other()'\n"
    )
    errors, _ = parse_compiler_output(output, PROJECT)
    assert [(e.file, e.line) for e in errors] == [("(linker)", 0), ("src/main.cpp", 0)]
    assert "missingSymbol" in errors[0].message


def test_warnings_in_framework_headers_are_not_counted() -> None:
    output = (
        "/tmp/fw_x/home/pio/packages/framework-arduino-mbed/cores/arduino/x.h:58:23: "
        "warning: type qualifiers ignored on cast result type [-Wignored-qualifiers]\n"
        "src/main.cpp:4:7: warning: unused variable 'n' [-Wunused-variable]\n"
    )
    assert parse_compiler_output(output, PROJECT) == ([], 1)


def test_flash_capacity_comes_from_the_size_summary() -> None:
    output = "Flash: [          ]   0.2% (used 4034 bytes from 2097152 bytes)\n"
    assert parse_flash_capacity(output) == 2097152
    assert parse_flash_capacity("no summary") == 0
