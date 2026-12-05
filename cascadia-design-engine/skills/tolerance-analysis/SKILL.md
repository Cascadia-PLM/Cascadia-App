---
name: tolerance-analysis
description: >-
  Deciding how accurate each dimension must be and checking that parts will
  assemble: general tolerances (ISO 2768, ISO 13920), what each process holds
  in accuracy and finish, worst-case and RSS stack-ups, hole-pattern
  clearances, where geometric tolerances are needed. Use when stating
  tolerances, when several parts chain together to set a gap or an alignment,
  or when a requirement states an accuracy. For shaft and hole fits see
  limits-and-fits.
license: AGPL-3.0-or-later
metadata:
  domain: machine-design
  version: '1.0'
---

# Tolerance analysis

Every dimension is made with some error. Tolerancing is deciding how much
error each one may have so the product still assembles and works, without
paying for accuracy nobody needs.

## Principles

1. **Most dimensions do not matter.** Give the whole part a general
   tolerance and single out only the few dimensions that set a fit, a gap,
   an alignment or a seal.
2. **Tolerance what the function needs, then check the process can hold
   it** — not the other way round. If it cannot, change the design (add
   adjustment, a slot, a shim, a locating feature) before tightening the
   number.
3. **Dimension from the features that locate the part** in the assembly:
   the face it sits on, the pins or bores that position it. Those are its
   datums. A dimension chained through three other features inherits all
   three errors.
4. **Cost rises steeply.** Halving a tolerance roughly doubles the cost of
   that feature once it drops below what the process does naturally.
5. **Design the error out.** One part with both mating features machined
   in the same set-up beats two parts that must align. Slots and oversize
   holes absorb error; dowel pins and spigots control it; shims and
   adjusting screws remove it at assembly.

## General tolerances

State one general tolerance class for every dimension that carries no
tolerance of its own:

| Part made by                     | General tolerance                                          |
| -------------------------------- | ---------------------------------------------------------- |
| CNC machining                    | ISO 2768-mK (medium)                                       |
| Precision machining, small parts | ISO 2768-fH (fine)                                         |
| Sheet metal, laser cut and bent  | ISO 2768-m on cut features, ± 0.3 to ± 0.5 mm across bends |
| Welded fabrication               | ISO 13920-B (linear), -F (flatness)                        |
| FDM 3D printing                  | ± 0.2 mm, or ± 0.3 % of the dimension if larger            |
| Sawn or flame-cut stock          | ISO 2768-c or -v (coarse, very coarse)                     |

Tables of the values are in `references/general-tolerances.md`.

## What each process holds

Typical capability without special effort, and what care or a finishing
operation can reach:

| Process                         | Normal                   | With care                                            | Surface finish Ra (µm) |
| ------------------------------- | ------------------------ | ---------------------------------------------------- | ---------------------- |
| CNC milling                     | ± 0.05 mm                | ± 0.01 – 0.02 mm                                     | 0.8 – 3.2              |
| CNC turning                     | ± 0.025 mm               | ± 0.005 – 0.01 mm                                    | 0.4 – 3.2              |
| Manual milling and turning      | ± 0.1 mm                 | ± 0.025 – 0.05 mm                                    | 1.6 – 6.3              |
| Drilling (diameter)             | + 0.1 / − 0 mm           | Ream to H7                                           | 1.6 – 6.3              |
| Drilled hole position           | ± 0.1 – 0.2 mm           | ± 0.02 – 0.05 mm on CNC, spot-drilled                | —                      |
| Reaming, boring                 | H8                       | H7, H6                                               | 0.4 – 1.6              |
| Grinding                        | ± 0.005 mm               | ± 0.002 mm                                           | 0.1 – 0.8              |
| Laser cutting, sheet up to 6 mm | ± 0.1 mm                 | ± 0.05 mm                                            | 3.2 – 12.5 on the edge |
| Waterjet cutting                | ± 0.15 mm                | ± 0.08 mm                                            | 3.2 – 6.3              |
| Plasma cutting                  | ± 0.5 – 1 mm             | ± 0.25 mm (high definition)                          | 12.5 – 25              |
| Punching                        | ± 0.1 mm                 | ± 0.05 mm                                            | —                      |
| Press-brake bend: flange length | ± 0.25 – 0.5 mm per bend | ± 0.1 mm                                             | —                      |
| Press-brake bend: angle         | ± 1°                     | ± 0.5°                                               | —                      |
| Welded fabrication              | ± 1 mm per 500 mm        | ± 0.5 mm, fixtured; machine after welding for better | —                      |
| FDM printing                    | ± 0.2 mm                 | ± 0.1 mm, tuned printer, small features              | 6 – 15 across layers   |
| Resin (SLA) printing            | ± 0.1 mm                 | ± 0.05 mm                                            | 1 – 3                  |
| Powder-bed (SLS, MJF) printing  | ± 0.3 mm                 | ± 0.2 mm                                             | 6 – 12                 |
| Sand casting                    | ± 1 mm per 100 mm        | —                                                    | 12.5 – 25              |
| Die casting, injection moulding | ± 0.1 mm per 25 mm       | ± 0.05 mm                                            | 0.8 – 3.2              |

A tolerance tighter than the "normal" column is a deliberate choice: it
names an extra operation and should be traceable to a function.

## Stack-ups

A stack-up answers: when these parts go together, how much will this gap
(or overlap, or misalignment) vary?

1. **Draw the loop.** Start at one side of the gap and walk through the
   parts, dimension by dimension, to the other side. Every dimension
   crossed is a contributor. Fewer contributors is the best improvement
   available: redesign to shorten the loop before tightening anything.
2. **List each contributor** with its nominal value, sign (does making it
   larger open or close the gap?) and its tolerance as a ± value. Convert
   one-sided tolerances to a mid value and a ± first.
3. **Include what is not on the drawing**: clearance in holes (a part
   located by screws in clearance holes can shift by the diametral
   clearance), flatness and squareness acting over a length (an angle
   error of 0.1° moves a point 100 mm away by 0.17 mm), bearing play,
   thermal growth.
4. **Add them up** with `tolerance-stack`:
   - **Worst case** — the sum of all tolerances. Use it for few
     contributors (four or fewer), small quantities, safety-related gaps,
     and whenever one bad assembly is unacceptable.
   - **Root-sum-square (RSS)** — the square root of the sum of squares.
     Realistic for five or more independent contributors made in
     quantity, because all of them being at their worst limit at once is
     vanishingly unlikely. About 3 assemblies in 1000 fall outside it.
5. **Compare** the resulting minimum and maximum with what the function
   needs. If it does not close, in order of preference: shorten the loop,
   add adjustment, loosen the function's need, tighten the largest
   contributor (it dominates an RSS stack), then tighten others.

## Hole patterns and fasteners

Two parts joined by screws through clearance holes always assemble if, for
each hole, the clearance covers the position errors:

- Both parts with clearance holes (through-bolted):
  `hole diameter − screw diameter ≥ position tolerance zone diameter` of
  each part.
- One part tapped, the other with clearance holes: the clearance must
  cover the position zones of **both** parts added together, because the
  screw cannot shift in the tapped hole.

With ISO 273 normal clearance holes (M5 in 5.5, M6 in 6.6, M8 in 9.0) a
through-bolted joint tolerates hole positions of ± 0.17, ± 0.2 and
± 0.35 mm (as ± on each of x and y); a tapped joint half of that. CNC
machining holds this easily; hand-drilled holes, bent sheet metal and
weldments often do not — use slots, larger holes with washers, or drill
through both parts together.

For parts that must align better than the screws allow, add two dowel
pins or a spigot and let the screws only clamp.

## Geometric tolerances worth stating

Size tolerances do not control shape. Add a geometric tolerance only where
the function needs it:

| Feature                                   | Control                                    | Typical value                  |
| ----------------------------------------- | ------------------------------------------ | ------------------------------ |
| Mounting face for a linear rail or a seal | Flatness                                   | 0.02 – 0.05 mm                 |
| Face a bearing seats against              | Perpendicularity to the bore or shaft axis | 0.01 – 0.02 mm                 |
| Two bearing bores in one housing          | Coaxiality (or bore both in one set-up)    | 0.01 – 0.03 mm                 |
| Dowel-pin hole pair                       | Position                                   | 0.02 – 0.05 mm diameter zone   |
| Screw clearance-hole pattern              | Position                                   | 0.2 – 0.5 mm diameter zone     |
| Shaft running in two bearings             | Total runout between seats                 | 0.01 – 0.03 mm                 |
| Rail-to-rail on a gantry                  | Parallelism                                | 0.02 – 0.05 mm over the travel |

## Calculations

- `tolerance-stack` — worst-case and RSS totals for up to eight
  contributors and the resulting gap range.
- `angle-to-offset` — how far an angular error moves a point at a
  distance, and the reverse.

## Applying this in a design

- **Requirements.** An accuracy requirement (positioning, alignment, gap)
  is the closing dimension of a stack: identify the parts in its loop.
- **Bill of materials and part descriptions.** Each made part carries one
  general tolerance appropriate to its process, plus the short list of
  critical dimensions with their own limits. Bought parts bring their
  catalogue tolerances into the stack.
- **Part geometry.** Where clearances for the process are needed (printed
  fits, laser kerf, bend allowances), build them into the nominal
  geometry: the model is what gets made.
- **Simulation.** A stack-up with its contributors listed is a
  reproducible check for an alignment or fit requirement.
- **Work instructions.** Where the design relies on adjustment — shims,
  slots, a setting gauge — the procedure must say what to set and to what
  value.

## Sources

General tolerance values are those of ISO 2768-1, ISO 2768-2 and
ISO 13920. Process capabilities are typical of commercial practice and
vary with the machine, the material and the shop: confirm with the
supplier for anything critical. ISO 2768 has been succeeded for new
designs by ISO 22081, which keeps the same idea of a stated general
tolerance; the classes here remain in common use.
