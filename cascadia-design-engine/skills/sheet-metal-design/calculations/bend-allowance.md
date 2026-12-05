---
name: bend-allowance
description: >-
  Bend allowance, outside setback and bend deduction for a press-brake bend,
  and the flat (developed) length of a part with one bend from its two outside
  flange lengths.
inputs:
  thickness:
    unit: mm
    description: Sheet thickness
    min: 0.1
    max: 50
  inside_radius:
    unit: mm
    description: Inside bend radius
    min: 0
    max: 500
  bend_angle:
    unit: deg
    description: Angle the flange is bent through — 90 for a right-angle bend, 0 is flat
    default: 90
    min: 1
    max: 170
  k_factor:
    description: Position of the neutral axis as a fraction of thickness from the inside face — 0.33 for a radius under 1 × thickness, 0.40 for 1 – 3 ×, 0.50 above
    default: 0.4
    min: 0.25
    max: 0.5
  flange_a:
    unit: mm
    description: Outside length of the first flange, to the outside corner; 0 if only the deduction is wanted
    default: 0
    min: 0
  flange_b:
    unit: mm
    description: Outside length of the second flange, to the outside corner
    default: 0
    min: 0
outputs:
  bend_allowance:
    unit: mm
    description: Length of the neutral axis through the bend
  outside_setback:
    unit: mm
    description: Distance from the outside corner back to the start of the bend
  bend_deduction:
    unit: mm
    description: Amount to subtract from the sum of the outside flange lengths
  flat_length:
    unit: mm
    description: Developed length of the blank across the bend
examples:
  - inputs: { thickness: 2, inside_radius: 2, flange_a: 50, flange_b: 30 }
    expect:
      {
        bend_allowance: 4.398,
        outside_setback: 4,
        bend_deduction: 3.602,
        flat_length: 76.398,
      }
  - inputs: { thickness: 6, inside_radius: 6 }
    expect: { bend_allowance: 13.195, bend_deduction: 10.805 }
---

# Bend allowance and flat length

```calc
bend_allowance = rad(bend_angle) * (inside_radius + k_factor * thickness)
outside_setback = (inside_radius + thickness) * tan(rad(bend_angle) / 2)
bend_deduction = 2 * outside_setback - bend_allowance
flat_length = flange_a + flange_b - bend_deduction
```

**Flange lengths** are measured on the outside, each to the point where
the two outside faces would meet (the outside mould line). For a part with
several bends, add all the outside dimensions along the profile and
subtract one bend deduction per bend.

**Accuracy.** The K-factor is the shop's to know: it shifts with the
tooling, the material batch and the grain direction. A general value puts
the flat length within about ± 0.2 mm per bend for thin sheet.
