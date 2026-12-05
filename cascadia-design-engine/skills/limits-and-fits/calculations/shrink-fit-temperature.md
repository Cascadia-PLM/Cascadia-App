---
name: shrink-fit-temperature
description: >-
  Temperature to heat a hub to (or cool a shaft to) so an interference fit
  assembles freely, from the diameter, the largest interference and the
  expansion coefficient of the part being heated or cooled.
inputs:
  d:
    unit: mm
    description: Nominal diameter of the fit
    min: 1
    max: 5000
  interference:
    unit: µm
    description: Largest diametral interference of the fit
    min: 0
    max: 5000
  assembly_clearance:
    unit: µm
    description: Clearance wanted while assembling; 0 uses one thousandth of the diameter
    default: 0
    min: 0
  expansion:
    unit: µm/(m·K)
    description: Thermal expansion coefficient of the part heated or cooled — steel 12, stainless 17, aluminium 23.6, cast iron 11, brass 20
    default: 12
    min: 1
    max: 200
  ambient:
    unit: °C
    description: Temperature of the other part
    default: 20
    min: -50
    max: 100
outputs:
  temperature_change:
    unit: K
    description: Temperature difference needed between the parts
  hub_temperature:
    unit: °C
    description: Temperature to heat the hub to, if the hub is heated
  shaft_temperature:
    unit: °C
    description: Temperature to cool the shaft to, if the shaft is cooled instead
examples:
  - inputs: { d: 25, interference: 48 }
    expect:
      {
        temperature_change: 243.3,
        hub_temperature: 263.3,
        shaft_temperature: -223.3,
      }
---

# Shrink fit temperature

```calc
clearance = if(assembly_clearance > 0, assembly_clearance, d)
temperature_change = (interference + clearance) / (expansion * d / 1000)
hub_temperature = ambient + temperature_change
shaft_temperature = ambient - temperature_change
```

**Reading the result.** Dry ice reaches −78 °C and liquid nitrogen −196 °C:
a `shaft_temperature` below those cannot be reached by cooling alone, and
the fit needs the hub heated, or both. Heating above about 300 °C tempers
hardened steel and above 120 °C damages sealed bearings and their grease.
Parts cool in seconds on contact, so the clearance is a working allowance,
not a margin: have a stop for the hub to seat against.
