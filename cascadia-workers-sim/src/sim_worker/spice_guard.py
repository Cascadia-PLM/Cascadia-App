# SPDX-License-Identifier: AGPL-3.0-or-later
# Copyright (c) 2026 Cascadia PLM LLC

"""Static checks on a SPICE deck and its measure statements.

The author of every deck this worker runs is a language model, so the deck is
untrusted text — and ngspice is a programmable shell as much as a simulator:
its control language can run commands (``shell``, ``system``), read and write
arbitrary files (``source``, ``write``, ``wrdata``) and load shared objects
(``codemodel``, ``osdi``). The boundary that actually holds is the scrubbed,
limited child process (``sandbox.py``) inside the worker's container. What
this module adds is earlier and cheaper, and closes the control language off
entirely:

- A deck may not contain a ``.control`` block at all. The worker writes the
  only one, from the deck's own analysis cards and the payload's measures.
- A deck may not pull in other files: ``.include``, ``.lib``, code-model
  ``file=`` parameters, Verilog-A/OSDI loaders.
- Analysis arguments and measure statements — the only model-written text that
  ends up *inside* the control block — are held to a conservative character
  set with no command separator, no variable expansion and no quoting.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from typing import Optional

MAX_DECK_BYTES = 200_000
MAX_MEASURES = 100

# Analyses the worker knows how to run and measure.
SUPPORTED_ANALYSES = ("op", "dc", "ac", "tran")
# Analysis cards ngspice has that this worker does not drive.
_UNSUPPORTED_ANALYSES = (
    ".noise", ".tf", ".sens", ".pz", ".disto", ".pss", ".sp", ".hb",
)

# Dot-cards that read other files or load code.
_FILE_CARDS = (".include", ".inc", ".lib", ".hdl", ".osdi", ".pre_osdi", ".codemodel")
# Bare first tokens that are interpreter commands, never circuit elements one
# would plausibly write. (`load`, `source`, `write` are not listed: outside a
# control block they are inert, and "Load out 0 10m" is an inductor.)
_COMMAND_TOKENS = ("shell", "system", "pre_osdi", "codemodel", "osdi")

# A parameter that names a file, as XSPICE code models take (file=,
# input_file=, state_file=) and some device models do.
_FILE_PARAM = re.compile(r"\b\w*file\w*\s*=", re.IGNORECASE)

# What may appear in text that is placed inside the control block. No `;`
# (command separator), `$` (variable expansion), backtick, quote, `>` or `|`
# (redirection in ngspice's shell-like syntax), or backslash.
_CONTROL_SAFE = re.compile(r"^[A-Za-z0-9_ \t()\[\]{}.,+\-*/=<@:^#!~]*$")

_IDENTIFIER = re.compile(r"^[A-Za-z][A-Za-z0-9_]{0,40}$")
# Vector names ngspice defines itself; a measure may not be called one.
_RESERVED_NAMES = frozenset(
    {"time", "frequency", "temp", "hertz", "pi", "e", "kelvin", "echarge",
     "boltz", "planck", "yes", "no", "true", "false", "all", "const"}
)
# The keyword that starts a .meas body; seeing one where the result name
# belongs means the statement left the name out.
_MEAS_KEYWORDS = frozenset(
    {"max", "min", "avg", "rms", "pp", "integ", "integral", "deriv",
     "derivative", "find", "when", "trig", "param", "max_at", "min_at"}
)


@dataclass
class Analysis:
    kind: str  # one of SUPPORTED_ANALYSES
    args: str  # everything after the card name, e.g. "10u 5m"


@dataclass
class PreparedDeck:
    """A deck split into what stays a netlist and what the worker drives."""

    body: list[str] = field(default_factory=list)
    analyses: list[Analysis] = field(default_factory=list)
    violations: list[str] = field(default_factory=list)


@dataclass
class ParsedMeasure:
    kind: str  # analysis the measure reads: op | dc | ac | tran
    vector: str  # the ngspice vector that will hold the value
    command: str  # the control-block line that creates it


def logical_lines(deck: str) -> list[tuple[int, str]]:
    """The deck as (first physical line number, text) with ``+`` continuation
    lines folded into the line they continue."""
    out: list[tuple[int, str]] = []
    for number, raw in enumerate(deck.replace("\r\n", "\n").replace("\r", "\n").split("\n"), start=1):
        line = raw.rstrip()
        if line.lstrip().startswith("+") and out:
            first, text = out[-1]
            out[-1] = (first, f"{text} {line.lstrip()[1:].strip()}")
        else:
            out.append((number, line))
    return out


def _strip_comment(line: str) -> str:
    """The line without a trailing ``;`` comment. Full-line ``*`` comments are
    handled by the caller."""
    cut = line.find(";")
    return line if cut < 0 else line[:cut]


def prepare_deck(deck: str) -> PreparedDeck:
    """Check a deck and split its analysis cards from its netlist.

    ``violations`` non-empty means the deck must not be run. Every violation
    carries its line number and says what to write instead.
    """
    prepared = PreparedDeck()
    violations = prepared.violations

    encoded = deck.encode("utf-8", errors="replace")
    if len(encoded) > MAX_DECK_BYTES:
        violations.append(f"deck is {len(encoded)} bytes; the limit is {MAX_DECK_BYTES}")
        return prepared
    if "\x00" in deck:
        violations.append("deck contains a NUL byte")
        return prepared
    if not deck.strip():
        violations.append("deck is empty")
        return prepared

    seen: set[str] = set()
    for number, raw in logical_lines(deck):
        stripped = raw.strip()
        if not stripped:
            continue
        if stripped.startswith("*"):
            prepared.body.append(raw)
            continue

        line = _strip_comment(raw).rstrip()
        if not line.strip():
            continue
        tokens = line.split()
        head = tokens[0].lower()

        if "`" in line:
            violations.append(f"line {number}: backticks are not allowed in a deck")
            continue
        if head in (".control", ".endc"):
            violations.append(
                f"line {number}: a .control block is not allowed. Put analyses in the "
                "deck as .op/.dc/.ac/.tran cards and ask for values with `measures`."
            )
            continue
        if head in _FILE_CARDS:
            violations.append(
                f"line {number}: {head} is not allowed — the deck cannot read other "
                "files. Write the .model / .subckt it needs inline."
            )
            continue
        if head in _COMMAND_TOKENS:
            violations.append(f"line {number}: `{tokens[0]}` is not allowed in a deck")
            continue
        if _FILE_PARAM.search(line):
            violations.append(
                f"line {number}: file-reading model parameters (file=, input_file=, …) "
                "are not allowed. Use an inline PWL/PULSE/SIN source instead."
            )
            continue
        if head in _UNSUPPORTED_ANALYSES:
            violations.append(
                f"line {number}: {head} is not supported; use .op, .dc, .ac or .tran"
            )
            continue

        if head == ".end":
            break
        if head.startswith(".") and head[1:] in SUPPORTED_ANALYSES:
            kind = head[1:]
            args = line.strip()[len(tokens[0]):].strip()
            if kind in seen:
                violations.append(
                    f"line {number}: a second .{kind} card. One analysis of each kind "
                    "per deck; submit another job for a second sweep."
                )
                continue
            if not _CONTROL_SAFE.match(args):
                violations.append(
                    f"line {number}: .{kind} arguments contain characters that are "
                    "not allowed (no quotes, `;`, `$`, `>` or `|`)"
                )
                continue
            seen.add(kind)
            prepared.analyses.append(Analysis(kind=kind, args=args))
            continue

        prepared.body.append(line)

    if not prepared.analyses and not violations:
        violations.append(
            "deck has no analysis card. Add one of .op, .dc, .ac or .tran "
            "(for example `.tran 10u 5m` or `.op`)."
        )
    return prepared


def parse_measure(index: int, statement: str) -> tuple[Optional[ParsedMeasure], Optional[str]]:
    """Turn one payload measure into a control-block command.

    Two forms are accepted:

    - ``<tran|ac|dc> <result> <body>`` — the body of a ``.meas`` card, e.g.
      ``tran vout_max MAX v(out)`` or
      ``ac f3db WHEN vdb(out)=-3``. The result name may be omitted
      (``tran MAX v(out)``).
    - ``op <expression>`` — an expression over the operating point, e.g.
      ``op v(out)``, ``op i(vsrc)`` or ``op v(a)-v(b)``. Currents are those of
      voltage sources: put a 0 V source in a branch to measure it.

    Returns (measure, None) or (None, why not).
    """
    text = statement.strip()
    if not text:
        return None, "the statement is empty"
    if "\n" in text or "\r" in text:
        return None, "the statement must be a single line"
    if not _CONTROL_SAFE.match(text):
        return None, (
            "the statement contains characters that are not allowed "
            "(no quotes, `;`, `$`, `>`, `|` or backslash)"
        )

    tokens = text.split()
    kind = tokens[0].lower().lstrip(".")
    if kind in ("meas", "measure") and len(tokens) > 1:
        tokens = tokens[1:]
        kind = tokens[0].lower()
    if kind not in SUPPORTED_ANALYSES:
        return None, (
            f"the statement must start with one of {', '.join(SUPPORTED_ANALYSES)} "
            f"(got `{tokens[0]}`)"
        )
    rest = tokens[1:]
    if not rest:
        return None, "the statement names an analysis but nothing to measure"

    vector = f"cm{index}"
    if kind == "op":
        return ParsedMeasure(kind=kind, vector=vector, command=f"let {vector} = {' '.join(rest)}"), None

    if rest[0].lower() in _MEAS_KEYWORDS:
        body = rest
    else:
        name = rest[0]
        body = rest[1:]
        if not body:
            return None, (
                "the statement has a result name but no measurement; write e.g. "
                "`tran vmax MAX v(out)`"
            )
        # Keep the statement's own name when it is a safe one, so a later
        # `PARAM` measure can refer to it.
        if _IDENTIFIER.match(name) and name.lower() not in _RESERVED_NAMES:
            vector = name.lower()
    return ParsedMeasure(kind=kind, vector=vector, command=f"meas {kind} {vector} {' '.join(body)}"), None
