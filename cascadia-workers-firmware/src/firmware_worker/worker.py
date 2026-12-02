# SPDX-License-Identifier: AGPL-3.0-or-later
# Copyright (c) 2026 Cascadia PLM LLC

"""RabbitMQ consumer — processes firmware build and emulation jobs.

The consumer, the claim and the settlement are the same three-phase shape as
the FreeCAD runner's worker (``cascadia-workers-freecad-runner``), kept
identical on purpose.

What it shares with that worker beyond the shape: code that does not compile,
a failing test and an unmet expectation are *completed* jobs with
``ok: false``. The retry ledger exists for infrastructure faults — a lost
database, a missing toolchain — and re-running a broken build would only burn
a worker slot to reach the same diagnostics. The agent that submitted it
reads the report and submits corrected code; that is the retry.
"""

from __future__ import annotations

import json
import logging
import os
import shutil
import signal
import socket
import tempfile
import threading
import time
from typing import Callable, Optional

import pika
import pika.channel
import pika.spec
from cascadia_worker_common.watchdog import (
    CancelHandle,
    make_poison_exit,
    start_job_watchdog,
)
from pydantic import BaseModel

from .build import execute_build
from .config import settings
from .db import (
    JobCancelled,
    add_job_log,
    claim_job,
    close_connection,
    compute_file_hash,
    insert_session_file,
    mark_job_completed,
    mark_job_failed,
    update_job_progress,
)
from .emulate import execute_emulate
from .health import set_health_check, start_health_server
from .models import (
    FirmwareBuildPayload,
    FirmwareEmulatePayload,
    JobMessage,
    dump_result,
)
from .sandbox import harden_worker_process
from .toolchain import probe_toolchain

logger = logging.getLogger(__name__)

# RabbitMQ topology constants (must match Node.js client)
EXCHANGE_NAME = "jobs.topic"
DLX_EXCHANGE = "jobs.dlx"
DLQ_QUEUE = "jobs.dead-letter"
MAX_PRIORITY = 10
BINDING_PATTERN = "jobs.firmware.#"

JOB_TYPE_BUILD = "firmware.build"
JOB_TYPE_EMULATE = "firmware.emulate"

# Worker state
_shutdown_requested = False
_active_jobs = 0
_connection: Optional[pika.BlockingConnection] = None
# Bounds in-flight job threads; sized with basic_qos prefetch (see
# _process_message). Module-level because settings are import-time fixed.
_worker_slots = threading.Semaphore(settings.worker_concurrency)
_channel: Optional[pika.channel.Channel] = None


def _generate_queue_name() -> str:
    """Return the shared queue name for all firmware worker instances.

    Deliberately STABLE (not per-host/per-start): every instance consumes
    from one durable queue, so N workers compete for jobs and each job is
    delivered exactly once. A per-instance name would fan the SAME job out to
    every instance and orphan a durable queue on every restart.
    """
    return "firmware-worker"


def _signal_handler(signum: int, frame) -> None:
    """Handle SIGTERM/SIGINT for graceful shutdown."""
    global _shutdown_requested
    sig_name = signal.Signals(signum).name
    logger.info("Received %s, initiating graceful shutdown...", sig_name)
    _shutdown_requested = True

    # Stop consuming new messages
    if _channel and _channel.is_open:
        try:
            _channel.stop_consuming()
        except Exception:
            pass


def _get_health_status() -> dict:
    """Return health status for the HTTP health endpoint."""
    toolchain = probe_toolchain()
    if _shutdown_requested:
        status = "shutting_down"
    elif not toolchain["available"]:
        # Alive but useless: every job would fail. 503 lets the orchestrator
        # see it without the worker having to exit.
        status = "degraded"
    else:
        status = "ok"
    return {
        "status": status,
        "service": "firmware-worker",
        "active_jobs": _active_jobs,
        "connected": _connection is not None and _connection.is_open,
        "toolchain": toolchain,
    }


def _process_message(
    ch: pika.channel.Channel,
    method: pika.spec.Basic.Deliver,
    properties: pika.spec.BasicProperties,
    body: bytes,
) -> None:
    """Dispatch a delivery to a worker thread and return immediately.

    The job must NOT run on pika's connection thread: a long job blocks the
    I/O loop, so no heartbeat frames flow, the broker times the connection
    out (~2x heartbeat) and redelivers the job mid-run. The callback only
    takes a concurrency slot and hands off; the main thread stays inside
    start_consuming(), pumping heartbeats.
    """
    _worker_slots.acquire()
    threading.Thread(
        target=_run_job,
        args=(ch, method.delivery_tag, body),
        daemon=True,
        name=f"firmware-{method.delivery_tag}",
    ).start()


def _schedule_ack(ch: pika.channel.Channel, delivery_tag: int) -> None:
    """Always ACK (retries are handled via DB status, not requeue) — but only
    ever from the connection thread."""

    def _ack() -> None:
        try:
            if ch.is_open:
                ch.basic_ack(delivery_tag=delivery_tag)
            else:
                logger.warning(
                    "Channel closed before ack; broker will redeliver "
                    "and the claim refuses it"
                )
        except Exception as ack_err:
            logger.warning("Ack failed: %s", ack_err)

    conn = _connection
    if conn is None or not conn.is_open:
        logger.warning(
            "Connection gone before ack; broker will redeliver "
            "and the claim refuses it"
        )
        return
    try:
        conn.add_callback_threadsafe(_ack)
    except Exception as sched_err:
        logger.warning("Could not schedule ack: %s", sched_err)


def _schedule_nack(
    ch: pika.channel.Channel, delivery_tag: int, requeue: bool
) -> None:
    """Negatively acknowledge a delivery — from the connection thread only.

    ``requeue=True`` when the worker never found out whether the job was
    claimable (the delivery is the job's ONLY copy); ``requeue=False`` routes
    a body no retry can fix to the dead-letter exchange.
    """

    def _nack() -> None:
        try:
            if ch.is_open:
                ch.basic_nack(delivery_tag=delivery_tag, requeue=requeue)
            else:
                logger.warning(
                    "Channel closed before nack; broker will redeliver "
                    "and the claim refuses it"
                )
        except Exception as nack_err:
            logger.warning("Nack failed: %s", nack_err)

    conn = _connection
    if conn is None or not conn.is_open:
        logger.warning(
            "Connection gone before nack; broker will redeliver "
            "and the claim refuses it"
        )
        return
    try:
        conn.add_callback_threadsafe(_nack)
    except Exception as sched_err:
        logger.warning("Could not schedule nack: %s", sched_err)


def _run_job(
    ch: pika.channel.Channel, delivery_tag: int, body: bytes
) -> None:
    """Execute one job on a worker thread.

    Three phases — parse, claim, execute — each settling ``outcome``, which
    the single ``finally`` dispatches exactly once: an unparseable body is
    dead-lettered, a claim that could not be attempted is requeued, and
    everything from a successful claim onward is settled in the database and
    acks.
    """
    global _active_jobs
    _active_jobs += 1

    outcome = "ack"
    watchdog: Optional[CancelHandle] = None

    try:
        # Phase 1 — parse.
        try:
            raw = json.loads(body)
            msg = JobMessage(**raw)
        except Exception as parse_err:
            logger.error(
                "Unparseable message body, dead-lettering: %s", parse_err
            )
            outcome = "nack_dlq"
            return

        logger.info(
            "Received job %s (type=%s, attempt=%d)",
            msg.jobId,
            msg.type,
            msg.attemptNumber,
        )

        # Phase 2 — atomically claim the job. Do NOT ack here.
        try:
            job = claim_job(msg.jobId)
        except Exception as claim_err:
            logger.warning(
                "Could not claim job %s (%s); requeueing the delivery",
                msg.jobId,
                claim_err,
            )
            time.sleep(settings.claim_retry_delay_seconds)
            outcome = "nack_requeue"
            return

        if not job:
            logger.info(
                "Job %s not claimable (missing, cancelled, or already "
                "claimed/settled), skipping",
                msg.jobId,
            )
            return

        # Phase 3 — execute. The row is 'running' and ours.
        watchdog = start_job_watchdog(
            job_id=msg.jobId,
            timeout_ms=settings.job_timeout,
            poison_grace_ms=settings.poison_exit_grace_ms,
            job_thread_alive=threading.current_thread().is_alive,
            on_poison=make_poison_exit(
                msg.jobId, enabled=settings.exit_on_hung_job
            ),
        )

        add_job_log(
            msg.jobId,
            "info",
            f"Firmware job started ({msg.type})",
            {"worker": socket.gethostname()},
        )

        started = time.monotonic()
        result = _execute_job(msg.jobId, msg.type, job.payload)
        # exclude_none: the consumer's schema declares optional fields, which
        # admits "absent" and not JSON null.
        result_json = dump_result(result)
        mark_job_completed(msg.jobId, result_json)
        ok = bool(result_json.get("ok"))
        add_job_log(
            msg.jobId,
            "info" if ok else "warning",
            "Firmware job completed"
            if ok
            else "Firmware job completed: the firmware did not pass",
            {
                "ok": ok,
                "durationMs": int((time.monotonic() - started) * 1000),
                "persisted": "files" in result_json,
            },
        )
        logger.info(
            "Job %s completed (ok=%s) in %dms",
            msg.jobId,
            ok,
            int((time.monotonic() - started) * 1000),
        )

    except JobCancelled:
        logger.info("Job %s cancelled in another process; stopping", msg.jobId)
        try:
            add_job_log(
                msg.jobId, "info", "Firmware job stopped: job was cancelled"
            )
        except Exception as db_err:
            logger.error("Failed to log cancellation: %s", db_err)

    except Exception as e:
        # Only reachable from phase 3: `msg` is bound and the row is 'running'.
        logger.exception("Job %s failed: %s", msg.jobId, e)
        try:
            mark_job_failed(msg.jobId, str(e))
            add_job_log(msg.jobId, "error", f"Firmware job failed: {e}")
        except Exception as db_err:
            logger.error("Failed to update job status in DB: %s", db_err)

    finally:
        if watchdog is not None:
            watchdog.cancel()
        _active_jobs -= 1
        _worker_slots.release()
        if outcome == "ack":
            _schedule_ack(ch, delivery_tag)
        else:
            _schedule_nack(
                ch, delivery_tag, requeue=outcome == "nack_requeue"
            )


def _session_file_store(
    job_id: str, session_id: str, node_temp_id: Optional[str]
) -> Callable[[str, str, str, str, dict], str]:
    """A ``store`` callable that writes under the vault and registers the file.

    Bytes go to ``VAULT_ROOT/session-output/<job_id>/<file>``; the row in
    ``design_session_files`` carries the path relative to the vault root,
    exactly as a vault file's does.
    """

    def store(kind: str, source: str, file_name: str, mime: str, metadata: dict) -> str:
        # Forward slashes whatever the host: the row is read by other
        # processes, on other platforms.
        storage_path = f"session-output/{job_id}/{file_name}"
        destination = os.path.join(settings.vault_root, "session-output", job_id, file_name)
        os.makedirs(os.path.dirname(destination), exist_ok=True)
        shutil.copyfile(source, destination)
        file_id = insert_session_file(
            session_id=session_id,
            kind=kind,
            file_name=file_name,
            file_size=os.path.getsize(destination),
            mime_type=mime,
            file_hash=compute_file_hash(destination),
            storage_path=storage_path,
            node_temp_id=node_temp_id,
            metadata={**metadata, "jobId": job_id},
        )
        add_job_log(
            job_id,
            "info",
            f"Stored {kind}: {file_name}",
            {"sessionFileId": file_id, "storagePath": storage_path},
        )
        return file_id

    return store


def _execute_job(job_id: str, job_type: str, raw_payload: dict) -> BaseModel:
    """Validate the payload and run it in a private working directory."""

    def progress(percent: int, message: str) -> None:
        # Doubles as the cancellation poll (raises JobCancelled).
        update_job_progress(job_id, percent, message)

    work_root = settings.work_root or None
    if work_root:
        os.makedirs(work_root, exist_ok=True)

    if job_type == JOB_TYPE_BUILD:
        payload = FirmwareBuildPayload(**raw_payload)
        store = (
            _session_file_store(job_id, payload.sessionId, payload.nodeTempId)
            if payload.persist
            else None
        )
        with tempfile.TemporaryDirectory(prefix="fw_", dir=work_root) as work_dir:
            return execute_build(payload, work_dir=work_dir, progress=progress, store=store)

    if job_type == JOB_TYPE_EMULATE:
        emulate_payload = FirmwareEmulatePayload(**raw_payload)
        store = (
            _session_file_store(job_id, emulate_payload.sessionId, emulate_payload.nodeTempId)
            if emulate_payload.persist
            else None
        )
        with tempfile.TemporaryDirectory(prefix="fw_", dir=work_root) as work_dir:
            return execute_emulate(
                emulate_payload, work_dir=work_dir, progress=progress, store=store
            )

    raise ValueError(f"Unexpected job type {job_type!r} on the firmware worker queue")


def run_worker() -> None:
    """Start the RabbitMQ consumer worker."""
    global _connection, _channel, _shutdown_requested

    # Before anything model-written can run: children are the worker's own
    # user and must not be able to read its environment back out of /proc.
    harden_worker_process()

    # Install signal handlers
    signal.signal(signal.SIGTERM, _signal_handler)
    signal.signal(signal.SIGINT, _signal_handler)

    # Start health check server
    start_health_server()
    set_health_check(_get_health_status)

    toolchain = probe_toolchain()
    if toolchain["available"]:
        logger.info("Toolchain available: %s", toolchain["versions"])
    else:
        # Keep consuming: every job fails loudly with the reason, which is a
        # better operator signal than an empty queue nobody drains.
        logger.error("Toolchain incomplete: %s", toolchain["error"])

    queue_name = _generate_queue_name()
    logger.info(
        "Starting firmware worker (queue=%s, concurrency=%d)",
        queue_name,
        settings.worker_concurrency,
    )

    while not _shutdown_requested:
        try:
            # Connect to RabbitMQ
            params = pika.URLParameters(settings.rabbitmq_url)
            params.heartbeat = 60
            params.blocked_connection_timeout = 300
            _connection = pika.BlockingConnection(params)
            _channel = _connection.channel()

            # Declare exchange topology (idempotent — matches Node.js setup)
            _channel.exchange_declare(
                exchange=EXCHANGE_NAME, exchange_type="topic", durable=True
            )
            _channel.exchange_declare(
                exchange=DLX_EXCHANGE, exchange_type="fanout", durable=True
            )
            _channel.queue_declare(queue=DLQ_QUEUE, durable=True)
            _channel.queue_bind(
                queue=DLQ_QUEUE, exchange=DLX_EXCHANGE, routing_key=""
            )

            # Declare worker queue with priority and DLX
            _channel.queue_declare(
                queue=queue_name,
                durable=True,
                arguments={
                    "x-max-priority": MAX_PRIORITY,
                    "x-dead-letter-exchange": DLX_EXCHANGE,
                },
            )
            _channel.queue_bind(
                queue=queue_name,
                exchange=EXCHANGE_NAME,
                routing_key=BINDING_PATTERN,
            )

            # Set prefetch (concurrency limit)
            _channel.basic_qos(prefetch_count=settings.worker_concurrency)

            # Start consuming
            _channel.basic_consume(
                queue=queue_name, on_message_callback=_process_message
            )

            logger.info(
                "Worker connected and consuming from queue '%s'", queue_name
            )
            _channel.start_consuming()

        except pika.exceptions.AMQPConnectionError as e:
            if _shutdown_requested:
                break
            logger.error(
                "RabbitMQ connection failed: %s. Retrying in 5s...", e
            )
            time.sleep(5)

        except Exception as e:
            if _shutdown_requested:
                break
            logger.exception("Worker error: %s. Retrying in 5s...", e)
            time.sleep(5)

    # Graceful shutdown: wait for active jobs
    if _active_jobs > 0:
        logger.info(
            "Waiting for %d active job(s) to finish (max 30s)...", _active_jobs
        )
        deadline = time.monotonic() + 30
        # Pump the connection's I/O loop while waiting: worker threads
        # schedule their acks onto it, and a plain sleep would strand
        # those acks unsent.
        while _active_jobs > 0 and time.monotonic() < deadline:
            conn = _connection
            if conn is not None and conn.is_open:
                try:
                    conn.process_data_events(time_limit=0.5)
                    continue
                except Exception:
                    pass
            time.sleep(0.5)

    # Close connections
    if _connection and _connection.is_open:
        try:
            _connection.close()
        except Exception:
            pass
    close_connection()
    logger.info("Worker shut down")
