# SPDX-License-Identifier: AGPL-3.0-or-later
# Copyright (c) 2026 Cascadia PLM LLC

"""RabbitMQ consumer — processes simulation jobs.

The consumer, the claim and the settlement are the same three-phase shape as
the FreeCAD runner's and the CadQuery generator's workers, kept identical on
purpose: ``tests/test_worker_claim.py`` pins the wiring in each.

One queue (``sim-worker``) takes all five ``sim.*`` job types. What they share
is the rule the FreeCAD runner set: a simulation that runs and finds a
problem — a failed assertion, a collision, a stress above yield, a deck
ngspice rejects — is a *completed* job with ``ok: false``. The job system's
retry ledger exists for infrastructure faults, and re-running a deck that was
wrong would only burn a worker slot to reach the same answer. The agent that
submitted it reads the result and submits a corrected one; that is the retry.
"""

from __future__ import annotations

import json
import logging
import os
import shutil
import signal
import socket
import threading
import time
from typing import Optional

import pika
import pika.channel
import pika.spec
from cascadia_worker_common.watchdog import (
    CancelHandle,
    make_poison_exit,
    start_job_watchdog,
)

from .config import settings
from .db import (
    JobCancelled,
    add_job_log,
    claim_job,
    close_connection,
    compute_file_hash,
    get_stored_file_path,
    insert_session_file,
    mark_job_completed,
    mark_job_failed,
    update_job_progress,
)
from .health import set_health_check, start_health_server
from .jobs import JOB_TYPES, run_job
from .models import FeaPayload, JobMessage, dump_result
from .tools import probe_tools

logger = logging.getLogger(__name__)

# RabbitMQ topology constants (must match Node.js client)
EXCHANGE_NAME = "jobs.topic"
DLX_EXCHANGE = "jobs.dlx"
DLQ_QUEUE = "jobs.dead-letter"
MAX_PRIORITY = 10
BINDING_PATTERN = "jobs.sim.#"

# Where a persisted report goes, relative to the vault root.
OUTPUT_SUBDIR = "session-output"
REPORT_KIND = "simulation_report"

# Worker state
_shutdown_requested = False
_active_jobs = 0
_connection: Optional[pika.BlockingConnection] = None
# Bounds in-flight job threads; sized with basic_qos prefetch (see
# _process_message). Module-level because settings are import-time fixed.
_worker_slots = threading.Semaphore(settings.worker_concurrency)
_channel: Optional[pika.channel.Channel] = None


def _generate_queue_name() -> str:
    """Return the shared queue name for all simulation worker instances.

    Deliberately STABLE (not per-host/per-start), for the same reason the
    other workers' are: every instance consumes from one durable queue, so N workers
    compete for jobs and each job is delivered exactly once. A per-instance
    name would fan the SAME job out to every instance and orphan a durable
    queue on every restart.
    """
    return "sim-worker"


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
    tools = probe_tools()
    if _shutdown_requested:
        status = "shutting_down"
    elif not tools["available"]:
        # Alive but useless: every job would fail. 503 lets the orchestrator
        # see it without the worker having to exit.
        status = "degraded"
    else:
        status = "ok"
    return {
        "status": status,
        "service": "sim-worker",
        "active_jobs": _active_jobs,
        "connected": _connection is not None and _connection.is_open,
        "tools": tools,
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
        name=f"sim-{method.delivery_tag}",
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
    acks. See the generator's worker for the long-form reasoning; the two are
    kept identical.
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
            "Simulation started",
            {"worker": socket.gethostname(), "type": msg.type},
        )

        # The claimed row's type is the authority; the message's is a copy.
        if job.type not in JOB_TYPES:
            raise ValueError(
                f"Unexpected job type {job.type!r} on the simulation queue"
            )

        started = time.monotonic()
        result = _execute_job(msg.jobId, job.type, job.payload)
        elapsed_ms = int((time.monotonic() - started) * 1000)
        ok = bool(getattr(result, "ok", False))
        # exclude_none (inside dump_result): the consumer's schemas declare
        # these fields optional, which admits "absent" and not JSON null.
        mark_job_completed(msg.jobId, dump_result(result))
        add_job_log(
            msg.jobId,
            "info" if ok else "warning",
            "Simulation completed"
            if ok
            else "Simulation completed: the check did not pass",
            {
                "ok": ok,
                "type": job.type,
                "executionTimeMs": elapsed_ms,
                "detail": _first_reason(result),
            },
        )
        logger.info(
            "Job %s (%s) completed (ok=%s) in %dms",
            msg.jobId,
            job.type,
            ok,
            elapsed_ms,
        )

    except JobCancelled:
        logger.info("Job %s cancelled in another process; stopping", msg.jobId)
        try:
            add_job_log(
                msg.jobId, "info", "Simulation stopped: job was cancelled"
            )
        except Exception as db_err:
            logger.error("Failed to log cancellation: %s", db_err)

    except Exception as e:
        # Only reachable from phase 3: `msg` is bound and the row is 'running'.
        logger.exception("Job %s failed: %s", msg.jobId, e)
        try:
            mark_job_failed(msg.jobId, str(e))
            add_job_log(
                msg.jobId, "error", f"Simulation failed: {e}"
            )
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


def _first_reason(result) -> Optional[str]:
    """Why a result is not ok, in one line, for the job log."""
    message = getattr(result, "errorMessage", None)
    if message:
        return str(message)[:500]
    issues = getattr(result, "issues", None)
    if issues:
        return str(issues[0])[:500]
    return None


def _resolve_stored_file(file_id: str) -> Optional[str]:
    """A file id (vault file or session-staged file) as a path under the
    vault root, or None when there is no such row or no such file.

    A lookup that *fails* (the database is unreachable) raises: that is an
    infrastructure fault and must fail the job, not read as "no such file".
    """
    row = get_stored_file_path(file_id)
    if not row:
        return None
    root = os.path.realpath(settings.vault_root)
    path = os.path.realpath(os.path.join(root, row[0]))
    # storage_path comes from the database, but a path that leaves the vault
    # is never one this worker should open.
    if os.path.commonpath([root, path]) != root or not os.path.isfile(path):
        return None
    return path


def _make_shared_dirs(job_dir: str) -> None:
    """Create ``<vault>/session-output/<job>`` so other workers can use it too.

    Every worker that stages session files writes under the same
    ``session-output`` directory, and they do not all run as the same uid. On
    a mount that enforces Unix permissions, a directory created 0755 by the
    first worker to get there shuts the others out — so the directories this
    worker creates are made world-writable. Best effort: a directory another
    uid already created cannot be changed from here.
    """
    root = os.path.dirname(job_dir)
    for path in (root, job_dir):
        if not os.path.isdir(path):
            os.makedirs(path, exist_ok=True)
            try:
                os.chmod(path, 0o777)
            except OSError:
                pass


def _execute_job(job_id: str, job_type: str, payload: dict):
    """Run one simulation; store its report when the payload asks for it."""

    def store_report(
        fea_payload: FeaPayload, source: str, file_name: str, metadata: dict
    ) -> str:
        # Forward slashes: storage_path is read on other platforms too.
        storage_path = f"{OUTPUT_SUBDIR}/{job_id}/{file_name}"
        destination = os.path.join(settings.vault_root, OUTPUT_SUBDIR, job_id, file_name)
        _make_shared_dirs(os.path.dirname(destination))
        shutil.copy2(source, destination)
        file_id = insert_session_file(
            session_id=fea_payload.sessionId,
            kind=REPORT_KIND,
            file_name=file_name,
            file_size=os.path.getsize(destination),
            mime_type="application/json",
            file_hash=compute_file_hash(destination),
            storage_path=storage_path,
            node_temp_id=fea_payload.nodeTempId,
            metadata={**metadata, "jobId": job_id},
        )
        add_job_log(
            job_id,
            "info",
            f"Report stored: {file_name}",
            {"sessionFileId": file_id, "storagePath": storage_path},
        )
        return file_id

    return run_job(
        job_type,
        payload,
        resolve_file=_resolve_stored_file,
        store_report=store_report,
        progress=lambda pct, message: update_job_progress(job_id, pct, message),
    )


def run_worker() -> None:
    """Start the RabbitMQ consumer worker."""
    global _connection, _channel, _shutdown_requested

    # Install signal handlers
    signal.signal(signal.SIGTERM, _signal_handler)
    signal.signal(signal.SIGINT, _signal_handler)

    # Start health check server
    start_health_server()
    set_health_check(_get_health_status)

    tools = probe_tools()
    if tools["available"]:
        logger.info(
            "Solvers available: ngspice %s, CalculiX %s, gmsh %s, cadquery %s",
            tools["ngspice"], tools["ccx"], tools["gmsh"], tools["cadquery"],
        )
    else:
        # Keep consuming: jobs that need the missing solver fail loudly with
        # the reason, which is a better operator signal than an empty queue
        # nobody drains.
        logger.error("Solvers missing: %s", "; ".join(tools["errors"]))

    queue_name = _generate_queue_name()
    logger.info(
        "Starting simulation worker (queue=%s, concurrency=%d)",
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
