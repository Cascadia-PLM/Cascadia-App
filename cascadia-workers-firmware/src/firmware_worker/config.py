# SPDX-License-Identifier: AGPL-3.0-or-later
# Copyright (c) 2026 Cascadia PLM LLC

"""Configuration via environment variables using pydantic-settings."""

from __future__ import annotations

from pydantic_settings import BaseSettings


class Settings(BaseSettings):
    # Database
    database_url: str = "postgresql://postgres:postgres@localhost:5432/cascadia"

    # RabbitMQ
    rabbitmq_url: str = "amqp://localhost:5672"

    # Worker
    worker_concurrency: int = 2
    # Must exceed the sum of the step budgets below, so the watchdog only ever
    # fires on a wedged worker and never on a step the sandbox was about to
    # kill itself. Matches the TypeScript job configs (firmware.*: 900 s).
    job_timeout: int = 900_000
    # Seconds a worker thread pauses before requeueing a delivery whose claim
    # could not be attempted (see worker._run_job phase 2).
    claim_retry_delay_seconds: float = 5.0
    poison_exit_grace_ms: int = 60_000
    exit_on_hung_job: bool = True

    # Health check
    health_port: int = 3006

    # Vault
    vault_root: str = "/vault"

    # Toolchains -------------------------------------------------------------
    # Where the image installed PlatformIO's platforms and packages. Jobs read
    # them and never write: the worker user does not own these directories,
    # so a model-written build cannot alter a toolchain the next job uses.
    pio_home: str = "/opt/pio"
    # The simavr harness compiled into the image (native/avr_sim.c).
    avr_sim_harness: str = "/usr/local/bin/avr-sim-harness"
    cppcheck: str = "cppcheck"
    # Parent of the per-job working directories. Empty means the system
    # temporary directory.
    work_root: str = ""

    # Step budgets, wall clock, seconds ---------------------------------------
    build_timeout_s: int = 360
    test_timeout_s: int = 240
    analysis_timeout_s: int = 90
    # Real time allowed for the emulator, whatever simulated time was asked.
    emulate_timeout_s: int = 180
    # Ceiling on simulated time, milliseconds.
    max_emulation_ms: int = 60_000

    # RLIMIT_AS for child processes, in MiB. 0 leaves it unlimited: linkers
    # and LTO map a lot of virtual memory.
    child_memory_mb: int = 0
    # How much of a step's output the report keeps (the tail).
    output_tail_chars: int = 6000

    model_config = {"env_prefix": "", "case_sensitive": False}


settings = Settings()
