---
name: thread-engagement
description: >-
  Whether a screw in a tapped hole breaks before the threads strip: the
  stripping load of the internal and external threads against the breaking
  load of the screw, and the engagement length needed for the screw to be the
  weaker element.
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
  engagement:
    unit: mm
    description: Length of full thread engaged
    min: 0.1
    max: 500
  bolt_tensile_strength:
    unit: MPa
    description: 'Tensile strength of the screw — 8.8: 800, 10.9: 1040, 12.9: 1220, A2-70: 700'
    min: 50
    max: 2500
  tapped_tensile_strength:
    unit: MPa
    description: Tensile strength of the tapped material — 6061-T6 310, cast aluminium 160–240, mild steel 400, grey cast iron 200
    min: 5
    max: 2500
  knockdown:
    description: Allowance for thread tolerances and uneven load sharing between threads
    default: 0.75
    min: 0.3
    max: 1
outputs:
  bolt_breaking_load:
    unit: N
    description: Tensile breaking load of the screw
  internal_strip_load:
    unit: N
    description: Load at which the tapped thread strips
  external_strip_load:
    unit: N
    description: Load at which the screw's own thread strips
  strip_ratio:
    description: Lower strip load divided by the screw's breaking load; 1 or more means the screw breaks first
  required_engagement:
    unit: mm
    description: Engagement at which the strip load equals the screw's breaking load
  required_engagement_diameters:
    description: The same, as a multiple of the thread diameter
examples:
  - inputs:
      d: 8
      pitch: 1.25
      engagement: 12
      bolt_tensile_strength: 800
      tapped_tensile_strength: 310
    expect:
      bolt_breaking_load: 29287
      internal_strip_load: 36813
      strip_ratio: 1.257
      required_engagement: 9.547
      required_engagement_diameters: 1.193
  - inputs:
      d: 8
      pitch: 1.25
      engagement: 12
      bolt_tensile_strength: 1220
      tapped_tensile_strength: 310
    expect:
      strip_ratio: 0.8243
      required_engagement: 14.56
---

# Thread engagement and stripping

Threads strip in shear along a cylinder: at the major diameter for the
tapped (internal) thread and at the minor diameter for the screw's own
(external) thread. For the basic ISO profile the sheared width is 0.875 of
the pitch on the internal thread and 0.75 on the external. Shear strength is
taken as 0.6 of tensile strength.

```calc
stress_area = pi / 4 * (d - 0.9382 * pitch)^2
bolt_breaking_load = stress_area * bolt_tensile_strength
internal_shear_area = 0.875 * pi * d * engagement
internal_strip_load = knockdown * internal_shear_area * 0.6 * tapped_tensile_strength
minor_diameter = d - 1.0825 * pitch
external_shear_area = 0.75 * pi * minor_diameter * engagement
external_strip_load = knockdown * external_shear_area * 0.6 * bolt_tensile_strength
strip_load = min(internal_strip_load, external_strip_load)
strip_ratio = strip_load / bolt_breaking_load
required_engagement = engagement / strip_ratio
required_engagement_diameters = required_engagement / d
```

**Reading the result.** Aim for a `strip_ratio` of at least 1, and 1.2 or
more where the joint is taken apart repeatedly: aluminium threads wear.
Where the engagement needed is more than about 2.5 × d, fit a wire thread
insert or a solid insert instead of drilling deeper.

**Does not apply** to plastics (use inserts — see the `fastener-selection`
skill) or to thread-forming screws.
