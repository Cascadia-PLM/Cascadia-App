#!/bin/sh
# exec, not a child: the shell would otherwise stay alive as PID 1 holding
# DATABASE_URL and RABBITMQ_URL in an environment any same-user process can
# read from /proc/1/environ. The worker clears its own dumpable flag at
# start-up (sandbox.harden_worker_process); it cannot clear the shell's.
# Python handles SIGTERM/SIGINT itself (worker._signal_handler).
exec python -m firmware_worker.main "$@"
