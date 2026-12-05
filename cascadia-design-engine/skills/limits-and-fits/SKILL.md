---
name: limits-and-fits
description: >-
  Choosing the fit between a shaft and a hole, or any two mating features,
  with ISO 286: clearance, transition and interference fits (H7/g6, H7/k6,
  H7/p6 and the rest), tolerance grades, limits of size, press and shrink fits
  and what they hold. Use when parts must slide, locate or press together —
  pins, bushes, hubs, bearing seats — or when a toleranced diameter must be
  stated. For stack-ups see tolerance-analysis.
license: AGPL-3.0-or-later
metadata:
  domain: machine-design
  version: '1.0'
---

# Limits and fits

How tightly two parts go together is decided by the limits put on each.
ISO 286 gives a compact code for those limits. This skill covers choosing a
fit, reading the limits off the tables, and checking a press fit.

## Reading the code

`25 H7` is a 25 mm hole with tolerance class H7; `25 g6` a 25 mm shaft with
class g6. A fit is written hole first: `25 H7/g6`.

- The **letter** places the tolerance zone relative to the nominal size.
  Capitals are holes, lower case shafts. `H` is a hole that starts at
  nominal and goes up; `h` is a shaft that starts at nominal and goes down.
  Shaft letters before h are smaller than nominal (clearance); letters
  after h are larger (transition, then interference).
- The **number** is the tolerance grade, the width of the zone. Each step
  up is about 1.6 times wider and noticeably cheaper.

Tolerances and deviations for sizes up to 180 mm are in
`references/iso-286-tables.md`, which also has the limits of the preferred
fits already worked out.

## Choosing a fit

Use the **hole-basis** system: make every hole an H and vary the shaft.
Holes are made with fixed-size tools (reamers, drills), shafts are turned
or ground to any size, and one H7 reamer then serves every fit. Use
shaft-basis (an `h` shaft, varied holes) only when one length of stock bar
or one purchased shaft carries several different fits.

| Fit       | Kind                   | How it feels                                          | Use it for                                                                                        |
| --------- | ---------------------- | ----------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| H11 / c11 | Loose clearance        | Obvious play                                          | Covers, hinges on sheet metal, parts assembled in dirt or over paint                              |
| H9 / d9   | Free running           | Runs freely, tolerant of temperature and misalignment | Idler pulleys, long shafts in plain bearings, high speed or heat                                  |
| H8 / f7   | Close running          | Runs with a little play, holds an oil film            | Plain bearings, gear and pulley bores that turn on a shaft, pistons and slides                    |
| H7 / g6   | Sliding                | Slides and turns by hand, no perceptible play         | Precision slides, spigots and registers, locating pins that are removed often                     |
| H7 / h6   | Locational clearance   | Snug; goes together by hand with care, lubricated     | Static location of parts that are taken apart, gears and pulleys held by a key and set screw      |
| H7 / k6   | Locational transition  | Light tap with a mallet                               | Accurate location that must still come apart: couplings, gear hubs with keys, bearing inner rings |
| H7 / n6   | Tight transition       | Pressed with a hand press                             | Location where slight interference is wanted and removal is rare                                  |
| H7 / p6   | Light press            | Arbor press                                           | Bushes in housings, permanent location, parts held without a key at low torque                    |
| H7 / s6   | Medium press or shrink | Hydraulic press, or heated hub                        | Permanent assemblies carrying torque by the fit alone                                             |

Rules of thumb:

- Choose the loosest fit that does the job, and the coarsest grade.
- A shaft is usually one grade finer than its hole (H7 with a 6-grade
  shaft): an outside diameter is easier to hold than a bore.
- Below about 6 mm, and for thin-walled parts, interference fits distort
  the parts: prefer adhesive retention or a transition fit.
- A sliding fit longer than about 1.5 × its diameter needs more clearance
  than the table suggests, or straightness and alignment will bind it.
- Parts in different materials change fit with temperature. An aluminium
  housing on a steel bearing loosens by about 12 µm per metre per kelvin
  × diameter: 6 µm on a 50 mm bore for a 10 K rise.
- Plating and anodising add thickness to both sides of a diameter. State
  whether limits apply before or after coating.

## Tolerance grade and process

| Grade       | Achieved by                                             | Finish needed (Ra, µm) |
| ----------- | ------------------------------------------------------- | ---------------------- |
| IT5 – IT6   | Grinding, honing, fine turning of shafts                | 0.4 – 0.8              |
| IT7         | Reaming, boring, fine turning, careful CNC milling      | 0.8 – 1.6              |
| IT8 – IT9   | Turning, boring, CNC milling                            | 1.6 – 3.2              |
| IT10 – IT11 | Drilling, ordinary milling, punching, laser cutting     | 3.2 – 6.3              |
| Coarser     | Sawing, flame and plasma cutting, casting, FDM printing | —                      |

A tolerance tighter than the surface is rough is meaningless: the peaks
wear or crush and the fit changes. FDM-printed features do not hold an IT
grade at all; see the `fdm-print-design` skill for printed fits.

## Dowel pins and locating features

- Two pins locate a part; more over-constrain it. Put them as far apart
  as the part allows. Screws clamp; they do not locate.
- Hardened ground dowel pins (ISO 8734) are supplied to m6. In an H7
  reamed hole that is a light press at small diameters. For a part that
  must lift off, press the pins into one part and give the other part
  holes one class looser (F7), or make one of its two holes a slot across
  the line between the pins.
- Blind press-fit pin holes need a vent or a pull-out thread in the pin,
  or the pin cannot be removed and trapped air stops it seating.
- A spigot (a turned register) on H7/g6 or H7/h6 locates concentric parts
  better than pins; keep it short, 2 – 5 mm.

## Press and shrink fits

A press fit holds by the pressure between hub and shaft. To design one:

1. Pick a fit and read the minimum and maximum interference from the
   tables.
2. Run `press-fit` with the **minimum** interference: the torque and axial
   force it gives must exceed the load with a factor of 1.5 – 2.
3. Run it again with the **maximum** interference: the hub's equivalent
   stress must stay below its yield strength (with margin for a brittle
   hub such as cast iron: keep the hoop stress under a third of its
   tensile strength).
4. If the fit will be shrunk on rather than pressed, run
   `shrink-fit-temperature` for the heating needed, and check the hub
   material tolerates it (most bearing steels are limited to 120 °C;
   tempered parts must stay below their tempering temperature).

Design details: give the shaft a 15° lead-in chamfer and the hole a
chamfer or radius; make the hub wall at least 0.25 × the bore so pressure
can build; lubricate a pressed fit with oil to avoid galling (friction 0.08
– 0.12 pressed with oil, 0.12 – 0.18 shrunk dry, steel on steel; use about
two-thirds of these for steel in aluminium or cast iron). Surface
roughness crushes during pressing and takes back some interference: for a
turned finish, deduct about 5 µm from the interference before calculating.

## Calculations

- `fit-limits` — limits of size and the largest and smallest clearance or
  interference from the four deviations.
- `press-fit` — interface pressure, hub stress, torque and axial holding
  force of an interference fit.
- `shrink-fit-temperature` — how hot to make the hub (or how cold the
  shaft) to assemble an interference fit freely.

## Applying this in a design

- **Requirements and BOM.** Decide which interfaces need a fit at all.
  Most do not: a screw in a clearance hole is not a fit. Name the fit in
  the part's description where it matters ("bore 12 H7 for bearing seat").
- **Part geometry.** Model the feature at its **mid-limit** size where the
  part is made straight from the model (CNC from a STEP file, or printed),
  and state the limits in the part's notes. A 12 g6 shaft modelled at
  exactly 12.000 is at the wrong end of its tolerance.
- **Bought parts.** Bearings, bushes, pins and shafting arrive with their
  own tolerances (ground shafting is usually h6 or g6, linear shafting h6,
  drill rod h8 or h9). Design the mating part around what is supplied.
- **Assembly procedures.** State how each fit goes together — by hand,
  mallet, press, or heating to a stated temperature — and which face the
  pressing force may bear on.

## Sources

Tolerance grades and fundamental deviations are those of ISO 286-1 and
ISO 286-2. The pressure in a press fit follows Lamé's equations for
thick-walled cylinders. Check the current edition of ISO 286 before
releasing a drawing that depends on a tabulated limit.
