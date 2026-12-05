---
name: bolt-preload-and-torque
description: >-
  Tensile stress area, preload and tightening torque for a metric screw, from
  its diameter, pitch, the proof strength of its property class and the nut
  factor for its lubrication.
inputs:
  d:
    unit: mm
    description: Nominal thread diameter (8 for M8)
    min: 1
    max: 100
  pitch:
    unit: mm
    description: Thread pitch (1.25 for M8 coarse)
    min: 0.2
    max: 6
  proof_strength:
    unit: MPa
    description: 'Proof strength Sp of the property class — 8.8: 580 (600 over M16), 10.9: 830, 12.9: 970'
    min: 100
    max: 1500
  preload_fraction:
    description: Preload as a fraction of proof load — 0.75 for a reusable joint, 0.9 for a permanent one
    default: 0.75
    min: 0.1
    max: 1
  nut_factor:
    description: Nut factor K — 0.20 dry or zinc plated, 0.15 oiled, 0.12 anti-seize
    default: 0.2
    min: 0.05
    max: 0.5
outputs:
  stress_area:
    unit: mm²
    description: Tensile stress area At
  proof_load:
    unit: N
    description: Load at which the screw reaches its proof strength
  preload:
    unit: N
    description: Clamping force Fi
  torque:
    unit: N·m
    description: Tightening torque for that preload
examples:
  - inputs: { d: 8, pitch: 1.25, proof_strength: 580 }
    expect:
      { stress_area: 36.61, proof_load: 21233, preload: 15925, torque: 25.48 }
  - inputs:
      {
        d: 6,
        pitch: 1,
        proof_strength: 970,
        preload_fraction: 0.9,
        nut_factor: 0.15,
      }
    expect: { stress_area: 20.12, preload: 17568, torque: 15.81 }
---

# Bolt preload and tightening torque

The stress area of an ISO metric thread is the area of a circle whose
diameter is the mean of the pitch and minor diameters. Preload is a chosen
fraction of the proof load, and the torque follows from the nut factor.

```calc
stress_area = pi / 4 * (d - 0.9382 * pitch)^2
proof_load = proof_strength * stress_area
preload = preload_fraction * proof_load
torque = nut_factor * d * preload / 1000
```

**Assumes** a steel screw to ISO 898-1 tightened by torque. Preload achieved
by a torque wrench scatters about ± 25 % around the value given, mostly
because the nut factor does. For stainless screws use the 0.2 % proof
stress as `proof_strength` and a `preload_fraction` of 0.65 or less.

**For inch screws** convert first: `d` in mm, `pitch = 25.4 / threads per
inch`, strength in MPa (1 ksi = 6.895 MPa). The stress area this gives is
within 1 % of the Unified formula.
