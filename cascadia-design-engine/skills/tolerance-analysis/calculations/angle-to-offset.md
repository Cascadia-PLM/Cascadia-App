---
name: angle-to-offset
description: The sideways movement an angular error produces at a distance, and the angular error a given sideways offset corresponds to.
inputs:
  distance:
    unit: mm
    description: Distance from the pivot or the reference face to the point of interest
    min: 0.001
  angle:
    unit: deg
    description: Angular error; 0 if finding the angle from an offset
    default: 0
    min: 0
    max: 45
  offset:
    unit: mm
    description: Sideways offset; 0 if finding the offset from an angle
    default: 0
    min: 0
outputs:
  offset_from_angle:
    unit: mm
    description: Sideways movement at that distance caused by the angle
  angle_from_offset:
    unit: deg
    description: Angle that the offset corresponds to at that distance
examples:
  - inputs: { distance: 100, angle: 0.1 }
    expect: { offset_from_angle: 0.17453, angle_from_offset: 0 }
  - inputs: { distance: 300, offset: 0.5 }
    expect: { offset_from_angle: 0, angle_from_offset: 0.09549 }
---

# Angle and offset

```calc
offset_from_angle = distance * tan(rad(angle))
angle_from_offset = deg(atan(offset / distance))
```

Use it to bring squareness, bend-angle and flatness errors into a linear
stack-up: a flange bent to ± 1° moves a hole 50 mm up the flange by
± 0.87 mm, which usually dominates everything else in a sheet-metal stack.
