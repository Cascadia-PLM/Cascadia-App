---
name: friction-grip-capacity
description: >-
  The shear load a preloaded bolted joint carries by friction before it
  slips, and the factor of safety against slip.
inputs:
  preload:
    unit: N
    description: Preload in each screw
    min: 1
  bolts:
    description: Number of screws
    default: 1
    min: 1
    max: 200
  friction_surfaces:
    description: Faying surfaces that must slip — 1 for a lap joint, 2 for a plate clamped between two others
    default: 1
    min: 1
    max: 4
  slip_coefficient:
    description: Friction coefficient between the clamped faces — 0.15 machined steel or aluminium, 0.10 painted or oiled, 0.45 grit blasted steel
    default: 0.15
    min: 0.02
    max: 0.8
  tension_per_bolt:
    unit: N
    description: External tension on each screw acting at the same time, which unloads the joint
    default: 0
    min: 0
  shear_load:
    unit: N
    description: Total shear load on the joint
    min: 1
outputs:
  clamp_force:
    unit: N
    description: Total clamping force across the joint
  slip_capacity:
    unit: N
    description: Shear load at which the joint slips
  slip_factor:
    description: Factor of safety against slip
examples:
  - inputs: { preload: 15925, bolts: 4, shear_load: 5000 }
    expect: { clamp_force: 63700, slip_capacity: 9555, slip_factor: 1.911 }
---

# Friction grip capacity

```calc
clamp_force = bolts * (preload - tension_per_bolt)
slip_capacity = slip_coefficient * friction_surfaces * clamp_force
slip_factor = slip_capacity / shear_load
```

**Assumes** the whole of any external tension comes off the clamp force,
which is conservative (the members actually lose `(1 − C)` of it). Preload
relaxes by 5 – 10 % in the first hours as surfaces embed, more over paint,
gaskets or plastic: use the relaxed preload, or a slip factor of at least
1.5.
