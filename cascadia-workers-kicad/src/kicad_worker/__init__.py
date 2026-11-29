# SPDX-License-Identifier: AGPL-3.0-or-later
# Copyright (c) 2026 Cascadia PLM LLC

"""Cascadia KiCad worker — real KiCad output for the design engine.

Consumes three job types:

- ``ecad.library.search`` — find symbols and footprints in the image's KiCad
  libraries.
- ``ecad.circuit.render`` — turn a circuit (components + nets) into a real
  ``.kicad_sch``, run ERC, export netlist, PDF and SVG.
- ``ecad.board.build`` — build a draft ``.kicad_pcb`` (outline, holes,
  placement), attempt an autoroute with Freerouting, run DRC, export a STEP
  and a render.

KiCad (``kicad-cli``, ``pcbnew``) and Freerouting are separate programs this
worker drives as child processes; see THIRD-PARTY-NOTICES.
"""
