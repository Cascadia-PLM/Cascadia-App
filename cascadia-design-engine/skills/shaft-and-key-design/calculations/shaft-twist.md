---
name: shaft-twist
description: Angle of twist of a solid or hollow round shaft under torque, in total and per metre of length.
inputs:
  torque:
    unit: N·m
    description: Torque
    min: 0
  length:
    unit: mm
    description: Length of shaft carrying the torque
    min: 0.1
  d:
    unit: mm
    description: Outside diameter
    min: 0.5
  bore:
    unit: mm
    description: Inside diameter, 0 if solid
    default: 0
    min: 0
  shear_modulus:
    unit: GPa
    description: Shear modulus — steel 79, stainless 75, aluminium 26, brass 37, titanium 43
    default: 79
    min: 0.1
    max: 200
outputs:
  twist:
    unit: deg
    description: Total angle of twist
  twist_per_metre:
    unit: deg/m
    description: Twist per metre of length
  shear_stress:
    unit: MPa
    description: Torsional shear stress at the surface
examples:
  - inputs: { torque: 100, length: 500, d: 25, shear_modulus: 79.3 }
    expect: { twist: 0.942, twist_per_metre: 1.884, shear_stress: 32.59 }
---

# Twist of a round shaft

```calc
polar_moment = pi / 32 * (d^4 - bore^4)
twist = deg(torque * 1000 * length / (shear_modulus * 1000 * polar_moment))
twist_per_metre = twist / (length / 1000)
shear_stress = torque * 1000 * d / (2 * polar_moment)
```

For a stepped shaft, run each length separately and add the angles.
Typical limits: 0.25° per metre for machine and servo drives, 1° per metre
for general transmission shafts.
