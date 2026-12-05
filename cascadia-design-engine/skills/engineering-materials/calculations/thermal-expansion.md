---
name: thermal-expansion
description: Change in length of a part with temperature, and the differential movement between two parts of different materials over the same length.
inputs:
  length:
    unit: mm
    description: Length (or diameter) considered
    min: 0.001
  temperature_change:
    unit: K
    description: Temperature change — positive for heating, negative for cooling
    min: -500
    max: 2000
  expansion:
    unit: µm/(m·K)
    description: Expansion coefficient of the part — steel 12, 304 stainless 17.3, aluminium 23.6, brass 20.5, titanium 8.6, acetal 110, PLA 68, ABS 90
    min: 0
    max: 400
  other_expansion:
    unit: µm/(m·K)
    description: Expansion coefficient of the part it is fixed to, for the differential; 0 if not wanted
    default: 0
    min: 0
    max: 400
outputs:
  growth:
    unit: mm
    description: Change in length of the part
  other_growth:
    unit: mm
    description: Change in length of the other part
  differential:
    unit: mm
    description: Movement of the part relative to the other
examples:
  - inputs:
      {
        length: 1000,
        temperature_change: 10,
        expansion: 23.6,
        other_expansion: 12,
      }
    expect: { growth: 0.236, other_growth: 0.12, differential: 0.116 }
---

# Thermal expansion

```calc
growth = expansion * length * temperature_change / 1000000
other_growth = other_expansion * length * temperature_change / 1000000
differential = growth - other_growth
```

If two parts of different materials are fixed to each other at both ends
and cannot slide, the differential becomes stress instead of movement:
about `E × Δα × ΔT` in the weaker part — 24 MPa in aluminium bolted to
steel for a 30 K change. Slot one set of holes, or fix at one end only,
when the differential exceeds the clearance in the holes.
