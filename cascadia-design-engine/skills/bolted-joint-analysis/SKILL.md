---
name: bolted-joint-analysis
description: >-
  Checking that a bolted or screwed joint is strong enough: preload and
  tightening torque, joints in tension (separation, bolt yield) and in shear
  (bolt shear, bearing, friction grip), thread stripping, bolt patterns under
  a moment. Use when a load passes through fasteners, when deciding how many
  screws of what size and class, or when a procedure needs a torque. For
  choosing the fastener itself see fastener-selection.
license: AGPL-3.0-or-later
metadata:
  domain: machine-design
  version: '1.0'
---

# Bolted joint analysis

A method for showing that a threaded joint carries its load, with
calculations for each step. Units throughout: mm, N, MPa, N·m.

## The method

1. **Find the load on the worst fastener.** Split the applied load across
   the pattern (see _Loads on a pattern_ below). Separate what pulls along
   the screw axis (tension) from what acts across it (shear).
2. **Choose a preload.** 75 % of proof load for a joint that will be taken
   apart, 90 % for a permanent one. Run `bolt-preload-and-torque` for the
   preload and the tightening torque.
3. **Check tension**, if there is any: run `tension-joint-factors`. The
   joint must not separate and the bolt must not yield.
4. **Check shear**, if there is any: either the joint carries it in friction
   (`friction-grip-capacity`) or the screws carry it in shear and bearing
   (`bolt-shear-and-bearing`). Prefer dowel pins or a shoulder for shear in
   precision assemblies, and let the screws only clamp.
5. **Check the threads** where a screw goes into a tapped hole in a weaker
   material: run `thread-engagement`.
6. **State the result**: the governing factor of safety, the tightening
   torque, the lubrication the torque assumes and the screw class.

## Factors of safety to aim for

| Check                                                           | Minimum                           | Preferred |
| --------------------------------------------------------------- | --------------------------------- | --------- |
| Bolt yield under preload plus service load                      | 1.0 (by definition of proof load) | ≥ 1.2     |
| Load factor (how much the load can grow before the bolt yields) | 1.5                               | 2 – 3     |
| Joint separation                                                | 1.5                               | 2 – 3     |
| Slip of a friction-grip joint                                   | 1.3                               | 1.5 – 2   |
| Bolt shear, bearing on plates (static)                          | 2.0                               | 3         |
| Thread strip strength against bolt tensile strength             | 1.0                               | ≥ 1.2     |

Raise these where the load is poorly known, where failure endangers people,
or where preload is applied without a torque wrench.

## Preload and torque

Preload is the clamping force the tightened screw holds the joint with:

`Fi = fraction × Sp × At`

where `Sp` is the proof strength of the property class and `At` the tensile
stress area of the thread. The torque that produces it is

`T = K × d × Fi`

`K` is the nut factor: the share of torque that goes into friction under
the head and in the threads. It is the largest uncertainty in the whole
calculation.

| Thread and seat condition                   | K                                  |
| ------------------------------------------- | ---------------------------------- |
| Plain steel or black oxide, as received     | 0.20                               |
| Zinc plated, dry                            | 0.20 – 0.22                        |
| Lightly oiled                               | 0.15 – 0.18                        |
| Zinc-flake coating with integral lubricant  | 0.12 – 0.15                        |
| Molybdenum disulphide or anti-seize paste   | 0.10 – 0.13                        |
| Stainless on stainless, dry (galls — avoid) | 0.30 or more                       |
| Stainless with anti-seize                   | 0.14 – 0.16                        |
| With liquid threadlocker                    | 0.14 – 0.20 (see the maker's data) |

A torque value is only valid for the lubrication it was calculated for.
Lubricating a joint tightened to a dry torque over-stresses the screw by a
third or more. Always record the condition with the torque.

## Joints in tension

When an external load `P` pulls a preloaded joint apart, the bolt does not
feel all of it. The bolt and the clamped parts act as two springs in
parallel; the stiffer one takes the larger share. With bolt stiffness `kb`
and member stiffness `km`, the joint constant is `C = kb / (kb + km)` and

- bolt load = `Fi + C × P`
- clamp force remaining on the members = `Fi − (1 − C) × P`

For a steel screw with a grip of a few diameters, `C` is typically
0.15 – 0.25 in steel members and 0.30 – 0.45 in aluminium: the bolt sees
only that share of the external load until the joint separates. That is why
preloaded bolts survive fluctuating loads, and why losing preload is what
breaks them.

To make a tension joint better: use a longer grip (long screws through
spacers stretch more and hold preload better), stiffer and thicker members,
hard washers, and more, smaller screws rather than fewer, larger ones.

`tension-joint-factors` computes `kb`, `km`, `C` and the three factors of
safety. It assumes all clamped parts are one material; for mixed members use
the lower modulus, which is conservative for the bolt load.

## Joints in shear

Two ways to carry a load across the screw axis:

- **Friction grip**: preload clamps the parts hard enough that friction
  carries the shear and the screw shank never touches the hole wall.
  Capacity per screw is `μ × Fi` per friction surface. This is the right
  design for anything that vibrates or reverses.
- **Bearing**: the parts slip until the screws bear on the holes. Check the
  screw in shear and the plate in bearing, and note that the parts will
  have moved by the hole clearance before the screws take load.

Slip coefficients for dry, clean surfaces:

| Surfaces                                 | μ           |
| ---------------------------------------- | ----------- |
| Steel on steel, machined, degreased      | 0.15 – 0.20 |
| Steel on steel, as rolled (mill scale)   | 0.30        |
| Steel on steel, grit blasted             | 0.45 – 0.50 |
| Hot-dip galvanised                       | 0.20 – 0.35 |
| Aluminium on aluminium, machined         | 0.15 – 0.20 |
| Anodised aluminium on anodised aluminium | 0.10 – 0.15 |
| Painted or oiled surfaces                | 0.10        |

For shear in the screws, keep threads out of the shear plane where the
load is significant: the shank is about a third stronger than the threaded
section. Screw shear strength is about 0.6 of tensile strength; the
calculation uses 0.577 of yield for a design against yielding.

## Loads on a pattern

- **Direct load** through the centroid of the pattern: divided equally,
  `F / n` per screw.
- **Moment in the plane of the joint** (the load is offset and tries to
  rotate the part about the pattern's centroid): each screw carries a shear
  proportional to its distance from the centroid, perpendicular to that
  radius:

  `F_i = M × r_i / Σ(r²)`

  Add it as a vector to the direct shear. The worst screw is the one
  farthest from the centroid on the side where the two add.

- **Moment prying the joint open** (a bracket cantilevered off a wall): the
  part pivots about its compression edge. With `y_i` the distance of each
  screw row from that edge,

  `P_i = M × y_i / Σ(y²)`

  The row farthest from the pivot edge sees the most tension. Putting the
  screws far from the pivot edge is worth more than making them larger.

Run `bolt-pattern-moment` for a rectangular four-screw pattern, which
covers most brackets and motor mounts.

## Thread stripping

A screw in a full-strength nut of the matching class breaks before the nut
strips. A screw in a tapped hole in aluminium, cast iron or plastic may
not. `thread-engagement` compares the pull-out strength of the internal
thread with the tensile strength of the screw and reports the engagement
needed for the screw to be the weaker element — the safer failure, because a
broken screw is visible and replaceable.

## Fatigue

A bolt under a fluctuating tension `P` sees an alternating stress of
`C × P / (2 × At)`. Rolled threads of class 8.8 and above endure about
± 50 MPa on the stress area at any mean stress when properly preloaded (cut
threads about ± 35 MPa). Keep the alternating stress under that, keep the
joint from separating, and the joint has indefinite life. If it does not
pass, raise the preload, lengthen the grip or add screws before reaching for
a stronger class: higher classes do not have higher fatigue limits.

## What this does not cover

Gasketed pressure joints, high-temperature relaxation and creep, structural
steel connections designed to a building code, and eccentrically loaded
joints with significant prying are outside this method. Use VDI 2230 or
the governing code for those, and say so in the design's open issues.

## Calculations

- `bolt-preload-and-torque` — stress area, preload and tightening torque.
- `tension-joint-factors` — stiffnesses, joint constant and factors of
  safety against bolt yield, overload and separation.
- `bolt-shear-and-bearing` — shear stress in the screws and bearing stress
  on the plate.
- `friction-grip-capacity` — the shear load a preloaded joint carries
  without slipping.
- `thread-engagement` — strip strength of a tapped hole and the engagement
  needed.
- `bolt-pattern-moment` — worst-screw loads in a rectangular four-screw
  pattern under a moment.

Thread pitches, stress areas and proof strengths are in the
`fastener-selection` skill (`references/metric-threads.md`,
`references/property-classes.md`).

## Applying this in a design

- **Requirements.** Turn "must carry X" into a load on a named joint, with
  its direction and whether it fluctuates.
- **Bill of materials.** The check fixes the screw size, count, class and
  finish; record the governing factor of safety in the rationale.
- **Simulation.** Each joint that carries a requirement's load is worth a
  calculation check: cite the calculation name and its inputs so the result
  can be reproduced.
- **Work instructions.** Give the torque, the thread condition it assumes
  (dry, oiled, threadlocker) and the tightening sequence.

## Sources

The spring model of a preloaded joint, the member-stiffness expression for
a 30° pressure cone and the factor-of-safety definitions follow the standard
treatment in machine design texts (Shigley's Mechanical Engineering Design,
chapter on screws and fasteners). Thread shear areas follow the geometry of
the ISO 68-1 basic profile. Proof strengths are ISO 898-1.
