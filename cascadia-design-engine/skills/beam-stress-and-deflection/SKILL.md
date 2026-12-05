---
name: beam-stress-and-deflection
description: >-
  Sizing brackets, arms, frames, rails, plates and struts for strength and
  stiffness: bending stress and deflection of cantilevers and simply supported
  beams, section properties of bars and tubes, deflection limits, column
  buckling. Use when a part carries a load across a span or an overhang, when
  a requirement sets a payload or limits deflection, or when choosing a tube,
  extrusion or plate thickness.
license: AGPL-3.0-or-later
metadata:
  domain: machine-design
  version: '1.0'
---

# Beam stress and deflection

Most structural parts of a machine — a bracket, a gantry rail, a robot
link, a shelf, a frame member — are beams: long compared with their depth
and loaded across their length. Beam theory sizes them in a few lines and
is accurate to a few per cent when the member is at least 5 × longer than
it is deep. Units: mm, N, MPa, with `E` entered in GPa.

## Stiffness usually governs

Check deflection first. Machine parts are almost always sized by how far
they may bend, not by when they yield, and the two respond to different
things:

- Deflection depends on the modulus `E` and the second moment of area
  `I`. It does **not** depend on the alloy's strength.
- Stress depends on the section modulus `Z` and is compared with the
  alloy's yield strength.
- Deflection grows with the **cube** of the span for a point load, and
  the fourth power for a distributed one: shortening a span by 20 %
  halves the deflection. Add a support or move one before adding
  material.
- `I` grows with the **cube** of the depth: a section twice as deep in
  the direction of the load is eight times as stiff. Material near the
  middle of the depth does almost nothing; that is why tubes and I-beams
  exist.

| Application                                        | Deflection limit                                           |
| -------------------------------------------------- | ---------------------------------------------------------- |
| General frames, shelving, guards                   | span / 250 to span / 360                                   |
| Machine frames carrying moving loads, conveyors    | span / 500 to span / 1000                                  |
| Linear-rail and gantry beams, 3D printers, routers | 0.02 – 0.1 mm absolute at the tool, under the working load |
| Precision machine tools, metrology                 | 0.005 – 0.02 mm                                            |
| Cantilevered arms and brackets                     | length / 200 to length / 500 at the tip                    |

Where the limit comes from a requirement (positioning accuracy, a gap
that must not close), use that.

## Procedure

1. **Idealise** the part as a beam: its span or overhang, how it is
   held (built-in, simply supported), and the loads (point or spread).
   Real supports are in between pinned and built-in; a bolted joint is
   closer to pinned unless it is wide and stiff. If unsure, assume simply
   supported for deflection and built-in for the stress at the joint.
2. **Loads**: the payload, the part's own weight (a spread load), and a
   dynamic factor for moving loads — 1.5 for smooth motion, 2 for
   starts, stops and light shock, 3 or more for impact.
3. **Section properties** `I` and `Z` about the axis the beam bends
   around: run `section-rectangular` or `section-round`, or take them
   from the extrusion maker's data.
4. **Deflection and stress**: run `cantilever-beam` or
   `simply-supported-beam`.
5. **Compare** deflection with the limit and stress with yield over a
   factor of safety (2 for well-known static loads, 3 – 4 with shock or
   uncertainty; for cyclic loads use the endurance limit, and for welded
   joints see `welded-joint-design`).
6. **Members in compression**: run `column-buckling`. A slender strut
   buckles long before it yields.

## Formulas

`F` point load, `w` load per unit length, `L` span or overhang, `E`
modulus, `I` second moment of area.

| Case                                                             | Maximum moment         | Maximum deflection                                   |
| ---------------------------------------------------------------- | ---------------------- | ---------------------------------------------------- |
| Cantilever, point load at the tip                                | F L, at the root       | F L³ / (3 E I), at the tip                           |
| Cantilever, uniformly distributed load                           | w L² / 2, at the root  | w L⁴ / (8 E I), at the tip                           |
| Cantilever, moment M at the tip                                  | M                      | M L² / (2 E I)                                       |
| Simply supported, point load at mid-span                         | F L / 4                | F L³ / (48 E I)                                      |
| Simply supported, point load at a from one end, b from the other | F a b / L              | F a b (L + b) √(3 a (L + b)) / (27 E I L), for a ≥ b |
| Simply supported, uniformly distributed load                     | w L² / 8               | 5 w L⁴ / (384 E I)                                   |
| Built in at both ends, point load at mid-span                    | F L / 8                | F L³ / (192 E I)                                     |
| Built in at both ends, uniformly distributed load                | w L² / 12, at the ends | w L⁴ / (384 E I)                                     |

Bending stress is `σ = M / Z`. For several loads on one beam, add the
deflections and the moments of each load taken alone. Building in both
ends cuts deflection to a quarter of the simply supported value for a
central load and a fifth for a spread load — if the end joints really are
rigid.

Short, deep beams (span under 5 × depth) also deflect in shear, which
these formulas leave out: add 10 – 25 %, or use a finite-element check.

## Section properties

`I` about the horizontal axis through the centroid, for a load acting
vertically; `Z = I / (distance from the centroid to the extreme fibre)`.

| Section                                             | Area A                 | Second moment I                 | Section modulus Z |
| --------------------------------------------------- | ---------------------- | ------------------------------- | ----------------- |
| Rectangle, width b, depth h                         | b h                    | b h³ / 12                       | b h² / 6          |
| Rectangular tube, outside b × h, wall t             | b h − (b − 2t)(h − 2t) | (b h³ − (b − 2t)(h − 2t)³) / 12 | 2 I / h           |
| Round bar, diameter d                               | π d² / 4               | π d⁴ / 64                       | π d³ / 32         |
| Round tube, outside d, bore dᵢ                      | π (d² − dᵢ²) / 4       | π (d⁴ − dᵢ⁴) / 64               | 2 I / d           |
| Thin-walled round tube, mean diameter D, wall t     | π D t                  | π D³ t / 8                      | π D² t / 4        |
| I-beam or channel (flanges b × t, depth h), approx. | 2 b t + web            | b t (h − t)² / 2 + web          | 2 I / h           |

Parts side by side add their `I`. Parts stacked on top of each other add
their `I` only if they are **not** joined; bonded, bolted or welded so
they cannot slide, they act as one deep section and are several times
stiffer: two 10 mm plates stacked loose are twice as stiff as one, but
fastened together they are eight times as stiff.

For torsion, a closed tube is hundreds of times stiffer than the same
tube slit open, or than an I-beam or channel. Anything loaded off-centre
that must not twist wants a closed section.

## Choosing a section

| Need                                      | Section                                                                                                            |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| Bending in one known direction            | Deep rectangle on edge, I-beam, or rectangular tube, deep side in the load direction                               |
| Bending in any direction, or with torsion | Square or round tube                                                                                               |
| Modular frames, adjustable mounting       | T-slot aluminium extrusion (take I from the maker's catalogue: a 40 × 40 profile is about 9 – 14 cm⁴)              |
| Flat plate carrying a load across it      | Add ribs or flanges, or go thicker: stiffness goes with thickness cubed                                            |
| Lightest for a given stiffness            | The largest, thinnest-walled closed section that will not dent or buckle locally (wall at least 1/50 of the width) |

Steel is three times as stiff as aluminium and three times as heavy: for
the same weight an aluminium beam can be made deeper and ends up stiffer;
for the same outside dimensions the steel one is three times stiffer.

## Columns and struts

A member in compression fails by buckling sideways at a load that depends
on its stiffness and length, not its strength:

`P_critical = π² E I / (K L)²`

`K` is the effective-length factor for how the ends are held:

| End conditions                                | K (theoretical) | K (use in design) |
| --------------------------------------------- | --------------- | ----------------- |
| Both ends pinned                              | 1.0             | 1.0               |
| Both ends built in                            | 0.5             | 0.65              |
| One end built in, the other pinned            | 0.7             | 0.8               |
| One end built in, the other free (a flagpole) | 2.0             | 2.1               |

Use the smallest `I` of the section: a strut buckles about its weakest
axis. Short, stocky columns crush before they buckle; `column-buckling`
switches to the short-column (Johnson) formula where it applies. Apply a
factor of safety of 3 or more: real struts are never perfectly straight or
centrally loaded. Lead screws, push rods, legs and actuator rods are all
struts.

## Calculations

- `section-rectangular` — area, second moment and section modulus of a
  solid rectangle or a rectangular tube, about both axes.
- `section-round` — the same for a round bar or tube, with the polar
  moment.
- `cantilever-beam` — moment, stress, tip deflection and slope of a
  cantilever under a tip load and a distributed load.
- `simply-supported-beam` — moment, stress and mid-span deflection of a
  simply supported beam under a central load and a distributed load.
- `column-buckling` — critical load of a column, by Euler or Johnson as
  its slenderness requires.

Elastic moduli and yield strengths are in the `engineering-materials`
skill.

## Applying this in a design

- **Requirements.** A payload, a reach and an allowed deflection together
  size a member. Where the brief gives only a payload, propose a
  deflection limit from the table and record it as an assumption.
- **Bill of materials.** The result is a stock section — "40 × 40 × 3
  aluminium square tube, 6061-T6, 600 mm" — chosen from sizes that are
  actually stocked.
- **Part geometry.** Put the deep side of the section in the direction of
  the load; add ribs and gussets at joints, where the moment is highest.
- **Simulation.** The hand calculation is the first check and the sanity
  test for any finite-element result: the two should agree within 10 –
  20 % for simple members.

## Sources

Euler–Bernoulli beam theory, the standard deflection cases and the Euler
and Johnson column formulas, as given in any mechanics of materials or
machine design text.
