---
name: fdm-print-design
description: >-
  Designing parts for FDM 3D printing (PLA, PETG, ABS, ASA, nylon, TPU): print
  orientation and layer strength, overhangs and supports, wall thickness and
  infill, clearances for printed fits, inserts and threads, snap fits,
  warping, slicer settings. Use when a part is made on an FDM printer, when
  printed parts must fit each other or bought parts, when a printed part
  carries load, or when a procedure covers printing.
license: AGPL-3.0-or-later
metadata:
  domain: fabrication
  version: '1.0'
---

# FDM print design

An FDM printer lays down a bead of molten plastic, layer on layer. Three
facts follow, and most of this skill is their consequences: the part is
weak between layers, every layer needs something beneath it, and the bead
has a fixed width. Units: mm; values assume a 0.4 mm nozzle and 0.2 mm
layers unless stated.

## Orientation comes first

Choose how the part sits on the bed before detailing it. Orientation
decides strength, surface quality, accuracy and support.

- **Strength.** Layers bond to each other at 40 – 70 % of the strength
  along a bead, and far less in fatigue or impact. Orient so that tension
  and bending stresses run **along** the layers, not across them. A hook,
  clip or cantilever printed standing up snaps at a layer line; printed
  lying down it bends.
- **Round holes and bores** are accurate and round with their axis
  vertical; horizontal holes come out slightly oval with a rough top.
- **The face on the bed** is flat and smooth (and takes the bed's
  texture); faces on supports are rough.
- **Minimise support.** Turn the part so overhangs face up, or split it.
- **Height costs time** and tall thin parts wobble: lay long parts down.

When orientation requirements conflict, split the part and join the pieces
(screws into heat-set inserts, dovetails, or adhesive with locating pegs),
each piece printed in its own best orientation.

## Overhangs, bridges and supports

| Feature                      | Prints without support if                                                                          |
| ---------------------------- | -------------------------------------------------------------------------------------------------- |
| Overhanging wall             | No more than 45° from vertical (50 – 60° with good cooling, PLA)                                   |
| Bridge between two supports  | Span up to 20 – 30 mm cleanly; up to 50 mm with sag                                                |
| Horizontal hole              | Diameter up to about 6 mm as a circle; above that use a teardrop or a flat-topped (roofed) profile |
| Bottom edge on the bed       | Chamfered 45° rather than filleted — a bottom fillet is a steep overhang                           |
| Top edge                     | Fillet or chamfer, either prints                                                                   |
| Unsupported cantilever ledge | Not at all: add a 45° chamfer under it or a sacrificial support rib                                |

Design supports out: 45° chamfers under ledges, teardrop holes, gussets
instead of flat overhangs, and counterbores on a downward face bridged with
a single sacrificial layer to be drilled through. Where support is
unavoidable, keep it off fits, threads and cosmetic faces.

## Walls, floors and infill

| Feature                              | Minimum                        | Recommended                                                  |
| ------------------------------------ | ------------------------------ | ------------------------------------------------------------ |
| Wall thickness                       | 0.8 mm (two beads)             | 1.2 mm (three beads); 1.6 – 2.4 mm for load                  |
| Wall as a multiple of bead width     | Whole multiples: 0.8, 1.2, 1.6 | Avoid 1.0 or 1.4, which leave a gap or a thin infill line    |
| Top and bottom thickness             | 0.6 mm (3 layers)              | 0.8 – 1.2 mm (4 – 6 layers)                                  |
| Smallest positive feature (pin, rib) | 0.8 mm; pins 2 mm diameter     | Pins 3 mm and up, or use a metal pin                         |
| Embossed or engraved text            | 0.4 mm line, 0.4 mm deep       | 0.6 mm line, 0.6 mm deep, 6 mm high, on a top or side face   |
| Internal fillet                      | 0.5 mm                         | 1 – 2 mm at every loaded internal corner                     |
| Infill                               | 10 – 15 % for shape only       | 20 – 30 % general; 40 – 60 % around fasteners and under load |

Strength comes from the walls, not the infill: going from two to four
perimeters adds far more bending strength than doubling the infill. Put
material where the stress is — more perimeters, local solid regions around
holes and inserts — rather than raising infill everywhere. For a part that
is highly loaded throughout, use 4 – 6 perimeters and 40 % gyroid or cubic
infill; 100 % infill adds weight, time and warping for little gain.

## Fits and clearances

A printed hole comes out smaller than drawn (the bead is squeezed inward
and the perimeter shrinks) and outside dimensions slightly larger. Build
the clearance into the model.

| Fit wanted                                            | Diametral (total) clearance to model |
| ----------------------------------------------------- | ------------------------------------ |
| Press fit (parts stay together, assembled with force) | 0.0 – 0.1 mm                         |
| Snug, push together by hand, no play                  | 0.2 mm                               |
| Sliding or easy assembly                              | 0.3 mm                               |
| Loose, free running, or prints assembled in place     | 0.4 – 0.5 mm                         |

For a bought metal part in a printed hole:

| Part                                  | Model the hole at                                         |
| ------------------------------------- | --------------------------------------------------------- |
| Screw clearance hole                  | ISO normal clearance + 0.2 mm (M3: 3.6, M4: 4.7, M5: 5.7) |
| Ball bearing outer ring, retained fit | Bearing OD + 0.1 mm, with a cap, lip or adhesive          |
| Dowel pin or shaft, press             | Pin diameter − 0.05 to + 0.05 mm; ream for accuracy       |
| Shaft, running in the plastic         | Shaft diameter + 0.3 – 0.4 mm                             |
| Magnet, press                         | Magnet diameter + 0.1 mm                                  |
| Hex nut pocket                        | Across flats + 0.2 mm                                     |

- Vertical holes under about 10 mm print 0.1 – 0.3 mm undersize: the
  figures above allow for it. Where a hole must be accurate, print it
  0.3 mm under and drill or ream it.
- Add a 0.4 – 0.5 mm × 45° chamfer to the bottom edge of anything that
  must fit: the first layer squashes outward ("elephant's foot").
- Overall accuracy is about ± 0.2 mm, or ± 0.3 % on long dimensions.
  Shrinkage on cooling is 0.2 – 0.5 % for PLA and PETG, 0.7 – 1 % for ABS
  and ASA, 1 – 2 % for nylon.
- Printers differ. For a critical fit, print a small test piece first and
  adjust; a procedure should say so.

## Fasteners in printed parts

In order of preference for a joint that is opened more than a few times:
heat-set brass inserts, captive nuts, then thread-forming screws. Hole
sizes, boss dimensions and installation notes are in the
`fastener-selection` skill (`references/threads-in-plastics.md`).

- Put solid material around every fastener: at least four perimeters
  around a hole, or a modifier region of 100 % infill.
- Never rely on a screw's preload through printed plastic to stay tight:
  it creeps. Use washers, and for joints that must stay tight clamp metal
  to metal through a sleeve.
- Printed threads: M6 and coarser, axis vertical, with 0.2 – 0.3 mm
  clearance; below that, tap or insert.

## Strength of printed parts

Use the filament properties in the `engineering-materials` skill
(`references/plastics.md`) with these reductions:

| Direction of stress                      | Design strength, fraction of the filament's tensile strength |
| ---------------------------------------- | ------------------------------------------------------------ |
| Along the layers, solid or well-walled   | 0.7 – 0.9                                                    |
| Across the layers (pulling layers apart) | 0.4 – 0.6, and avoid for anything sustained or cyclic        |
| Steady load held for weeks               | A quarter of the short-term value: plastics creep            |

Apply a factor of safety of at least 3 on top for short-term loads.
Stiffness in the plane of the layers is 70 – 90 % of the filament's
modulus for a well-walled part. Temperature matters more than for any
metal: PLA softens at 55 °C (a parked car, a motor mount) and PETG at
75 °C.

Shape for strength: generous fillets at every internal corner (1 – 2 mm);
ribs and gussets rather than thick solid sections; thickness in the
direction of bending; no sharp notch on a layer line.

## Snap fits

A cantilever hook that flexes on assembly must stay under the strain the
material allows. Run `snap-fit-cantilever`.

| Filament      | Allowable strain, assembled once | Assembled repeatedly |
| ------------- | -------------------------------- | -------------------- |
| PLA           | 1.5 %                            | 1 %                  |
| PETG          | 2.5 %                            | 1.5 %                |
| ABS, ASA      | 2.5 %                            | 1.5 %                |
| Nylon         | 4 %                              | 2.5 %                |
| Polycarbonate | 2.5 %                            | 1.5 %                |

- Print the hook lying flat so the layers run along its length. A hook
  printed standing up breaks at the root on first use.
- Taper the hook to half its thickness at the tip, or keep it long and
  thin: length at least 5 × thickness.
- Radius the root at 0.5 × the thickness or more.
- Give the mating part a stop so the hook cannot be bent past its limit.

## Warping and large parts

- Long flat bases lift at the corners, worst in ABS, ASA, nylon and
  polycarbonate. Round the corners of the footprint, avoid large solid
  slabs, and split parts longer than about 200 mm in those materials.
- Thick solid sections sink and warp: core them out to a uniform wall.
- A part larger than the printer is split along a plane with locating
  features (pegs and sockets with 0.2 mm clearance, or dovetails) and
  bolted or bonded. Put the split away from the highest stress and where
  each piece gets a flat face on the bed.

## Reference files

- `references/materials-and-settings.md` — filament selection, printing
  temperatures, and the slicer settings a work instruction should state.

## Calculations

- `snap-fit-cantilever` — allowable deflection, deflection force and
  assembly force of a straight cantilever snap hook.

## Applying this in a design

- **Toolset.** The printer's build volume, nozzle size, enclosure and
  maximum temperatures decide which materials and part sizes are possible.
- **Bill of materials.** A printed part's line names the filament and
  colour. Inserts, nuts, magnets and pins fitted into it are their own
  lines.
- **Part geometry.** Decide the print orientation first and say what it
  is. Model clearances, teardrop holes, chamfers and insert bosses into
  the geometry; do not leave them to the slicer. Keep walls at whole
  multiples of the bead width.
- **Simulation.** Check loaded printed parts with the reduced strengths
  above, and treat any stress across the layers as the governing case.
- **Work instructions.** State orientation on the bed, material, layer
  height, perimeters, infill, supports, and post-processing: support
  removal, drilling or reaming, insert installation with iron temperature.

## Sources

Clearances, overhang limits and wall rules are common practice for desktop
FDM printers with a 0.4 mm nozzle; they shift with the machine, the
material and the slicer. The snap-fit relations are the standard
cantilever-beam formulas published by plastics manufacturers for snap-fit
design.
