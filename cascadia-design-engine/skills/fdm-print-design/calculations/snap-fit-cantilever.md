---
name: snap-fit-cantilever
description: >-
  Allowable deflection of a straight cantilever snap-fit hook of constant
  rectangular section, the force to deflect it and the force to push the joint
  together, from its dimensions, the material's allowable strain and modulus.
inputs:
  length:
    unit: mm
    description: Length of the beam from its root to the hook
    min: 0.5
    max: 500
  thickness:
    unit: mm
    description: Thickness of the beam in the direction it bends
    min: 0.2
    max: 50
  width:
    unit: mm
    description: Width of the beam
    min: 0.2
    max: 200
  allowable_strain:
    unit: '%'
    description: Allowable strain at the root — PLA 1.5, PETG and ABS 2.5, nylon 4 for one assembly; about 60 % of those for repeated use
    min: 0.1
    max: 20
  modulus:
    unit: MPa
    description: Tensile modulus of the material — PLA 3400, PETG 2100, ABS 2200, nylon 1800
    min: 10
    max: 50000
  undercut:
    unit: mm
    description: Depth of the hook's undercut, the deflection the joint needs; 0 if not yet chosen
    default: 0
    min: 0
  lead_angle:
    unit: deg
    description: Angle of the hook's lead-in ramp, measured from the direction of assembly
    default: 30
    min: 5
    max: 80
  friction:
    description: Friction coefficient between the hook and the mating part — plastics on plastics 0.2 – 0.4
    default: 0.3
    min: 0
    max: 1
outputs:
  allowable_deflection:
    unit: mm
    description: Largest deflection of the tip that keeps the root within the allowable strain
  deflection_force:
    unit: N
    description: Force at the tip to reach the allowable deflection
  assembly_force:
    unit: N
    description: Push needed to assemble the joint at the allowable deflection
  strain_at_undercut:
    unit: '%'
    description: Root strain when the tip is deflected by the undercut; must not exceed the allowable strain
  utilisation:
    description: Undercut divided by the allowable deflection; keep at or below 1
examples:
  - inputs:
      {
        length: 15,
        thickness: 2,
        width: 6,
        allowable_strain: 2,
        modulus: 2000,
        undercut: 1.2,
      }
    expect:
      allowable_deflection: 1.5
      deflection_force: 10.667
      assembly_force: 11.319
      strain_at_undercut: 1.6
      utilisation: 0.8
---

# Cantilever snap fit

For a beam of constant rectangular section the strain at the root when the
tip is deflected by `y` is `1.5 × thickness × y / length²`; the allowable
deflection is that relation turned round (the familiar
`0.67 × strain × length² / thickness`).

```calc
strain = allowable_strain / 100
allowable_deflection = strain * length^2 / (1.5 * thickness)
deflection_force = width * thickness^2 / 6 * modulus * strain / length
ramp = tan(rad(lead_angle))
assembly_force = deflection_force * (friction + ramp) / (1 - friction * ramp)
strain_at_undercut = 1.5 * thickness * undercut / length^2 * 100
utilisation = undercut / allowable_deflection
```

**To get more deflection** lengthen the beam (deflection goes with the
square of the length) or thin it. Tapering the beam to half its thickness
at the tip raises the allowable deflection by about 60 % for the same root
strain.

**Assumes** a straight beam with the layers running along its length, a
rigid root and a short hook. Add a root radius of at least half the
thickness; a sharp root cracks well below these strains. The force uses
the short-term modulus: a hook left deflected relaxes and loses its grip,
so the joint should be free of load once assembled.
