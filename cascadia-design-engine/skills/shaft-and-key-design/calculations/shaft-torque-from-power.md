---
name: shaft-torque-from-power
description: Torque on a shaft from the power it transmits and its rotational speed.
inputs:
  power:
    unit: kW
    description: Power transmitted (1 hp = 0.7457 kW)
    min: 0
    max: 100000
  speed:
    unit: rpm
    description: Rotational speed of this shaft
    min: 0.001
    max: 1000000
outputs:
  torque:
    unit: N·m
    description: Torque
  angular_speed:
    unit: rad/s
    description: Angular speed
examples:
  - inputs: { power: 1.5, speed: 1450 }
    expect: { torque: 9.879, angular_speed: 151.84 }
---

# Torque from power and speed

```calc
angular_speed = 2 * pi * speed / 60
torque = power * 1000 / angular_speed
```

This is the running torque at rated power. Size the shaft for the largest
torque the drive can deliver: an induction motor reaches 2 – 3 × its rated
torque when starting or stalling, a stepper or servo its peak torque, and a
gearbox multiplies the motor's torque by its ratio and efficiency.
