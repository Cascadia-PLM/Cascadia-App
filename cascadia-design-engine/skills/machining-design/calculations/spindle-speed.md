---
name: spindle-speed
description: Spindle speed and feed rate for drilling, reaming, tapping or turning, from the cutting speed, the diameter and the feed per revolution.
inputs:
  cutting_speed:
    unit: m/min
    description: Cutting speed Vc for the tool and work material
    min: 0.1
    max: 5000
  diameter:
    unit: mm
    description: Drill or cutter diameter, or the work diameter when turning
    min: 0.05
    max: 5000
  feed_per_rev:
    unit: mm/rev
    description: Feed per revolution; 0 if only the speed is wanted
    default: 0
    min: 0
    max: 20
  max_speed:
    unit: rpm
    description: Top speed of the machine's spindle; 0 for no limit
    default: 0
    min: 0
outputs:
  spindle_speed:
    unit: rpm
    description: Spindle speed to run at, capped at the machine's top speed
  ideal_speed:
    unit: rpm
    description: Spindle speed the cutting speed calls for
  feed_rate:
    unit: mm/min
    description: Feed rate at that spindle speed
  actual_cutting_speed:
    unit: m/min
    description: Cutting speed actually reached, if the spindle is the limit
examples:
  - inputs: { cutting_speed: 25, diameter: 8, feed_per_rev: 0.15 }
    expect: { spindle_speed: 994.7, feed_rate: 149.2, actual_cutting_speed: 25 }
  - inputs: { cutting_speed: 300, diameter: 3, max_speed: 10000 }
    expect:
      { spindle_speed: 10000, ideal_speed: 31831, actual_cutting_speed: 94.25 }
---

# Spindle speed and feed

```calc
ideal_speed = 1000 * cutting_speed / (pi * diameter)
spindle_speed = if(max_speed > 0, min(ideal_speed, max_speed), ideal_speed)
feed_rate = spindle_speed * feed_per_rev
actual_cutting_speed = pi * diameter * spindle_speed / 1000
```

Small tools in soft materials want more speed than most spindles have.
Running slower than ideal is harmless as long as the feed per revolution
(or per tooth) is kept, so the feed rate falls in proportion.
