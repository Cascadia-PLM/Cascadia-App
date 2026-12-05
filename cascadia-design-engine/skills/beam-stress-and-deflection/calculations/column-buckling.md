---
name: column-buckling
description: Critical buckling load of a column or strut in compression, using the Euler formula for slender members and the Johnson formula for short ones, with the slenderness ratio and the factor of safety under a given load.
inputs:
  length:
    unit: mm
    description: Unsupported length of the member
    min: 1
    max: 100000
  end_factor:
    description: 'Effective-length factor K — pinned-pinned 1.0, built-in both ends 0.65, built-in and pinned 0.8, built-in and free 2.1'
    default: 1
    min: 0.5
    max: 2.5
  modulus:
    unit: GPa
    description: Elastic modulus — steel 205, aluminium 69
    min: 0.01
    max: 500
  second_moment:
    unit: mm⁴
    description: Smallest second moment of area of the section
    min: 0.0001
  area:
    unit: mm²
    description: Cross-sectional area
    min: 0.0001
  yield_strength:
    unit: MPa
    description: Yield strength of the material
    min: 1
    max: 3000
  load:
    unit: N
    description: Compressive load on the member; 0 if only the critical load is wanted
    default: 0
    min: 0
outputs:
  critical_load:
    unit: N
    description: Load at which the member buckles
  slenderness:
    description: Effective length divided by radius of gyration
  transition_slenderness:
    description: Slenderness above which Euler buckling governs
  euler_governs:
    description: 1 if the member is slender (Euler), 0 if short (Johnson)
  critical_stress:
    unit: MPa
    description: Critical load over area
  safety_factor:
    description: Critical load divided by the applied load; aim for 3 or more
examples:
  - inputs:
      {
        length: 1500,
        modulus: 69,
        second_moment: 101972,
        area: 444,
        yield_strength: 240,
        load: 8000,
      }
    expect:
      {
        critical_load: 30864,
        slenderness: 98.98,
        transition_slenderness: 75.33,
        euler_governs: 1,
        safety_factor: 3.858,
      }
  - inputs:
      {
        length: 600,
        modulus: 69,
        second_moment: 101972,
        area: 444,
        yield_strength: 240,
      }
    expect: { critical_load: 91842, slenderness: 39.59, euler_governs: 0 }
    tolerance: 0.002
---

# Column buckling

```calc
radius_of_gyration = sqrt(second_moment / area)
slenderness = end_factor * length / radius_of_gyration
transition_slenderness = sqrt(2 * pi^2 * modulus * 1000 / yield_strength)
euler_governs = slenderness >= transition_slenderness
euler_stress = pi^2 * modulus * 1000 / slenderness^2
johnson_stress = yield_strength - (yield_strength * slenderness / (2 * pi))^2 / (modulus * 1000)
critical_stress = if(euler_governs, euler_stress, johnson_stress)
critical_load = critical_stress * area
safety_factor = if(load > 0, critical_load / load, 0)
```

**Assumes** a straight member loaded exactly along its axis. An
eccentric load, an initial bow or a side load lowers the capacity
sharply, which is what the factor of safety of 3 or more is for.
Thin-walled sections can also buckle locally (the wall dimples) before the
member buckles as a whole: keep the wall at least 1/50 of the width.

A `safety_factor` of 0 means no load was given.
