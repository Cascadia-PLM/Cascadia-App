---
name: fit-limits
description: >-
  Limits of size for a hole and a shaft and the loosest and tightest condition
  of the fit between them, from the nominal size and the four deviations read
  from the ISO 286 tables.
inputs:
  nominal:
    unit: mm
    description: Nominal size
    min: 0.1
    max: 3150
  hole_lower:
    unit: µm
    description: Lower deviation of the hole (0 for any H hole)
    default: 0
    min: -2000
    max: 2000
  hole_upper:
    unit: µm
    description: Upper deviation of the hole (the IT tolerance, for an H hole)
    min: -2000
    max: 2000
  shaft_lower:
    unit: µm
    description: Lower deviation of the shaft
    min: -2000
    max: 2000
  shaft_upper:
    unit: µm
    description: Upper deviation of the shaft
    min: -2000
    max: 2000
outputs:
  hole_min:
    unit: mm
    description: Smallest hole
  hole_max:
    unit: mm
    description: Largest hole
  shaft_min:
    unit: mm
    description: Smallest shaft
  shaft_max:
    unit: mm
    description: Largest shaft
  loosest:
    unit: µm
    description: Largest hole less smallest shaft; positive is clearance, negative interference
  tightest:
    unit: µm
    description: Smallest hole less largest shaft; positive is clearance, negative interference
  mid_limit_hole:
    unit: mm
    description: Hole size to model, midway between its limits
  mid_limit_shaft:
    unit: mm
    description: Shaft size to model, midway between its limits
examples:
  - inputs: { nominal: 25, hole_upper: 21, shaft_lower: -20, shaft_upper: -7 }
    expect:
      hole_min: 25
      hole_max: 25.021
      shaft_min: 24.98
      shaft_max: 24.993
      loosest: 41
      tightest: 7
      mid_limit_hole: 25.0105
      mid_limit_shaft: 24.9865
    tolerance: 0.00001
  - inputs: { nominal: 25, hole_upper: 21, shaft_lower: 35, shaft_upper: 48 }
    expect: { loosest: -14, tightest: -48 }
---

# Limits of a fit

```calc
hole_min = nominal + hole_lower / 1000
hole_max = nominal + hole_upper / 1000
shaft_min = nominal + shaft_lower / 1000
shaft_max = nominal + shaft_upper / 1000
loosest = hole_upper - shaft_lower
tightest = hole_lower - shaft_upper
mid_limit_hole = (hole_min + hole_max) / 2
mid_limit_shaft = (shaft_min + shaft_max) / 2
```

Both results positive is a clearance fit, both negative an interference
fit, and one of each a transition fit. Read the deviations from
`references/iso-286-tables.md`: for an H hole the lower deviation is 0 and
the upper is the IT tolerance of its grade.
