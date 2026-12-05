---
name: bolt-shear-and-bearing
description: >-
  Shear stress in the screws of a joint loaded across the screw axis and
  bearing stress on the plate, each with its factor of safety against yield.
  For joints where the screws, not friction, carry the shear.
inputs:
  shear_load:
    unit: N
    description: Total shear load on the group of screws
    min: 1
  bolts:
    description: Number of screws sharing the load
    default: 1
    min: 1
    max: 200
  shear_planes:
    description: Shear planes per screw — 1 for a lap joint, 2 for a clevis
    default: 1
    min: 1
    max: 4
  d:
    unit: mm
    description: Nominal thread diameter
    min: 1
    max: 100
  pitch:
    unit: mm
    description: Thread pitch
    min: 0.2
    max: 6
  threads_in_shear_plane:
    description: 1 if the threaded section crosses the shear plane, 0 if the plain shank does
    default: 1
    min: 0
    max: 1
  bolt_yield:
    unit: MPa
    description: 'Yield strength of the screw — 8.8: 640, 10.9: 940, 12.9: 1100, A2-70: 450'
    min: 50
    max: 2000
  plate_thickness:
    unit: mm
    description: Thickness of the thinnest part bearing on the screws in one direction
    min: 0.1
    max: 500
  plate_yield:
    unit: MPa
    description: Yield strength of that part
    min: 5
    max: 2000
outputs:
  shear_stress:
    unit: MPa
    description: Shear stress in each screw
  shear_factor:
    description: Factor of safety against the screw yielding in shear
  bearing_stress:
    unit: MPa
    description: Bearing stress on the plate
  bearing_factor:
    description: Factor of safety against the plate yielding in bearing
examples:
  - inputs:
      shear_load: 10000
      bolts: 2
      d: 8
      pitch: 1.25
      bolt_yield: 640
      plate_thickness: 5
      plate_yield: 250
    expect:
      shear_stress: 152.3
      shear_factor: 2.425
      bearing_stress: 125
      bearing_factor: 2
  - inputs:
      shear_load: 10000
      bolts: 2
      d: 8
      pitch: 1.25
      threads_in_shear_plane: 0
      bolt_yield: 640
      plate_thickness: 5
      plate_yield: 250
    expect:
      shear_stress: 99.47
      shear_factor: 3.712
---

# Bolt shear and plate bearing

With threads in the shear plane the screw is sheared across its root
diameter; with the shank in the shear plane, across the full diameter.
Shear yield is taken as 0.577 of tensile yield. Bearing is the load over
the projected area of the screw in the plate.

```calc
root_diameter = d - 1.2269 * pitch
shear_area = if(threads_in_shear_plane, pi / 4 * root_diameter^2, pi / 4 * d^2)
shear_stress = shear_load / (bolts * shear_planes * shear_area)
shear_factor = 0.577 * bolt_yield / shear_stress
bearing_stress = shear_load / (bolts * d * plate_thickness)
bearing_factor = plate_yield / bearing_stress
```

**Assumes** every screw takes an equal share, which needs close-fitting
holes or a ductile joint: with normal clearance holes one screw bears first.
For more than two screws in a row along the load, or for a load that
reverses, design the joint as friction grip instead, or add dowel pins.

**Also check** tear-out of the plate edge: keep the hole centre at least
1.5 × d from the edge in the direction of the load, 2 × d in soft
materials.
