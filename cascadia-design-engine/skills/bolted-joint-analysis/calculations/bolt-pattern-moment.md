---
name: bolt-pattern-moment
description: >-
  Loads on the worst screw of a rectangular four-screw pattern: shear from a
  direct load plus a moment in the plane of the joint, and tension from a
  direct pull plus a moment prying the part off about one edge.
inputs:
  spacing_x:
    unit: mm
    description: Distance between screw centres across the pattern
    min: 1
  spacing_y:
    unit: mm
    description: Distance between screw centres up the pattern (between the two rows, for prying)
    min: 1
  shear_x:
    unit: N
    description: Shear load on the whole joint along x
    default: 0
  shear_y:
    unit: N
    description: Shear load on the whole joint along y
    default: 0
  in_plane_moment:
    unit: N·m
    description: Moment about the screw axes, twisting the part in the plane of the joint
    default: 0
  axial_load:
    unit: N
    description: Direct pull on the whole joint along the screw axes
    default: 0
    min: 0
  prying_moment:
    unit: N·m
    description: Moment trying to peel the part off, pivoting about the edge parallel to x
    default: 0
    min: 0
  pivot_edge_distance:
    unit: mm
    description: Distance from the pivot edge of the part to the nearer row of screws
    default: 0
    min: 0
outputs:
  max_shear:
    unit: N
    description: Shear load on the worst screw
  max_tension:
    unit: N
    description: Tensile load on each screw of the row farthest from the pivot edge
examples:
  - inputs:
      { spacing_x: 80, spacing_y: 60, shear_y: 2000, in_plane_moment: 150 }
    expect: { max_shear: 1188.5, max_tension: 0 }
  - inputs:
      {
        spacing_x: 80,
        spacing_y: 60,
        prying_moment: 200,
        pivot_edge_distance: 15,
      }
    expect: { max_shear: 0, max_tension: 1282 }
---

# Four-screw rectangular pattern under a moment

A moment in the plane of the joint loads each screw in shear at right
angles to its radius from the centre of the pattern; in a rectangle all four
radii are equal. The worst screw is the corner where the moment's shear
adds to the direct shear in both directions.

A prying moment pivots the part about one edge. Each row's tension is
proportional to its distance from that edge.

```calc
radius = sqrt((spacing_x / 2)^2 + (spacing_y / 2)^2)
moment_shear = in_plane_moment * 1000 / (4 * radius)
shear_x_worst = abs(shear_x) / 4 + moment_shear * spacing_y / (2 * radius)
shear_y_worst = abs(shear_y) / 4 + moment_shear * spacing_x / (2 * radius)
max_shear = hypot(shear_x_worst, shear_y_worst)
near_row = pivot_edge_distance
far_row = pivot_edge_distance + spacing_y
max_tension = axial_load / 4 + prying_moment * 1000 * far_row / (2 * near_row^2 + 2 * far_row^2)
```

**Assumes** a rigid part on a rigid support, four identical screws, and for
prying a pivot line at the part's edge. A flexible bracket pivots nearer
the screws and loads them harder: where the bracket is thin, take
`pivot_edge_distance` as zero.

For other patterns use the general expressions in the skill's guidance:
`F_i = M × r_i / Σ(r²)` for shear and `P_i = M × y_i / Σ(y²)` for tension.
