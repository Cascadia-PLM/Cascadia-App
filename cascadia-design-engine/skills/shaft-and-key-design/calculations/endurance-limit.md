---
name: endurance-limit
description: >-
  Corrected endurance limit of a steel shaft or other rotating steel part,
  from its tensile strength, surface finish, diameter, type of loading and the
  reliability wanted (Marin factors).
inputs:
  tensile_strength:
    unit: MPa
    description: Ultimate tensile strength of the steel
    min: 200
    max: 2500
  surface_a:
    description: 'Surface factor coefficient a — ground 1.58, machined or cold drawn 4.51, hot rolled 57.7, as forged 272'
    default: 4.51
    min: 1
    max: 300
  surface_b:
    description: 'Surface factor exponent b — ground −0.085, machined or cold drawn −0.265, hot rolled −0.718, as forged −0.995'
    default: -0.265
    min: -1
    max: 0
  d:
    unit: mm
    description: Shaft diameter at the section (an estimate is enough; the effect is small)
    min: 2.8
    max: 254
  load_factor:
    description: 1 for bending or for combined loading by von Mises, 0.85 for axial, 0.59 for pure torsion
    default: 1
    min: 0.5
    max: 1
  reliability_factor:
    description: '0.897 for 90 % reliability, 0.868 for 95 %, 0.814 for 99 %, 0.753 for 99.9 %, 1 for 50 %'
    default: 0.814
    min: 0.6
    max: 1
outputs:
  endurance_limit:
    unit: MPa
    description: Endurance limit Se of the part at this section, before stress concentration
  surface_factor:
    description: ka
  size_factor:
    description: kb
examples:
  - inputs: { tensile_strength: 625, d: 25 }
    expect:
      { endurance_limit: 183.1, surface_factor: 0.819, size_factor: 0.8787 }
  - inputs:
      tensile_strength: 1000
      surface_a: 1.58
      surface_b: -0.085
      d: 60
      load_factor: 0.59
      reliability_factor: 0.897
    expect:
      { endurance_limit: 184.5, surface_factor: 0.8783, size_factor: 0.794 }
---

# Endurance limit of a steel part

The polished-specimen endurance limit of steel is half the tensile
strength, capped at 700 MPa. The part's own limit is that value reduced for
its surface, its size, the kind of loading and the reliability required.

```calc
specimen_limit = min(0.5 * tensile_strength, 700)
surface_factor = min(1, surface_a * tensile_strength^surface_b)
size_factor = min(1, if(d <= 51, 1.24 * d^(-0.107), 1.51 * d^(-0.157)))
endurance_limit = surface_factor * size_factor * load_factor * reliability_factor * specimen_limit
```

**Applies to** carbon and alloy steels below about 250 °C in a
non-corrosive environment. Stress concentration is not included here: it
enters the fatigue calculation as `Kf`.

**Does not apply** to aluminium, copper alloys or plastics, which have no
endurance limit. For those use a fatigue strength at the design life from
the material's data.
