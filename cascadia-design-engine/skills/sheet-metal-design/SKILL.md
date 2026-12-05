---
name: sheet-metal-design
description: >-
  Designing parts cut from sheet and bent on a press brake: material and
  thickness, bend radius, K-factor, bend allowance and flat pattern, minimum
  flange, hole-to-bend distances, reliefs, hems, sheet fasteners (rivet nuts,
  clinch hardware), laser, punch, plasma and waterjet limits, brake tonnage.
  Use when a part is laser cut, punched or bent, or when designing an
  enclosure, bracket, panel, chassis or guard from sheet.
license: AGPL-3.0-or-later
metadata:
  domain: fabrication
  version: '1.0'
---

# Sheet metal design

A sheet-metal part is a flat blank, cut to a profile and then bent. Design
it as that: one thickness throughout, every feature reachable by a 2D cut
and a straight bend. Units: mm, degrees, kN.

## Material and thickness

| Use                                                 | Material                            | Typical thickness |
| --------------------------------------------------- | ----------------------------------- | ----------------- |
| Enclosures, covers, light brackets                  | Cold-rolled steel (DC01 / CRS)      | 0.8 – 1.5 mm      |
| Structural brackets, machine guards, frames         | Cold- or hot-rolled steel           | 2 – 4 mm          |
| Base plates, heavy mounts                           | Hot-rolled steel plate (S235 / A36) | 5 – 10 mm         |
| Corrosion-resistant enclosures, outdoor             | Galvanised or zinc-coated steel     | 0.8 – 2 mm        |
| Food, medical, wet, cosmetic                        | Stainless 304 (316 near salt)       | 0.8 – 3 mm        |
| Lightweight panels and chassis                      | Aluminium 5052-H32                  | 1 – 3 mm          |
| Light structural, where it will not be bent tightly | Aluminium 6061-T6                   | 2 – 6 mm          |

- Use one thickness per part and as few different thicknesses per product
  as possible.
- 6061-T6 cracks when bent to a tight radius: use 5052-H32 for bent
  aluminium parts, or allow an inside radius of 2 – 3 × thickness.
- Bending across the grain (bend line perpendicular to the rolling
  direction) allows a tighter radius than bending along it.
- Stock thicknesses and the gauge system are in
  `references/gauges-and-bending.md`. Specify thickness in millimetres or
  decimal inches; gauge numbers mean different thicknesses for steel,
  stainless and aluminium.

## Bends

**Inside radius.** Use an inside radius equal to the thickness for steel
and 5052 aluminium. That is the default most shops tool for and the value
their bend tables assume. In air bending the radius is set by the die
opening, not the punch: about 16 % of the die width for mild steel, so
with the usual die of 8 × thickness the radius comes out close to the
thickness whatever is drawn.

| Material                   | Minimum inside radius                         |
| -------------------------- | --------------------------------------------- |
| Mild steel, cold rolled    | 1 × thickness (0.5 × possible in thin gauges) |
| Stainless 304              | 1 – 1.5 × thickness                           |
| Aluminium 5052-H32         | 1 × thickness                                 |
| Aluminium 6061-T6          | 2 – 3 × thickness                             |
| Hot-rolled plate over 6 mm | 1.5 – 2 × thickness                           |

Use the same radius for every bend in a part.

**Minimum flange.** The flange must reach across the die opening:
at least 0.7 × the die width, which is about 6 × thickness measured on the
outside. Shorter flanges slip into the die. Design for 6 × thickness plus
the bend radius; 4 × thickness is the absolute minimum with a narrow die,
at higher tonnage and more marking.

**Bend angle.** 90° bends are the cheapest. Acute bends (past 90°) need
special tooling beyond about 30° inside angle; hems are two operations.
Angle tolerance ± 1°, and springback (1 – 3° for mild steel, 2 – 5° for
stainless and hard aluminium) is the shop's to compensate.

**Flat pattern.** Metal on the inside of a bend compresses and on the
outside stretches; the line that keeps its length (the neutral axis) lies
at a fraction `K` of the thickness from the inside face. Run
`bend-allowance` for the developed length. Typical K-factors for air
bending:

| Inside radius relative to thickness | K-factor |
| ----------------------------------- | -------- |
| Under 1 ×                           | 0.33     |
| 1 – 3 ×                             | 0.40     |
| Over 3 ×                            | 0.50     |

Soft aluminium runs slightly lower, stainless slightly higher. The shop's
own bend table for its tooling is better than any general value: where the
shop will unfold the part itself, send the 3D model with the inside radius
and let it apply its own deductions.

## Features near bends

| Feature                                        | Minimum distance                                                                  |
| ---------------------------------------------- | --------------------------------------------------------------------------------- |
| Hole edge to bend line                         | 2 × thickness + bend radius (2.5 × + radius to keep the hole round)               |
| Slot (long side parallel to bend) to bend line | 4 × thickness + bend radius                                                       |
| Hole edge to part edge                         | 1 × thickness (2 × for loaded holes; 1.5 × the diameter for fasteners)            |
| Hole to hole, edge to edge                     | 2 × thickness                                                                     |
| Hole diameter                                  | At least the thickness (laser); at least 1.2 × (punch)                            |
| Slot or tab width                              | At least the thickness; 1.5 × for anything loaded                                 |
| Countersink                                    | Sheet at least 1.5 × the countersink depth; otherwise dimple or use a button head |

A hole that must sit closer to a bend than this is cut after bending, or
the bend is relieved with a slot along the bend line under the hole.

**Bend relief.** Where a bend stops partway across a part, or meets the
edge of another flange, cut a relief notch so the metal does not tear:
width at least the thickness (and at least 1.5 mm for the laser), depth to
the bend radius plus the thickness beyond the bend line. Corner reliefs
where two bends meet: a round or square cut-out centred on the
intersection of the bend lines, at least 2 × thickness across.

**Hems** (edge folded flat on itself) stiffen and make a safe edge: allow
a flange of 4 × thickness, open hem inside diameter at least the thickness
for aluminium and stainless.

**Stiffness.** A flat panel is floppy. A 10 – 15 mm return flange on each
edge, a bead, or a break across the panel stiffens it far more than the
next thickness up.

## Bend sequence and tool access

- Every bend must be reachable by a straight punch with the part clear of
  the machine. A U-channel is limited to a depth of about its width; a
  closed box section cannot be bent from one piece without special
  tooling.
- Flanges bent towards each other collide with the punch: leave the
  channel width at least 1.5 × the flange height, or use a gooseneck
  punch.
- The back gauge needs a straight edge parallel to the bend to locate
  from.
- Maximum bend length is the brake's bed length. For thick or long
  bends, check `press-brake-tonnage` against its capacity.
- Keep the number of bends and the number of times the part is turned
  over small: each is a handling step and adds ± 0.25 mm.

## Cutting processes

| Process      | Thickness (steel) | Kerf         | Edge and accuracy                        | Notes                                                                        |
| ------------ | ----------------- | ------------ | ---------------------------------------- | ---------------------------------------------------------------------------- |
| Fibre laser  | 0.5 – 20 mm       | 0.1 – 0.3 mm | Clean, square, ± 0.1 mm                  | The default. Small heat-affected edge; reflective metals need a fibre source |
| Turret punch | 0.5 – 6 mm        | —            | ± 0.1 mm; slight burr and roll-over      | Fast for many holes and louvres; shapes limited to the tools held            |
| Waterjet     | Up to 100 mm+     | 0.8 – 1.2 mm | ± 0.15 mm, slight taper, no heat         | Any material; slower and dearer than laser                                   |
| Plasma       | 1 – 50 mm         | 1.5 – 3 mm   | ± 0.5 – 1 mm, bevelled and hardened edge | Cheap for thick plate; holes at least 1.5 × thickness                        |
| Shear        | Up to 6 – 10 mm   | —            | Straight cuts only, ± 0.25 mm            | Cheapest for rectangles                                                      |

Laser details: inside corners get a radius of about half the kerf (design
sharp corners as 0.2 – 0.5 mm radius); the smallest hole is about the
sheet thickness; slots for tabs are the tab thickness plus 0.1 – 0.2 mm;
pierce points leave a mark, kept off finished edges by a lead-in.

## Joining sheet metal

| Method                                | Sheet thickness           | Notes                                                                                                                          |
| ------------------------------------- | ------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Self-clinching nuts, studs, standoffs | 0.8 mm and up             | Pressed in flat, before bending; sheet must be softer than the fastener; keep 1.5 × the fastener diameter from edges and bends |
| Rivet nuts (blind threaded inserts)   | 0.5 – 6 mm                | Fitted from one side, after finishing; needs a hex or keyed hole to resist spin-out under torque                               |
| Blind (pop) rivets                    | Total grip 1 – 12 mm      | Hole 0.1 mm over rivet diameter; pitch 3 – 6 × diameter                                                                        |
| Thread-forming screws                 | 0.6 – 3 mm                | Extruded (flanged) hole gives 2 – 3 threads in thin sheet                                                                      |
| Tapped hole in the sheet              | 2.5 mm and up for M4 – M5 | Needs at least 3 full threads: thickness at least 3 × the pitch                                                                |
| Spot welding                          | 0.5 – 3 mm, steel         | Flange at least 10 – 12 mm wide for the electrodes                                                                             |
| MIG / TIG welding                     | 1 mm and up               | Distorts thin sheet: stitch weld, or use tabs and slots to locate; see `welded-joint-design`                                   |
| Tab and slot, with weld or twist      | Any                       | Self-locating assemblies; slot = thickness + 0.1 – 0.2 mm                                                                      |

## Reference files

- `references/gauges-and-bending.md` — gauge-to-thickness tables, stock
  sizes, air-bending die selection and springback.

## Calculations

- `bend-allowance` — bend allowance, outside setback, bend deduction and
  flat length of a part with one bend.
- `press-brake-tonnage` — force to air-bend a given length of sheet, and
  the die opening and inside radius that go with it.

## Applying this in a design

- **Toolset.** The laser bed size, the brake's length and tonnage, and
  the dies on hand bound the part. A shop with only a box-and-pan brake is
  limited to about 1.5 mm steel and simple bends.
- **Bill of materials.** One line per sheet part, with material,
  thickness and finish; clinch hardware and rivet nuts as their own lines
  with quantities.
- **Part geometry.** Model the part folded, with constant thickness, real
  inside radii, reliefs and correct hole distances; it must unfold to one
  flat profile with no overlaps. State the inside radius and K-factor
  assumed.
- **Work instructions.** Cut, deburr, fit clinch hardware, bend in a stated
  order (inner and shorter flanges first), then weld, finish and fit rivet
  nuts.

## Sources

Bend allowance follows the neutral-axis model. Bend-radius, flange and
hole-distance limits and the K-factors are common press-brake practice for
air bending; gauge thicknesses follow the Manufacturers' Standard Gauge
for steel and the Brown & Sharpe gauge for aluminium. A given shop's
tooling and bend tables take precedence.
