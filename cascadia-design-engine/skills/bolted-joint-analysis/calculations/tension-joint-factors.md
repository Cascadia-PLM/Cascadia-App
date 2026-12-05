---
name: tension-joint-factors
description: >-
  For a preloaded screw carrying an external tensile load: bolt and member
  stiffness, the joint constant C, the load the bolt actually sees, the clamp
  force left, and the factors of safety against bolt yield, overload and joint
  separation.
inputs:
  d:
    unit: mm
    description: Nominal thread diameter
    min: 1
    max: 100
  pitch:
    unit: mm
    description: Thread pitch
    min: 0.2
    max: 6
  grip:
    unit: mm
    description: Total thickness of the clamped parts, including washers
    min: 1
    max: 1000
  threaded_fraction:
    description: Share of the grip length over which the screw is threaded — 1 for a fully threaded screw
    default: 1
    min: 0
    max: 1
  bolt_modulus:
    unit: GPa
    description: Elastic modulus of the screw — steel 207, stainless 193, titanium 114
    default: 207
    min: 1
    max: 500
  member_modulus:
    unit: GPa
    description: Elastic modulus of the clamped parts — steel 207, cast iron 100, aluminium 70. Use the lowest if they differ
    min: 0.5
    max: 500
  preload:
    unit: N
    description: Preload Fi in the screw
    min: 1
  external_load:
    unit: N
    description: External tensile load on this one screw
    min: 1
  proof_strength:
    unit: MPa
    description: Proof strength Sp of the screw's property class
    min: 100
    max: 1500
outputs:
  joint_constant:
    description: C, the share of the external load the bolt carries
  bolt_load:
    unit: N
    description: Tension in the screw under the external load
  clamp_force:
    unit: N
    description: Clamping force left on the members; zero or less means the joint has separated
  yield_factor:
    description: Proof load divided by bolt load
  load_factor:
    description: How many times the external load can grow before the screw reaches proof load
  separation_factor:
    description: How many times the external load can grow before the joint separates
  alternating_stress:
    unit: MPa
    description: Alternating stress in the thread if the external load cycles between zero and its value
examples:
  - inputs:
      d: 10
      pitch: 1.5
      grip: 30
      threaded_fraction: 0.4
      member_modulus: 70
      preload: 25200
      external_load: 8000
      proof_strength: 580
    expect:
      joint_constant: 0.4203
      bolt_load: 28562
      clamp_force: 20562
      yield_factor: 1.178
      load_factor: 2.508
      separation_factor: 5.434
      alternating_stress: 28.99
  - inputs:
      d: 10
      pitch: 1.5
      grip: 30
      threaded_fraction: 0.4
      member_modulus: 207
      preload: 25200
      external_load: 8000
      proof_strength: 580
    expect:
      joint_constant: 0.1969
---

# Tension joint: stiffness and factors of safety

The screw and the clamped parts are two springs in parallel. The screw is
a shank section and a threaded section in series; the members are modelled
as a 30° pressure cone under a head or washer 1.5 × d across.

```calc
stress_area = pi / 4 * (d - 0.9382 * pitch)^2
shank_area = pi / 4 * d^2
threaded_length = threaded_fraction * grip
shank_length = grip - threaded_length
bolt_stiffness = shank_area * stress_area * bolt_modulus * 1000 / (shank_area * threaded_length + stress_area * shank_length)
member_stiffness = 0.5774 * pi * member_modulus * 1000 * d / (2 * ln(5 * (0.5774 * grip + 0.5 * d) / (0.5774 * grip + 2.5 * d)))
joint_constant = bolt_stiffness / (bolt_stiffness + member_stiffness)
bolt_load = preload + joint_constant * external_load
clamp_force = preload - (1 - joint_constant) * external_load
proof_load = proof_strength * stress_area
yield_factor = proof_load / bolt_load
load_factor = (proof_load - preload) / (joint_constant * external_load)
separation_factor = preload / ((1 - joint_constant) * external_load)
alternating_stress = joint_constant * external_load / (2 * stress_area)
```

Stiffnesses are in N/mm and are reported with the intermediate values.

**Assumes** the external load is applied along the screw axis at the outer
faces of the clamped parts, the members are one material and wide enough
for the pressure cone to develop (at least 3 × d across), and there is no
gasket. A load applied nearer the joint face, as on most real brackets,
puts less of it into the bolt, so the result is conservative for the bolt
and slightly optimistic for separation.

**Reading the result.** A `yield_factor` only a little above 1 is normal:
the preload alone takes the screw to its chosen fraction of proof load.
`load_factor` and `separation_factor` are the ones that show margin.
