# SPDX-License-Identifier: AGPL-3.0-or-later
# Copyright (c) 2026 Cascadia PLM LLC

"""The calculation-script guard: the static scan, and the harness's run-time
fences (restricted builtins, module facades).

Each refused script is named for what it would otherwise reach.
"""

from __future__ import annotations

import importlib.util
import os
import statistics

import pytest

from sim_worker import script_harness
from sim_worker.models import ScriptAssertion, ScriptPayload
from sim_worker.script import run_script
from sim_worker.script_guard import (
    ALLOWED_IMPORT_ROOTS,
    FACADE_HIDDEN,
    FORBIDDEN_ATTRIBUTES,
    FORBIDDEN_NAMES,
    check_script,
)

HAS_NUMPY = importlib.util.find_spec("numpy") is not None
POSIX = os.name == "posix"


def test_plain_arithmetic_passes():
    script = (
        "import math\n"
        "from fractions import Fraction\n"
        "import numpy as np\n"
        "class Beam:\n"
        "    def __init__(self, load):\n"
        "        self.load = load\n"
        "b = Beam(3.0)\n"
        "results = {'x': math.sqrt(2) * b.load, 'half': float(Fraction(1, 2))}\n"
    )

    assert check_script(script) == []


@pytest.mark.parametrize(
    "script",
    [
        "import os\n",
        "import subprocess\n",
        "import socket\n",
        "from pathlib import Path\n",
        "from numpy import ctypeslib\n",
        "import sys\n",
        "from . import x\n",
        "from math import *\n",
    ],
)
def test_imports_outside_the_allowlist_are_refused(script: str):
    assert check_script(script)


@pytest.mark.parametrize(
    "script",
    [
        "open('/etc/passwd')\n",
        "f = open\n",  # taking a reference is refused, not only the call
        "eval('1+1')\n",
        "exec('x = 1')\n",
        "compile('1', 'f', 'eval')\n",
        "__import__('os')\n",
        "getattr(1, 'real')\n",
        "x = ().__class__.__bases__[0].__subclasses__()\n",
        "x = [].__class__\n",
        "import statistics\nstatistics.sys.exit()\n",
        "import numpy as np\nnp.array([1]).tofile('/vault/x')\n",
        "import numpy as np\nnp.memmap('/vault/x')\n",
        "import numpy as np\nnp.savetxt('/vault/x', [1])\n",
        "import math\nmath._private\n",
        "def f():\n    pass\nf.__globals__\n",
        "x = __builtins__\n",
        "globals()\n",
        "breakpoint()\n",
        "quit()\n",
    ],
)
def test_escapes_are_refused_statically(script: str):
    violations = check_script(script)

    assert violations
    assert all(v.startswith("line ") for v in violations)


def test_a_mention_in_a_string_or_comment_is_not_a_violation():
    script = "# do not open() files or import os\nnote = 'eval(x) and __class__'\nresults = {'x': 1}\n"

    assert check_script(script) == []


def test_a_syntax_error_is_reported_with_its_line():
    violations = check_script("results = {\n'x': 1\n")

    assert len(violations) == 1 and "SyntaxError" in violations[0]


def test_an_empty_script_is_refused():
    assert check_script("   \n")


# --- run-time fences ----------------------------------------------------------


def test_the_restricted_builtins_drop_every_forbidden_name():
    safe = script_harness._restricted_builtins(
        ALLOWED_IMPORT_ROOTS, FORBIDDEN_NAMES, FORBIDDEN_ATTRIBUTES | FACADE_HIDDEN
    )

    assert not set(FORBIDDEN_NAMES) & set(safe)
    assert "print" in safe and "len" in safe


def test_the_guarded_import_refuses_modules_off_the_allowlist():
    safe = script_harness._restricted_builtins(
        ALLOWED_IMPORT_ROOTS, FORBIDDEN_NAMES, FORBIDDEN_ATTRIBUTES | FACADE_HIDDEN
    )

    with pytest.raises(ImportError):
        safe["__import__"]("os")
    with pytest.raises(ImportError):
        safe["__import__"]("os.path", fromlist=("join",))


def test_a_facade_carries_no_handle_to_another_module():
    """`statistics.sys` is how a pure module becomes a way out."""
    assert hasattr(statistics, "sys") or hasattr(statistics, "math")

    facade = script_harness._facade(statistics, FORBIDDEN_ATTRIBUTES | FACADE_HIDDEN, "statistics")

    import types

    assert not [n for n, v in vars(facade).items() if isinstance(v, types.ModuleType)]
    assert facade.mean([1, 2, 3]) == 2


@pytest.mark.skipif(not HAS_NUMPY, reason="numpy not installed")
def test_the_numpy_facade_keeps_linalg_and_drops_file_io():
    safe = script_harness._restricted_builtins(
        ALLOWED_IMPORT_ROOTS, FORBIDDEN_NAMES, FORBIDDEN_ATTRIBUTES | FACADE_HIDDEN
    )
    np = safe["__import__"]("numpy")

    assert float(np.linalg.det(np.eye(2))) == 1.0
    for name in ("load", "save", "savetxt", "loadtxt", "fromfile", "memmap", "lib", "ctypeslib", "f2py"):
        assert not hasattr(np, name), name
    # `from numpy import load` goes through the same facade.
    assert not hasattr(safe["__import__"]("numpy", fromlist=("load",)), "load")
    linalg = safe["__import__"]("numpy.linalg", fromlist=("det",))
    assert hasattr(linalg, "det")


def test_results_must_be_finite_numbers():
    numbers, problems = script_harness._collect_results(
        {"a": 1, "b": 2.5, "nan": float("nan"), "inf": float("inf"), "s": "x", "l": [1]}
    )

    assert numbers == {"a": 1.0, "b": 2.5}
    assert len(problems) == 4


def test_missing_or_wrong_results_are_reported():
    assert script_harness._collect_results(None)[1]
    assert script_harness._collect_results([1, 2])[1]


# --- end to end, in a child process -------------------------------------------


@pytest.mark.skipif(not POSIX, reason="the child's limits are POSIX-only")
def test_a_script_runs_and_its_assertions_are_judged():
    result = run_script(
        ScriptPayload(
            script="import math\nprint('hi')\nresults = {'area': math.pi * 2 ** 2, 'sf': 0.8}\n",
            assertions=[
                ScriptAssertion(name="area", min=12.5, max=12.6),
                ScriptAssertion(name="sf", min=1.5),
            ],
        )
    )

    assert result.ok is False
    assert [a.passed for a in result.assertions] == [True, False]
    assert result.stdout.strip() == "hi"
    assert abs(result.results["area"] - 12.566370614359172) < 1e-12


@pytest.mark.skipif(not POSIX, reason="the child's limits are POSIX-only")
def test_a_blocked_import_never_reaches_an_interpreter():
    result = run_script(ScriptPayload(script="import os\nresults = {'n': len(os.listdir('/'))}\n"))

    assert result.ok is False
    assert result.results == {}
    assert "os" in (result.errorMessage or "")


def test_the_child_does_not_inherit_the_workers_secrets(monkeypatch):
    """The environment is rebuilt, not copied: no DATABASE_URL in the child."""
    from sim_worker.sandbox import child_env

    monkeypatch.setenv("DATABASE_URL", "postgresql://user:secret@db/x")
    monkeypatch.setenv("RABBITMQ_URL", "amqp://user:secret@mq")

    env = child_env("/tmp/work")

    assert "DATABASE_URL" not in env and "RABBITMQ_URL" not in env
    assert not any("secret" in value for value in env.values())
    assert env["HOME"] == "/tmp/work"


@pytest.mark.skipif(not POSIX, reason="the child's limits are POSIX-only")
def test_a_runaway_script_is_killed_at_its_budget():
    result = run_script(ScriptPayload(script="while True:\n    pass\n", timeoutMs=1000))

    assert result.ok is False
    assert "budget" in (result.errorMessage or "")
