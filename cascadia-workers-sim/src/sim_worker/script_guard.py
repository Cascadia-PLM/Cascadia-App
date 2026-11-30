# SPDX-License-Identifier: AGPL-3.0-or-later
# Copyright (c) 2026 Cascadia PLM LLC

"""Static checks on a calculation script, before an interpreter is started.

The author of every script this worker runs is a language model, so the
script is untrusted code. The boundary that actually holds is the scrubbed,
limited child process (``sandbox.py``) inside the worker's container; this
scan refuses the obvious escapes early, with a message the agent can act on.
The harness (``script_harness.py``) runs the same scan again inside the child
and backs it with restricted builtins and module facades.

The scan walks the syntax tree rather than matching text, so a mention of
``open(`` in a string or a comment is not a violation, and a dunder reached
through any expression is.

Stdlib only, no relative imports: the harness imports this file by path.
"""

from __future__ import annotations

import ast

MAX_SCRIPT_BYTES = 100_000

# Top-level modules a script may import: pure computation only.
ALLOWED_IMPORT_ROOTS: frozenset[str] = frozenset(
    {"math", "statistics", "itertools", "functools", "fractions", "decimal", "numpy"}
)

# Builtins that reach files, the interpreter, or attributes by string.
FORBIDDEN_NAMES: dict[str, str] = {
    "open": "file access is blocked: a calculation script reads and writes nothing",
    "exec": "exec/eval/compile are blocked",
    "eval": "exec/eval/compile are blocked",
    "compile": "exec/eval/compile are blocked",
    "input": "interactive calls hang a headless run",
    "breakpoint": "interactive calls hang a headless run",
    "help": "interactive calls hang a headless run",
    "exit": "exit()/quit() would end the run before it can report; let the script finish",
    "quit": "exit()/quit() would end the run before it can report; let the script finish",
    "globals": "globals()/locals()/vars() are blocked",
    "locals": "globals()/locals()/vars() are blocked",
    "vars": "globals()/locals()/vars() are blocked",
    "getattr": "getattr/setattr/delattr are blocked; use plain attribute access",
    "setattr": "getattr/setattr/delattr are blocked; use plain attribute access",
    "delattr": "getattr/setattr/delattr are blocked; use plain attribute access",
    "memoryview": "memoryview is blocked",
}

# Attribute names refused wherever they appear: numpy's file I/O, its
# foreign-function and build machinery, and the handles by which one module
# reaches another (`statistics.sys`, a frame's globals).
FORBIDDEN_ATTRIBUTES: frozenset[str] = frozenset(
    {
        # numpy file I/O
        "savez", "savez_compressed", "savetxt", "loadtxt",
        "genfromtxt", "fromfile", "tofile", "memmap", "DataSource", "dump",
        "fromregex", "open_memmap",
        # numpy machinery
        "ctypeslib", "ctypes", "f2py", "distutils", "testing",
        # module and frame handles
        "sys", "os", "subprocess", "builtins", "importlib", "modules",
        "system", "popen", "f_globals", "f_locals", "f_back", "f_builtins",
        "gi_frame", "cr_frame", "ag_frame", "tb_frame", "func_globals",
    }
)

# Hidden from the module facades the harness hands out, but not refused as
# attribute names: `beam.load` and `tank.core` are ordinary engineering code,
# while `numpy.load` and `numpy.lib` must not be reachable.
FACADE_HIDDEN: frozenset[str] = frozenset({"load", "save", "lib", "core", "rec", "char"})

_ALLOWED_TEXT = ", ".join(sorted(ALLOWED_IMPORT_ROOTS))


def _import_violation(root: str, line: int) -> str:
    return (
        f"line {line}: import of '{root}' is not allowed. "
        f"Available: {_ALLOWED_TEXT}"
    )


def check_script(script: str) -> list[str]:
    """Return every violation found, each with its line number. Empty is a pass."""
    violations: list[str] = []

    encoded = script.encode("utf-8", errors="replace")
    if len(encoded) > MAX_SCRIPT_BYTES:
        violations.append(
            f"script is {len(encoded)} bytes; the limit is {MAX_SCRIPT_BYTES}"
        )
        return violations
    if not script.strip():
        violations.append("script is empty")
        return violations

    try:
        tree = ast.parse(script, filename="calculation.py")
    except SyntaxError as exc:
        violations.append(f"line {exc.lineno or 0}: SyntaxError: {exc.msg}")
        return violations
    except (ValueError, RecursionError) as exc:
        violations.append(f"script could not be parsed: {exc}")
        return violations

    seen: set[str] = set()

    def add(message: str) -> None:
        if message not in seen:
            seen.add(message)
            violations.append(message)

    for node in ast.walk(tree):
        line = getattr(node, "lineno", 0)
        if isinstance(node, ast.Import):
            for alias in node.names:
                root = alias.name.split(".")[0]
                if root not in ALLOWED_IMPORT_ROOTS:
                    add(_import_violation(root, line))
        elif isinstance(node, ast.ImportFrom):
            if node.level:
                add(f"line {line}: relative imports are not allowed")
            else:
                root = (node.module or "").split(".")[0]
                if root not in ALLOWED_IMPORT_ROOTS:
                    add(_import_violation(root, line))
            for alias in node.names:
                if alias.name == "*":
                    add(f"line {line}: `from … import *` is not allowed; name what you use")
                elif alias.name.startswith("_") or alias.name in FORBIDDEN_ATTRIBUTES:
                    add(f"line {line}: importing '{alias.name}' is blocked")
        elif isinstance(node, ast.Name):
            if node.id in FORBIDDEN_NAMES:
                add(f"line {line}: {FORBIDDEN_NAMES[node.id]}")
            elif node.id.startswith("__"):
                add(f"line {line}: dunder names ({node.id}) are blocked")
        elif isinstance(node, ast.Attribute):
            if node.attr.startswith("__"):
                add(f"line {line}: dunder attribute access (.{node.attr}) is blocked")
            elif node.attr.startswith("_"):
                add(f"line {line}: private attribute access (.{node.attr}) is blocked")
            elif node.attr in FORBIDDEN_ATTRIBUTES:
                add(
                    f"line {line}: .{node.attr} is blocked — no file, process or "
                    "module-internals access in a calculation script"
                )
        elif isinstance(node, (ast.Global, ast.Nonlocal)):
            for name in node.names:
                if name.startswith("__"):
                    add(f"line {line}: dunder names ({name}) are blocked")

    violations.sort(key=_line_of)
    return violations


def _line_of(message: str) -> int:
    if message.startswith("line "):
        try:
            return int(message[5:].split(":", 1)[0])
        except ValueError:
            return 0
    return 0
