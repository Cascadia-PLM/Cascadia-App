---
name: bearing-life
description: Basic rating life (L10) of a rolling bearing in millions of revolutions and in hours, from its dynamic load rating, the equivalent load and the speed.
inputs:
  dynamic_rating:
    unit: kN
    description: Basic dynamic load rating C from the bearing's catalogue
    min: 0.01
    max: 100000
  load:
    unit: kN
    description: Equivalent dynamic load P on the bearing, including any service factor
    min: 0.0001
    max: 100000
  speed:
    unit: rpm
    description: Rotational speed
    min: 0.001
    max: 1000000
  life_exponent:
    description: 3 for ball bearings, 3.333 for roller bearings
    default: 3
    min: 3
    max: 3.34
  reliability_factor:
    description: 'Life adjustment for reliability — 1 for 90 %, 0.64 for 95 %, 0.25 for 99 %'
    default: 1
    min: 0.05
    max: 1
outputs:
  life_revolutions:
    unit: million revolutions
    description: Rating life
  life_hours:
    unit: h
    description: Rating life at this speed
  load_ratio:
    description: C / P — below about 4 the bearing is heavily loaded, above 15 lightly
examples:
  - inputs: { dynamic_rating: 13.5, load: 1.2, speed: 1500 }
    expect: { life_revolutions: 1423.8, life_hours: 15820, load_ratio: 11.25 }
  - inputs: { dynamic_rating: 27, load: 3, speed: 600, life_exponent: 3.333 }
    expect: { life_hours: 42090 }
    tolerance: 0.002
---

# Bearing rating life

```calc
load_ratio = dynamic_rating / load
life_revolutions = reliability_factor * load_ratio^life_exponent
life_hours = life_revolutions * 1000000 / (60 * speed)
```

**L10** is the life that 90 % of a large group of identical bearings reach
or exceed under this load. Half of them last about five times longer.

**Assumes** a steady load and speed, adequate clean lubrication, correct
fits and no misalignment. For a load that varies, use the cubic mean:
`P = (Σ(Pᵢ³ × share of revolutions at Pᵢ))^(1/3)`. For oscillating motion
through a small angle, life in oscillations is longer than in revolutions,
but below a few degrees of swing false brinelling governs and a plain bush
is the better choice.
