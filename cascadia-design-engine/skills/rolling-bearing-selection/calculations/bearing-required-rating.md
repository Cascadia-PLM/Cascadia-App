---
name: bearing-required-rating
description: Dynamic load rating a rolling bearing needs to reach a wanted life in hours at a given equivalent load and speed.
inputs:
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
  life_hours:
    unit: h
    description: Rating life wanted
    min: 1
    max: 1000000
  life_exponent:
    description: 3 for ball bearings, 3.333 for roller bearings
    default: 3
    min: 3
    max: 3.34
outputs:
  required_rating:
    unit: kN
    description: Minimum basic dynamic load rating C
  life_revolutions:
    unit: million revolutions
    description: The wanted life in revolutions
examples:
  - inputs: { load: 1.2, speed: 1500, life_hours: 20000 }
    expect: { required_rating: 14.6, life_revolutions: 1800 }
---

# Required dynamic rating

```calc
life_revolutions = life_hours * 60 * speed / 1000000
required_rating = load * life_revolutions^(1 / life_exponent)
```

Choose the smallest bearing whose catalogue `C` is at least this, on a bore
that suits the shaft. If the shaft's diameter forces a much larger bearing,
a lighter series on the same bore (6000 rather than 6200, or a thin-section 6900) saves space and weight.
