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
    # Must exceed the longest job this worker runs — a board build with the
    # autoroute budget, DRC and two 3D exports — so the watchdog only ever
    # fires on a wedged process. Matches the TypeScript job config
    # (ecad.board.build: 420 s).
    job_timeout: int = 420_000
    # Seconds — passed straight to time.sleep() before requeueing a delivery
    # whose claim could not be attempted (see worker._run_job phase 2).
    claim_retry_delay_seconds: float = 5.0

    # Two-stage timeout enforcement (cascadia_worker_common.watchdog).
    # Milliseconds, matching job_timeout.
    poison_exit_grace_ms: int = 60_000
    exit_on_hung_job: bool = True

    # Health check
    health_port: int = 3006

    # Vault
    vault_root: str = "/vault"

    # KiCad ---------------------------------------------------------------
    kicad_cli: str = "kicad-cli"
    # The interpreter that can `import pcbnew`. Empty means this process's own,
    # which in the image is the system python3 KiCad installs its module into.
    pcbnew_python: str = ""
    library_index_path: str = "/app/index/library.sqlite"
    kicad9_footprint_dir: str = "/usr/share/kicad/footprints"
    # Budget for one kicad-cli invocation, seconds. The 3D exports load every
    # component model and are the slow ones.
    kicad_cli_timeout_seconds: int = 180
    # Budget for the pcbnew child process, excluding the autorouter.
    board_builder_timeout_seconds: int = 120

    # Freerouting ---------------------------------------------------------
    java_bin: str = "java"
    freerouting_jar: str = "/opt/freerouting/freerouting.jar"
    # Wall-clock limit for one autoroute. When it expires the router is
    # stopped and the board is reported unrouted — never a failed job.
    freerouting_timeout_seconds: int = 90
    freerouting_max_passes: int = 20

    model_config = {"env_prefix": "", "case_sensitive": False}


settings = Settings()
