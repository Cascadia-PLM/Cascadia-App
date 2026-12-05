# CLAUDE.md — @cascadia/design-engine

The collaborative design engine — the multi-stage AI workflow that takes a
design brief to requirements, a BOM, CAD, an assembly and, as its last
stage, materialized PLM items — and the generative CAD it drives, under `src/cad-generation/`:
AI-written FreeCAD scripts executed by the headless FreeCAD worker, CadQuery
templates and mechanisms, assembly composition. AGPL-3.0-or-later like the rest
of the repository.

**Read first:** the root `CLAUDE.md`, whose _Collaborative Design Engine_
section lists the stages and key concepts. The documentation is
`docs/features/design-engine.md`, `docs/features/cad-services.md` and the API
page `docs/api/design-engine.md`.

**Why a module and not part of core.** It is a consumer of core: it
materializes into items, change orders and the vault through the same services
any other client uses, and core never needs to know it exists. Keeping it a
separate package keeps that true by construction — `npm run boundary:check`
fails if any core file imports it — and keeps core buildable and testable
without it.

**It is a switchable feature module** (`design-engine`, declared in
`src/design-engine/definitions.ts`), although it adds no item type. The reason
is operational: nothing here works without the five workers below and an AI
provider, so a deployment that runs neither names it in
`CASCADIA_DISABLED_MODULES`. Off, the routes and the AI tool are not
registered, the sidebar entry, part-page CAD actions and admin section are not
rendered (each slot contribution is wrapped in `whenDesignEngineEnabled`), and
`/designs/collaborative` redirects home. The job definitions and the tables
stay: sessions created while it was on are kept.

**How it attaches to core.** Nothing in core imports this package. It registers
from two entry points, called by the app's composition roots
(`cascadia-app/src/modules.{server,client}.ts`):

- `src/register.server.ts` — `registerDesignEngine()` registers the
  `initiate_collaborative_design` AI tool and the `/api/v1/design-engine`
  routes; `registerCadGeneration()` the CAD settings and parts-CAD routes and
  the generation job definitions; `registerCadGenerationWorker()` the job
  handler for the jobs worker.
- `src/register.client.ts` — `registerDesignEngineClient()` and
  `registerCadGenerationClient()` register the sidebar entry, the UI slots on
  parts and the admin CAD-generation section; the `/designs/collaborative`
  routes under `src/routes/` are composed by `cascadia-app/vite.config.ts`.
- `src/db/schema/design-engine.ts` — its three tables, re-exported from
  `cascadia-app/src/modules.schema.ts` so drizzle-kit sees them. A schema
  change here commits its migration under `cascadia-app/drizzle/` like any
  other.

**What it asks of other modules — through registries it owns.** The engine
works with two things the Manufacturing module holds, and imports neither
that package nor any other module:

- _The shop's equipment._ Toolset Establishment searches the tool library
  through `registerToolLibrary()` (`src/design-engine/tools/tool-library.ts`).
  With no library registered the assistant asks the user what they have and
  records ad-hoc tools.
- _Work instructions._ Materialization creates the items through
  `ItemService` and hands their content to
  `registerInstructionContentWriter()`
  (`src/design-engine/work-instructions/content-writer.ts`). The Work
  Instructions stage runs, and the items are created, only where the type is
  available (`isItemTypeAvailable('WorkInstruction')`) and a writer is
  registered.

`cascadia-app/src/modules.server.ts` supplies both when Manufacturing is on.
Requirements are the same story by item type alone: with the type
unavailable the session's requirements stay the design brief.

**Skills.** `skills/` beside `src/` holds the built-in skills — markdown
folders in the open Agent Skills layout (`SKILL.md`, `references/`,
`calculations/`) carrying engineering guidance, tables and formulas. The code
that reads them is `src/design-engine/skills/`: `catalog.ts` (which
directories, in what order — built-in, then `registerSkillDirectory()`, then
`DESIGN_ENGINE_SKILLS_PATH`, a later one winning a name), `directory.ts` (one
directory into skills and problems), `calculation.ts` and `expression.ts`
(the formula files and their evaluator) and `access.ts` (`openSkillAccess()`:
the system-prompt list and the `load_skill` / `read_skill_file` /
`run_skill_calculation` tools for one conversation). Three rules:

- _Skills are never tied to a stage._ Every conversation gets them the same
  way — the shared agent loop, the planner's tool pass and each agent open
  the repository unless handed a `SkillAccess`. A new conversation must too.
- _A model's string is never turned into a path._ `read_skill_file` serves
  only paths the directory walk listed. Keep it that way.
- _Skill text is written for this repository._ Facts and formulas restated in
  our own words and tables, citing the public standard; nothing transcribed
  from a handbook, textbook, standard or catalogue. Every calculation carries
  a worked example computed independently of the formula, and
  `src/design-engine/skills/built-in.test.ts` loads the shipped directory so those examples —
  and the tables that follow from a formula — are a CI gate.

`npm run skills:check` reads them the way the engine does. The guide is
`docs/features/design-engine-skills.md`.

**Layout** mirrors the application's: `src/design-engine/` (the engine,
`stages/`, `tools/`, `prompts/`, `validation/`, materialization,
`session-service`), `src/cad-generation/` (the FreeCAD agent and its execute
step, the assembly planner and renderer, DFM rules), `src/db/schema/`,
`jobs/`, `server/routes/`, `components/`, `hooks/`, `query/`, `ai/tools/`. The
canonical stage enum is `DesignSessionStage` in `src/design-engine/types.ts`.
Inside this package `@/` resolves across the application packages first, then
this package — so a file here must never share a relative path with a core
file (`boundary:check` refuses the collision, because one would silently
shadow the other).

**Workers.** The CadQuery generator (`cascadia-workers-cad-generator/`) and the
FreeCAD runner (`cascadia-workers-freecad-runner/`) exist to serve this
package. They are services in the root `docker-compose.yml` (profiles `dev`
and `cad`), started by `npm run workers:dev` or individually with
`npm run cadgen:worker:dev` / `npm run freecad:worker:dev`. Three more serve
the electronics, firmware and simulation stages — `cascadia-workers-kicad/`,
`cascadia-workers-firmware/`, `cascadia-workers-sim/` — started the same way
(`npm run kicad:worker:dev`, `firmware:worker:dev`, `sim:worker:dev`); those
stages and the correction loop are documented in
`docs/features/design-engine-multidomain.md`. Their suites run
locally only — see `docs/development/python-worker-tests.md`.

**Tests** run in their own Vitest project (`design-engine`), with the
Manufacturing and Requirements definitions and data layers loaded first — the
way a deployment that has them runs — but none of the composition-root joins:
a test that needs the real tool library or the real instruction writer lives
in `cascadia-app/src/integration/`, and one here registers a fake.
`npx vitest run cascadia-design-engine`.
