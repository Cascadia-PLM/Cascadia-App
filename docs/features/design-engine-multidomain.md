# Design Engine: Electronics, Firmware, Simulation and Correction

The [Collaborative Design Engine](./design-engine.md) designs more than
mechanical parts. A session whose BOM contains a circuit board gets that board
designed in KiCad; one with a firmware line gets the firmware written, built
and tested; and every session is offered a simulation stage that checks the
design against its requirements on three fronts — mechanical, electrical and
software — and, when a check fails, a bounded correction loop that feeds the
failure back into the design.

```
Toolset -> Requirements -> BOM
  -> Electronics   (only when the BOM has a board)
  -> CAD -> Assembly
  -> Firmware      (only when the BOM has a Software part)
  -> Simulation    (plan -> choose checks -> run -> correct)
  -> Materialization -> Complete
```

Electronics comes before mechanical CAD because the enclosure is designed
around the board: by the time a bracket or a case is modelled, the board has
real dimensions, mounting holes and connector positions. Firmware comes after
assembly because it depends on both the board (which pin does what) and the
mechanism (a gear ratio, a travel). Simulation comes last before
materialization so that what is committed to PLM is a design that has been
checked.

Nothing here writes to PLM. Every file these stages produce is staged against
the session ([Staged Files](./design-engine.md#staged-files)) and attached to
the items materialization creates.

## Which sessions visit which stage

`design-engine/stage-applicability.ts` registers three predicates with
`registerStageApplicability()`:

| Stage unit  | A session visits it when                                                  |
| ----------- | ------------------------------------------------------------------------- |
| Electronics | the BOM has a board assembly (`findBoardNodes`)                           |
| Firmware    | the BOM has a part with `partType: 'Software'` (`findSoftwareNodes`)      |
| Simulation  | the session has a BOM — always; the choice of checks is made in the stage |

The BOM prompt asks for each custom board as one assembly named
"`<function>` PCB Assembly" holding the bare PCB and the parts soldered to it,
and for each firmware image as a `Software` part. That convention is how the
stages find their work; there is no flag on the node.

## Electronics

`stages/electronics.ts` designs one board per board node, with the board agent
in `electronics/board-agent.ts`.

The agent is given the product, the requirements, the BOM around the board and
what the user has said, and submits a complete design through one tool call:

- a **circuit** — components (reference, value, KiCad symbol and footprint
  library ids) and nets;
- a **board** — outline, mounting holes, and the placement of every component
  whose position matters to the enclosure (connectors, LEDs, switches);
- the **supply rails** — each rail's source, what the source can deliver, and
  the typical and peak load of everything on it;
- the **pin map** — every signal the firmware drives or reads, with its net,
  MCU pin and the number the firmware framework uses for it.

It can search the installed KiCad libraries (`search_kicad_library`) so that
symbols and footprints are ones that exist, with their real pin names.

Each submission is checked before anything is accepted: the rails must not be
overloaded and the pin map must agree with the circuit (`checkRails`,
`checkPinMap`), then the KiCad worker renders the schematic and runs ERC, and
builds the board. A submission that fails any of these goes back to the agent
with the findings; it gets up to eight attempts.

The unrouted board is also checked for **placement conflicts**
(`placementConflicts`): two parts whose pads short or sit closer than the
clearance can only have been placed on top of one another, since nothing is
routed yet. Each pair is reported once and sent back to be moved. The usual
cause is a module drawn twice — a dev board and the socket headers it plugs
into, stacked in the same place — so the agent is told to put on the board only
the part that is soldered to it. A design that is electrically right but still
has conflicts when the attempts run out is kept, with the conflicts listed on
it, rather than discarded.

What the worker produces for an accepted board:

- the KiCad schematic, a netlist and a PDF plot of the schematic;
- a **draft** PCB: components placed, an autoroute attempted with Freerouting,
  DRC run;
- a STEP of the populated board and a rendered view.

**The layout is a draft, and is labelled one wherever it appears.** Placement
is a packer and the routing is whatever the autorouter completes; both are a
starting point for a person in KiCad, not a board to send to fabrication. The
schematic, by contrast, has passed ERC and the checks above.

To every later stage the board is one finished body. Its STEP becomes the
board node's geometry (`generationMethod: 'ecad'`), with interface frames at
the mounting holes so the assembly stage can mate it to standoffs. The CAD
stage does not model it or anything soldered to it, and the assembly stage
does not compose it from its children (`isEcadBoard` in `bom-structure.ts`).

## Firmware

`stages/firmware.ts` writes one firmware unit per `Software` part, with the
agent in `firmware/firmware-agent.ts`.

The brief is the product, the board's pin map and parts, the supply rails, the
requirements the firmware must meet, and the mechanical design it controls.
The agent writes a PlatformIO project — sources, a `platformio.ini`, and host
unit tests — for one of the supported boards: `esp32dev`, `pico`, `uno`,
`nanoatmega328`.

Pin numbers are never typed by the model. A header, `include/board_pins.h`, is
generated from the board's pin map, and the firmware is checked for using a
pin constant that the header does not define (`checkPinUsage`). When a board is
later revised, the header is regenerated and the firmware rebuilt against it.

The agent writes into a **project workspace** rather than submitting a project
whole: `write_files` puts a few files in at a time, `delete_files` removes
them, and `build_firmware` builds what the workspace holds. This is what lets a
project of any size be written. A provider discards every tool call of a turn
that runs past its output limit, so a dozen-file project sent in one call was
written and never received. Files written in earlier turns survive a cut-off
turn; the conversation is restarted from the workspace, up to three times.
Paths are confined to `src/`, `include/`, `lib/` and `test/`
(`workspacePathError`).

Each build is run by the firmware worker, which compiles for the target with
PlatformIO, runs the unit tests natively on the host (Unity) and runs cppcheck.
A unit counts as built when it compiles and its tests pass; failures go back to
the agent.

A unit that could not be completed is still recorded, as `failed`, with what
was written and why it stopped. The review shows it, the firmware build check
fails on it, and the correction loop can send it back to be written — a
Software part never silently ends up with no firmware.

## Simulation

The stage has two halves, and a review between them.

**Plan** (`simulation/planner.ts`). Some checks follow from the design itself
and are always planned: ERC and the power budget for each board, pin
compatibility between a board and its firmware, the firmware build, unit tests
and static analysis. The rest need engineering judgement — which part carries
which load, what must not collide with what over which travel, what a circuit
has to deliver — and are planned by the model, which chooses checks and their
inputs but computes nothing: every check is executed by a real solver against
the real geometry, circuit and firmware. Each check names the requirements it
is evidence for and the BOM nodes it exercises.

**Choose.** Every planned check is listed, grouped by discipline, with a rough
run time, and **ticked by default**. The user can untick any check or a whole
discipline before running. An unticked check is recorded as skipped and counts
for nothing.

**Run** (`stages/simulation.ts`, `simulation/check-specs.ts`). A few checks at
a time; each result is saved as it lands, so an interrupted run resumes with
the finished checks finished.

| Discipline | Check                      | How it is run                                                     |
| ---------- | -------------------------- | ----------------------------------------------------------------- |
| Mechanical | `mass_properties`          | OCCT on the assembly's STEP: mass, centre of mass, against limits |
| Mechanical | `motion_interference`      | The moving parts swept through their travel, with exact collision |
| Mechanical | `structural_fea`           | gmsh mesh + CalculiX: stress and deflection under a load case     |
| Mechanical | `engineering_calculation`  | A sandboxed script: torque margins, speeds, tolerance stacks      |
| Electrical | `erc`                      | KiCad's electrical rules check                                    |
| Electrical | `power_budget`             | Each rail's load against what its source delivers                 |
| Electrical | `pin_compatibility`        | The firmware's pins against the board's pin map                   |
| Electrical | `spice`                    | ngspice on a deck for the sub-circuit that matters                |
| Software   | `firmware_build`           | PlatformIO build for the target; flash and RAM against limits     |
| Software   | `firmware_unit_tests`      | The unit tests, natively                                          |
| Software   | `firmware_static_analysis` | cppcheck                                                          |
| Software   | `firmware_emulation`       | The built image run in simavr against a scenario — **AVR only**   |

A check ends `passed`, `failed`, `skipped`, or `error`. `error` means the
check could not be run — a worker was unreachable, a solver did not converge —
and is never treated as a pass or as a finding.

A check the planner specified in a way the tool cannot run — a load placed on
a face that is also held, a measurement outside the simulated interval — gets
**one** second set-up: after the run, the planner is shown each such check with
the tool's reason and writes it again, keeping its title, requirements and
limits, and the new version is run. A second failure to run stands as `error`.
This happens on the user's run only, never inside the correction loop.

A calculation carries its inputs in its script, so one that sent a part back
for a geometry change would be re-run on the part as it was. Before the re-run
the planner writes it again from every change applied to that part. The
rewrite is accepted only if its assertions are identical to the original's:
the loop may change the design, never the limit it is held to. The inputs are
the dimensions the change asked for, not ones measured from the regenerated
model.

**MCU emulation covers AVR targets only** (`uno`, `nanoatmega328`). ESP32 and
RP2040 firmware is built, unit-tested and statically analysed, but not run in
an emulator; the emulation check is not planned for those boards.

After a run, `simulation/verification.ts` rolls the checks up per requirement:
`verified` (every check tied to it ran and passed), `failed`, `not_run`, or
`not_covered` (no check is tied to it). The review panel shows the counts.

## Correction loop

A failed check can change the design. The loop is in `stages/iteration.ts`;
every decision it makes is in `iteration/loop-policy.ts`.

One round:

1. **Decide** whether another round is allowed.
2. **Propose** (`iteration/proposer.ts`): the model reads the failing checks,
   their numbers and the design, and proposes changes — each with a target, an
   instruction, the findings it answers and the effect it expects.
3. **Apply** what may be applied (`iteration/apply.ts`), by handing the
   instruction to the stage that owns the target: the CAD agent regenerates a
   part, the firmware agent revises a unit, the board agent revises a board.
   A revision that fails its own checks is discarded and the previous version
   kept.
4. **Re-run** exactly the checks the changes made stale.
5. **Record** what that did to the numbers.

### What needs approval

| Change kind     | Example                                | Applied                 |
| --------------- | -------------------------------------- | ----------------------- |
| `part_geometry` | Thicken a bracket's web; add a rib     | Automatically           |
| `firmware`      | Fix a timing bug; clamp a PWM duty     | Automatically           |
| `circuit`       | A larger regulator; a pull-up          | After the user approves |
| `bom`           | A stronger motor; a different material | After the user approves |
| `requirement`   | Relax a limit that cannot be met       | After the user approves |

The rule is that the loop may change _how_ a part is shaped or _how_ firmware
is written on its own, and must ask before it changes _what_ the product is
made of or _what_ it is required to do. A change is auto-applicable because of
its kind, re-derived at every point it is used — never because the model said
so.

When a round has changes waiting, the loop stops with the session at
`simulation_review` and the changes listed for Approve or Reject. Deciding
them resumes the same round.

### Approved BOM and requirement changes

The loop never edits the BOM or the requirements. An approved change of either
kind is handed back (`iteration/upstream.ts`): the session moves to that
drafting stage, which runs with the change's instruction as guidance, and the
user confirms each gate again on the way back down. When the BOM gate is
confirmed, each node's definition is compared with what it was when the
session went back; a node that changed loses its geometry, its board or its
firmware, the assemblies above it are recomposed, and everything else is kept.
Every stage skips work that is already done, so only what the change touched
is regenerated. All simulation results are forgotten and the checks run again.

### Why it cannot run away

- **Rounds are capped** — three per session by default
  (`DEFAULT_ITERATION_LIMITS`), with a hard ceiling of ten whatever a session
  stores.
- **Attempts per finding are capped** — two by default. A check that has been
  tried that many times is retired and left for the user.
- **No progress stops it.** A finding whose shortfall has not improved by at
  least 5% after a round is retired, and a change that undoes an earlier one
  is recognised as oscillation.
- **It only acts on what it may.** Rejected, failed and already-applied
  changes are never applied again.
- **It is resumable, not restartable.** The record is written after every
  step; an interrupted round resumes where it stopped rather than proposing
  again.
- **It stops for the user.** Anything beyond a part's shape or firmware's code
  waits for approval, and a handed-back BOM or requirement change passes
  through the ordinary review gates.

When the loop gives up, the findings it could not close are listed with the
reason, and the user can accept the design with them open, revise something by
hand, or reopen an earlier gate. A check that could not be run is reported as
such — the loop does not call a design clean while one is outstanding.

## Stream actions

In addition to those in [Stream Actions](./design-engine.md#stream-actions):

| Action                | Type          | Description                                                                                              |
| --------------------- | ------------- | -------------------------------------------------------------------------------------------------------- |
| `start_electronics`   | Streaming     | Design the boards (finished boards are skipped)                                                          |
| `revise_board`        | Streaming     | Revise one board: `tempId`, `feedback`                                                                   |
| `confirm_electronics` | Non-streaming | Advance from `electronics_review`                                                                        |
| `start_firmware`      | Streaming     | Write the firmware (units that build are skipped)                                                        |
| `revise_firmware`     | Streaming     | Revise one firmware unit: `tempId`, `feedback`                                                           |
| `confirm_firmware`    | Non-streaming | Advance from `firmware_review`                                                                           |
| `plan_simulation`     | Streaming     | Plan the checks; merges with an existing plan, keeping selections and results                            |
| `select_checks`       | Non-streaming | Tick or untick checks: `selection` maps check id to boolean                                              |
| `run_simulation`      | Streaming     | Run the selected checks that have no passing result                                                      |
| `run_correction`      | Streaming     | Start or resume the correction loop                                                                      |
| `decide_changes`      | Streaming     | Record `decisions` (`{ changeId, approved, note? }`) on changes awaiting approval, and continue the loop |
| `confirm_simulation`  | Non-streaming | Advance from `simulation_review` to materialization, with or without open findings                       |

Staged files are served to the session's readers:

- `GET /sessions/:id/files` — the session's staged files (id, node, kind, name, size)
- `GET /sessions/:id/files/:fileId` — one file. PDFs, PNGs and JPEGs are shown
  inline; everything else, SVG included, is a download.

## Workers

Three Python workers, each a service in the root `docker-compose.yml`
(profiles `dev` and `cad`) and started with the others by `npm run workers:dev`.

| Worker                       | Job types                                                        | Tools                                        | Start                         |
| ---------------------------- | ---------------------------------------------------------------- | -------------------------------------------- | ----------------------------- |
| `cascadia-workers-kicad/`    | `ecad.library.search`, `ecad.circuit.render`, `ecad.board.build` | KiCad 9 (`kicad-cli`, `pcbnew`), Freerouting | `npm run kicad:worker:dev`    |
| `cascadia-workers-firmware/` | `firmware.build`, `firmware.emulate`                             | PlatformIO, Unity, cppcheck, simavr          | `npm run firmware:worker:dev` |
| `cascadia-workers-sim/`      | `sim.spice`, `sim.fea`, `sim.motion`, `sim.mass`, `sim.script`   | ngspice, CalculiX, gmsh, CadQuery            | `npm run sim:worker:dev`      |

All follow the rule the FreeCAD runner set: a failing _input_ — a schematic
with ERC errors, firmware that does not compile, a model that does not mesh —
is a completed job whose result says so, never a failed job. Job failure is
reserved for the worker itself breaking. Model-written input (SPICE decks,
calculation scripts, firmware) runs in a child process with a scrubbed
environment, resource limits and a wall-clock deadline.

The job definitions are in
`cascadia-design-engine/src/jobs/definitions/{ecad,firmware,simulation}/`.
There are no published images for these workers yet; they are built locally
from their Dockerfiles. Their test suites run locally only, like the other
design-engine workers' — see
[Python worker tests](../development/python-worker-tests.md).

## Materialization

The files the artifacts name as current are attached to the items created for
their nodes: a board's schematic, PCB, netlist, plot, render and STEP to the
board assembly's item; a firmware unit's source archive and binary to its
Software part; a part's or assembly's STEP as before. Superseded attempts —
every authoring stage stages a new row per attempt — stay staged and are not
attached.

## Known limits

- The PCB layout is a draft (see [Electronics](#electronics)).
- MCU emulation is AVR only.
- Firmware is attached to its Software part as a source archive and a binary;
  it is not imported into a `Software` item's source store.
- A simulation report is attached only when its check names a node that became
  an item.
- Reopening a gate restores the artifacts approved there; boards, firmware and
  simulation results produced since are discarded with them.

## Source file map

| File                                                  | Purpose                                                     |
| ----------------------------------------------------- | ----------------------------------------------------------- |
| `design-engine/multidomain-types.ts`                  | Artifacts of these stages                                   |
| `design-engine/stage-applicability.ts`                | Which sessions visit which stage                            |
| `design-engine/stages/electronics.ts`                 | Electronics stage                                           |
| `design-engine/electronics/board-agent.ts`            | The board agent and its checks                              |
| `design-engine/electronics/board-brief.ts`            | Finding boards and firmware in the BOM; the board brief     |
| `design-engine/stages/firmware.ts`                    | Firmware stage                                              |
| `design-engine/firmware/firmware-agent.ts`            | The firmware agent, the pin header, the pin-usage check     |
| `design-engine/stages/simulation.ts`                  | Plan and run                                                |
| `design-engine/simulation/planner.ts`                 | Deterministic checks and the model's plan                   |
| `design-engine/simulation/check-specs.ts`             | Each check kind's input schema and how it is executed       |
| `design-engine/simulation/world-placements.ts`        | Where every part is in the product, for motion and FEA      |
| `design-engine/simulation/verification.ts`            | Per-requirement verdicts                                    |
| `design-engine/stages/iteration.ts`                   | The correction loop                                         |
| `design-engine/iteration/loop-policy.ts`              | Every decision the loop makes                               |
| `design-engine/iteration/proposer.ts`                 | Proposing changes                                           |
| `design-engine/iteration/apply.ts`                    | Carrying a change out through its authoring stage           |
| `design-engine/iteration/upstream.ts`                 | Handing approved BOM and requirement changes back           |
| `design-engine/worker-job.ts`                         | Submitting a job to a Python worker and awaiting its result |
| `components/design-engine/ElectronicsReviewPanel.tsx` | Board review                                                |
| `components/design-engine/FirmwareReviewPanel.tsx`    | Firmware review                                             |
| `components/design-engine/SimulationPanel.tsx`        | Check selection, results, proposed changes                  |
