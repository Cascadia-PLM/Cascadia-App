---
name: shaft-and-key-design
description: >-
  Sizing rotating shafts and fixing parts to them: torque from power and
  speed, diameter for static load and for fatigue, endurance limit, stress
  concentration, twist and deflection limits, keys and keyways, set screws,
  clamping hubs, retaining rings. Use when a design has a motor, gearbox,
  pulley, gear, wheel or coupling on a shaft, when choosing a shaft diameter
  or material, or when a hub must transmit torque.
license: AGPL-3.0-or-later
metadata:
  domain: machine-design
  version: '1.0'
---

# Shaft and key design

A shaft carries torque between the parts mounted on it and bending from the
forces those parts put on it. Because it rotates, a steady bending load is a
fully reversed stress at every point on its surface: shafts fail in fatigue,
at a shoulder or a keyway, long before they yield. Units: mm, N, N·m, MPa.

## Layout first

Most of a shaft's strength is decided by its layout, before any number is
calculated.

- Keep it short. Put bearings close to the loads; an overhung pulley or
  gear should sit within one shaft diameter of its bearing.
- Two bearings per shaft. Fix one axially (the locating bearing) and let
  the other float, so thermal growth does not load them against each other.
- Step the diameter down from the middle to the ends so every part slides
  on from an end to its own shoulder. Each shoulder locates one part.
- Shoulder height for a bearing: follow the bearing's abutment dimensions,
  generally 0.1 – 0.15 × the bore above the seat, with a fillet radius
  smaller than the bearing's corner radius.
- Give every part a way to carry torque (key, clamp, press fit, spline)
  and a way to stay put axially (shoulder plus retaining ring, nut, clamp
  collar or set screw).
- Put stress raisers where the bending moment is low. A keyway that runs
  into a shoulder fillet combines two stress concentrations: stop it short.

## Sizing procedure

1. **Torque.** From power and speed with `shaft-torque-from-power`, or
   from the load directly (force × radius). Use the peak torque the drive
   can deliver — stall torque for a motor that can stall, and a service
   factor of 1.25 – 2 for shock.
2. **Forces on the shaft.** A drive loads its shaft sideways with a
   multiple of the driving force `T / r` (torque over pitch radius):

   | Drive                         | Side load on the shaft                                |
   | ----------------------------- | ----------------------------------------------------- |
   | Timing (toothed) belt         | 1.1 – 1.3 × the driving force                         |
   | Roller chain                  | 1.15 – 1.25 ×                                         |
   | V-belt                        | 1.5 – 2 ×                                             |
   | Flat belt                     | 2 – 3 ×                                               |
   | Spur gear, 20° pressure angle | 1.0 × tangential plus 0.36 × radial (1.06 × combined) |
   | Wheel, lever, crank           | Its own load                                          |

3. **Bending moment** at each critical section — each shoulder, keyway and
   bearing seat between the loads. For a simply supported shaft with one
   load between the bearings, `M = F × a × b / L` under the load. For an
   overhung load, `M = F × overhang` at the bearing.
4. **First diameter** with `shaft-diameter-static`, using the peak loads
   and a factor of 2. This is a floor, not the answer.
5. **Endurance limit** of the material in this shaft with
   `endurance-limit`.
6. **Fatigue diameter** with `shaft-diameter-fatigue` at each critical
   section. For a rotating shaft with steady loads, the bending moment is
   all alternating and the torque all mean. Take stress concentration
   factors from `references/stress-concentration.md`.
7. **Stiffness.** Check twist with `shaft-twist` and bending deflection
   and slope at gears and bearings (limits below). Stiffness often governs
   over strength, and it does not improve with a stronger steel: only a
   larger diameter or a shorter span helps.
8. **Round up** to a stock or bearing-bore size and re-run the checks.

## Factors of safety

| Situation                                            | Factor on fatigue |
| ---------------------------------------------------- | ----------------- |
| Loads well known, material certified, failure benign | 1.5               |
| Typical machinery                                    | 2.0               |
| Loads estimated, shock present, or failure hazardous | 2.5 – 3           |

## Stiffness limits

| Where                                            | Limit                                     |
| ------------------------------------------------ | ----------------------------------------- |
| Slope at a deep-groove ball bearing              | 0.001 rad (up to 0.003 with C3 clearance) |
| Slope at a cylindrical or tapered roller bearing | 0.0005 – 0.001 rad                        |
| Slope at a self-aligning bearing                 | 0.03 rad                                  |
| Slope across a spur gear mesh                    | 0.0005 rad                                |
| Deflection at a spur gear                        | 0.01 × module, and under 0.1 mm           |
| Twist, machine and servo drives                  | 0.25° per metre                           |
| Twist, general transmission shafts               | 1° per metre, or 1° in 20 diameters       |
| Running speed                                    | Below 0.7 × the first critical speed      |

## Material

| Material                            | Use                                                       |
| ----------------------------------- | --------------------------------------------------------- |
| 1018 / S235 cold drawn              | Light duty, low speed, where stiffness governs            |
| 1045 / C45 cold drawn or turned     | The general-purpose shaft steel                           |
| 4140 / 42CrMo4 pre-hardened         | Higher loads, smaller diameters, splines                  |
| 303 / 304 / 316 stainless           | Corrosion; lower fatigue strength, galls in sliding fits  |
| 17-4 PH                             | Strong stainless shafts                                   |
| Ground and hardened linear shafting | Linear bearings; hard to machine, design around the stock |
| 6061-T6 or 7075-T6 aluminium        | Light, low torque; no endurance limit, poor in keyways    |

All steels have the same stiffness. Changing from 1018 to 4140 makes a
shaft stronger and no stiffer. Properties are in the `engineering-materials`
skill.

## Fixing parts to the shaft

| Method                                  | Torque capacity | Notes                                                               |
| --------------------------------------- | --------------- | ------------------------------------------------------------------- |
| Set screw on a flat                     | Low             | Cheapest; loosens under reversing load; use two at 90°              |
| Parallel key with set screw             | Medium – high   | The standard; backlash under reversal unless the hub is a tight fit |
| Clamping hub (split, one or two screws) | Medium          | No backlash, no damage to the shaft, adjustable position            |
| Taper-lock or keyless locking bush      | High            | No backlash, easy to remove; needs a plain shaft of h8 or better    |
| Press or shrink fit                     | High            | Permanent; see `limits-and-fits`                                    |
| D-shaped shaft or double-D              | Low – medium    | Small motors; printed and moulded hubs                              |
| Spline                                  | Highest         | Sliding or high torque; made by a specialist                        |
| Cross pin (dowel or spring pin)         | Low – medium    | Weakens the shaft: pin diameter at most 0.25 × the shaft            |

Key and keyway sizes, set-screw holding forces and retaining-ring notes are
in `references/keys-and-keyways.md`. Check a key with `key-stress`: a key
is meant to be the weakest part of the drive, so use a key steel no
stronger than the shaft, and a length of 1 – 1.5 × the shaft diameter. If
one key that long is not enough, the shaft is too small; do not fit two.

## Calculations

- `shaft-torque-from-power` — torque from power and rotational speed.
- `shaft-diameter-static` — minimum diameter for peak bending and torque
  against yield.
- `endurance-limit` — corrected endurance limit of a steel shaft.
- `shaft-diameter-fatigue` — minimum diameter for combined alternating and
  mean bending and torsion, and the factor against first-cycle yield.
- `shaft-twist` — angle of twist of a round shaft.
- `key-stress` — shear and bearing stress in a parallel key and the length
  needed.

## Applying this in a design

- **Requirements.** A shaft needs: the torque or power and speed, the
  duty (continuous, intermittent, reversing, shock), the life wanted and
  what is mounted on it.
- **Bill of materials.** Buy shafting ground to size where the design
  allows (h6 or g6 precision shafting) rather than turning bar. List keys,
  retaining rings, collars and locking elements as their own lines.
- **Part geometry.** State the diameter and fit at each seat, fillet radii
  at shoulders (as large as the mating part allows), keyway width, depth
  and length, and ring-groove dimensions. Add a 1 × 45° chamfer at each
  end and at each step a part slides over.
- **Simulation.** The fatigue check at the worst section, with its inputs,
  is the evidence for a strength requirement.

## Sources

The distortion-energy static criterion, the DE-Goodman fatigue criterion
and the endurance-limit modifying (Marin) factors follow the standard
treatment in machine design texts (Shigley's Mechanical Engineering
Design, chapters on fatigue and on shafts). Key and keyway sizes are those
of ISO 773 / DIN 6885-1.
