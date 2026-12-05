---
name: milling-speeds-and-feeds
description: >-
  Spindle speed, table feed, metal removal rate, spindle power and torque for
  an end mill, from the cutting speed, cutter diameter, number of teeth, feed
  per tooth and the depth and width of cut.
inputs:
  cutting_speed:
    unit: m/min
    description: Cutting speed Vc for the tool and work material
    min: 0.1
    max: 5000
  diameter:
    unit: mm
    description: Cutter diameter
    min: 0.05
    max: 500
  teeth:
    description: Number of flutes
    default: 2
    min: 1
    max: 50
  feed_per_tooth:
    unit: mm
    description: Chip load fz
    min: 0.0005
    max: 2
  axial_depth:
    unit: mm
    description: Depth of cut along the cutter axis, ap
    min: 0.001
    max: 500
  radial_width:
    unit: mm
    description: Width of cut across the cutter, ae — equal to the diameter when slotting
    min: 0.001
    max: 500
  specific_cutting_force:
    unit: N/mm²
    description: kc of the work material — aluminium and brass 800, cast iron 1200, mild steel 1800, alloy steel 2200, stainless 2300, plastics 250
    default: 800
    min: 10
    max: 6000
  efficiency:
    description: Share of spindle motor power that reaches the cutter
    default: 0.8
    min: 0.3
    max: 1
  max_speed:
    unit: rpm
    description: Top speed of the machine's spindle; 0 for no limit
    default: 0
    min: 0
outputs:
  spindle_speed:
    unit: rpm
    description: Spindle speed to run at, capped at the machine's top speed
  feed_rate:
    unit: mm/min
    description: Table feed
  removal_rate:
    unit: cm³/min
    description: Volume of material removed per minute
  power:
    unit: kW
    description: Spindle motor power needed
  torque:
    unit: N·m
    description: Spindle torque needed
examples:
  - inputs:
      cutting_speed: 250
      diameter: 10
      teeth: 3
      feed_per_tooth: 0.05
      axial_depth: 5
      radial_width: 3
    expect:
      {
        spindle_speed: 7958,
        feed_rate: 1193.7,
        removal_rate: 17.9,
        power: 0.2984,
        torque: 0.3581,
      }
---

# Milling speeds, feeds and power

```calc
ideal_speed = 1000 * cutting_speed / (pi * diameter)
spindle_speed = if(max_speed > 0, min(ideal_speed, max_speed), ideal_speed)
feed_rate = spindle_speed * teeth * feed_per_tooth
removal_rate = axial_depth * radial_width * feed_rate / 1000
power = removal_rate * specific_cutting_force / (60 * 1000 * efficiency)
torque = power * 1000 * 60 / (2 * pi * spindle_speed)
```

**Reading the result.** Compare `power` with the spindle's rated power at
that speed (many spindles deliver full power only in the upper part of
their range) and stay under about 80 % of it. If it is too high, reduce
the width or depth of cut, not the feed per tooth.

**Approximate.** The specific cutting force rises for thin chips and worn
tools; treat the power as good to ± 30 %.
