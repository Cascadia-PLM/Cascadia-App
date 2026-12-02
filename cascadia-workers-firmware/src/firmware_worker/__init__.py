# SPDX-License-Identifier: AGPL-3.0-or-later
# Copyright (c) 2026 Cascadia PLM LLC

"""Cascadia firmware worker — builds, tests, analyses and emulates firmware.

Consumes two job types, both carrying a whole PlatformIO project as a list of
files the AI design engine wrote:

- ``firmware.build`` compiles it for the target board, runs its Unity tests
  on the host, and runs cppcheck over it.
- ``firmware.emulate`` builds it and runs the ELF in an emulator for a fixed
  amount of simulated time, with scheduled stimuli and checked expectations.

Code that does not compile, a failing test and an unmet expectation are all
*completed* jobs with ``ok: false``; the report says which file and line.
Everything the model wrote is built and run in a child process with a
scrubbed environment (``sandbox.py``).
"""
