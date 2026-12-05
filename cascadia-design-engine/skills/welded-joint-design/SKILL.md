---
name: welded-joint-design
description: >-
  Designing welded joints and fabrications in steel, stainless steel and
  aluminium: weld or bolt, process and joint type, sizing fillet welds and
  weld groups, minimum sizes, stitch welds, distortion, fatigue, access, and
  what welding does to the base metal. Use when a design has a welded frame,
  bracket, base or tank, when a load passes through a weld, or when a
  fabrication procedure or weld call-out is needed.
license: AGPL-3.0-or-later
metadata:
  domain: fabrication
  version: '1.0'
---

# Welded joint design

Welding joins parts by melting them together. It makes rigid, permanent,
inexpensive structures out of stock sections and plate, and it brings heat
distortion, a rough tolerance and a metallurgical notch at every weld toe.
Design for all four. Units: mm, N, MPa.

## Weld or something else?

| Prefer                 | When                                                                                                            |
| ---------------------- | --------------------------------------------------------------------------------------------------------------- |
| Welding                | Permanent frames and bases from sections and plate; sealed tanks; low quantities; stiffness matters             |
| Bolting                | The joint must come apart, be adjusted or shipped flat; dissimilar or heat-treated materials; precise alignment |
| Bending from one sheet | Thin material: a bend is cheaper, straighter and stronger than a welded corner                                  |
| Machining from solid   | Small parts needing accuracy everywhere                                                                         |
| Weld, then machine     | Large parts with a few accurate faces: leave 3 – 5 mm of stock on them                                          |

## Process

| Process                 | Materials                   | Thickness            | Notes                                                                 |
| ----------------------- | --------------------------- | -------------------- | --------------------------------------------------------------------- |
| MIG / MAG (GMAW)        | Steel, stainless, aluminium | 1 mm and up          | Fast, the workshop default for steel frames                           |
| TIG (GTAW)              | All weldable metals         | 0.5 – 6 mm           | Slow, precise, clean: thin sheet, stainless, aluminium, visible welds |
| Stick (SMAW)            | Steel, stainless            | 3 mm and up          | Site work, thick sections; no gas needed                              |
| Flux-cored (FCAW)       | Steel                       | 3 mm and up          | Outdoors, heavy fabrication                                           |
| Resistance spot welding | Steel and stainless sheet   | 0.5 – 3 mm per sheet | Lap joints in sheet; needs a flange 10 – 12 mm wide                   |
| Laser welding           | Steel, stainless, aluminium | 0.5 – 6 mm           | Low distortion; needs tight fit-up (gaps under 0.1 – 0.2 mm)          |

## What welds

| Material                                                     | Weldability                                                                                                       |
| ------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------- |
| Low-carbon and structural steel (S235, S355, A36, 1018)      | Excellent; no precautions under about 25 mm                                                                       |
| Medium-carbon and alloy steel (1045, 4140)                   | Needs preheat (150 – 300 °C) and slow cooling, or it cracks beside the weld                                       |
| Free-machining steels (12L14, 303 stainless, 2011 aluminium) | Do not weld                                                                                                       |
| Stainless 304, 316                                           | Excellent with matching filler; distorts about 50 % more than carbon steel; use L grades if it will see corrosion |
| Aluminium 5052, 5083, 6061, 6082                             | Good with TIG or pulsed MIG. 6061-T6 loses its temper: yield beside the weld falls from 276 to about 105 MPa      |
| Aluminium 2024, 7075                                         | Do not weld                                                                                                       |
| Cast iron                                                    | Repair only, with nickel filler and preheat                                                                       |
| Galvanised steel                                             | Grind the zinc off the joint first; fumes are hazardous                                                           |
| Dissimilar: steel to stainless                               | Possible with 309 filler                                                                                          |
| Dissimilar: steel to aluminium                               | Not by fusion welding: bolt                                                                                       |

## Joint types

- **Fillet weld** (a triangular bead in the corner of a T or lap joint):
  no edge preparation, tolerant of fit-up, used for about 80 % of all
  welds. Design with these unless there is a reason not to.
- **Butt (groove) weld**: plates in one plane. Full-penetration butt
  welds develop the full strength of the plate. Square edges up to 3 mm
  welded from one side or 6 mm from both; a V or bevel preparation above
  that.
- **Lap joint**: fillet both ends of the overlap; overlap at least 5 × the
  thinner plate and 25 mm.
- **Corner and edge joints**: for sheet and boxes; an outside corner laid
  half-open gives a fillet-like weld with easy access.
- **Plug and slot welds**: fill a hole in the top plate to join it to the
  one beneath; for holding only.

Put welds where the stress is low and in shear rather than tension. Never
ask a single-sided fillet to resist bending that opens its root.

## Sizing a fillet weld

A fillet weld is sized by its **leg** `z` (the side of the triangle) and
fails in shear across its **throat** `a = 0.707 × z`. Whatever the
direction of the load, the design stress is the load divided by the throat
area (throat × length), compared with an allowable shear stress.

| Filler metal                                   | Tensile strength (MPa) | Allowable on the throat (MPa) | Allowable load per mm of weld, per mm of leg (N/mm²) |
| ---------------------------------------------- | ---------------------- | ----------------------------- | ---------------------------------------------------- |
| E60 / ER60 class steel electrodes              | 414                    | 124                           | 88                                                   |
| E70 / ER70S class (the default for mild steel) | 482                    | 145                           | 102                                                  |
| 308L / 316L stainless filler                   | 520 – 550              | 155                           | 110                                                  |
| 4043 aluminium filler on 6061                  | —                      | 40                            | 28                                                   |
| 5356 aluminium filler on 5xxx and 6061         | —                      | 60                            | 42                                                   |

The steel values are 0.30 × the electrode's tensile strength, the usual
allowable-stress rule for static loading. So a 6 mm E70 fillet carries
about 610 N per millimetre of length. The base metal beside the weld must
also carry the load: shear on the leg face at 0.4 × its yield strength.

Procedure:

1. Find the force on the weld. For a simple joint in shear or tension it
   is the load; run `fillet-weld-capacity`.
2. Where the load is offset and puts bending or torsion on the weld
   group, treat the weld as a line and find the force per millimetre at
   the worst point; run `fillet-weld-group` for a rectangular pattern, or
   use the line properties in `references/weld-sizing.md`.
3. Compare with the minimum and maximum sizes below; the minimum often
   governs.
4. Do not over-weld. Doubling the leg quadruples the weld metal, the cost
   and the distortion for twice the strength. A longer weld of the right
   size is better than a short fat one.

| Thickness of the thicker part joined (mm) | Minimum fillet leg (mm) |
| ----------------------------------------- | ----------------------- |
| Up to 6                                   | 3                       |
| 6 – 12                                    | 5                       |
| 12 – 20                                   | 6                       |
| Over 20                                   | 8                       |

- The leg need not exceed the thickness of the thinner part.
- Along the edge of a plate, the largest fillet is the plate thickness
  for plate under 6 mm and the thickness less 2 mm above that.
- A fillet on **both** sides of a plate, each with a leg of 0.75 × the
  plate thickness, is as strong as the plate (mild steel, E70). Anything
  larger is wasted.
- The largest fillet laid in a single pass is about 8 mm; larger needs
  several passes and costs disproportionately.
- **Intermittent (stitch) welds**: where a continuous weld of the minimum
  size is stronger than needed, weld in stitches. Each stitch at least
  4 × the leg and 40 mm long; clear gap no more than 16 × the thinner
  plate (12 × in compression) and 300 mm. Not for fatigue-loaded,
  sealed or corrosion-exposed joints.

## Distortion

Weld metal shrinks as it cools and pulls the parts with it: about 1 mm
across each butt weld, an angular pull of 1 – 3° at each fillet, and bowing
along any weld that is off the neutral axis of the member.

- Use the smallest welds that carry the load, and stitch where possible.
- Balance welds about the neutral axis and weld alternately side to side.
- Tack and clamp in a fixture; weld from the centre outwards.
- Design self-locating joints (tabs and slots, steps, laser-cut notches)
  so the assembly is square before welding and needs less clamping.
- Thin sheet (under 2 mm) distorts badly: prefer spot welds, short
  stitches, or bends and rivets.
- Put accurate features in after welding, or bolt accurate parts onto the
  weldment. As-welded tolerance is about ± 1 mm in 500 (ISO 13920-B).
- Stress-relieve (about 600 °C for steel) before machining a weldment
  that must hold tight tolerances.

## Fatigue

A weld toe is a sharp notch with tensile residual stress. Under cyclic
load, welded joints fail at stress ranges far below the base metal's
endurance limit, and a stronger steel does not help.

| Detail                                                | Stress range for long life (about 2 million cycles), MPa |
| ----------------------------------------------------- | -------------------------------------------------------- |
| Plain plate, no weld                                  | 160                                                      |
| Full-penetration butt weld, ground flush              | 110                                                      |
| Butt weld, as welded                                  | 80 – 90                                                  |
| Fillet-welded attachment or cover plate end           | 50 – 70                                                  |
| Load-carrying fillet weld, failure through the throat | 35 – 45                                                  |

Keep welds out of the most highly stressed cyclic regions, avoid welded
attachments on tension flanges, make transitions gradual, and use
continuous rather than intermittent welds. For anything where fatigue is
the governing case, design to a fatigue code (EN 1993-1-9, BS 7608, AWS
D1.1) rather than these round figures.

## Access and detailing

- The torch needs line of sight and room: about 40 mm clearance and an
  approach angle of 45° to the joint for MIG; more for stick.
- Welds inside closed boxes and narrow channels cannot be made: leave one
  side open, or use plug welds.
- Sealed hollow sections need a vent hole if they will be galvanised or
  heated.
- Keep welds 2 × the plate thickness clear of bends, and clear of
  machined faces, threads and bearing seats, which the heat distorts.
- Cope or notch intersecting members so the weld runs along a fitted
  edge, with gaps under 1 – 2 mm.
- A weld call-out states the type, the leg size, the length (or all
  round) and the side: "6 mm fillet, both sides, continuous".

## Reference files

- `references/weld-sizing.md` — properties of weld groups treated as
  lines, butt-weld preparations and symbols.

## Calculations

- `fillet-weld-capacity` — throat, allowable load per millimetre and
  total capacity of a fillet weld, with the stress and factor under a
  given load.
- `fillet-weld-group` — worst force per millimetre on a rectangular
  all-round weld under shear, bending and torsion, and the leg size
  needed.

## Applying this in a design

- **Toolset.** The welding processes on hand decide materials and
  thicknesses: a MIG set welds steel frames; aluminium and thin stainless
  want TIG.
- **Bill of materials.** A weldment is one part made from several cut
  pieces: list the stock sections and plate with cut lengths, and the
  weldment as the assembly that consumes them. Filler and gas are
  consumables, not BOM lines.
- **Part geometry.** Model the pieces with their fit-up — copes, tabs,
  root gaps — and state each weld's size and extent in the notes. Leave
  machining stock where faces are finished after welding.
- **Simulation.** Check the worst weld with the calculations here and the
  members with `beam-stress-and-deflection`. Use as-welded strength for
  aluminium.
- **Work instructions.** Cut and prepare, fit and tack in a stated order
  with the fixture and check dimensions, weld in a balanced sequence,
  inspect (visual; dye penetrant for critical welds), then straighten,
  stress-relieve, machine and finish.

## Sources

The allowable shear stress on the throat (0.30 × electrode tensile
strength), minimum fillet sizes and intermittent-weld limits follow the
allowable-stress provisions of AWS D1.1 for statically loaded structures.
Treating a weld group as a line follows the long-established method
published by the Lincoln Electric Company (Blodgett). Aluminium values
follow the Aluminum Design Manual. Fatigue figures are rounded from the
detail categories of EN 1993-1-9. Structures covered by a building or
pressure code must be designed to that code.
