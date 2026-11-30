# SPDX-License-Identifier: AGPL-3.0-or-later
# Copyright (c) 2026 Cascadia PLM LLC

"""The deck guard, measure parsing and log reading — no ngspice needed.

The guard is a security boundary's first line: what it must refuse is pinned
here by what the refused text could do, not by the wording of the refusal.
"""

from __future__ import annotations

import pytest

from sim_worker.models import SpiceAssertion
from sim_worker.spice import (
    analysis_ran,
    build_netlist,
    evaluate_assertions,
    parse_log,
)
from sim_worker.spice_guard import logical_lines, parse_measure, prepare_deck

RC = """* RC low-pass
V1 in 0 PULSE(0 5 0 1u 1u 10m 20m)
R1 in out 1k
C1 out 0 1u
.tran 10u 5m
.end
"""


def test_a_plain_deck_passes_and_its_analysis_is_lifted_out():
    prepared = prepare_deck(RC)

    assert prepared.violations == []
    assert [(a.kind, a.args) for a in prepared.analyses] == [("tran", "10u 5m")]
    # The analysis card and .end are not part of the netlist body any more.
    assert not any(line.lower().startswith((".tran", ".end")) for line in prepared.body)
    assert "R1 in out 1k" in prepared.body


@pytest.mark.parametrize(
    "line",
    [
        ".include /etc/passwd",
        ".INCLUDE models.lib",
        ".inc ../secrets",
        ".lib /usr/share/models.lib tt",
        ".control",
        ".endc",
        "shell cat /etc/passwd",
        "system rm -rf /vault",
        "  SHELL ls",
        ".hdl /tmp/evil.va",
        "pre_osdi /tmp/evil.osdi",
        "A1 in out src1\n.model src1 filesource (file=\"/etc/passwd\")",
        "A1 [a] [b] dsrc\n.model dsrc d_source (input_file = /etc/shadow)",
        "R1 a 0 `cat /etc/passwd`",
    ],
)
def test_decks_that_reach_outside_the_netlist_are_refused(line: str):
    prepared = prepare_deck(f"V1 a 0 1\n{line}\n.op\n")

    assert prepared.violations, f"{line!r} was not refused"


def test_a_continuation_line_cannot_hide_an_include():
    """`+` folds into the previous card, so the check sees the whole card."""
    prepared = prepare_deck("V1 a 0 1\n.model m filesource (\n+ file=/etc/passwd)\n.op\n")

    assert prepared.violations


def test_control_text_in_a_comment_is_not_a_violation():
    prepared = prepare_deck("* no .control block here, and no shell\nV1 a 0 1\nR1 a 0 1k\n.op\n")

    assert prepared.violations == []


def test_an_element_named_like_a_command_is_still_an_element():
    """`Load out 0 10m` is an inductor; only exact command words are refused."""
    prepared = prepare_deck("V1 out 0 1\nLoad out 0 10m\nSource1 a 0 out 0 sw\n.op\n")

    assert prepared.violations == []


def test_analysis_arguments_cannot_carry_a_second_command():
    prepared = prepare_deck("V1 a 0 1\nR1 a 0 1k\n.tran 1u 1m > /vault/x\n")

    assert prepared.violations


def test_a_deck_with_no_analysis_is_refused_with_the_fix():
    prepared = prepare_deck("V1 a 0 1\nR1 a 0 1k\n")

    assert any(".op" in v for v in prepared.violations)


def test_two_analyses_of_one_kind_are_refused():
    prepared = prepare_deck("V1 a 0 1\nR1 a 0 1k\n.tran 1u 1m\n.tran 1u 2m\n")

    assert prepared.violations


def test_text_after_end_is_ignored():
    prepared = prepare_deck("V1 a 0 1\nR1 a 0 1k\n.op\n.end\n.include /etc/passwd\n")

    assert prepared.violations == []


def test_logical_lines_fold_continuations_and_keep_first_line_numbers():
    lines = logical_lines("R1 a b\n+ 1k\nC1 b 0 1u\n")

    assert lines[0] == (1, "R1 a b 1k")
    assert lines[1] == (3, "C1 b 0 1u")


# --- measures ---------------------------------------------------------------


def test_a_meas_body_keeps_its_own_result_name():
    measure, why = parse_measure(0, "tran vout_max MAX v(out)")

    assert why is None
    assert (measure.kind, measure.vector) == ("tran", "vout_max")
    assert measure.command == "meas tran vout_max MAX v(out)"


def test_a_meas_body_without_a_name_gets_an_internal_one():
    measure, _ = parse_measure(3, "ac WHEN vdb(out)=-3")

    assert measure.vector == "cm3"
    assert measure.command == "meas ac cm3 WHEN vdb(out)=-3"


def test_an_op_measure_is_an_expression():
    measure, _ = parse_measure(1, "op v(a)-v(b)")

    assert (measure.kind, measure.command) == ("op", "let cm1 = v(a)-v(b)")


def test_a_leading_dot_meas_is_tolerated():
    measure, _ = parse_measure(0, ".meas tran tr WHEN v(out)=2.5 RISE=1")

    assert measure.command == "meas tran tr WHEN v(out)=2.5 RISE=1"


def test_a_reserved_result_name_is_replaced_not_used():
    """`time` is the transient plot's scale vector; a measure must not clobber it."""
    measure, _ = parse_measure(2, "tran time MAX v(out)")

    assert measure.vector == "cm2"


@pytest.mark.parametrize(
    "statement",
    [
        "tran m MAX v(out); shell rm -rf /",
        "op v(a)\nshell ls",
        "op $HOME",
        "tran m MAX v(out) > /vault/leak",
        "op `id`",
        "op v(a) | cat",
        "shell ls",
        "write /vault/x v(a)",
        "",
    ],
)
def test_measure_statements_cannot_smuggle_commands(statement: str):
    measure, why = parse_measure(0, statement)

    assert measure is None
    assert why


# --- netlist assembly and log reading ----------------------------------------


def test_the_netlist_runs_each_analysis_then_its_own_measures():
    prepared = prepare_deck("V1 a 0 1\nR1 a 0 1k\n.op\n.tran 1u 1m\n")
    measures = [parse_measure(0, "tran MAX v(a)")[0], parse_measure(1, "op v(a)")[0], None]

    lines = build_netlist(prepared, measures).splitlines()

    # The deck's first line is content, so the worker supplies the title line.
    assert lines[0].startswith("*")
    op_at, tran_at = lines.index("op"), lines.index("tran 1u 1m")
    assert op_at < lines.index("let cm1 = v(a)") < tran_at < lines.index("meas tran cm0 MAX v(a)")
    assert lines[-2:] == [".endc", ".end"]


def test_parse_log_reads_plots_and_values_by_marker():
    log = """
CSIM_PLOT op op1
CSIM_MEAS 0
cm0 = 2.500000000000e+00
CSIM_PLOT tran tran2
vmax                =  4.966295e+00 at=  5.000000e-03
CSIM_MEAS 1
vmax = 4.966295000000e+00
CSIM_MEAS 2
CSIM_MEAS 3
bad = nan
"""
    plots, values = parse_log(log)

    assert plots == {"op": "op1", "tran": "tran2"}
    # 2 printed nothing (the vector never existed); 3 was not finite.
    assert values == {0: 2.5, 1: 4.966295}


def test_a_measure_never_takes_another_measures_value():
    """A marker with no value line must not swallow the next marker's value."""
    _, values = parse_log("CSIM_MEAS 0\nCSIM_MEAS 1\nb = 7.0\n")

    assert values == {1: 7.0}


def test_a_failed_analysis_is_recognised_by_the_plot_it_left_current():
    assert analysis_ran("tran", "tran1")
    assert not analysis_ran("tran", "op1")
    assert not analysis_ran("tran", "const")
    assert not analysis_ran("ac", None)


def test_assertions_fail_on_bounds_and_on_missing_values():
    checked = evaluate_assertions(
        [
            SpiceAssertion(measure="i", max=0.01),
            SpiceAssertion(measure="v", min=2.4, max=2.6),
            SpiceAssertion(measure="gone", min=0),
        ],
        {"i": 0.0147, "v": 2.5},
        "measure",
    )

    assert [c["passed"] for c in checked] == [False, True, False]
    assert checked[2]["value"] is None
