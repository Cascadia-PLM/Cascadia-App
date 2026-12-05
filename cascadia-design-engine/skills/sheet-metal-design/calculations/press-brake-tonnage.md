---
name: press-brake-tonnage
description: Force needed to air-bend a length of sheet in a V-die on a press brake, with the die opening, the inside radius it produces and the shortest flange it can form.
inputs:
  thickness:
    unit: mm
    description: Sheet thickness
    min: 0.1
    max: 50
  bend_length:
    unit: mm
    description: Length of the bend
    min: 1
    max: 20000
  tensile_strength:
    unit: MPa
    description: Tensile strength of the sheet — mild steel 400 – 450, stainless 304 600 – 700, aluminium 5052-H32 230, 6061-T6 310
    default: 420
    min: 20
    max: 2000
  die_opening:
    unit: mm
    description: Width of the V-die opening; 0 uses 8 × the thickness
    default: 0
    min: 0
    max: 500
outputs:
  die_opening_used:
    unit: mm
    description: Die opening the result is for
  force:
    unit: kN
    description: Bending force
  force_tonnes:
    unit: t
    description: The same in metric tonnes-force
  force_per_metre:
    unit: kN/m
    description: Force per metre of bend
  inside_radius:
    unit: mm
    description: Inside radius the die produces in mild steel (about 0.16 × the opening)
  minimum_flange:
    unit: mm
    description: Shortest outside flange this die can form
examples:
  - inputs:
      {
        thickness: 2,
        bend_length: 1000,
        tensile_strength: 400,
        die_opening: 16,
      }
    expect:
      {
        force: 142,
        force_tonnes: 14.48,
        inside_radius: 2.56,
        minimum_flange: 11.2,
      }
  - inputs: { thickness: 3, bend_length: 500 }
    expect: { die_opening_used: 24, force: 111.83, force_per_metre: 223.65 }
---

# Press-brake tonnage for air bending

```calc
die_opening_used = if(die_opening > 0, die_opening, 8 * thickness)
force = 1.42 * tensile_strength * thickness^2 * bend_length / (1000 * die_opening_used)
force_tonnes = force / 9.80665
force_per_metre = force / (bend_length / 1000)
inside_radius = 0.16 * die_opening_used
minimum_flange = 0.7 * die_opening_used
```

**Reading the result.** Stay under about 80 % of the brake's rated
capacity, and note that the rating assumes the load is spread over most of
the bed: a short, heavy bend in the middle can exceed the tooling's limit
per metre long before the machine's. Bottoming and coining take 3 – 8
times the air-bending force.

Force goes with the square of the thickness and inversely with the die
opening: a wider die is the first remedy when a bend is beyond the
machine.
