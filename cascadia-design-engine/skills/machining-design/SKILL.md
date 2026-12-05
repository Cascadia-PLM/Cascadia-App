---
name: machining-design
description: >-
  Designing parts for CNC or manual milling, turning and drilling: corner
  radii, pocket and hole depths, wall thickness, threads, tool access and set-
  ups, workholding, standard tools and stock, cost drivers, and cutting data
  (speeds, feeds, power) by material. Use when a part is machined, when
  checking it can be made on the shop's machines, or when a procedure needs a
  machining sequence, speeds or feeds.
license: AGPL-3.0-or-later
metadata:
  domain: fabrication
  version: '1.0'
---

# Machining design

A machined part is cut from solid by rotating tools. What it costs is set
by how much material comes off, how many times the part is re-clamped, and
how many small or long tools are needed. Units: mm, m/min, mm/min, rpm, kW.

## Design rules for milled parts

**Internal corners.** A rotating cutter leaves its own radius in every
internal vertical corner.

- Make the corner radius at least a third of the pocket depth, and
  slightly larger than a standard cutter radius (3.2 or 3.5 mm for a 6 mm
  cutter) so the tool turns the corner without dwelling.
- One radius for all the internal corners of a part means one tool.
- Where a square part must fit into the pocket, relieve the corners with
  a drilled or milled dog-bone, or radius the mating part instead.
- Floor-to-wall corners: sharp (a flat end mill) or a small radius of
  0.5 – 1 mm (a bull-nose). A floor radius larger than the wall corner
  radius needs 3D surfacing; avoid.
- External corners can be sharp. Add a 0.2 – 0.5 mm chamfer to break the
  edge; chamfers are cheaper than external radii.

**Pockets and slots.**

| Feature                   | Good practice                   | Limit before cost climbs                       |
| ------------------------- | ------------------------------- | ---------------------------------------------- |
| Pocket depth              | Up to 3 × cutter diameter       | 4 × in metals, 6 × in plastics with long tools |
| Pocket depth to width     | Up to 2 : 1                     | 4 : 1                                          |
| Slot width                | A standard cutter size or wider | Under 2 mm is slow and fragile                 |
| Smallest internal feature | 3 mm cutter (1.5 mm radius)     | 1 mm cutter, shallow only                      |
| Wall thickness, metal     | 1.5 mm and up                   | 0.8 – 1 mm; thinner chatters and springs       |
| Wall thickness, plastic   | 2 mm and up                     | 1.5 mm                                         |
| Floor thickness           | 1.5 mm and up                   | 1 mm                                           |
| Tall thin walls or ribs   | Height up to 8 × thickness      | 12 ×                                           |

**Holes.**

- Use standard drill sizes: whole and half millimetres, plus tap-drill
  and clearance sizes. A non-standard diameter is milled or bored, at
  several times the cost.
- Depth up to 4 × diameter drills in one pass; 10 × is possible with
  pecking; beyond that is a special operation.
- Drilled blind holes have a conical bottom (118° or 140°). Dimension the
  full-diameter depth and allow the point; a flat bottom needs a second
  tool.
- Start and finish holes on faces square to the drill. A drill entering a
  slope or breaking out through a curved wall wanders or snaps.
- Keep a hole at least one diameter from an edge, and tapped holes at
  least 1.5 diameters.
- Precise holes are reamed or bored: say so with a tolerance class (H7)
  and leave the surrounding area accessible for the tool.

**Threads.**

- Tap-drill and depth rules are in the `fastener-selection` skill. Thread
  depth of 1.5 – 2 × diameter is enough; 3 × is the practical maximum.
- Prefer through-tapped holes. In blind holes leave unthreaded depth for
  the tap's lead and the chips.
- Threads below M2 and above M12 – M16 in small machines are better thread
  milled; ask before specifying.
- Add a chamfer or counterbore at the thread entry.

**Set-ups and access.**

- Count the directions features are cut from. A three-axis mill reaches
  one side per set-up: a part with features on the top and one side is two
  set-ups; all six faces is six. Each set-up adds cost and a little
  misalignment (0.02 – 0.05 mm) between the features cut in it and the
  rest.
- Put features that must align with each other on the same side, cut in
  the same set-up.
- No undercuts unless they suit a standard T-slot or dovetail cutter.
- Leave room for the tool holder: a feature at the bottom of a deep
  recess needs clearance around it of the holder diameter, not the cutter
  diameter.
- Give the part something to be held by: two parallel flat faces for a
  vice, at least 3 mm of grip, or tabs to be cut off afterwards. Thin,
  round or organic parts need soft jaws or fixtures — a cost to mention.

**Text and cosmetics.** Engraved text (recessed) is cheaper than raised.
Use a single-line font at least 3 mm high. Specify a finish only where it
matters; "as machined" with a uniform toolpath is the cheapest.

## Design rules for turned parts

- Turned features are round and concentric. Flats, cross holes and
  off-centre features need live tooling or a second operation on a mill.
- Length up to 3 × diameter turns unsupported from a chuck; up to 6 – 8 ×
  with a tailstock centre (leave a centre hole in the end); longer and
  thinner needs a steady rest.
- Internal corners take the tool nose radius: 0.4 or 0.8 mm standard.
  Where a mating part must seat against a shoulder, specify an undercut.
- Bores: depth up to 3 × diameter with a steel boring bar, 5 – 6 × with
  carbide. Minimum practical bored diameter about 6 mm; smaller is drilled
  and reamed.
- Threads need a relief groove at the end (width 2 – 3 × pitch, to the
  thread's root diameter) or a run-out.
- Grooves for retaining rings and O-rings take standard insert widths.
- Parting off leaves a pip or needs a second-side facing: say which end
  faces matter.
- Knurls, where specified, are raised: the diameter grows by about 0.3 –
  0.5 mm.

## What drives cost

In rough order: the number of set-ups; tight tolerances (anything under
± 0.05 mm) and fine finishes; deep pockets and small corner radii; thin
walls; the volume of material removed; hard or gummy materials (stainless
and titanium cost 2 – 4 × aluminium to cut); the stock itself. For one-off
parts, programming and set-up dominate: a simpler part saves more than a
cheaper material.

Start from stock: design the part's outside to a standard bar, plate or
extrusion size where one face can stay as supplied. Leave 1 – 2 mm to
clean up on faces that must be machined.

## Choosing the machine

| Part                                                     | Machine                                                     |
| -------------------------------------------------------- | ----------------------------------------------------------- |
| Prismatic, features from one to three sides              | 3-axis vertical mill                                        |
| Features on four sides or indexed angles                 | Mill with a 4th axis or a tombstone                         |
| Compound angles, impellers, deep organic shapes          | 5-axis mill                                                 |
| Round parts, shafts, bushes, threaded fittings           | Lathe; with live tooling for cross features                 |
| Flat parts cut from sheet, wood, plastic, thin aluminium | CNC router                                                  |
| Plates with only through-profiles and holes              | Laser or waterjet first, then machine the critical features |

## Cutting data

Spindle speed comes from the cutting speed the tool material stands in the
work material; feed comes from the chip thickness per tooth. Typical
starting values are in `references/cutting-data.md`. Run
`spindle-speed` for drills, reamers, taps and lathe work, and
`milling-speeds-and-feeds` for end mills, which also gives the removal rate
and the spindle power needed.

Small machines are limited by rigidity and spindle power long before the
tool is: on a benchtop or hobby-class mill, keep the catalogue cutting
speed but take a third to a half of the depth and width of cut.

## Calculations

- `spindle-speed` — spindle speed and feed rate from cutting speed,
  diameter and feed per revolution.
- `milling-speeds-and-feeds` — spindle speed, table feed, metal removal
  rate, spindle power and torque for an end mill.

## Applying this in a design

- **Toolset.** The machines available set the limits: travel, the number
  of axes, the smallest tool, spindle power. A part that needs a fourth
  set-up or a 5-axis machine the shop does not have should be redesigned
  or split into two parts.
- **Bill of materials.** Give the stock form and size the part is cut
  from, not only the alloy.
- **Part geometry.** Build the rules above into the model: corner radii,
  drill-point bottoms, standard hole sizes, thread reliefs. Model what the
  cutter will leave, not an idealised sharp-cornered shape.
- **Work instructions.** A machining procedure lists set-ups in order,
  what is held and located in each, the tools, and the speeds and feeds;
  it finishes critical features last and in one set-up.

## Sources

Design limits are common shop practice. Cutting speeds and feeds are
typical starting values of the kind published by tool manufacturers; the
tool maker's data for the specific cutter and coating takes precedence.
