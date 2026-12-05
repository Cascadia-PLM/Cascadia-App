---
name: key-stress
description: >-
  Shear stress and bearing (crushing) stress in a parallel key transmitting a
  torque, the factor of safety on each, and the key length needed for a target
  factor.
inputs:
  torque:
    unit: N·m
    description: Peak torque transmitted
    min: 0.001
  d:
    unit: mm
    description: Shaft diameter
    min: 1
    max: 1000
  width:
    unit: mm
    description: Key width b
    min: 0.5
    max: 200
  height:
    unit: mm
    description: Key height h
    min: 0.5
    max: 200
  length:
    unit: mm
    description: Loaded length of the key — the straight length, for a round-ended key
    min: 0.5
    max: 2000
  yield_strength:
    unit: MPa
    description: Yield strength of the weakest of key, shaft and hub — key steel about 370
    default: 370
    min: 10
    max: 2000
  safety_factor:
    description: Target factor of safety for the required length
    default: 2
    min: 1
    max: 20
outputs:
  shear_stress:
    unit: MPa
    description: Shear stress across the key
  shear_factor:
    description: Factor of safety against the key shearing
  bearing_stress:
    unit: MPa
    description: Bearing stress on the side of the key and keyway
  bearing_factor:
    description: Factor of safety against crushing
  required_length:
    unit: mm
    description: Key length for the target factor on both checks
examples:
  - inputs: { torque: 100, d: 25, width: 8, height: 7, length: 30 }
    expect:
      shear_stress: 33.33
      shear_factor: 6.405
      bearing_stress: 76.19
      bearing_factor: 4.856
      required_length: 12.36
---

# Parallel key

The torque puts a force `2 T / d` on the key at the shaft surface. It
shears the key across its width and crushes the half of its height that
stands in each keyway.

```calc
force = 2 * torque * 1000 / d
shear_stress = force / (width * length)
shear_factor = 0.577 * yield_strength / shear_stress
bearing_stress = force / (height / 2 * length)
bearing_factor = yield_strength / bearing_stress
length_for_shear = force * safety_factor / (width * 0.577 * yield_strength)
length_for_bearing = force * safety_factor / (height / 2 * yield_strength)
required_length = max(length_for_shear, length_for_bearing)
```

**Reading the result.** Bearing governs for standard key sections. For a
round-ended key the loaded length is the overall length less the width. If
the required length is more than 1.5 × the shaft diameter, the shaft is
too small for the torque or the hub material too soft: change those rather
than fitting a second key.
