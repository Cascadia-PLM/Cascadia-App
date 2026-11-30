# SPDX-License-Identifier: AGPL-3.0-or-later
# Copyright (c) 2026 Cascadia PLM LLC

"""What a child process is given, and that a deadline is a deadline.

The children here are plain interpreters, not compilers: what is pinned is
everything around the toolchain — the scrubbed environment, the private
home, the kill — which is the same whatever the child runs.
"""

from __future__ import annotations

import json
import os
import sys
import time

import pytest

from firmware_worker.sandbox import child_env, pio_env, run_sandboxed

SECRETS = {
    "DATABASE_URL": "postgresql://u:secret@db/x",
    "RABBITMQ_URL": "amqp://u:secret@mq",
    "SOME_API_KEY": "secret",
}


def test_child_env_is_built_not_copied(monkeypatch, tmp_path) -> None:
    for name, value in SECRETS.items():
        monkeypatch.setenv(name, value)
    env = child_env(str(tmp_path), pio_env(str(tmp_path)))
    assert not set(SECRETS) & set(env)
    assert "secret" not in json.dumps(env)
    assert env["HOME"] == str(tmp_path)
    assert env["PLATFORMIO_CORE_DIR"].startswith(str(tmp_path))


def test_credentials_cannot_be_passed_through_extra_env(tmp_path) -> None:
    env = child_env(str(tmp_path), {"DATABASE_URL": "x", "RABBITMQ_URL": "y", "KEEP": "1"})
    assert "DATABASE_URL" not in env and "RABBITMQ_URL" not in env and env["KEEP"] == "1"


def test_a_real_child_sees_no_credentials(monkeypatch, tmp_path) -> None:
    for name, value in SECRETS.items():
        monkeypatch.setenv(name, value)
    outcome = run_sandboxed(
        [sys.executable, "-c", "import os, json; print(json.dumps(dict(os.environ)))"],
        cwd=str(tmp_path),
        home=str(tmp_path / "home"),
        timeout_s=30,
    )
    assert outcome.exit_code == 0 and not outcome.timed_out
    seen = json.loads(outcome.output)
    assert not set(SECRETS) & set(seen)
    assert seen["HOME"] == str(tmp_path / "home")


def test_output_interleaves_stdout_and_stderr_and_keeps_the_exit_status(tmp_path) -> None:
    code = "import sys; print('out'); sys.stderr.write('err'); sys.exit(3)"
    outcome = run_sandboxed(
        [sys.executable, "-c", code], cwd=str(tmp_path), home=str(tmp_path), timeout_s=30
    )
    assert outcome.exit_code == 3
    assert "out" in outcome.output and "err" in outcome.output


def test_a_child_past_its_deadline_is_killed_and_reported(tmp_path) -> None:
    outcome = run_sandboxed(
        [sys.executable, "-c", "import time; print('started', flush=True); time.sleep(60)"],
        cwd=str(tmp_path),
        home=str(tmp_path),
        timeout_s=1,
    )
    assert outcome.timed_out
    assert outcome.duration_ms < 15_000
    assert "started" in outcome.output


@pytest.mark.skipif(os.name != "posix", reason="process groups are POSIX-only")
def test_grandchildren_die_with_the_step(tmp_path) -> None:
    marker = tmp_path / "alive"
    grandchild = f"import time; time.sleep(3); open({str(marker)!r}, 'w').close()"
    script = f"import subprocess, sys; subprocess.Popen([sys.executable, '-c', {grandchild!r}])"
    outcome = run_sandboxed(
        [sys.executable, "-c", script], cwd=str(tmp_path), home=str(tmp_path), timeout_s=30
    )
    assert outcome.exit_code == 0
    time.sleep(4)
    assert not marker.exists()


def test_a_missing_executable_is_a_launch_error_not_an_exception(tmp_path) -> None:
    outcome = run_sandboxed(
        ["/nonexistent/tool"], cwd=str(tmp_path), home=str(tmp_path), timeout_s=5
    )
    assert outcome.launch_error and outcome.exit_code is None
