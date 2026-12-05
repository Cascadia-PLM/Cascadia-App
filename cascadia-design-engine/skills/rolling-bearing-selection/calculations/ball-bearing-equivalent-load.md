---
name: ball-bearing-equivalent-load
description: >-
  Equivalent dynamic load of a single-row deep-groove ball bearing carrying
  radial and axial (thrust) load together, with the static equivalent load and
  static safety factor.
inputs:
  radial_load:
    unit: kN
    description: Radial load Fr on the bearing
    min: 0
    max: 100000
  axial_load:
    unit: kN
    description: Axial load Fa on the bearing
    default: 0
    min: 0
    max: 100000
  static_rating:
    unit: kN
    description: Basic static load rating C0 from the bearing's catalogue
    min: 0.01
    max: 100000
outputs:
  equivalent_load:
    unit: kN
    description: Equivalent dynamic load P, for the life calculation
  e:
    description: Thrust ratio below which the axial load does not count
  Y:
    description: Axial load factor used
  static_equivalent_load:
    unit: kN
    description: Static equivalent load P0
  static_safety:
    description: C0 / P0 — at least 1 smooth, 1.5 normal, 2 with shock
  thrust_share:
    description: Fa / C0 — keep under 0.5 (0.25 for miniature and thin-section bearings)
examples:
  - inputs: { radial_load: 2, axial_load: 1, static_rating: 6.55 }
    expect:
      equivalent_load: 2.452
      e: 0.3292
      Y: 1.332
      static_equivalent_load: 2
      static_safety: 3.275
  - inputs: { radial_load: 2, axial_load: 0.3, static_rating: 6.55 }
    expect: { equivalent_load: 2, static_safety: 3.275 }
---

# Equivalent load of a deep-groove ball bearing

Thrust counts only once it exceeds a fraction `e` of the radial load. Both
`e` and the axial factor `Y` depend on how hard the thrust is relative to
the static rating; the expressions below are a curve through the
standard table (`references/deep-groove-ball-bearings.md`), within 2 % over
its range.

```calc
thrust_share = axial_load / static_rating
ratio = min(max(thrust_share, 0.014), 0.56)
e = 0.513 * ratio^0.236
Y = 0.866 * ratio^(-0.229)
equivalent_load = if(axial_load <= e * radial_load, radial_load, 0.56 * radial_load + Y * axial_load)
static_equivalent_load = max(radial_load, 0.6 * radial_load + 0.5 * axial_load)
static_safety = static_rating / static_equivalent_load
```

**Applies to** single-row deep-groove ball bearings with normal internal
clearance. Angular-contact, tapered and spherical roller bearings have
their own factors, given in the maker's catalogue.

At least one of the two loads must be greater than zero.
