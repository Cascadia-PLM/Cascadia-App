---
name: shaft-diameter-static
description: >-
  Minimum diameter of a solid round shaft under a peak bending moment and
  torque acting together, against yielding (distortion-energy criterion). A
  first size and a check for overloads; rotating shafts also need the fatigue
  calculation.
inputs:
  bending_moment:
    unit: N·m
    description: Peak bending moment at the section
    default: 0
    min: 0
  torque:
    unit: N·m
    description: Peak torque at the section
    default: 0
    min: 0
  yield_strength:
    unit: MPa
    description: Yield strength of the shaft material
    min: 10
    max: 3000
  safety_factor:
    description: Factor of safety against yield
    default: 2
    min: 1
    max: 20
outputs:
  diameter:
    unit: mm
    description: Minimum shaft diameter
  equivalent_moment:
    unit: N·m
    description: Bending moment that alone would produce the same von Mises stress
examples:
  - inputs: { bending_moment: 50, torque: 30, yield_strength: 530 }
    expect: { diameter: 12.94, equivalent_moment: 56.35 }
---

# Shaft diameter against yield

For a solid round shaft the bending stress is `32 M / (π d³)` and the
torsional shear stress `16 T / (π d³)`. Combining them as a von Mises stress
and setting it equal to the yield strength over the factor of safety gives
the diameter.

```calc
combined = sqrt(4 * (bending_moment * 1000)^2 + 3 * (torque * 1000)^2)
diameter = (16 * safety_factor / (pi * yield_strength) * combined)^(1 / 3)
equivalent_moment = combined / 2000
```

**Assumes** a solid shaft with no axial load. For a hollow shaft with bore
ratio `k = di / do`, divide the result by `(1 − k⁴)^(1/3)`: a bore of half
the diameter costs only 2 % in diameter and saves about a fifth of the weight.
At least one of the two loads must be greater than zero.
