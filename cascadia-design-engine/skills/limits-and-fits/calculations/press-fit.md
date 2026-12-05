---
name: press-fit
description: >-
  Interface pressure of an interference (press or shrink) fit between a shaft
  and a hub, the stress it puts in the hub, and the torque and axial force the
  fit holds by friction.
inputs:
  d:
    unit: mm
    description: Nominal diameter of the fit
    min: 1
    max: 2000
  interference:
    unit: µm
    description: Diametral interference — run once with the minimum (for holding) and once with the maximum (for stress)
    min: 0.1
    max: 2000
  hub_outer_diameter:
    unit: mm
    description: Outside diameter of the hub
    min: 1
    max: 5000
  shaft_inner_diameter:
    unit: mm
    description: Bore of the shaft, 0 if solid
    default: 0
    min: 0
  length:
    unit: mm
    description: Engaged length of the fit
    min: 0.5
    max: 5000
  hub_modulus:
    unit: GPa
    description: Elastic modulus of the hub — steel 207, cast iron 100, aluminium 70, bronze 100
    default: 207
    min: 0.5
    max: 500
  shaft_modulus:
    unit: GPa
    description: Elastic modulus of the shaft
    default: 207
    min: 0.5
    max: 500
  hub_poisson:
    description: Poisson's ratio of the hub — steel 0.29, aluminium 0.33, cast iron 0.26
    default: 0.3
    min: 0
    max: 0.5
  shaft_poisson:
    description: Poisson's ratio of the shaft
    default: 0.3
    min: 0
    max: 0.5
  friction:
    description: Friction coefficient at the interface — 0.10 pressed with oil, 0.15 shrunk dry, steel on steel
    default: 0.12
    min: 0.02
    max: 0.6
outputs:
  pressure:
    unit: MPa
    description: Contact pressure at the interface
  hub_hoop_stress:
    unit: MPa
    description: Tensile hoop stress at the bore of the hub
  hub_equivalent_stress:
    unit: MPa
    description: Maximum-shear equivalent stress at the bore of the hub, to compare with its yield strength
  torque:
    unit: N·m
    description: Torque the fit transmits before slipping
  axial_force:
    unit: N
    description: Axial force the fit holds before slipping, and roughly the force to press it together
examples:
  - inputs: { d: 25, interference: 48, hub_outer_diameter: 50, length: 30 }
    expect:
      pressure: 149.04
      hub_hoop_stress: 248.4
      hub_equivalent_stress: 397.4
      torque: 526.8
      axial_force: 42140
---

# Press fit

Lamé's solution for two thick-walled cylinders pressed together. The
interference is shared between the hub growing and the shaft shrinking
according to their stiffness.

```calc
delta = interference / 1000
hub_ratio = (hub_outer_diameter^2 + d^2) / (hub_outer_diameter^2 - d^2)
shaft_ratio = (d^2 + shaft_inner_diameter^2) / (d^2 - shaft_inner_diameter^2)
hub_term = d / (hub_modulus * 1000) * (hub_ratio + hub_poisson)
shaft_term = d / (shaft_modulus * 1000) * (shaft_ratio - shaft_poisson)
pressure = delta / (hub_term + shaft_term)
hub_hoop_stress = pressure * hub_ratio
hub_equivalent_stress = hub_hoop_stress + pressure
torque = pi / 2 * friction * pressure * d^2 * length / 1000
axial_force = friction * pressure * pi * d * length
```

**Assumes** both parts stay elastic, the hub is a plain ring as long as the
fit, and both are at the same temperature. Pressure is higher at the ends
of the hub than this average, which matters for fatigue of the shaft: relieve
the hub ends or groove the shaft beside the fit on shafts that bend.

**Use** the minimum interference of the chosen fit, less about 5 µm for
surface smoothing, to check holding; the maximum to check
`hub_equivalent_stress` against the hub's yield strength.
