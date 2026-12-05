---
name: fastener-selection
description: >-
  Choosing threaded fasteners and the holes for them: screw type, head, size,
  length, thread engagement, property class, washers, locking; clearance,
  tapped, counterbored and countersunk holes; inserts and threads in plastics;
  metric and inch. Use when adding screws, nuts, washers or inserts to a BOM,
  when sizing their holes in a part, or when a procedure names a screw, a
  drill or a torque. For joint strength see bolted-joint-analysis.
license: AGPL-3.0-or-later
metadata:
  domain: machine-design
  version: '1.0'
---

# Fastener selection

How to pick a threaded fastener, and how to size the features that receive it.
Work in one thread system per product: metric unless the product, its market
or the parts it mates with are inch.

## Choosing the fastener

**1. Prefer few sizes.** Pick the smallest set of thread sizes that carries
the loads and use each in as few lengths as will do. A product held together
with M3 and M5 only is cheaper to stock, assemble and service than one with
M3, M4, M5 and M6. Preferred metric sizes are M2, M2.5, M3, M4, M5, M6, M8,
M10, M12, M16, M20; avoid M7, M14, M18 and M22 unless a mating part dictates
them.

**2. Size by load, then by the parts.** A first size comes from the section
being clamped: the screw diameter is usually between the thickness of the
thinner clamped part and twice that. Confirm any joint that carries a real
load with the `bolted-joint-analysis` skill. For joints that only locate or
close a cover, the size is set by handling and by the wall available for a
thread, not by strength.

| Typical duty                                    | Usual size |
| ----------------------------------------------- | ---------- |
| Electronics, PCB mounting, small covers         | M2 – M3    |
| Hand-held product housings, light brackets      | M3 – M4    |
| Motor and gearbox mounts, machine guards        | M4 – M6    |
| Structural brackets, frames, linear rail mounts | M5 – M8    |
| Machine bases, lifting points, heavy weldments  | M10 – M20  |

**3. Head style.**

| Head                                       | Use it when                                                       | Watch for                                                                      |
| ------------------------------------------ | ----------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| Socket head cap (ISO 4762)                 | Default for machine parts; high preload; can sit in a counterbore | Tall head; needs a key from above                                              |
| Button head socket (ISO 7380)              | Low, smooth head on covers and guards                             | Small key: do not use where full preload is needed                             |
| Flat / countersunk (ISO 10642)             | Flush surface is required                                         | Self-centring: two or more fight each other and the hole pattern; weakest head |
| Hex head (ISO 4014 / 4017)                 | M8 and up, structural joints, wrench access from the side         | Needs wrench swing around the head                                             |
| Pan head, cross or Torx (ISO 7045 / 14583) | Sheet metal and plastic housings, low torque                      | Cross recess cams out; prefer Torx                                             |
| Set screw (ISO 4026 – 4029)                | Holding a hub or collar on a shaft, adjustment                    | Mars the shaft; add a flat                                                     |
| Shoulder screw (ISO 7379)                  | A pivot or a guided sliding fit                                   | Shoulder is the precision diameter, not the thread                             |

**4. Length.** Nominal length is measured from under the head (from the top
for countersunk). Choose it from the grip and the engagement:

- Into a nut: at least two full threads proud of the nut after tightening.
- Into a tapped hole, minimum thread engagement by the tapped material:

  | Tapped material                    | Minimum engagement                                            |
  | ---------------------------------- | ------------------------------------------------------------- |
  | Steel, stainless steel             | 1.0 × d                                                       |
  | Cast iron, brass, bronze           | 1.5 × d                                                       |
  | Aluminium alloys                   | 2.0 × d (1.5 × d if rarely removed)                           |
  | Magnesium, zinc die-cast           | 2.5 × d                                                       |
  | Thermoplastics, 3D-printed plastic | Use a threaded insert, or 2.5 × d with a thread-forming screw |

- Engagement beyond about 1.5 × d in steel adds no strength; the first few
  threads carry most of the load.
- Round the result up to a stocked length: 4, 5, 6, 8, 10, 12, 16, 20, 25,
  30, 35, 40, 45, 50, 55, 60, 70, 80, 90, 100 mm. Check a blind hole is deep
  enough for the chosen length plus the tap's run-out (see
  `references/metric-threads.md`).

**5. Strength class and material.**

| Situation                                    | Choose                                                                    |
| -------------------------------------------- | ------------------------------------------------------------------------- |
| General machine joints                       | Class 8.8 steel, zinc plated                                              |
| Socket head cap screws (the stocked default) | Class 12.9 alloy steel, black oxide                                       |
| High preload in a small size                 | Class 10.9 or 12.9                                                        |
| Outdoor, wet, food or medical                | A2-70 stainless (A4-70 or A4-80 near salt or chlorides)                   |
| Into aluminium outdoors                      | Stainless with an isolating washer or sealant, or zinc-flake coated steel |
| Covers, low load, cost-driven                | Class 4.8 or 5.8                                                          |

Stainless screws gall in stainless nuts and tapped holes: specify
anti-seize, or pair A2 with A4. Do not use class 12.9 where hydrogen
embrittlement is a risk (electroplated, or in a corrosive environment);
use 10.9 with a zinc-flake coating instead. Property class numbers and their
strengths are in `references/property-classes.md`.

**6. Coarse or fine thread.** Coarse is the default: stronger in soft
materials, quicker to assemble, less prone to cross-threading and galling.
Use fine pitch only for thin walls, for adjustment, or where vibration
loosening has been a problem and nothing else can be changed.

**7. Washers.** Use a plain washer under any head or nut bearing on a soft
material (aluminium, plastic, painted or slotted parts) or over an oversized
or slotted hole. A plain washer is not needed under a socket head cap screw
on steel. Split lock washers add almost nothing against vibration; do not
specify them as the locking method.

**8. Locking.** Preload is what keeps a joint tight, so a correctly
tightened joint with enough clamp length (grip of at least 3 × d where
possible) is the first measure. Where vibration, thermal cycling or safety
require more:

| Method                                     | Suits                                              | Limits                                            |
| ------------------------------------------ | -------------------------------------------------- | ------------------------------------------------- |
| Medium-strength threadlocker (anaerobic)   | General machine joints up to M20                   | Clean threads; about 150 °C; not on most plastics |
| Nylon-insert lock nut (ISO 7040 / 10511)   | Through-bolted joints                              | About 120 °C; replace after several uses          |
| All-metal prevailing-torque nut (ISO 7042) | Hot joints                                         | Damages plating on reuse                          |
| Wedge-locking washer pairs                 | Severe vibration, joints that are serviced         | Cost; needs a hard seat                           |
| Serrated flange screw or nut               | Sheet metal, painted parts not to be kept cosmetic | Marks the surface                                 |
| Lock wire, cotter pin and castle nut       | Safety-critical, inspection required               | Labour                                            |

## Sizing the holes

- **Clearance holes** follow ISO 273. Use the _normal_ series by default,
  _close_ only where the screw must locate the part (and then prefer dowel
  pins for location), _loose_ for long patterns, weldments and parts that
  are adjusted on assembly. Values: `references/metric-threads.md`.
- **Tapped holes**: tap drill is nominal diameter minus pitch. Drill a
  blind hole deeper than the full thread by the tap's lead, and keep at
  least one diameter of material between the bottom of the hole and the far
  wall. Keep wall thickness around a tapped hole at least 0.5 × d (1 × d
  in aluminium and plastics).
- **Counterbores** for socket head cap screws and **countersinks** for flat
  heads: `references/metric-threads.md`.
- **Edge distance**: hole centre at least 1.5 × d from a free edge (2 × d
  for loaded joints); spacing between holes at least 3 × d.
- **Slots** for adjustment: width equal to the normal clearance hole; put a
  washer over them.
- **Plastics and printed parts**: see
  `references/threads-in-plastics.md`.

Inch sizes — number and fractional threads, tap and clearance drills, SAE
grades — are in `references/inch-threads.md`.

## Tightening

State a torque for every joint that carries load. The
`bolted-joint-analysis` skill's `bolt-preload-and-torque` calculation gives
it from the thread, the property class and the lubrication. As an
order-of-magnitude check, class 8.8 screws tightened dry to 75 % of proof
load take about: M3 1.3 N·m, M4 3 N·m, M5 6 N·m, M6 10 N·m, M8 25 N·m,
M10 50 N·m, M12 88 N·m. Screws into plastic, into inserts, or holding
plastic parts take far less: tighten to the insert maker's figure, typically
a third of these or lower.

## Reference files

- `references/metric-threads.md` — ISO metric threads M1.6 – M24: pitch,
  tap drill, stress area, clearance holes, socket-head, nut and washer
  dimensions, counterbores, countersinks, fine pitches.
- `references/inch-threads.md` — Unified threads #2 – 3/4 in: tap drills,
  clearance drills, stress areas, SAE grades.
- `references/property-classes.md` — ISO 898-1 property classes, stainless
  classes, what the markings mean.
- `references/threads-in-plastics.md` — heat-set and press-in inserts,
  thread-forming screws, bosses, printed threads.

## Applying this in a design

- **Bill of materials.** Name a fastener so it can be bought: thread ×
  length, type and standard, class, finish — "M4 × 12 socket head cap
  screw, ISO 4762, class 12.9, black oxide". Give one BOM line per distinct
  fastener with the total quantity, and include the nuts, washers and
  inserts that go with it.
- **Part geometry.** Put the clearance hole in the part nearest the head
  and the thread in the part furthest from it. Model tapped holes at the
  tap-drill diameter and say in the part's notes what thread they take.
- **Assembly procedures.** Give the key or driver size, the torque, the
  tightening order for patterns (work across the pattern in two passes) and
  any threadlocker.

## Sources

Dimensions are those of the standards named in each table: ISO 261 and
ISO 724 (thread sizes and basic dimensions), ISO 273 (clearance holes),
ISO 4762, ISO 4032 and ISO 7089 (head, nut and washer dimensions), ISO 898-1
and ISO 3506-1 (mechanical properties), ASME B1.1 (Unified threads). Stress
areas and tap-drill sizes are computed from the thread geometry. Check the
current edition of the governing standard before releasing a drawing that
depends on a tabulated value.
