---
name: cantilever-beam
description: Maximum bending moment and stress, tip deflection and tip slope of a cantilever (built in at one end, free at the other) under a point load at the tip and a uniformly distributed load together.
inputs:
  length:
    unit: mm
    description: Overhang from the support to the tip
    min: 1
    max: 100000
  tip_load:
    unit: N
    description: Point load at the tip
    default: 0
    min: 0
  distributed_load:
    unit: N/mm
    description: Load spread uniformly along the length, including self-weight (mass per metre × 0.00981)
    default: 0
    min: 0
  modulus:
    unit: GPa
    description: Elastic modulus — steel 205, stainless 193, aluminium 69, titanium 114, PLA 3.4, PETG 2.1
    min: 0.01
    max: 500
  second_moment:
    unit: mm⁴
    description: Second moment of area I about the bending axis
    min: 0.0001
  section_modulus:
    unit: mm³
    description: Section modulus Z about the bending axis
    min: 0.0001
outputs:
  max_moment:
    unit: N·m
    description: Bending moment at the support
  max_stress:
    unit: MPa
    description: Bending stress at the support
  tip_deflection:
    unit: mm
    description: Deflection at the tip
  tip_slope:
    unit: rad
    description: Slope at the tip
  span_ratio:
    description: Length divided by tip deflection (length / 300 is a ratio of 300)
examples:
  - inputs:
      {
        length: 300,
        tip_load: 500,
        modulus: 69,
        second_moment: 101972,
        section_modulus: 5098.6,
      }
    expect:
      {
        max_moment: 150,
        max_stress: 29.42,
        tip_deflection: 0.6396,
        tip_slope: 0.003198,
        span_ratio: 469.1,
      }
---

# Cantilever beam

```calc
stiffness = modulus * 1000 * second_moment
moment = tip_load * length + distributed_load * length^2 / 2
max_moment = moment / 1000
max_stress = moment / section_modulus
tip_deflection = tip_load * length^3 / (3 * stiffness) + distributed_load * length^4 / (8 * stiffness)
tip_slope = tip_load * length^2 / (2 * stiffness) + distributed_load * length^3 / (6 * stiffness)
span_ratio = length / tip_deflection
```

**Assumes** a perfectly rigid support. A real cantilever also rotates at
its mounting — a bolted bracket on a thin wall can double the tip
deflection — so stiffen the root and treat this as the lower bound.
Stress at the root is raised by any hole, weld or sharp corner there.

At least one of the two loads must be greater than zero.
