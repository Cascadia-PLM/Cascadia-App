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
    # Must exceed the largest budget any one simulation is given below (FEA:
    # mesh + solve), so the watchdog only ever fires on a wedged worker and
    # never on a solver its own deadline was about to stop. Matches the
    # largest TypeScript job config (sim.fea: 900 s).
    job_timeout: int = 900_000
    # How long a worker thread pauses before requeueing a delivery whose
    # claim could not be attempted (see worker._run_job phase 2). Seconds —
    # it is passed straight to time.sleep().
    claim_retry_delay_seconds: float = 5.0

    # Two-stage timeout enforcement (cascadia_worker_common.watchdog). Every
    # solver runs in a child process killed at its own deadline, so a wedged
    # job here means the *worker* is stuck. Milliseconds, matching job_timeout.
    poison_exit_grace_ms: int = 60_000
    exit_on_hung_job: bool = True

    # Health check
    health_port: int = 3008

    # Vault
    vault_root: str = "/vault"

    # Budgets ----------------------------------------------------------------
    # Default and ceiling for the payload's timeoutMs, per kind. Milliseconds.
    spice_timeout_ms: int = 30_000
    max_spice_timeout_ms: int = 120_000
    script_timeout_ms: int = 10_000
    max_script_timeout_ms: int = 60_000
    # Geometry jobs carry no timeoutMs; these are their whole budgets.
    fea_timeout_ms: int = 780_000
    motion_timeout_ms: int = 600_000
    mass_timeout_ms: int = 180_000

    # RLIMIT_AS for the untrusted children, in MiB (0 = unlimited).
    spice_memory_mb: int = 2048
    script_memory_mb: int = 2048
    # The compute child loads OCP and gmsh, which map a lot of virtual memory,
    # and CalculiX's direct solver allocates what the model needs. Left
    # unlimited: the node cap below is what bounds an FEA job.
    compute_memory_mb: int = 0

    # FEA --------------------------------------------------------------------
    fea_max_nodes: int = 150_000
    # Threads CalculiX may use (OMP_NUM_THREADS / CCX_NPROC_EQUATION_SOLVER).
    fea_threads: int = 4

    # How much of a child's stdout/stderr a result keeps (the tail).
    output_capture_chars: int = 8000

    model_config = {"env_prefix": "", "case_sensitive": False}


settings = Settings()
