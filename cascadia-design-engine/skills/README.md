# Design engine skills

Each folder here is a **skill**: a piece of engineering know-how the design
engine's AI can pull in when a task calls for it — how to choose a fastener,
how to size a shaft, what a press brake can and cannot bend. They are plain
markdown in the open [Agent Skills](https://agentskills.io) layout, so the
same folders work in any AI tool that reads that format.

These are the skills that ship with Cascadia. An organisation adds its own
— its machines, its preferred parts, its design rules — in a directory of
its own, without touching this one. How skills are found, loaded and
written is documented in
[`docs/features/design-engine-skills.md`](../../docs/features/design-engine-skills.md).

## What is here

| Skill                        | Covers                                                                             |
| ---------------------------- | ---------------------------------------------------------------------------------- |
| `fastener-selection`         | Screw type, size, length, class, washers, locking; hole sizes; threads in plastics |
| `bolted-joint-analysis`      | Preload and torque, tension and shear joints, thread stripping, bolt patterns      |
| `limits-and-fits`            | ISO 286 fits and tolerance grades, press and shrink fits                           |
| `shaft-and-key-design`       | Shaft sizing for static load and fatigue, keys, set screws, retaining rings        |
| `rolling-bearing-selection`  | Bearing type, life, seats and fits, seals; plain bushes                            |
| `beam-stress-and-deflection` | Bending stress and deflection, section properties, column buckling                 |
| `engineering-materials`      | Choosing metals and plastics; property tables; corrosion, finishes                 |
| `tolerance-analysis`         | General tolerances, process capability, stack-ups                                  |
| `machining-design`           | Design rules for milled and turned parts; speeds and feeds                         |
| `sheet-metal-design`         | Bends, flat patterns, hole distances, cutting processes, sheet fasteners           |
| `fdm-print-design`           | Orientation, overhangs, walls, printed fits, snap fits, slicer settings            |
| `welded-joint-design`        | Joint and process choice, fillet weld sizing, distortion, fatigue                  |

## Layout of a skill

```
fastener-selection/
├── SKILL.md              What the skill is for, and the guidance itself
├── references/           Tables and detail, read only when needed
│   └── metric-threads.md
└── calculations/         Formulas the engine can run
    └── bolt-preload-and-torque.md
```

`_template/` is a starting point for a new skill. Folders whose names begin
with `_` or `.` are not loaded.

## About the engineering data

The text, tables and formulas here were written for this project. Values
come from the public standards named in each skill (ISO, ASME, DIN, AWS and
others), from the underlying physics, or are typical figures of the kind
published in suppliers' data sheets, and are marked as typical where that is
so. The thread and tolerance-grade tables are checked against their defining
formulas by the test suite, and every calculation carries worked examples
that are re-run each time the skills are loaded.

They are an aid to preliminary design, not a substitute for the governing
standard, a supplier's certified data or the judgement of a qualified
engineer. Anything safety-critical or code-governed must be verified against
the current edition of the applicable standard.

Do not add text or tables copied from a handbook, textbook, standard or
catalogue that you do not have the right to redistribute. Facts and formulas
can be restated in your own words and laid out in your own tables;
a publisher's wording, selection and arrangement cannot be reproduced here.
An organisation's private skills directory is governed by whatever licences
that organisation holds.

Everything in this directory is licensed AGPL-3.0-or-later, like the rest
of the repository.
