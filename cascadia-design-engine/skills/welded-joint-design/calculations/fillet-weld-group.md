---
name: fillet-weld-group
description: >-
  Worst force per millimetre on a rectangular fillet-weld group welded all
  round (a bracket, tube or plate welded to a face) under a shear load, a
  bending moment and a torsional moment, and the fillet leg size needed.
inputs:
  width:
    unit: mm
    description: Side of the rectangle parallel to the bending axis, b
    min: 1
    max: 10000
  depth:
    unit: mm
    description: Side of the rectangle perpendicular to the bending axis (in the direction of the load), d
    min: 1
    max: 10000
  shear_load:
    unit: N
    description: Load in the plane of the weld group, through its centroid
    default: 0
    min: 0
  bending_moment:
    unit: N·m
    description: Moment bending the attached part away from the face (load × its distance from the welded face)
    default: 0
    min: 0
  torsion:
    unit: N·m
    description: Moment twisting the attached part in the plane of the weld group
    default: 0
    min: 0
  filler_strength:
    unit: MPa
    description: Tensile strength of the filler metal — E70 482
    default: 482
    min: 50
    max: 1200
  allowable_fraction:
    description: Allowable shear stress on the throat as a fraction of the filler's tensile strength
    default: 0.3
    min: 0.05
    max: 0.6
outputs:
  weld_length:
    unit: mm
    description: Total length of weld
  force_per_mm:
    unit: N/mm
    description: Resultant force per millimetre of weld at the worst point
  required_throat:
    unit: mm
    description: Throat needed at the worst point
  required_leg:
    unit: mm
    description: Fillet leg needed; compare with the minimum size for the plate thickness
examples:
  - inputs: { width: 50, depth: 100, shear_load: 10000, bending_moment: 1500 }
    expect:
      {
        weld_length: 300,
        force_per_mm: 183.06,
        required_throat: 1.266,
        required_leg: 1.79,
      }
  - inputs: { width: 50, depth: 100, shear_load: 5000, torsion: 800 }
    expect: { force_per_mm: 96.17, required_leg: 0.9406 }
---

# Rectangular weld group under combined load

The weld is treated as a line. Bending puts a force normal to the welded
face, greatest at the two sides farthest from the bending axis; shear and
torsion act in the plane of the face, torsion greatest at the corners.

```calc
weld_length = 2 * (width + depth)
bending_modulus = width * depth + depth^2 / 3
polar_modulus = (width + depth)^3 / 6
corner_radius = sqrt((width / 2)^2 + (depth / 2)^2)
shear_force = shear_load / weld_length
bending_force = bending_moment * 1000 / bending_modulus
torsion_force = torsion * 1000 * corner_radius / polar_modulus
force_per_mm = sqrt(bending_force^2 + (shear_force + torsion_force)^2)
required_throat = force_per_mm / (allowable_fraction * filler_strength)
required_leg = required_throat / 0.7071
```

**Conservative:** the shear and torsion components are added as if they
pointed the same way at the corner, and the peak bending force is taken at
the same point.

**Reading the result.** The required leg is often smaller than the
minimum fillet for the plate thickness (3 mm up to 6 mm plate, 5 mm up to
12 mm, 6 mm up to 20 mm): use the minimum. If it is larger than the
thinner part's thickness, enlarge the weld pattern — a deeper bracket —
rather than the weld.

For other patterns, use the line properties in
`references/weld-sizing.md`.
