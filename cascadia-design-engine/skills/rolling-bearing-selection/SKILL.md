---
name: rolling-bearing-selection
description: >-
  Selecting ball and roller bearings and plain bushes and designing their
  seats: bearing type, size from load and life (L10), thrust, static safety,
  locating and floating arrangement, shaft and housing fits, seals and
  clearance, PV limits for bushes. Use when anything rotates or pivots on a
  shaft or axle, when adding bearings to a BOM, when sizing a bearing seat, or
  when a life or load requirement applies to a rotating joint.
license: AGPL-3.0-or-later
metadata:
  domain: machine-design
  version: '1.0'
---

# Rolling bearing selection

How to choose a bearing, show it lasts, and design the shaft and housing
around it. Units: mm, kN for bearing loads and ratings, rpm, hours.

## Choosing the type

| Need                                                            | Use                                                                      |
| --------------------------------------------------------------- | ------------------------------------------------------------------------ |
| General purpose: radial load, some thrust either way, any speed | Deep-groove ball bearing (6000, 6200, 6300 series)                       |
| Thrust in one main direction with radial load; stiff spindles   | Angular-contact ball bearings, in pairs                                  |
| Heavy radial load, shock                                        | Cylindrical roller bearing                                               |
| Heavy combined load: wheels, gearbox shafts                     | Tapered roller bearings, in opposed pairs                                |
| Misaligned or flexing shafts, long spans                        | Self-aligning ball or spherical roller, or a mounted (pillow-block) unit |
| Thrust only, low speed                                          | Thrust ball bearing or thrust washer                                     |
| Very little radial space                                        | Needle roller bearing (needs a hard shaft)                               |
| Slow, oscillating or dirty pivots; low cost; printed parts      | Plain bush: sintered bronze, polymer or PTFE-lined                       |
| Linear motion on a round shaft                                  | Linear ball bushing or plain linear bush                                 |

Start with a deep-groove ball bearing unless there is a reason not to. It
is the cheapest, runs fastest, takes thrust in both directions up to a
quarter to a half of its static rating, and comes sealed and greased for
life.

**Rolling bearing or plain bush?** A rolling bearing for continuous
rotation, low friction, precise running and life measured in thousands of
hours. A plain bush for slow or oscillating motion, shock, dirt, tight
radial space and low cost. Size a bush with `plain-bearing-pv`.

## Sizing by life

A bearing's catalogue gives two ratings. The **dynamic rating C** is the
load at which 90 % of a group of bearings survive one million revolutions.
The **static rating C0** is the load that permanently dents the raceway.

1. **Find the loads** on each bearing from the forces on the shaft:
   radial `Fr` (reactions at the bearings) and axial `Fa` (taken entirely
   by the locating bearing).
2. **Equivalent load.** With no thrust, `P = Fr`. With thrust on a
   deep-groove ball bearing, run `ball-bearing-equivalent-load`.
   Multiply by a service factor for the application: 1.0 – 1.2 smooth
   (electric motors, fans), 1.2 – 1.5 light shock (gearing, conveyors),
   1.5 – 3 heavy shock (crushers, presses, off-road wheels).
3. **Choose a life** from the table below.
4. **Required rating.** Run `bearing-required-rating` and choose a bearing
   with at least that `C` from the maker's catalogue; typical values are
   in `references/deep-groove-ball-bearings.md`. Or run `bearing-life` to
   check a bearing already chosen.
5. **Static check** for slow, oscillating or shock-loaded bearings:
   `C0 / P0` at least 1 for smooth running, 1.5 for normal, 2 or more for
   shock or quiet running.
6. **Check the bore fits the shaft** the strength calculation requires.
   The shaft usually sets the bore and the bearing ends up with more life
   than it needs; that is normal.

| Application                                                                | Design life L10h (hours) |
| -------------------------------------------------------------------------- | ------------------------ |
| Hand tools, household appliances, instruments, prototypes                  | 300 – 3 000              |
| Intermittent use: workshop tools, domestic motors                          | 3 000 – 8 000            |
| Intermittent use where a stop is costly: lifts, cranes                     | 8 000 – 12 000           |
| 8 hours a day, not always fully loaded: general gearing, industrial motors | 10 000 – 25 000          |
| 8 hours a day, fully loaded: machine tools, conveyors, pumps               | 20 000 – 30 000          |
| Continuous, 24 hours a day: fans, pumps, compressors                       | 40 000 – 50 000          |
| Continuous with high reliability: power station plant, water works         | 60 000 – 100 000         |

Life goes with the cube of the load ratio: halving the load gives eight
times the life, and a 26 % larger rating doubles it. Grease in a sealed
bearing often gives out before the steel does — commonly 10 000 – 30 000
hours at moderate speed and temperature, halving for every 15 °C above
70 °C — so a calculated life much beyond that needs relubrication to be
real.

## Arrangement

- **One locating, one floating.** The locating bearing is fixed axially
  on both rings and takes all the thrust. The floating bearing has one
  ring free to slide in its seat (normally the outer ring in the housing),
  so the shaft can grow with temperature.
- **Cross-located** (each bearing takes thrust one way, with a small end
  play between them) is simpler and suits short shafts: under about
  300 mm between bearings. Leave 0.1 – 0.3 mm end play, or preload with a
  wave spring for quiet running in small motors.
- **Angular-contact and tapered roller bearings** always go in opposed
  pairs, adjusted against each other.
- Space the bearings at least 2 × the shaft diameter apart, more for an
  overhung load. A wider span lowers both bearing loads and the slope at
  each.
- Two bearings per shaft. A third over-constrains it unless one is
  self-aligning.

## Seats and fits

The ring that turns relative to the load direction needs an interference
fit, or it creeps round in its seat and wears it out. The other ring can be
a sliding fit, which is what lets a bearing float and be assembled.

| Case                                                                        | Shaft                                                          | Housing                                                |
| --------------------------------------------------------------------------- | -------------------------------------------------------------- | ------------------------------------------------------ |
| Shaft turns, load direction fixed (most machines)                           | j5 / j6 up to 18 mm, k5 / k6 18 – 100 mm, m5 / m6 100 – 140 mm | H7 (J7 for more accurate running)                      |
| Housing turns, load direction fixed (wheels on a fixed axle, idler pulleys) | g6 or h6                                                       | N7 (M7 for light loads)                                |
| Load turns with the shaft (out-of-balance)                                  | g6 or h6                                                       | N7                                                     |
| Aluminium housing                                                           | as above                                                       | One step tighter (J7 → K7, N7 → P7), or a steel sleeve |
| Light loads, instruments, frequent removal                                  | h5 / h6                                                        | H7, with adhesive or an O-ring against creep           |

Other seat rules:

- Form matters as much as size: roundness and taper within half the
  diameter tolerance; shoulder square to the seat within 0.01 – 0.02 mm.
- Shoulder height 0.1 – 0.15 × the bore above the seat for small
  bearings; follow the catalogue's abutment diameters. It must be high
  enough to support the ring and low enough to get a puller behind it.
- Shaft and housing fillets must be smaller than the bearing's corner
  chamfer, or the ring will not seat against the shoulder. The bearing's
  minimum chamfer is 0.3 mm on 6000 – 6003, 0.6 mm on 6200 – 6203 and
  6004 – 6005, 1 mm on 6204 – 6206 and 6006 – 6008, and 1.1 mm on
  6207 – 6208. Where the shaft needs a larger fillet for strength, cut an
  undercut or fit a spacer ring.
- Surface finish Ra 0.8 on the shaft seat, 1.6 in the housing.
- Lead-in chamfer 10 – 15° on shaft and housing so the ring starts
  square.
- Never transmit the pressing force through the balls: press on the ring
  that is being fitted. Design the parts so that is possible, and provide
  for removal (a puller groove, jacking holes, or a through bore to drift
  the ring out).
- In printed plastic housings a bearing seat cannot be an interference
  fit that lasts. Print the seat 0.1 mm over the bearing's outside
  diameter and retain the ring with a cap, a retaining lip or adhesive.

## Seals, clearance and lubrication

| Suffix           | Meaning                               | Use                                                          |
| ---------------- | ------------------------------------- | ------------------------------------------------------------ |
| Open             | No closures                           | Oil-lubricated gearboxes                                     |
| ZZ / 2Z          | Metal shields both sides, non-contact | Clean, dry, high speed; lowest friction                      |
| 2RS / 2RS1 / DDU | Rubber contact seals both sides       | Dust, moisture, splashes; the general default                |
| 2RZ / LLB / VV   | Non-contact rubber seals              | Between the two                                              |
| C3               | Internal clearance larger than normal | Interference fits on both rings, hot shafts, electric motors |
| C2               | Clearance smaller than normal         | Quiet, precise running with light fits                       |

Sealed and shielded bearings are greased for life; never wash or regrease
them. Contact seals cost speed (about two-thirds of the open limit) and a
little torque, which matters in instruments and small battery devices.
Stainless (440C) bearings carry about 80 % of the load of the same size in
chrome steel.

## Calculations

- `bearing-life` — rating life in revolutions and hours from rating, load
  and speed.
- `bearing-required-rating` — dynamic rating needed for a load, speed and
  life.
- `ball-bearing-equivalent-load` — equivalent dynamic load of a
  deep-groove ball bearing with thrust, and its static safety factor.
- `plain-bearing-pv` — pressure, sliding speed and PV of a plain bush.

## Applying this in a design

- **Requirements.** A bearing needs a load, a speed, a duty cycle or life,
  and the environment (dust, water, temperature).
- **Bill of materials.** Name a bearing by its full designation including
  closures and clearance — "6202-2RS deep-groove ball bearing,
  15 × 35 × 11" — and list retaining rings, wave springs, seals and
  spacers that complete the arrangement. Bearings are bought, never made.
- **Part geometry.** State the seat diameter with its tolerance class,
  the shoulder diameter, fillet radius and seat width in the notes of the
  shaft and of the housing. Model the seat at its mid-limit size.
- **Simulation.** A life requirement is checked by `bearing-life` with the
  bearing's catalogue rating; cite the rating's source.
- **Work instructions.** Say which ring is pressed, with what tool, in what
  order, and that force must not pass through the rolling elements.

## Sources

Rating life follows ISO 281 and static rating ISO 76. Boundary dimensions
are those of ISO 15. Load ratings in the reference table are typical of
major manufacturers' catalogues and vary by a few per cent between them:
use the chosen manufacturer's figures for a final check. Fit
recommendations follow the general practice published by bearing
manufacturers.
