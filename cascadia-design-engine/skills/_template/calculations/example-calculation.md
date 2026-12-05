---
name: example-calculation
description: One sentence saying what this works out and from what.
inputs:
  force:
    unit: N
    description: What this input is, with typical values if that helps
    min: 0
  area:
    unit: mm²
    description: Cross-sectional area
    min: 0.001
  safety_factor:
    description: An input with a default is optional
    default: 2
    min: 1
outputs:
  stress:
    unit: MPa
    description: What this result is
  allowable_force:
    unit: N
    description: Every output must be assigned in a calc block below
examples:
  - inputs: { force: 1000, area: 50 }
    expect: { stress: 20, allowable_force: 500 }
---

# Example calculation

Say when the formula applies and what it assumes. The text is for people
and for the AI; the fenced `calc` block is what runs.

```calc
# One assignment per line. Earlier results can be used by later lines.
stress = force / area
allowable_force = force / safety_factor
```

Arithmetic is `+ - * / ^` with brackets; comparisons give 1 or 0. The
functions are `sqrt cbrt abs sign exp ln log10 sin cos tan asin acos atan
atan2 rad deg floor ceil round pow hypot min max` and `if(condition, a, b)`;
`pi` is defined; angles are in radians (`rad(30)` converts from degrees).

Each example is run when the skill is loaded. If the formula no longer
gives the stated answer (within 0.5 %, or the `tolerance` given), the
calculation is not offered to the AI and the problem is reported.
