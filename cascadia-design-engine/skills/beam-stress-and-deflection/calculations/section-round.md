---
name: section-round
description: Area, second moment of area, section modulus, polar moment and radius of gyration of a round bar or round tube.
inputs:
  diameter:
    unit: mm
    description: Outside diameter
    min: 0.1
    max: 10000
  bore:
    unit: mm
    description: Inside diameter of a tube; 0 for a solid bar
    default: 0
    min: 0
outputs:
  area:
    unit: mm²
    description: Cross-sectional area
  second_moment:
    unit: mm⁴
    description: Second moment of area I, the same about any diameter
  section_modulus:
    unit: mm³
    description: Section modulus Z in bending
  polar_moment:
    unit: mm⁴
    description: Polar second moment of area J, for torsion
  radius_of_gyration:
    unit: mm
    description: Radius of gyration, for buckling
  mass_per_metre_steel:
    unit: kg/m
    description: Mass per metre in steel (multiply by 0.344 for aluminium)
examples:
  - inputs: { diameter: 30, bore: 24 }
    expect:
      {
        area: 254.47,
        second_moment: 23475,
        section_modulus: 1565,
        polar_moment: 46950,
      }
  - inputs: { diameter: 20 }
    expect:
      {
        area: 314.16,
        second_moment: 7854,
        radius_of_gyration: 5,
        mass_per_metre_steel: 2.466,
      }
---

# Round bar or tube

```calc
area = pi / 4 * (diameter^2 - bore^2)
second_moment = pi / 64 * (diameter^4 - bore^4)
section_modulus = 2 * second_moment / diameter
polar_moment = 2 * second_moment
radius_of_gyration = sqrt(second_moment / area)
mass_per_metre_steel = area * 7850 / 1000000
```

The bore must be smaller than the outside diameter.
