---
name: plain-bearing-pv
description: Bearing pressure, sliding speed and PV value of a plain bush (sleeve bearing) under a radial load, to compare with the limits of the bush material.
inputs:
  load:
    unit: N
    description: Radial load on the bush
    min: 0
  d:
    unit: mm
    description: Shaft diameter (bore of the bush)
    min: 0.5
    max: 2000
  length:
    unit: mm
    description: Length of the bush
    min: 0.5
    max: 2000
  speed:
    unit: rpm
    description: Rotational speed; for oscillation, cycles per minute × swing angle in degrees / 180
    min: 0
    max: 1000000
outputs:
  pressure:
    unit: MPa
    description: Load over projected area
  sliding_speed:
    unit: m/s
    description: Surface speed of the shaft
  pv:
    unit: MPa·m/s
    description: Pressure × sliding speed
  length_ratio:
    description: Length over diameter — 0.5 to 1.5 is good practice
examples:
  - inputs: { load: 500, d: 20, length: 25, speed: 300 }
    expect:
      { pressure: 1, sliding_speed: 0.3142, pv: 0.3142, length_ratio: 1.25 }
---

# Plain bush: pressure and PV

```calc
pressure = load / (d * length)
sliding_speed = pi * d * speed / 60000
pv = pressure * sliding_speed
length_ratio = length / d
```

Each of the three must be within the material's limit. Typical limits for
dry or boundary-lubricated running — makers' grades vary widely, so confirm
for the grade chosen:

| Bush material                                  | Max pressure (MPa)    | Max speed (m/s) | Max PV (MPa·m/s) |
| ---------------------------------------------- | --------------------- | --------------- | ---------------- |
| Oil-impregnated sintered bronze                | 14                    | 6               | 1.75             |
| Oil-impregnated sintered iron                  | 20                    | 2               | 1.0              |
| PTFE-lined steel-backed (dry)                  | 140 static, 50 moving | 2.5             | 1.0 – 1.75       |
| Cast bronze, greased                           | 25                    | 3               | 0.5 – 1.0        |
| Engineered polymer bush (filled, dry)          | 20 – 80               | 1 – 1.5         | 0.1 – 0.5        |
| Acetal (POM) or nylon, unfilled                | 7 – 10                | 1 – 3           | 0.05 – 0.1       |
| 3D-printed PLA, PETG or nylon running on steel | 2 – 5                 | 0.3             | 0.02 – 0.05      |

Running clearance for a metal bush is about 0.001 × the diameter plus
0.01 – 0.02 mm (H7 bore on an f7 shaft); polymer bushes need more, 0.05 –
0.1 mm on small diameters, because they swell and grow with heat. The
shaft should be harder than the bush and finished to Ra 0.2 – 0.8.
