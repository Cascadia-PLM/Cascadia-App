# Design-Engine Lab

A headless harness that drives one collaborative design session from a brief
to a composed assembly and, when asked, on to materialized PLM items — no
browser, no HTTP server — and writes down what happened. It exists to answer "did that change make designs better?" with the
same run before and after.

It calls the engine methods the SSE route calls, in the same order — BOM, CAD,
assembly, then materialization, which is a session's last stage — and stands
in for the user at three points only: review gates are confirmed as they are,
materialization is executed (with `--until materialize`), and clarification
questions are answered by a simulated user who knows nothing but the brief's
persona. Everything else is the product's own code path.

A run that stops at `assembly`, the default, leaves the session at assembly
review with its geometry staged in `design_session_files` and no item created
anywhere; `--session <id> --until materialize` picks it up from there.

## Running it

It needs what the app needs for CAD: PostgreSQL, RabbitMQ, the FreeCAD runner
and the CadQuery generator (see `docs/features/cad-services.md`), and an
Anthropic API key in a file.

```bash
# A database of its own — the harness refuses any DATABASE_URL without "lab" in it.
createdb -U postgres cascadia_delab
DATABASE_URL=…/cascadia_delab npm run db:migrate && npm run db:seed
npm run db:seed:catalog && npm run db:seed:tools

DE_LAB_KEY_FILE=/path/to/key.txt \
  node scripts/app-tsx.mjs scripts/design-engine-lab/run.ts \
  --brief pan-tilt --model claude-opus-5-5 --until assembly --isolate
```

| Option                | Meaning                                                                                                                               |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `--brief <id>`        | A brief from `briefs.ts` (`pan-tilt`, `linear-axis`, `pi-enclosure`, `go-kart`, …)                                                    |
| `--model <id>`        | The model the engine uses (set as `ANTHROPIC_MODEL`; the lab database has no `ai_settings` row)                                       |
| `--until <stage>`     | Stop after `requirements`, `bom`, `electronics`, `cad`, `assembly` (default), `firmware`, `simulate`, `instructions` or `materialize` |
| `--approve all\|none` | What the simulated reviewer does with corrections that need approval (default `all`)                                                  |
| `--session <id>`      | Continue an existing session from wherever it stopped                                                                                 |
| `--variant-of <id>`   | Derive the session from a materialized one; the brief's description is then the change, its persona still answers clarifications      |
| `--isolate`           | Hide earlier lab runs' items first, so the run designs from scratch (not while another runs)                                          |
| `--label <text>`      | Suffix for the output directory                                                                                                       |

A variant run is two runs: the design, then the change.

```bash
# The gas kart, all the way to PLM items…
node scripts/app-tsx.mjs scripts/design-engine-lab/run.ts \
  --brief go-kart --until materialize --isolate
# …then "make it electric", from the session id the first run printed.
node scripts/app-tsx.mjs scripts/design-engine-lab/run.ts \
  --brief go-kart-electric --variant-of <session id> --until materialize
```

`--isolate` is refused with `--variant-of`: it would hide the very design the
variant shares its parts with.

Two smaller scripts replay one model step against a finished run's
`session.json`, so a change to that step can be measured without the hour it
takes to reach it: `plan-only.ts` plans the simulation checks, and
`firmware-only.ts` writes the firmware (it needs the firmware worker, and the
session to still be in the lab database). Neither changes the session.
`instructions-only.ts <session id>` does the same for the Work Instructions
stage, reading the session from the lab database and writing the drafts to
`lab-runs/instructions-<session>.json`; it needs the simulation worker.

`recompose.ts <session id> [--reset "Wheels,Safety"] [--views iso,top,right]`
replays Assembly Composition: it composes whatever is not composed (failed
assemblies, plus those named by `--reset` and everything above them) and
writes the STEPs and pictures to `lab-runs/<stamp>-recompose/`. Unlike the
other single-stage scripts it **saves** — the session's artifacts are updated
and, on a materialized session, the new STEPs are attached to its items — so a
finished design whose top-level assembly came out wrong can be repaired in
minutes. A whole go-kart (eleven assemblies) takes about fifteen.

```bash
DE_LAB_KEY_FILE=/path/to/key.txt \
  node scripts/app-tsx.mjs scripts/design-engine-lab/firmware-only.ts \
  lab-runs/<run>/session.json
```

A report gives two token costs: at list, which prices every input token at the
full rate, and with cache rates, which prices prompt-cache reads and writes at
their own. The second is what the run is billed; both are broken down by stage.

A model that thinks for more than five minutes without streaming anything trips
the engine's stream-silence limit, which treats the silence as a dead
connection and retries. `DESIGN_ENGINE_STREAM_STALL_MINUTES` raises the limit
for such a run (Claude Fable 5.2 needed 20 on a hundred-part BOM).

A materialized design's parts show in the 3D viewer only once the CAD
converter (`cascadia-workers-cad`) has turned their STEPs into GLB/STL. It is
not one of the workers a session needs, so it is easy to leave out; with it
running, `convert-steps.ts` queues the conversion of every STEP in the lab
database that has no viewable yet (`--dry` only counts them).

## What it writes

`lab-runs/<stamp>-<brief>-<model>[-label]/` (git-ignored):

- `report.md` / `summary.json` — time and tokens per run, the BOM tree, the brief's completeness checklist, validation issues, a row per CAD part (status, attempts, size) and per assembly (placements, mates, status), how many files the session staged and how many are attached to items, and the materialization outcome (mode, design, item count, files attached) or that it was not run.
- `events.jsonl` — every stage event, timestamped.
- `session.json` — the session row as it ended, artifacts included.
- `step/` — every generated part and assembly STEP, copied out of the vault's storage (file ids are resolved against `design_session_files` and `vault_files`, so it works before and after materialization).
- `png/` — an iso view of each STEP, when SolidCraft's CLI is installed (`SOLIDCRAFT_CLI`, or its default location).

The checklist in each brief is written before any run and matched loosely
against node names; it measures whether a BOM accounts for what the design
needs, not whether it is good.

## SolidCraft authoring bench

`solidcraft-bench.ts` takes the parts of a finished run and has a model build
each again as a SolidCraft command script, from the same specification and
with the same attempt budget the FreeCAD agent had:

```bash
node scripts/app-tsx.mjs scripts/design-engine-lab/solidcraft-bench.ts \
  --run lab-runs/<run dir> --model claude-opus-5-5
```

It writes a STEP, a parametric `.sc` design, a picture and the scripts per
part, and `bench.json` comparing attempts, time and tokens with the FreeCAD
result for the same part.
