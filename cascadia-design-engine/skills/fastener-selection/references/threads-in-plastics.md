# Threads in plastics and 3D-printed parts

A screw driven straight into a tapped plastic hole holds for a few
assembly cycles at best. Choose by how often the joint is opened and how
much it carries.

| Method                             | Reuse               | Strength | Use it for                                         |
| ---------------------------------- | ------------------- | -------- | -------------------------------------------------- |
| Heat-set brass insert              | Many cycles         | High     | The default for printed and moulded thermoplastics |
| Press-in or expansion insert       | Many cycles         | Medium   | Thermosets, or where heat is not available         |
| Captive nut in a pocket            | Many cycles         | High     | Printed parts with room for a hex or square pocket |
| Through-bolt and nut, with washers | Many cycles         | Highest  | Structural joints between plastic parts            |
| Thread-forming screw for plastics  | About 5 – 10 cycles | Medium   | Moulded housings, low cost, rarely opened          |
| Tapped or printed thread           | A few cycles        | Low      | Prototypes, light covers; M6 and larger only       |

## Heat-set inserts

Hole sizes below are typical of tapered brass inserts for thermoplastics.
Makers differ by a few tenths of a millimetre: use the maker's drawing where
the insert is known, and name the insert in the BOM.

| Thread | Hole dia (mm) | Typical insert length (mm) | Minimum boss outside dia (mm) |
| ------ | ------------- | -------------------------- | ----------------------------- |
| M2     | 3.2           | 3.0 – 4.0                  | 6.5                           |
| M2.5   | 4.0           | 4.0 – 5.7                  | 8.0                           |
| M3     | 4.0           | 4.0 – 5.7                  | 8.0                           |
| M4     | 5.6           | 6.0 – 8.0                  | 11.0                          |
| M5     | 6.4           | 7.0 – 9.5                  | 13.0                          |
| M6     | 8.0           | 9.0 – 12.7                 | 16.0                          |

- Hole depth: insert length plus 1 mm, so displaced plastic has somewhere
  to go. Do not let the screw bottom in the hole.
- Boss outside diameter: at least twice the hole diameter.
- Install from the side the screw enters, so tightening pulls the insert
  against solid material rather than out of the part. Where the load tries
  to pull the insert out, put it in from the far side with a flange.
- In a printed part, give the hole at least four perimeters (about 1.6 mm
  of solid wall at a 0.4 mm nozzle) so the insert melts into solid
  material, not infill. Print the hole axis vertical where possible.
- Suitable for PLA, PETG, ABS, ASA, nylon and polycarbonate. Not for
  thermosets or resin (SLA) prints, which do not remelt: use press-in or
  bonded inserts there.

## Captive nuts

- Hex pocket: across-flats size plus 0.2 mm, depth equal to nut height plus
  0.2 mm for a flush nut. Nut dimensions are in `metric-threads.md`.
- A side-entry slot for a square nut (DIN 562) is the easiest to print and
  cannot spin.
- Leave at least 2 mm of solid material behind the nut in the direction of
  the load.

## Thread-forming screws for plastics

Screws with a narrow 30° thread flank made for thermoplastics. The boss is
part of the fastener design:

| Feature                | Rule                                                                                           |
| ---------------------- | ---------------------------------------------------------------------------------------------- |
| Pilot hole diameter    | 0.80 × d (0.75 × d for soft plastics such as PP and PE, 0.85 × d for stiff or filled plastics) |
| Boss outside diameter  | 2.0 × d                                                                                        |
| Engagement             | 2.0 × d                                                                                        |
| Counterbore at the top | 1.05 × d diameter, 0.3 × d deep, to stop the boss cracking at the edge                         |

Ordinary sheet-metal (self-tapping) screws crack bosses; do not substitute
them.

## Printed and tapped threads

- Printed threads work from about M6 upward with the axis vertical and a
  layer height of 0.2 mm or less. Add 0.2 – 0.3 mm of diametral clearance
  to a printed internal thread, and chamfer the entry.
- Below M6, print the hole at tap-drill diameter with four perimeters and
  cut the thread with a tap, or use an insert.
- Give a tapped plastic thread at least 2.5 × d of engagement and do not
  expect it to hold a torque: tighten until seated and stop.

## Tightening

Plastic creeps, so preload in a plastic joint relaxes over days. Use a
washer or a flange head to spread the load, keep the clamped plastic under
about a third of its yield strength, and where the joint must stay tight put
a metal sleeve (a compression limiter) through the plastic so the screw
clamps metal on metal.
