---
name: shaft-diameter-fatigue
description: >-
  Minimum diameter of a solid round shaft for infinite fatigue life under
  combined alternating and mean bending and torsion (DE-Goodman criterion),
  with the resulting factor against yielding on the first load cycle.
inputs:
  alternating_moment:
    unit: N·m
    description: Alternating bending moment — for a rotating shaft under a steady side load, the whole bending moment
    default: 0
    min: 0
  mean_moment:
    unit: N·m
    description: Mean (steady) bending moment — zero for a rotating shaft under a steady side load
    default: 0
    min: 0
  alternating_torque:
    unit: N·m
    description: Alternating torque — zero for a steady drive, half the peak for one that starts and stops, the peak for one that reverses
    default: 0
    min: 0
  mean_torque:
    unit: N·m
    description: Mean (steady) torque
    default: 0
    min: 0
  bending_concentration:
    description: Fatigue stress concentration factor Kf in bending at this section
    default: 1
    min: 1
    max: 10
  torsion_concentration:
    description: Fatigue stress concentration factor Kfs in torsion at this section
    default: 1
    min: 1
    max: 10
  endurance_limit:
    unit: MPa
    description: Corrected endurance limit Se of the part, from the endurance-limit calculation
    min: 10
    max: 1500
  tensile_strength:
    unit: MPa
    description: Ultimate tensile strength of the shaft material
    min: 100
    max: 3000
  yield_strength:
    unit: MPa
    description: Yield strength of the shaft material
    min: 50
    max: 3000
  safety_factor:
    description: Factor of safety on fatigue
    default: 2
    min: 1
    max: 20
outputs:
  diameter:
    unit: mm
    description: Minimum shaft diameter at this section
  peak_stress:
    unit: MPa
    description: Von Mises stress at the peak of the cycle, at that diameter
  yield_factor:
    description: Factor of safety against yielding on the first cycle, at that diameter
examples:
  - inputs:
      alternating_moment: 140
      mean_torque: 125
      bending_concentration: 1.7
      torsion_concentration: 1.5
      endurance_limit: 183
      tensile_strength: 625
      yield_strength: 530
    expect: { diameter: 31.68, peak_stress: 92.32, yield_factor: 5.741 }
---

# Shaft diameter for fatigue

Alternating and mean stresses are each combined into a von Mises stress,
with the stress concentration factors applied, and placed on the modified
Goodman line: `σa / Se + σm / Sut = 1 / n`. Solved for a solid round shaft:

```calc
alternating = sqrt(4 * (bending_concentration * alternating_moment * 1000)^2 + 3 * (torsion_concentration * alternating_torque * 1000)^2)
mean = sqrt(4 * (bending_concentration * mean_moment * 1000)^2 + 3 * (torsion_concentration * mean_torque * 1000)^2)
diameter = (16 * safety_factor / pi * (alternating / endurance_limit + mean / tensile_strength))^(1 / 3)
peak_bending = 32 * bending_concentration * (alternating_moment + mean_moment) * 1000 / (pi * diameter^3)
peak_shear = 16 * torsion_concentration * (alternating_torque + mean_torque) * 1000 / (pi * diameter^3)
peak_stress = sqrt(peak_bending^2 + 3 * peak_shear^2)
yield_factor = yield_strength / peak_stress
```

**Assumes** a solid round steel shaft, no axial load, and bending and
torsion in phase. The Goodman line is conservative for ductile steels.

**Iterate once.** The size factor in the endurance limit and the notch
sensitivity in `Kf` both depend on the diameter. Run with an estimated
diameter, then re-run `endurance-limit` with the result if it differs by
more than a quarter.

At least one of the four loads must be greater than zero.
