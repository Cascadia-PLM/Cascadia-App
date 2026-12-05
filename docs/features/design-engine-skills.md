# Design Engine Skills

A **skill** is a folder of engineering know-how the design engine's AI can
consult while it works: written guidance, data tables, and calculations it can
run. "How to choose a fastener" is a skill. So is "what FAB-MACHINE-00123 can
and cannot make, and how to set it up".

Skills are plain markdown files in the open
[Agent Skills](https://agentskills.io) layout — a folder with a `SKILL.md` in
it — so they are written, reviewed and versioned like any other document, and
the same folders work in any AI tool that reads that layout.

Cascadia ships a starting set covering general fabrication and machine design.
An organisation adds its own — its machines, its preferred parts, its design
rules — in a directory of its own, and can replace a built-in skill by giving
its own the same name.

- [How the engine uses a skill](#how-the-engine-uses-a-skill)
- [Where skills come from](#where-skills-come-from)
- [The built-in skills](#the-built-in-skills)
- [Writing a skill](#writing-a-skill)
- [Calculations](#calculations)
- [Adding your organisation's skills](#adding-your-organisations-skills)
- [Checking skills](#checking-skills)
- [Limits, and what a skill cannot do](#limits-and-what-a-skill-cannot-do)
- [Copyright: handbooks, textbooks and standards](#copyright-handbooks-textbooks-and-standards)
- [For developers](#for-developers)

## How the engine uses a skill

Skills are not tied to a stage. A fastener skill is as much use to the stage
that picks the screw (BOM) as to the one that models the hole for it (CAD) or
the one that writes the tightening torque into a procedure (Work
Instructions). So every AI conversation the engine holds — in every stage, and
in the correction loop — is given the same two things:

1. **A list of the skills**, one line each: the name and its description. This
   is all the AI sees of a skill until it asks for more.
2. **Three tools** for asking:

   | Tool                    | What it returns                                                                                                          |
   | ----------------------- | ------------------------------------------------------------------------------------------------------------------------ |
   | `load_skill`            | The skill's guidance (the body of `SKILL.md`), the names of its reference files, and what each calculation takes         |
   | `read_skill_file`       | One reference file — a table, or deeper text                                                                             |
   | `run_skill_calculation` | The result of one calculation for the inputs given, with units, and the intermediate values it passed through on the way |

The AI is told to load a skill before making a decision in its subject, to
take values from the skill's tables rather than from memory, to run a
calculation the skill provides rather than doing the arithmetic itself, and to
name the skill in the rationale it records for the choice.

This arrangement is what lets the repository grow large. The list costs one
line per skill in every conversation; a skill's guidance is paid for only by
the conversation that loads it; a forty-row table only by the one that reads
it. The twelve built-in skills add roughly 1,500 tokens to each conversation.
A few dozen more is comfortable. Somewhere past a hundred the list itself
becomes worth trimming — write fewer, broader skills with more reference
files, rather than many narrow ones.

Two safeguards keep lookups from crowding out the work. Each conversation is
given a few extra turns for consulting skills, so a lookup does not use up a
turn the stage needs; and after 40 lookups in one conversation the tools
answer "carry on with what you have".

Where a stage shows progress as it works (part generation, electronics,
firmware), a line appears when a skill is consulted: _Consulting skill
"fastener-selection"_, _Running calculation "bolt-preload-and-torque" from
skill "bolted-joint-analysis"_.

## Where skills come from

The engine reads skill directories in this order, and **a later one wins a
name**:

1. **Built-in** — `cascadia-design-engine/skills/` in this repository, and in
   the app and jobs-worker images.
2. **A module's own** — a directory a code module registered (see
   [For developers](#for-developers)).
3. **Your organisation's** — the directories named in
   `DESIGN_ENGINE_SKILLS_PATH`. In the list the AI sees, these are marked
   `[site]`, and it is told that where one differs from general practice, the
   organisation's skill is the one to follow.

So a `fastener-selection` folder in your directory _replaces_ the built-in
skill of that name rather than sitting beside it. The AI is never shown two
skills with one name and left to pick.

| Setting                     | What it does                                                                                                                                 |
| --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `DESIGN_ENGINE_SKILLS_PATH` | One or more directories of your own skills. Separate several with `:` (`;` on Windows).                                                      |
| `DESIGN_ENGINE_SKILLS`      | `off` runs the engine with no skills at all, built-in ones included. For comparing the same design brief with and without them. Default: on. |

Give both settings the same value on the app and on the jobs worker: part
generation runs in the worker and consults the same skills.

**Edits take effect without a restart.** The directories are re-read every
ten seconds, so refining a skill is: edit the markdown, save, run the stage
again.

## The built-in skills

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

Between them they carry 15 reference files and 34 calculations. They are an
aid to preliminary design, not a substitute for the governing standard, a
supplier's certified data or the judgement of a qualified engineer — see
[`cascadia-design-engine/skills/README.md`](../../cascadia-design-engine/skills/README.md).

## Writing a skill

A skill is a folder. Its name is the skill's name.

```
fab-machine-00123/
├── SKILL.md                      Required: what it is for, and the guidance
├── references/                   Optional: tables and detail, read on demand
│   └── tooling.md
└── calculations/                 Optional: formulas the engine can run
    └── spindle-speed-limit.md
```

Step by step:

1. **Copy the template.** `cascadia-design-engine/skills/_template/` is a
   working skeleton. Copy it into your skills directory and rename the folder:
   lowercase letters and digits joined by single hyphens, 64 characters at
   most (`fab-machine-00123`, `approved-fasteners`).

2. **Write the frontmatter** — the block between two `---` lines at the top of
   `SKILL.md`:

   ```markdown
   ---
   name: fab-machine-00123
   description: Usage guidance for FAB-MACHINE-00123, the 3-axis vertical mill
     in Bay 2 — work envelope, workholding, tooling on hand, setup and safety
     steps. Use when a part will be machined on it, or when writing a work
     instruction that uses it.
   metadata:
     owner: Manufacturing Engineering
     version: '3'
   ---
   ```

   - `name` must equal the folder's name.
   - `description` is the most important sentence in the skill: it is _all_
     the AI reads when deciding whether to load it. Say what the skill covers
     **and when to reach for it**, in the words a design task would use. Keep
     it to two or three sentences (1,024 characters is the limit).
   - `license` and `metadata` are optional and are for you; the engine does
     not act on them.

3. **Write the guidance** below the frontmatter. This is what `load_skill`
   returns, whole, so make it what an engineer new to the subject would need
   to make the decision well: the rules, the defaults, the order to decide
   things in, what to avoid, and a pointer to each reference file and
   calculation by name with a line on when to use it. Keep it under about 500
   lines (32 kB is the limit) and move detail into `references/`.

   ```markdown
   # FAB-MACHINE-00123 — vertical mill, Bay 2

   ## What it can make

   - Travel 760 × 400 × 500 mm; table load 350 kg.
   - Tooling on hand is listed in `references/tooling.md`.

   ## Writing a work instruction that uses it

   1. Start with the lock-out check and the vice-jaw inspection.
   2. Give the spindle speed from `spindle-speed-limit`, never above 8000 rpm.
   ```

4. **Add reference files** under `references/` for tables and for detail that
   only some tasks need. Markdown tables work well; `.csv`, `.tsv`, `.txt`,
   `.json` and `.yaml` files are served too. Each file is read whole, so
   split a long table by topic or size range (64 kB per file is the limit) —
   that is also what makes it cheap to consult.

5. **Add calculations** under `calculations/` for anything that is arithmetic
   — see the next section.

6. **Check it**: `npm run skills:check -- /path/to/your-skills`
   ([Checking skills](#checking-skills)).

Folders whose names begin with `_` or `.` are skipped, so `_drafts/` is a
place to keep work in progress beside the live skills.

## Calculations

Language models are unreliable at arithmetic and good at knowing which
formula applies. A calculation file gives the engine the formula to run, so
the AI supplies the inputs and gets the answer back.

A calculation is a markdown file under `calculations/`, named for the
calculation:

````markdown
---
name: spindle-speed-limit
description: Spindle speed for a cutter on this machine, capped at its 8000 rpm limit.
inputs:
  cutting_speed:
    unit: m/min
    description: Recommended surface speed for the material and cutter
    min: 1
  diameter:
    unit: mm
    description: Cutter diameter
    min: 0.5
outputs:
  rpm:
    unit: rev/min
    description: Spindle speed to program
examples:
  - inputs: { cutting_speed: 100, diameter: 10 }
    expect: { rpm: 3183 }
  - inputs: { cutting_speed: 300, diameter: 6 }
    expect: { rpm: 8000 }
---

# Spindle speed on FAB-MACHINE-00123

Say when the formula applies and what it assumes. This text is for people and
for the AI; the fenced `calc` block is what runs.

```calc
# One assignment per line. A later line can use an earlier result.
rpm = min(8000, cutting_speed * 1000 / (pi * diameter))
```
````

**Frontmatter**

| Field         | Meaning                                                                                                                                                                                     |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `name`        | Must equal the file's name without `.md`                                                                                                                                                    |
| `description` | One sentence: what it works out, from what                                                                                                                                                  |
| `inputs`      | Each with an optional `unit`, `description`, `default` (which makes the input optional), and `min` / `max`. A value outside the range is refused — it is usually a unit slip, metres for mm |
| `outputs`     | Each with an optional `unit` and `description`. Every output must be assigned in a `calc` block                                                                                             |
| `examples`    | Worked cases: `inputs`, the `expect`ed outputs, and optionally a relative `tolerance` (default 0.005, i.e. 0.5 %). **Run every time the skill is loaded** — see below. Give at least one    |

**The `calc` block**

- One `name = expression` per line; `#` starts a comment. Names are letters,
  digits and underscores.
- Arithmetic is `+ - * / ^` with brackets. Comparisons (`<`, `<=`, `>`, `>=`,
  `==`, `!=`) give 1 or 0.
- Functions: `sqrt` `cbrt` `abs` `sign` `exp` `ln` `log10` `pow` `hypot`
  `min` `max` `floor` `ceil` `round`, the trigonometric `sin` `cos` `tan`
  `asin` `acos` `atan` `atan2`, and `if(condition, a, b)`. `pi` is defined.
  Angles are in radians; `rad(30)` converts from degrees and `deg(x)` back.
- A line may use inputs, `pi`, and names assigned on earlier lines. Names that
  are not outputs are intermediate values, and are returned alongside the
  outputs so the working can be checked.
- Results are rounded to six significant figures. A result that is not a
  finite number (a division by zero, the square root of a negative) is
  reported as an error rather than returned.

This is a small formula language, not a programming language: there are no
loops, strings, file access or function definitions, by design. A skill
cannot run code on the server.

**The examples are a safety net.** Each one is run when the skill is loaded.
If the formula does not give the stated answer, that calculation is not
offered to the AI and the problem is reported — so a formula edited wrongly
is caught before a design is built on it. Work the expected values out
independently (by hand, in a spreadsheet, from a published worked example),
not by running the formula and copying what it says.

## Adding your organisation's skills

Keep your skills in a directory of their own — ideally its own Git
repository, so changes are reviewed and have a history. Then tell the engine
where it is.

### On a development machine

1. Put the skill folders in a directory, for example `~/acme-skills/`.
2. Add to `.env`:

   ```
   DESIGN_ENGINE_SKILLS_PATH=/home/you/acme-skills
   ```

3. Restart the app and the jobs worker once, so they read the new setting.
   From then on edits to the files are picked up without a restart.

### Docker Compose (single server)

1. Put the skill folders in `./skills/` beside `docker-compose.yml`.
2. In `docker-compose.yml`, uncomment the volume line on **both** the `app`
   and the `jobs-worker` services:

   ```yaml
   - ./skills:/app/site-skills:ro
   ```

3. In `.env`, set the path _as the containers see it_:

   ```
   DESIGN_ENGINE_SKILLS_PATH=/app/site-skills
   ```

4. `docker compose up -d`.

With the distributed templates, add that volume line to the `volumes:` of the
app and of the jobs compose file on every server, and set the same path in
each `.env`. The skills directory has to be present on each server — a shared
mount, or a checkout of your skills repository kept in step.

### Kubernetes

Mount the skills at the same path in the app and the jobs deployments — a
shared volume, or an init container that checks out your skills repository
into an `emptyDir` — and set `DESIGN_ENGINE_SKILLS_PATH` to that path in
`cascadia-config`. Both deployments already read that key when it is present.

### Replacing a built-in skill

Give your skill the built-in one's name. To start from the built-in text,
copy its folder from `cascadia-design-engine/skills/` into your directory and
edit the copy. Your version is then the only one of that name the AI sees.
(Replacing is whole-skill: the built-in skill's reference files and
calculations do not carry over unless you copy them too.)

## Checking skills

```bash
npm run skills:check                          # the built-in skills
npm run skills:check -- /path/to/your-skills  # and a directory of your own
```

It reads each directory exactly as the engine does and prints what it found:

```
/home/you/acme-skills  [site]
  ✓ fab-machine-00123    1 reference file, 1 calculation (2 examples checked)
  ✓ fastener-selection   0 reference files, 0 calculations — replaces the built-in skill of this name
  ✗ broken/SKILL.md: name "wrong-name" does not match its folder "broken"

13 skills, 1 problem
```

It exits with an error when anything is reported, so it works as a check in a
skills repository's own CI.

In a running deployment the same information is in the server log: a
`Design-engine skills loaded` line with the count whenever the set changes,
and one `Design-engine skill problem` warning per problem, naming the skill
and file.

**A skill with a problem is left out; it never stops a design.** A broken
`SKILL.md` drops that skill, a broken calculation drops that calculation, a
missing directory is reported — and the engine carries on with the rest.

To see what skills change about a result, run the same brief twice, once with
`DESIGN_ENGINE_SKILLS=off`. For a measured comparison see
[Measuring a design-engine change](../development/design-engine-lab.md).

## Limits, and what a skill cannot do

| Limit                          | Value                                             |
| ------------------------------ | ------------------------------------------------- |
| `SKILL.md`                     | 32 kB                                             |
| Any other file                 | 64 kB                                             |
| Files per skill                | 300, at most 4 folders deep                       |
| File types served              | `.md` `.txt` `.csv` `.tsv` `.json` `.yaml` `.yml` |
| Skill lookups per conversation | 40                                                |

A skill informs engineering choices. It does not change which tools a stage
uses or what it must produce, and the AI is told so.

A skills directory is still **trusted input**: its text is put in front of
the AI as guidance to follow. Treat it the way you treat configuration — keep
it somewhere only the right people can change, and review changes.

What the engine guarantees regardless of what a skill contains:

- Only files inside a skill's own folder can be read through the tools. A
  request for any other path is answered "no such file"; the path the AI
  sends is only ever compared against the skill's list of files.
- A symbolic link is followed only while it stays inside the skills
  directory.
- Calculations are formulas evaluated by a small built-in evaluator. Nothing
  in a skill is executed as code.
- The directories are only ever read.

## Copyright: handbooks, textbooks and standards

The intent is for the skills repository to carry, over time, much of what an
engineer reaches for a handbook to find. How that is done matters:

- **Facts and formulas are free to use.** A thread's pitch, a material's
  modulus, the bending-stress equation — nobody owns these. Restate them in
  your own words and lay them out in your own tables.
- **A publisher's wording, selection and arrangement are not.** Transcribing
  pages or whole compiled tables from _Machinery's Handbook_, a machine-design
  textbook, a standard or a supplier's catalogue into this repository would
  redistribute someone else's copyrighted work under the AGPL (and under
  Cascadia's commercial licence), which none of those publishers permit.

So the built-in skills are written from scratch and cite the public standard
a value comes from. The thread and tolerance-grade tables are checked against
their defining formulas by the test suite, and every calculation's worked
examples are re-run on each load. Contributions are held to the same rule.

**Your own private skills directory is a different matter.** It is not
distributed with Cascadia, and what you may put in it is governed by the
licences your organisation holds — a company with a site licence for a
standard or a handbook may be entitled to use that material internally. That
is a question for whoever manages those licences, not one the software can
answer.

## For developers

The code is in `cascadia-design-engine/src/design-engine/skills/`:

| File             | What it holds                                                                             |
| ---------------- | ----------------------------------------------------------------------------------------- |
| `catalog.ts`     | Which directories are read, in what order; the cached catalog; `registerSkillDirectory()` |
| `directory.ts`   | Reading one directory into skills and problems; the file listing `read_skill_file` serves |
| `calculation.ts` | Parsing a calculation file, checking its examples, running it                             |
| `expression.ts`  | The formula evaluator                                                                     |
| `access.ts`      | `openSkillAccess()` — the system prompt block and the three tools, for one conversation   |

**Every conversation gets skills by default.** The shared agent loop
(`stages/agent-loop.ts`), the simulation and work-instruction planner's tool
pass (`simulation/planner.ts`) and each agent (FreeCAD, board, wiring,
firmware, assembly planner) open the repository themselves unless handed a
`SkillAccess`. A new conversation does the same in three lines: call
`openSkillAccess()`, append its `systemPrompt` to the system prompts and
`asServerTools(access)` to the tools, and add `access.extraTurns` to the turn
limit. Pass `skills: null` to hold a conversation without them.

**A module can ship skills of its own.** Call
`registerSkillDirectory(directory, origin)` from the module's
`register.server.ts`; `origin` is the label its skills carry in the list
(`[acme-castings]`). Registered directories rank above the built-in ones and
below `DESIGN_ENGINE_SKILLS_PATH`.

**Session history.** Skill lookups are kept out of the "prior tool calls — do
not repeat" summary a resumed stage is given
(`prompts/tool-call-summary.ts`): a skill's text went with the conversation
that loaded it, so the summary instead names the skills that were loaded and
says to load them again before relying on them.

### Not built yet

- **Skills as controlled documents.** Skills live on disk today. Holding them
  as PLM items — revisions, review and release through a change order, a
  skill attached to the Tool item it describes — is the natural next step for
  an organisation's own.
- **Looking up one row.** A reference file is read whole. A tool that returns
  the rows matching a query would let a table grow past what one read can
  carry.
- **An admin screen** listing the loaded skills and their problems. Today
  that is `npm run skills:check` and the server log.
