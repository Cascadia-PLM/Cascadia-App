---
name: section-rectangular
description: Area, second moments of area, section moduli and radii of gyration of a solid rectangular bar or a rectangular tube, about both axes.
inputs:
  width:
    unit: mm
    description: Outside width b, across the direction of the load
    min: 0.1
    max: 10000
  depth:
    unit: mm
    description: Outside depth h, in the direction of the load
    min: 0.1
    max: 10000
  wall:
    unit: mm
    description: Wall thickness of a tube; 0 for a solid bar
    default: 0
    min: 0
outputs:
  area:
    unit: mm²
    description: Cross-sectional area
  second_moment:
    unit: mm⁴
    description: Second moment of area I for bending in the direction of the depth (strong axis if depth > width)
  section_modulus:
    unit: mm³
    description: Section modulus Z for bending in the direction of the depth
  second_moment_other:
    unit: mm⁴
    description: Second moment of area for bending in the direction of the width
  section_modulus_other:
    unit: mm³
    description: Section modulus for bending in the direction of the width
  radius_of_gyration_min:
    unit: mm
    description: Smaller radius of gyration, for buckling
  mass_per_metre_steel:
    unit: kg/m
    description: Mass per metre in steel (multiply by 0.344 for aluminium)
examples:
  - inputs: { width: 40, depth: 40, wall: 3 }
    expect:
      {
        area: 444,
        second_moment: 101972,
        section_modulus: 5098.6,
        radius_of_gyration_min: 15.155,
      }
  - inputs: { width: 20, depth: 40 }
    expect:
      area: 800
      second_moment: 106667
      section_modulus: 5333.3
      second_moment_other: 26667
      radius_of_gyration_min: 5.7735
      mass_per_metre_steel: 6.28
---

# Rectangular bar or tube

```calc
inner_width = if(wall > 0, width - 2 * wall, 0)
inner_depth = if(wall > 0, depth - 2 * wall, 0)
area = width * depth - inner_width * inner_depth
second_moment = (width * depth^3 - inner_width * inner_depth^3) / 12
section_modulus = 2 * second_moment / depth
second_moment_other = (depth * width^3 - inner_depth * inner_width^3) / 12
section_modulus_other = 2 * second_moment_other / width
radius_of_gyration_min = sqrt(min(second_moment, second_moment_other) / area)
mass_per_metre_steel = area * 7850 / 1000000
```

Sharp corners are assumed. Real tube has rounded corners and is 3 – 8 %
less stiff than this: use the supplier's section tables for a final check.
The wall must be less than half the smaller outside dimension.
