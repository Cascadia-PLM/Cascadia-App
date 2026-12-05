---
name: simply-supported-beam
description: Maximum bending moment and stress, mid-span deflection and end slope of a beam simply supported at both ends under a point load at mid-span and a uniformly distributed load together.
inputs:
  span:
    unit: mm
    description: Distance between the supports
    min: 1
    max: 100000
  centre_load:
    unit: N
    description: Point load at mid-span
    default: 0
    min: 0
  distributed_load:
    unit: N/mm
    description: Load spread uniformly along the span, including self-weight (mass per metre × 0.00981)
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
    description: Bending moment at mid-span
  max_stress:
    unit: MPa
    description: Bending stress at mid-span
  deflection:
    unit: mm
    description: Deflection at mid-span
  end_slope:
    unit: rad
    description: Slope at each support
  span_ratio:
    description: Span divided by deflection (span / 500 is a ratio of 500)
  built_in_deflection:
    unit: mm
    description: Mid-span deflection if both ends were rigidly built in instead — the other bound
examples:
  - inputs:
      span: 600
      centre_load: 1000
      distributed_load: 0.5
      modulus: 69
      second_moment: 101972
      section_modulus: 5098.6
    expect:
      max_moment: 172.5
      max_stress: 33.83
      deflection: 0.7595
      end_slope: 0.003837
      span_ratio: 790
---

# Simply supported beam

```calc
stiffness = modulus * 1000 * second_moment
moment = centre_load * span / 4 + distributed_load * span^2 / 8
max_moment = moment / 1000
max_stress = moment / section_modulus
deflection = centre_load * span^3 / (48 * stiffness) + 5 * distributed_load * span^4 / (384 * stiffness)
end_slope = centre_load * span^2 / (16 * stiffness) + distributed_load * span^3 / (24 * stiffness)
span_ratio = span / deflection
built_in_deflection = centre_load * span^3 / (192 * stiffness) + distributed_load * span^4 / (384 * stiffness)
```

A point load at mid-span is the worst position for both moment and
deflection, so a moving load (a carriage on a rail) is covered by this
case. Real end joints fall between simply supported and built in; the two
deflections given bracket the truth.

At least one of the two loads must be greater than zero.
