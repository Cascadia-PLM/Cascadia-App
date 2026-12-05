---
name: fillet-weld-capacity
description: >-
  Throat, allowable load per millimetre and total static capacity of a fillet
  weld from its leg size, length and filler strength; with an applied load,
  the stress on the throat and the factor against the allowable.
inputs:
  leg:
    unit: mm
    description: Leg size of the fillet
    min: 1
    max: 50
  length:
    unit: mm
    description: Total effective length of weld carrying the load (both sides added together)
    min: 1
    max: 100000
  filler_strength:
    unit: MPa
    description: Tensile strength of the filler metal — E70 482, E60 414, stainless 308L 520
    default: 482
    min: 50
    max: 1200
  allowable_fraction:
    description: Allowable shear stress on the throat as a fraction of the filler's tensile strength
    default: 0.3
    min: 0.05
    max: 0.6
  load:
    unit: N
    description: Load on the weld, in any direction; 0 if only the capacity is wanted
    default: 0
    min: 0
outputs:
  throat:
    unit: mm
    description: Effective throat, 0.707 × the leg
  allowable_stress:
    unit: MPa
    description: Allowable shear stress on the throat
  capacity_per_mm:
    unit: N/mm
    description: Allowable load per millimetre of weld
  capacity:
    unit: N
    description: Allowable load on the whole weld
  stress:
    unit: MPa
    description: Stress on the throat under the given load
  utilisation:
    description: Load divided by capacity; keep at or below 1
examples:
  - inputs: { leg: 6, length: 200, load: 40000 }
    expect:
      throat: 4.243
      allowable_stress: 144.6
      capacity_per_mm: 613.5
      capacity: 122696
      stress: 47.14
      utilisation: 0.326
---

# Fillet weld capacity

```calc
throat = 0.7071 * leg
allowable_stress = allowable_fraction * filler_strength
capacity_per_mm = throat * allowable_stress
capacity = capacity_per_mm * length
stress = load / (throat * length)
utilisation = load / capacity
```

**The allowable already contains the factor of safety** (about 2.5 – 3 on
the weld's actual strength), so a utilisation of 1 is acceptable for
static loads.

**Effective length.** Deduct twice the leg from each separate run for its
start and stop craters unless the weld is continuous round a corner. Ignore
runs shorter than 4 × the leg.

**For aluminium** set `filler_strength` and `allowable_fraction` so that
their product is the allowable throat stress: 40 MPa for 4043 filler,
60 MPa for 5356.

**Not for** fatigue loading, or for a weld group with bending or torsion:
use `fillet-weld-group` for that.
