# SPDX-License-Identifier: AGPL-3.0-or-later
# Copyright (c) 2026 Cascadia PLM LLC

"""Submit one firmware job through the real queue and wait for it.

Does what ``JobService.submit`` does, by hand: insert a ``jobs`` row, publish
the ``JobMessage`` to the ``jobs.topic`` exchange with the type's routing key,
then poll the row. For proving a running worker end to end without the app.

    DATABASE_URL=... RABBITMQ_URL=... \
        python examples/submit_job.py payload.json --type firmware.build

``--adopt-session`` replaces the payload's ``sessionId`` and ``userId`` with
the newest design session's, which ``persist: true`` needs:
``design_session_files.session_id`` is a foreign key.

Run it inside the worker image, which has pika and psycopg.
"""

from __future__ import annotations

import argparse
import json
import os
import sys
import time
import uuid

import pika
import psycopg
from psycopg.types.json import Json

ROUTING_KEYS = {
    "firmware.build": "jobs.firmware.build",
    "firmware.emulate": "jobs.firmware.emulate",
}
PRIORITY_HIGH = 6  # PRIORITY_MAP.high in cascadia-api/src/jobs/types.ts


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("payload")
    parser.add_argument("--type", required=True, choices=sorted(ROUTING_KEYS))
    parser.add_argument("--adopt-session", action="store_true")
    parser.add_argument("--timeout", type=int, default=600)
    args = parser.parse_args()

    with open(args.payload, "r", encoding="utf-8") as fh:
        payload = json.load(fh)

    conn = psycopg.connect(os.environ["DATABASE_URL"], autocommit=True)
    if args.adopt_session:
        row = conn.execute(
            "SELECT id, user_id FROM design_sessions ORDER BY created_at DESC LIMIT 1"
        ).fetchone()
        if not row:
            sys.exit("no design session exists to adopt")
        payload["sessionId"], payload["userId"] = str(row[0]), str(row[1])

    job_id = str(uuid.uuid4())
    conn.execute(
        "INSERT INTO jobs (id, type, status, priority, payload, attempts, max_attempts, "
        "retry_delays, created_by, created_at) "
        "VALUES (%s, %s, 'pending', 'high', %s, 0, 2, %s, %s, NOW())",
        (job_id, args.type, Json(payload), Json([5000]), payload["userId"]),
    )

    params = pika.URLParameters(os.environ["RABBITMQ_URL"])
    broker = pika.BlockingConnection(params)
    channel = broker.channel()
    channel.exchange_declare(exchange="jobs.topic", exchange_type="topic", durable=True)
    message = {"jobId": job_id, "type": args.type, "priority": PRIORITY_HIGH, "attemptNumber": 1}
    channel.basic_publish(
        exchange="jobs.topic",
        routing_key=ROUTING_KEYS[args.type],
        body=json.dumps(message).encode(),
        properties=pika.BasicProperties(
            delivery_mode=2,
            priority=PRIORITY_HIGH,
            message_id=job_id,
            content_type="application/json",
            headers={"x-attempt": 1, "x-job-type": args.type},
        ),
    )
    conn.execute("UPDATE jobs SET status = 'queued', queued_at = NOW() WHERE id = %s AND status = 'pending'", (job_id,))
    broker.close()
    print(f"submitted {job_id}", file=sys.stderr)

    started = time.monotonic()
    while time.monotonic() - started < args.timeout:
        status, result, error, attempts = conn.execute(
            "SELECT status, result, error, attempts FROM jobs WHERE id = %s", (job_id,)
        ).fetchone()
        if status in ("completed", "failed", "cancelled"):
            break
        time.sleep(0.5)
    waited = round(time.monotonic() - started, 2)

    logs = conn.execute(
        "SELECT level, message FROM job_logs WHERE job_id = %s ORDER BY created_at", (job_id,)
    ).fetchall()
    files = conn.execute(
        "SELECT id, kind, file_name, file_size, mime_type, storage_path, node_temp_id "
        "FROM design_session_files WHERE metadata->>'jobId' = %s ORDER BY created_at",
        (job_id,),
    ).fetchall()
    print(
        json.dumps(
            {
                "jobId": job_id,
                "status": status,
                "attempts": attempts,
                "waitedSeconds": waited,
                "error": error,
                "result": result,
                "logs": [f"{level}: {message}" for level, message in logs],
                "sessionFiles": [
                    {
                        "id": str(f[0]),
                        "kind": f[1],
                        "fileName": f[2],
                        "fileSize": f[3],
                        "mimeType": f[4],
                        "storagePath": f[5],
                        "nodeTempId": f[6],
                    }
                    for f in files
                ],
            },
            indent=2,
        )
    )
    sys.exit(0 if status == "completed" else 1)


if __name__ == "__main__":
    main()
