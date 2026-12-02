# SPDX-License-Identifier: AGPL-3.0-or-later
# Copyright (c) 2026 Cascadia PLM LLC

"""Cascadia simulation worker — engineering checks for the AI design engine.

Consumes five job types, all under the ``jobs.sim.#`` routing keys:

- ``sim.spice``   an ngspice deck with measures and assertions
- ``sim.fea``     linear-static stress on one STEP solid (gmsh + CalculiX)
- ``sim.motion``  swept interference of moving parts against fixed ones
- ``sim.mass``    mass, centre of mass and tip-over margin of placed parts
- ``sim.script``  a sandboxed calculation script with assertions

A simulation that runs and finds a problem — or an input the solver rejects —
is a *completed* job with ``ok: false`` and detail the submitting agent can
act on. Job failure is reserved for infrastructure faults.
"""
