# SPDX-License-Identifier: AGPL-3.0-or-later
# Copyright (c) 2026 Cascadia PLM LLC

"""``sim.spice`` — run an ngspice deck and read measures off it.

The deck's analysis cards are lifted out and driven from a control block this
module writes (the deck may not carry one — see ``spice_guard.py``). Each
analysis is run on its own, and the measures that read it are evaluated while
its plot is current; every value is echoed on a marker line of its own, so
nothing depends on how ngspice formats a table.

``ok`` means: the deck ran, every measure resolved to a finite number, and
every assertion passed. Anything else is still a completed job.
"""

from __future__ import annotations

import math
import os
import re
import shutil
import tempfile
from typing import Optional

from .config import settings
from .models import SpiceAssertionResult, SpicePayload, SpiceResult
from .sandbox import run_child, tail
from .spice_guard import MAX_MEASURES, ParsedMeasure, PreparedDeck, parse_measure, prepare_deck

_MARK_PLOT = "CSIM_PLOT"
_MARK_MEAS = "CSIM_MEAS"

_PLOT_LINE = re.compile(rf"^{_MARK_PLOT}\s+(\w+)\s+(\S+)\s*$")
_MEAS_LINE = re.compile(rf"^{_MARK_MEAS}\s+(\d+)\s*$")
# `print` of a one-value vector: "vmax = 4.966295000000e+00".
_PRINT_LINE = re.compile(r"^\S+\s*=\s*(\S+)\s*$")
# Lines worth quoting back as the reason a run failed.
_ERROR_LINE = re.compile(
    r"error|fatal|singular|timestep too small|no such|unknown|not found|"
    r"cannot|can't|failed|undefined|too few|mismatch",
    re.IGNORECASE,
)


def build_netlist(prepared: PreparedDeck, measures: list[Optional[ParsedMeasure]]) -> str:
    """The file ngspice is given: a title line, the deck's netlist, and the
    worker's control block."""
    lines = ["* cascadia sim.spice"]
    lines.extend(prepared.body)
    lines.append(".control")
    lines.append("set noaskquit")
    lines.append("set numdgt=12")
    for analysis in prepared.analyses:
        command = analysis.kind if not analysis.args else f"{analysis.kind} {analysis.args}"
        lines.append(command)
        # $curplot stays on the previous plot when the analysis failed.
        lines.append(f"echo {_MARK_PLOT} {analysis.kind} $curplot")
        for index, measure in enumerate(measures):
            if measure is None or measure.kind != analysis.kind:
                continue
            lines.append(measure.command)
            # The marker says which measure the next line belongs to; `print`
            # (unlike `echo $&v`, which keeps six digits) honours numdgt.
            lines.append(f"echo {_MARK_MEAS} {index}")
            lines.append(f"print {measure.vector}")
    lines.append("quit")
    lines.append(".endc")
    lines.append(".end")
    return "\n".join(lines) + "\n"


def parse_number(text: str) -> Optional[float]:
    """A finite float from ngspice's echo of a vector, or None."""
    try:
        value = float(text.strip().rstrip(","))
    except ValueError:
        return None
    return value if math.isfinite(value) else None


def parse_log(log: str) -> tuple[dict[str, str], dict[int, float]]:
    """Read the marker lines: ({analysis kind: plot name}, {measure index: value}).

    A measure's value is the ``name = number`` line that directly follows its
    marker. A vector that was never created prints nothing there (the error
    goes to stderr), and a multi-valued one prints a table, so neither
    resolves.
    """
    plots: dict[str, str] = {}
    values: dict[int, float] = {}
    pending: Optional[int] = None
    for raw in log.splitlines():
        line = raw.strip()
        if not line:
            continue
        plot = _PLOT_LINE.match(line)
        if plot:
            plots[plot.group(1)] = plot.group(2)
            pending = None
            continue
        meas = _MEAS_LINE.match(line)
        if meas:
            pending = int(meas.group(1))
            continue
        if pending is not None:
            printed = _PRINT_LINE.match(line)
            if printed:
                value = parse_number(printed.group(1))
                if value is not None:
                    values[pending] = value
            pending = None
    return plots, values


def analysis_ran(kind: str, plot_name: Optional[str]) -> bool:
    """Whether the plot that was current after an analysis is that analysis's."""
    return bool(plot_name) and plot_name.lower().startswith(kind)


def clean_log(log: str) -> str:
    """ngspice's output without the worker's own marker lines."""
    kept = [
        line
        for line in log.splitlines()
        if not line.strip().startswith((_MARK_PLOT, _MARK_MEAS))
    ]
    return "\n".join(kept).strip()


def first_error_line(log: str) -> Optional[str]:
    for line in log.splitlines():
        text = line.strip()
        if text and _ERROR_LINE.search(text) and not text.startswith(("CSIM_", "Note:")):
            return text[:300]
    return None


def evaluate_assertions(
    assertions: list, values: dict[str, float], key: str
) -> list[dict]:
    """Check min/max bounds. Shared with sim.script (``key`` is the field that
    names the value: ``measure`` there, ``name`` here)."""
    out: list[dict] = []
    for assertion in assertions:
        name = getattr(assertion, key)
        value = values.get(name)
        passed = value is not None
        if passed and assertion.min is not None and value < assertion.min:
            passed = False
        if passed and assertion.max is not None and value > assertion.max:
            passed = False
        out.append(
            {key: name, "value": value, "min": assertion.min, "max": assertion.max, "passed": passed}
        )
    return out


def _fail(message: str, log: str = "", measures: Optional[dict[str, float]] = None,
          payload: Optional[SpicePayload] = None) -> SpiceResult:
    resolved = measures or {}
    assertions = (
        [SpiceAssertionResult(**a) for a in evaluate_assertions(payload.assertions, resolved, "measure")]
        if payload
        else []
    )
    return SpiceResult(
        ok=False, measures=resolved, assertions=assertions, errorMessage=message, logTail=log
    )


def run_spice(payload: SpicePayload, work_dir: Optional[str] = None) -> SpiceResult:
    """Run one deck. Raises only for infrastructure faults (ngspice missing)."""
    prepared = prepare_deck(payload.deck)
    if prepared.violations:
        return _fail("deck rejected: " + prepared.violations[0],
                     log="\n".join(prepared.violations), payload=payload)

    if len(payload.measures) > MAX_MEASURES:
        return _fail(f"too many measures ({len(payload.measures)}; the limit is {MAX_MEASURES})",
                     payload=payload)

    problems: dict[str, str] = {}
    names_seen: set[str] = set()
    vectors_seen: set[str] = set()
    parsed: list[Optional[ParsedMeasure]] = []
    kinds = {a.kind for a in prepared.analyses}
    for index, measure in enumerate(payload.measures):
        if measure.name in names_seen:
            problems[measure.name] = "duplicate measure name"
            parsed.append(None)
            continue
        names_seen.add(measure.name)
        item, why = parse_measure(index, measure.statement)
        if item is not None and item.kind not in kinds:
            item, why = None, (
                f"it reads the .{item.kind} analysis but the deck has no .{item.kind} card"
            )
        if item is not None and item.vector in vectors_seen:
            item, why = None, f"another measure already writes `{item.vector}`"
        if item is None:
            problems[measure.name] = why or "not understood"
        else:
            vectors_seen.add(item.vector)
        parsed.append(item)

    timeout_ms = min(payload.timeoutMs or settings.spice_timeout_ms, settings.max_spice_timeout_ms)
    timeout_s = max(timeout_ms, 1000) / 1000.0

    own_dir = work_dir is None
    run_dir = work_dir or tempfile.mkdtemp(prefix="sim_spice_")
    try:
        with open(os.path.join(run_dir, "deck.cir"), "w", encoding="utf-8") as fh:
            fh.write(build_netlist(prepared, parsed))

        # -b batch, -n skip any .spiceinit (HOME is the empty work dir anyway).
        outcome = run_child(
            ["ngspice", "-b", "-n", "deck.cir"],
            work_dir=run_dir,
            timeout_s=timeout_s,
            memory_mb=settings.spice_memory_mb,
            file_mb=64,
            capture_chars=200_000,
        )
    finally:
        if own_dir:
            shutil.rmtree(run_dir, ignore_errors=True)

    if outcome.spawn_error:
        raise RuntimeError(f"ngspice could not be started: {outcome.spawn_error}")

    raw_log = outcome.stdout + ("\n" + outcome.stderr if outcome.stderr.strip() else "")
    log = tail(clean_log(raw_log), settings.output_capture_chars)
    plots, values = parse_log(outcome.stdout)

    measures: dict[str, float] = {}
    for index, measure in enumerate(payload.measures):
        if index in values and parsed[index] is not None:
            measures[measure.name] = values[index]
        elif measure.name not in problems:
            problems[measure.name] = "ngspice did not produce a value for it"

    if outcome.timed_out:
        return _fail(
            f"the simulation exceeded its {timeout_s:.0f}s budget and was stopped. "
            "Shorten the .tran stop time, raise the time step, or pass a larger timeoutMs.",
            log=log, measures=measures, payload=payload,
        )

    failed_analyses = [a.kind for a in prepared.analyses if not analysis_ran(a.kind, plots.get(a.kind))]
    assertions = [
        SpiceAssertionResult(**a)
        for a in evaluate_assertions(payload.assertions, measures, "measure")
    ]

    error: Optional[str] = None
    if failed_analyses:
        detail = first_error_line(raw_log)
        error = (
            f"the .{failed_analyses[0]} analysis did not run"
            + (f": {detail}" if detail else " (see logTail)")
        )
    elif problems:
        name, why = next(iter(problems.items()))
        detail = first_error_line(raw_log)
        error = f"measure `{name}` did not resolve: {why}" + (
            f" — ngspice: {detail}" if detail and "ngspice did not" in why else ""
        )
        if len(problems) > 1:
            error += f" ({len(problems) - 1} more unresolved: {', '.join(list(problems)[1:6])})"
    elif any(not a.passed for a in assertions):
        failed = next(a for a in assertions if not a.passed)
        bounds = []
        if failed.min is not None:
            bounds.append(f"min {failed.min:g}")
        if failed.max is not None:
            bounds.append(f"max {failed.max:g}")
        shown = "unresolved" if failed.value is None else f"{failed.value:g}"
        error = f"assertion failed: {failed.measure} = {shown} ({', '.join(bounds) or 'no bounds'})"

    return SpiceResult(
        ok=error is None,
        measures=measures,
        assertions=assertions,
        errorMessage=error,
        logTail=log,
    )
