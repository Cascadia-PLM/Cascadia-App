# Collaborative Design Engine

## Overview

The Collaborative Design Engine is an AI-assisted product design workflow that transforms a natural-language product description into fully materialized PLM items -- requirements, a hierarchical Bill of Materials (BOM), individual CAD files, and assembled geometry. The process is human-in-the-loop: the AI drafts each artifact, the user reviews, edits, and confirms before the engine advances to the next stage.

The engine runs as a multi-stage pipeline:

```
Description
  -> Requirements Drafting -> Requirements Review
  -> BOM Drafting          -> BOM Review
  -> Electronics           -> Electronics Review   (designs with a circuit board)
  -> CAD Generation        -> CAD Review
  -> Assembly Composition  -> Assembly Review
  -> Firmware              -> Firmware Review      (designs with firmware)
  -> Simulation            -> Simulation Review
  -> Materialization
  -> Complete
```

**Materialization is the last stage.** It is the session's commit and its only write into PLM: until it runs, a session owns no item, the geometry it generates is staged against the session itself ([Staged Files](#staged-files)), and any earlier review gate can be reopened. Abandoning a session leaves nothing behind in the design.

Which stage follows which is decided in one place, `nextStageAfter()` in `design-engine/stage-flow.ts`, from the canonical order in `DESIGN_SESSION_STAGE_ORDER` and from what the session contains. A BOM with nothing to generate geometry for skips CAD and assembly and goes from BOM review straight to materialization. Electronics (`electronics_drafting`, `electronics_review`), firmware (`firmware_drafting`, `firmware_review`) and simulation (`simulation`, `simulation_review`) are optional units: a session enters one only when the predicate registered for it with `registerStageApplicability()` says the session needs it — a board in the BOM, a Software part, any BOM at all. Those stages, the checks simulation runs and the correction loop a failed check drives are described in [Electronics, Firmware, Simulation and Correction](./design-engine-multidomain.md).

Each transition is explicit. The user must confirm a review stage before the engine moves forward. At any drafting stage, the AI may ask clarification questions; the user answers, and the stage resumes with enriched context.

**Key entry point**: The user navigates to `/designs/collaborative/$sessionId` to open the workspace, or initiates a session from the AI chatbot via the `initiate_collaborative_design` tool.

## Design Stages

### Stage 1: Requirements Drafting

**Stage key**: `requirements_drafting`

The LLM analyzes the product description and produces structured requirements. It uses tool-calling to interact with the PLM system and build requirements incrementally.

**What happens**:

1. The engine loads the AI provider configuration for the session's program.
2. A system prompt is constructed containing the product description, any prior clarification answers, user guidance messages, and (on resume) already-proposed requirements.
3. The LLM is given four tools: `search_existing_designs`, `search_parts_library`, `propose_requirement`, and `ask_clarification`.
4. As the LLM calls `propose_requirement`, each requirement is streamed to the client as an `artifact_update` event and persisted to the database.
5. If the LLM calls `ask_clarification`, the stream pauses. The session stays at `requirements_drafting` so that when the user answers, the stage resumes with the answer incorporated.
6. When the LLM finishes without requesting clarification, the stage transitions to `requirements_review`.

**Requirement structure** (each `RequirementDraft`):

| Field                | Type   | Description                                                        |
| -------------------- | ------ | ------------------------------------------------------------------ |
| `tempId`             | UUID   | Temporary ID for cross-referencing before materialization          |
| `name`               | string | Short requirement name                                             |
| `description`        | string | Detailed description with acceptance criteria                      |
| `requirementType`    | enum   | `Functional`, `Performance`, `Interface`, `Constraint`, `Other`    |
| `priority`           | enum   | `low`, `medium`, `high`, `critical`                                |
| `verificationMethod` | enum   | `Analysis`, `Inspection`, `Test`, `Demonstration`, `Documentation` |
| `rationale`          | string | Why this requirement is needed                                     |
| `confidence`         | number | 0--1 confidence score                                              |
| `source`             | enum   | `ai` or `user`                                                     |

**Guidelines baked into the prompt**:

- Aim for 5--15 requirements for a typical component
- Cover both functional and non-functional requirements
- Consider manufacturability, testability, and cost constraints
- Mark uncertain requirements with lower confidence scores

### Stage 2: Requirements Review

**Stage key**: `requirements_review`

The user reviews AI-generated requirements in the left panel of the workspace. They can:

- **Edit** any requirement field (name, description, type, priority, verification method, rationale)
- **Remove** requirements that are not relevant
- **Add** new requirements manually (these are marked `source: 'user'`)
- **Send a message** to provide additional guidance -- if the stage is still in drafting mode, this re-invokes the LLM with the new context

When satisfied, the user clicks **Confirm Requirements** to advance to BOM drafting.

### Stage 3: BOM Drafting

**Stage key**: `bom_drafting`

The LLM decomposes the product into a hierarchical BOM tree, using confirmed requirements as input. This is the most tool-intensive stage with ten available tools (see [BOM Drafting Tools](#bom-drafting-tools) below).

**What happens**:

1. A system prompt is built containing the product description, confirmed requirements list, clarification history, user messages, and (on resume) the partial BOM tree.
2. The LLM works through three phases guided by the prompt:
   - **Phase 1 -- Structure**: Build the complete tree top-down. Create the root assembly, decompose into sub-assemblies (Phantom type), search for existing parts, propose new parts, and link requirements.
   - **Phase 2 -- Interfaces**: Define mechanical interface features on every Manufacture part (mounting holes, mating faces, shafts, etc.).
   - **Phase 3 -- Assembly Mappings**: Define how children connect within each assembly node.
3. After the initial LLM call completes, a **gap detection** pass runs. If it finds undecomposed assemblies, parts without interfaces, assemblies without mappings, Manufacture parts with no tool assigned from the session toolset, or Manufacture parts with no geometry specification (`cadGenerationHint`), it triggers up to 4 **continuation passes** with targeted prompts. The last two are Phase 4 of the prompt: the validator blocks confirmation without a tool assignment, so a run that stopped after Phase 3 must not pass gap detection.

**Purchased components that occupy space** — a servo, a motor, a bearing, a board — are given interfaces and a `cadGenerationHint` describing their datasheet envelope, like a Manufacture part. Fasteners, adhesives and cable are not. See [Which parts get CAD](#which-parts-get-cad).

**A silent stream** is reported, not waited out. While a model turn sends nothing, the loop emits a `progress` event every 20 seconds with the elapsed time; after five minutes of silence the request is torn down and retried as a dropped connection (twice), then the stage fails with a message saying the provider stopped responding. A working turn is never that quiet — text streams, and each tool call announces itself as the model starts writing it.

**A turn cut off at the output cap** executes none of the tool calls it wrote. The shared agent loop (`stages/agent-loop.ts`) detects the truncation and goes round again, telling the model why and to work in smaller turns, rather than reporting an empty stage as complete. 4. After all passes complete, the BOM is validated (see [Validation](#bom-validation)). 5. The stage transitions to `bom_review`.

**BOM node structure** (each `BomNodeDraft`):

| Field                 | Type                       | Description                                      |
| --------------------- | -------------------------- | ------------------------------------------------ |
| `tempId`              | UUID                       | Temporary ID                                     |
| `name`                | string                     | Part/assembly name                               |
| `existingItemId`      | string?                    | PLM item ID if reusing an existing part          |
| `isNew`               | boolean                    | Whether this is a new part or reused             |
| `quantity`            | number                     | Quantity in parent assembly                      |
| `findNumber`          | number?                    | Position identifier within parent                |
| `children`            | BomNodeDraft[]             | Child nodes                                      |
| `requirementTempIds`  | string[]                   | Linked requirement tempIds                       |
| `partType`            | enum?                      | `Manufacture`, `Purchase`, `Software`, `Phantom` |
| `material`            | string?                    | Material specification                           |
| `rationale`           | string                     | Why this part exists                             |
| `confidence`          | number                     | 0--1 confidence score                            |
| `parametricSpec`      | ParametricPartSpec?        | Spec for instant parametric CAD generation       |
| `interfaces`          | InterfaceIntent[]?         | Mechanical interface definitions                 |
| `interfaceMappings`   | InterfaceMapping[]?        | How children connect (assemblies only)           |
| `cadGeneration`       | CadGenerationStatus?       | Per-node CAD generation status                   |
| `assemblyComposition` | AssemblyCompositionStatus? | Per-node assembly status                         |

### Stage 4: BOM Review

**Stage key**: `bom_review`

The user reviews the BOM tree in the left panel. The panel displays:

- An expandable tree view with quantity, part type badges, and interface indicators
- Validation issues (errors block confirmation, warnings are informational)
- A **Requirements Coverage** matrix showing which requirements are linked to which parts
- Badges indicating parametric specs and interface counts per node

When satisfied, the user clicks **Confirm BOM**. The session advances to CAD generation — or, when no part in the BOM needs geometry generated, straight to materialization.

### Stage 5: CAD Generation

**Stage key**: `cad_generation`

Generates a STEP file for every new part that needs geometry. Two generation paths are available. The session has no items at this point, so each STEP is staged against the session and the part's BOM node rather than attached to an item; `cadGeneration.stepFileKey` holds the staged file's id.

#### Which parts get CAD

One definition, in `design-engine/bom-structure.ts`, shared by the CAD stage, assembly ordering and BOM gap detection so they cannot disagree:

| Node                                                              | Treated as                                                                |
| ----------------------------------------------------------------- | ------------------------------------------------------------------------- |
| New Manufacture part with no children                             | A part: gets CAD                                                          |
| New Manufacture part whose only children are Purchase leaves      | A **fabricated part** (cut from the stock beneath it): one body, gets CAD |
| New Purchase leaf with a `cadGenerationHint`                      | A **reference model** of a bought component: gets simplified CAD          |
| Any other node with children                                      | An assembly: its children are placed                                      |
| Purchase leaf without a hint (fasteners, cable), Software, reused | No geometry                                                               |

The raw-stock pattern the BOM prompt asks for — a finished part with its stock as a child — makes the part a non-leaf. Before this rule such parts were never modelled and silently dropped out of their parent assembly.

**Parametric generation** (fast, ~1 second): Parts with a `parametricSpec` **and no interfaces** are dispatched to the CadQuery worker via RabbitMQ. A template is a bare shape and knows nothing of the part's holes or bores, so a part that has interfaces goes to the agent instead, with the template and its parameters given as the envelope to build the features into. Available shape templates:

| Template                | Required Parameters                                |
| ----------------------- | -------------------------------------------------- |
| `bushing`, `spacer`     | `od`, `id`, `length`                               |
| `tube`                  | `od`, `wall_thickness`, `length`                   |
| `plate`                 | `width`, `height`, `thickness`                     |
| `plate_with_holes`      | `width`, `height`, `thickness`, `hole_diameter`    |
| `block`                 | `width`, `depth`, `height`                         |
| `bracket_l`             | `leg1_length`, `leg2_length`, `width`, `thickness` |
| `bracket_u`             | `base_length`, `leg_height`, `width`, `thickness`  |
| `extrusion_rectangular` | `width`, `height`, `length`                        |
| `extrusion_circular`    | `diameter`, `length`                               |

**AI FreeCAD generation** (typically one to three attempts, tens of seconds to a few minutes each): Parts without a parametric spec go to the FreeCAD agent (`cad-generation/freecad-agent.ts`). The AI provider configured for the instance writes a FreeCAD Python script from a specification built from:

- Part name, description, and material
- Interface definitions (mounting features, dimensions)
- Parent assembly context and sibling part information
- Overall product description

The FreeCAD worker (`cascadia-workers-freecad-runner/`) runs each script headlessly and reports back (exception and traceback, or solid count, volume, bounding box and the hole/boss patterns measured on the solid); the model revises on failure until the geometry is valid or the admin-configured attempt budget is spent.

Each script also declares **interface frames** — where every interface listed in the specification ended up in the part's own coordinates, and which way it faces. The worker validates them and reports each one's distance from the part's surface; the agent is told about any it missed or misplaced. They are stored on the node (`cadGeneration.interfaceFrames`) and are what assembly placement is computed from. The accepted script is stored on the node and handed back for revision on regeneration. See [CAD Services](./cad-services.md).

**Concurrency**: Parts are generated in parallel with a configurable concurrency limit (default 3, controlled by the `CAD_GENERATION_CONCURRENCY` env var).

**Settings**: The **CAD Generation** section of **Admin → AI Assistant** (`/admin/ai`) holds the switch, the attempt budget and the script timeout. The model is the AI provider configured above it; there is no separate key.

**Flow**:

1. Walk the BOM tree to collect every part that needs CAD (see the table above)
2. For each part, dispatch to either parametric or FreeCAD-agent generation
3. The workers store the resulting STEP files in the vault's storage and register each as a `design_session_files` row for the part's node (CadQuery for parametric and mechanism parts, the FreeCAD runner for agent parts)
4. Stream progress events (`[n/total] Part CAD generated/failed`)
5. Update `cadGeneration` status on each BOM node
6. Transition to `cad_review`

### Stage 6: CAD Review

**Stage key**: `cad_review`

The user reviews generated CAD files in the `CadReviewPanel`. For each part:

- A status icon shows success (checkmark), failure (alert), or pending
- A **generation method badge** distinguishes parametric vs AI-generated parts
- A **Regenerate** button allows re-generating with optional user feedback text

**Regeneration** invokes `regeneratePartCad()`, which:

1. Re-generates the STEP file (parametric via job, or the FreeCAD agent with the feedback appended to the specification and the previous script handed back for revision)
2. Stages the replacement file as a new `design_session_files` row and points the node at it (the superseded row stays behind, unreferenced, and is never attached)
3. Marks ancestor assemblies as **stale** via `cascade-recompose`, since the child geometry changed

When satisfied, the user clicks **Confirm CAD & Proceed to Assembly**.

### Stage 7: Assembly Composition

**Stage key**: `assembly_composition`

Composes assemblies bottom-up: LLM-planned transforms, a FreeCAD assembly script as the portable record, and STEP rendering via the CadQuery/OCCT worker.

**Processing order**: Assemblies are processed via post-order traversal (deepest sub-assemblies first, root last) computed by `computeAssemblyOrder()`.

**For each assembly node**:

1. **Readiness check**: All child Manufacture parts must have CAD complete; all child sub-assemblies must have composition complete.
2. **Composable geometry check**: Skip assemblies where no children have STEP files (e.g., all Purchase parts).
3. **Assembly planning**: The `AssemblyPlanner` sends the assembly node's children (bounding boxes in their own coordinates, quantities, interfaces with their frames, and interface mappings) to the LLM. The LLM produces a reasoning section and one placement per _instance_ of each child, in one of two modes:
   - `mate`: this interface of mine meets that interface of a placed part (facing opposed or aligned, an optional twist, gap and offset). The transform is computed by `mate-solver.ts`; the model is not asked to compose rotations.
   - `fixed`: an explicit transform, for the base part and for children with no frames.
4. **Resolution and verification**: `assembly-plan-resolver.ts` resolves mates in dependency order and names what it cannot resolve (an unknown interface, a cycle, an instance never placed). The plan is then placed on the worker with `checkOnly` — no file stored — which reports where each part landed and the exact overlap volume of every interfering pair of solids. Those findings, plus any mapped part that touches nothing, go back to the planner for up to two revision rounds; the best plan seen is the one rendered. The outcome is kept on the node (`assemblyComposition.verification`) and shown in the review panel.
5. **Assembly script generation**: `generateAssemblyScript()` serializes the plan to a FreeCAD Python script that reads each child STEP and applies its transform (kept on the node as `assemblyScript`, a portable side artifact).
6. **Interface propagation**: `computeExposedInterfaces()` determines which child interfaces are not consumed by internal mappings and propagates them up for parent-level use. The frames of those interfaces are carried up too (`assemblyComposition.exposedFrames`), transformed into the assembly's coordinates, so the parent can mate a sub-assembly by a feature of one of its parts.
   - **Loose groups.** A grouping in the BOM is not always a unit: the four wheels go on two different axles, a seat and a pedal plate both bolt to the frame, padding and a flag hang on the cage. Composed on its own such a group can only be a guess, and it then lands in the parent as one rigid, wrong block. So the planner of a Phantom assembly below the top may answer `{ "defer": true, "reason" }` instead of a plan. The node is marked `assemblyComposition.deferred` and is composed by its **parent**, after the parent's own parts are placed: it is planned in the parent's coordinates against a list of every piece already in place and the box each occupies (`assembly-surroundings.ts`), rendered to its own STEP, and placed in the parent at identity. A deferred group is never composed on its own again — the parent recomposing is what recomposes it.
   - **Contents.** Every composed sub-assembly is shown to its parent's planner with what it holds and where (name and box per part, in the sub-assembly's coordinates), not only its overall bounding box.
7. **STEP rendering**: `renderAssemblyStep()` submits a `generation.cad.assemble` job to the CadQuery/OCCT worker, which imports each child STEP (a staged session file, or a vault file), applies the plan's transforms, and stores one composed STEP assembly, staged against the session and the assembly's BOM node. On success the node gets `status: 'complete'` with `assemblyStepFileKey` and a `boundingBox` (used by the parent assembly's planning). `status: 'code_only'` (plan + script, no geometry) now arises only for a session materialized under the old order whose item or branch cannot be resolved; a staged render needs neither. See [cad-services.md](./cad-services.md) for the rendering details and rotation convention.

### Stage 8: Assembly Review

**Stage key**: `assembly_review`

The user reviews the composed assemblies in the `AssemblyReviewPanel`. They can:

- View the assembly composition status for each node
- Trigger **recomposition** if changes are needed
- Click **Confirm Assembly** to move on to materialization

On confirmation, the session transitions to `materialization`, where the preview of what will be created is shown.

### Stage 9: Materialization

**Stage key**: `materialization`

The last stage: it converts the reviewed session into real PLM data — items, BOM relationships, and the files generated for them. It has three phases: plan, preview, and execution.

**Plan**: `MaterializationService.plan()` computes the materialization contract — exactly what executing will do. Both the preview and the execution derive from this shared plan, so the message shown to the user cannot drift from the actual behavior. The plan has one of three modes:

| Mode            | When                                                | What happens                                                                                                                                                        |
| --------------- | --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `create_design` | Session has no target design                        | A new design is created in the session's program; all items are created in `Draft` state on its `main` branch                                                       |
| `add_to_design` | Target design exists and is pre-release             | Items are created in `Draft` state directly on the design's `main` branch                                                                                           |
| `eco_required`  | Target design has released items (branch-protected) | An ECO is created and the new items are added to its branch (as `added` working copies, registered with the `release` change action); they release when it's merged |

No ECO is created in the `create_design`/`add_to_design` modes: pre-release designs are directly editable, and revision letters are assigned later when the design is first released through an ECO. In `eco_required` mode the ECO is the mechanism for releasing the new items — revision letters are assigned when the ECO is approved and merged to `main`.

**Preview** (automatic on entering the stage): `MaterializationService.preview()` returns the plan plus counts from walking the BOM tree:

- New parts to create
- Existing parts to reuse
- New requirements to create
- BOM relationships to establish

The `MaterializationPreview` component renders the plan as a "What will happen" summary, with summary cards and a scrollable item list.

**What the user has to be allowed** (`authorizeMaterialization`, `design-engine/materialize-access.ts`). Materialization writes only what the session's owner could write by hand, and all of it is checked before the first write. A refusal creates nothing and leaves the session as it was:

- The target design is one they may open, in the session's program. Checked when a session is created or forked as well, and again here, because memberships change in between. It is the design the run will really write to: for a session without one that is resumed, the design the failed run made, whether the journal names it or it is found again by its code.
- Every existing item the BOM names is one they may open, and so is everything beneath an assembly that is pulled in from another design.
- `parts:create` for the parts; `parts:update` when lines are added to an assembly that already exists; `requirements:create` and `work_instructions:create` when the session creates those; `change_orders:create` and the program's _Create change orders_ right for the ECO; the program's _Manage Designs_ right for a new design. An API key's scope has to cover them too.

Before that, a session writes nothing into PLM, and a person needs no role permission to start or steer one: being in the program, and the session being theirs, is enough. An API key is asked more, because its scope says neither: `parts:create` to start, change, fork or run a session. And once a session is materialized, what it generates goes onto the parts it made, so running it then takes `parts:update` — of the role and of a key — as generating CAD from a part's own page does.

**Execution** (on user confirmation): `MaterializationService.execute()` re-derives the plan, then:

1. Creates the target Design if the session has none (mode `create_design`)
2. In `eco_required` mode, creates the ECO (`ItemService.create('ChangeOrder', …)`), starts its workflow, and creates its branch (`ChangeOrderService.addDesign`); items are then created on that branch instead of `main`
3. Creates Requirement items in `Draft` state (mapping priority and type enums to PLM equivalents)
4. Creates Part items in `Draft` state depth-first (leaves before parents) so BOM relationships can be established bottom-up
5. Creates BOM relationships between parent and child parts (see [Assemblies that already exist](#assemblies-that-already-exist))
6. Attaches the session's staged files to the items their BOM nodes became (see [Staged Files](#staged-files))
7. Queues the CAD converter for each STEP it just attached, as an upload would, so the item page's viewer has a GLB/STL to show. Best effort: with no queue or no converter the item keeps its STEP and the conversion can be started from its page
8. Marks the session `complete` and records the materialization result

In `eco_required` mode, items are created via `ItemService.createOnBranch()` as `added` working copies. That create also lists each one on the ECO with the `release` change action, in the same transaction, so it appears in the Affected Items tab; materialization registers nothing itself. Nothing is written to `main` until the ECO is approved and merged.

The materialization result is persisted in `artifacts.materializationResult`: the design, the ECO if one was created, the `tempId -> itemId` mapping, and `attachedFiles`, the number of staged files that became vault files. Its presence is what marks a session as materialized.

`POST /sessions/:id/materialize` is refused unless the session is at the `materialization` stage: run earlier it would commit whatever geometry happened to be finished and end the session there.

A run that fails part-way is resumable. Each completed step is journaled on the session, and the file attachment records itself on each staged row, so running it again creates no second item, edge or vault file. An item that the crash kept out of the journal is found by the marker it was created with (`materializationKey` in its attributes), and taken on only when it stands in the design the run fills; the ECO, only when it is linked to that design. No client can set the marker. The checks above are made again for the run that resumes.

**When a session cannot be finished.** A session keeps the design it was started for; it cannot be pointed at another one. What helps depends on what stands in the way:

- **A right is missing** (_Manage Designs_ for a new design, `parts:create`, …): once the program or an administrator has given it, materialize again. The session waits unchanged.
- **The design has left the session's program, or its user can no longer open it**: once it is back within reach, materialize again. Otherwise start a new session. A session that named no design can be forked instead, and the fork creates a design of its own.
- **An earlier run failed, and since then its change order was cancelled or released, or the design it had made has come under change control**: fork the session. The fork starts from the same artifacts with a change order, or a new design, of its own; what the failed run created stays where it is.

#### Assemblies that already exist

A session may place its parts under an assembly it did not create. That assembly is changed only the way its owner could change it:

- **In a protected design**, it is checked out to the session's ECO, which lists it there, and the line goes on its working copy (`SystemEdits`, `cascadia-api/src/services/system-edit.ts`, the same path a sheet import takes). `main` holds what it held until the ECO is released. Checkouts the run took are given back when it ends; one the user already held stays held.
- **In a design that has released nothing**, the line goes on `main` and passes the ordinary edit gate.
- **An assembly of a library or of another design** is used as it stands. A BOM that draws new lines under one is refused before anything is written.
- **One that cannot be edited** — somebody else has it checked out, the ECO is in review, it is retired — stops the run with the reason. Materializing again once it can be edited finishes the run.

The version meant is the one the ECO's branch shows, else `main`'s current one, whichever version the BOM recorded. A line the assembly already has is left as it is.

**Sessions from the old order.** Materialization used to come straight after the BOM, with CAD and assembly generated afterwards against the items. A session that was materialized that way carries its `materializationResult` while still in a CAD stage; it is recognised by that, its remaining CAD and assemblies attach directly to the items it created, and confirming its assembly review completes it without a second materialization.

**Files generated after materialization** exist only for those sessions; in the present order everything is generated and staged first. They go to the items the session itself created, on the branch it created them on, and only while an item is still an unreleased draft. A released version, and an assembly the session merely reused, keep the files they have. The items are not checked out for it: a file is attached although a colleague has the item checked out or its change order is in review, so whoever reviews such a change order should have the session finished first. Once the design has left the session's program or its user's reach, the session generates nothing more.

On success the session transitions to `complete` and its status is set to `completed`.

## BOM Drafting Tools

The BOM stage provides these LLM-callable tools:

### Data retrieval tools

| Tool               | Purpose                                                |
| ------------------ | ------------------------------------------------------ |
| `search_parts`     | Search existing parts in PLM by query, type, and limit |
| `get_existing_bom` | Get the BOM structure of an existing part              |
| `get_item_details` | Get full details of a specific item                    |

### BOM construction tools

| Tool                       | Purpose                                                                                                                            |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `propose_new_part`         | Create a new part node with name, type, material, rationale, requirement links, and optional `parametricSpec`. Returns a `tempId`. |
| `add_existing_to_bom`      | Add an existing PLM item to the BOM tree. Returns a `tempId`.                                                                      |
| `set_bom_parent`           | Move/re-parent a node after creation                                                                                               |
| `link_requirement_to_part` | Link a requirement to a BOM node for coverage tracking                                                                             |

### Interface definition tools

| Tool                              | Purpose                                                    |
| --------------------------------- | ---------------------------------------------------------- |
| `set_part_interfaces`             | Define mechanical interface features on a Manufacture part |
| `set_assembly_interface_mappings` | Define how children connect within an assembly             |

### Revision tools

For a BOM that is being revised rather than drafted — a variant, an approved
correction, a comment the user left on a part.

| Tool             | Purpose                                                                                         |
| ---------------- | ----------------------------------------------------------------------------------------------- |
| `get_draft_part` | Read a draft part's full definition (geometry description, interfaces, constraints)             |
| `revise_part`    | Change a draft part in place: name, material, quantity, geometry description, catalog component |
| `remove_part`    | Take a part, and everything beneath it, out of the draft. The root assembly cannot be removed   |

The requirements stage has the matching pair once requirements exist:
`revise_requirement` changes one in place, and `withdraw_requirement` marks
one that no longer applies as rejected with the reason, so it stops driving
the BOM and is never materialized.

### Interaction tools

| Tool                    | Purpose                                                   |
| ----------------------- | --------------------------------------------------------- |
| `ask_bom_clarification` | Ask the user a clarification question (pauses the stream) |

**Key constraint for interface mappings**: `set_assembly_interface_mappings` can only reference **direct children** of the assembly node. Cross-assembly connections must be defined on the shared parent assembly. The tool validates this and returns an error with the child list if invalid references are provided.

## Session Persistence

### Database Schema

Design sessions are stored in the `design_sessions` table:

```
design_sessions
  id              UUID (PK, auto-generated)
  user_id         UUID (FK -> users, NOT NULL)
  ai_chat_session_id  UUID (FK -> ai_chat_sessions, nullable)
  program_id      UUID (FK -> programs, NOT NULL)
  design_id       UUID (FK -> designs, nullable)
  title           VARCHAR(255)
  stage           VARCHAR(50), default 'idle'
  status          VARCHAR(20), default 'active'
  description     TEXT
  artifacts       JSONB (DesignArtifacts)
  llm_history     JSONB (Array<LlmHistoryEntry>)
  pending_guidance  JSONB (Array<UserMessage>, default [])  -- mid-stream steering mailbox
  created_at      TIMESTAMPTZ
  updated_at      TIMESTAMPTZ
  completed_at    TIMESTAMPTZ
  materialized_design_id  UUID (FK -> designs, nullable)
  error_message   TEXT
  forked_from_session_id  UUID (FK -> design_sessions, nullable)  -- fork lineage
```

**Indexes**: `user_id`, `program_id`, `status`.

**Relations**: Links to `users`, `programs`, `designs`, and `ai_chat_sessions`.

Review-gate snapshots live in a separate append-only table (separate because
the artifacts JSONB has two independent full-blob writers — the stage loop
and the client PATCH — that would clobber anything embedded in it):

```
design_session_snapshots
  id                  UUID (PK)
  session_id          UUID (FK -> design_sessions, cascade)
  stage               VARCHAR(50)   -- the review gate that was confirmed
  seq                 INTEGER       -- monotonic per session
  artifacts           JSONB         -- full DesignArtifacts at confirm time
  llm_history_length  INTEGER       -- for llmHistory truncation on reopen
  created_at          TIMESTAMPTZ
```

A snapshot is written by every `confirm_*` action. The latest snapshot for a
stage is the **diff base** for that review gate and the **restore target**
for `reopen_stage`.

### Staged Files

A `vault_files` row belongs to an item, and a session has no items until its
last stage. Everything it generates before then is registered in
`design_session_files`, against the session and the BOM node the file is for:

```
design_session_files
  id                          UUID (PK)
  session_id                  UUID (FK -> design_sessions, cascade)
  node_temp_id                VARCHAR(100)  -- the BOM node's tempId
  kind                        VARCHAR(50)   -- 'part_step', 'assembly_step', …
  file_name                   TEXT
  mime_type                   VARCHAR(200)
  file_size                   BIGINT
  file_hash                   VARCHAR(64)
  storage_path                TEXT          -- relative to the vault root
  metadata                    JSONB         -- what cad_metadata carries on a vault file
  materialized_vault_file_id  UUID          -- set when attached to an item
  created_at                  TIMESTAMPTZ
```

The bytes are stored under the vault root exactly as a vault file's are; only
the row differs. The workers write the rows (`insert_session_file` in
`cascadia-workers-commons`) when a generation job names a session instead of
an item, and resolve a file id against either table when they read one back.

**Attachment at materialization** (`DesignSessionFileService.attachToItems`,
`design-engine/session-files.ts`): for each staged row whose node became an
item in this materialization, a `vault_files` row is inserted for that item on
the branch the items were created on — the ECO's branch in `eco_required`
mode, otherwise the design's `main` (`session-branch.ts`) — pointing at the
same `storage_path`, and its id is written to `materialized_vault_file_id` in
the same transaction. That column is what makes attachment happen exactly
once across resumed runs. STEPs are filed as `cad_model` with the staged
metadata as `cad_metadata`; other kinds map to the nearest vault category.

Two kinds of row are deliberately left staged:

- **Geometry the BOM no longer names.** Regenerating a part stages a new row
  and reopening a gate restores artifacts from before the CAD ran; the
  superseded rows remain. Only the row a node's `stepFileKey` /
  `assemblyStepFileKey` points at is attached.
- **Files for a node that reuses an existing item.** Materialization did not
  create that item and has no working copy of it to attach to.

The artifacts are not rewritten: `stepFileKey` keeps naming the staged row,
and the staged row names the vault file it became.

**Forks.** A fork of an unmaterialized session keeps its stage and its
generated geometry, and gets copies of the staged rows (same `storage_path`,
new ids, unattached) with the file keys in its BOM re-pointed at them. Rows
are never shared between sessions: the row is what a materialization claims.

### Variants

A **variant** is a new design derived from a finished one by a stated change:
_"make a new design based on this one, but make it electric."_ The _New
variant_ action on a materialized session takes that one sentence and creates
a session that starts with everything the source ended with — requirements,
BOM, and its own copies of the staged geometry — and re-enters at
**requirements drafting** with the change as guidance. The change is carried
through each stage in turn and reviewed at each gate.

What the change does not touch is not done again, in two senses
(`design-engine/variant.ts`):

- **Geometry.** A part whose definition is unchanged keeps the geometry it
  had. A part whose definition changed loses it at the BOM gate, and every
  assembly above it is recomposed. Simulation checks are planned afresh and
  work instructions are written for the assemblies that are new.
- **Identity.** A part the change left alone _is the same part_. At the BOM
  gate each such node becomes a reuse of the item the source session created
  for it; at materialization it is pulled into the new design as a **usage**
  of that item — same part number, linked to its definition, the mechanism
  behind the structure editor's _Use Existing_, because a BOM line may only
  point into its own design or a library. A wholly unchanged sub-assembly
  comes across with its BOM lines. A part that changed in any way — its
  definition, its geometry, anything beneath it — is a new item. The root is
  always new: it is the variant design's own top assembly.

Sharing is derived, never remembered: `reconcileVariant` works it out from
the source's record at the BOM gate and again at materialization, so a part
a correction regenerates three stages later stops being shared without
anything having to un-mark it. The session's `artifacts.variant` holds the
source's record (item per node, each node's definition and geometry as
copied) and the last reconciliation's counts; `forked_from_session_id` names
the source. `MaterializationResult.sharedItems` lists the usages apart from
`createdItems`.

A variant always materializes into a design of its own. Requirements are
created anew in it. Deriving needs only read access to the source, which is
left exactly as it was.

Unlike a fork, a variant requires a materialized source — a fork explores an
alternative to a session still in progress, and a fork of a materialized
session starts again from the BOM with no geometry.

### Artifacts JSONB Structure

The `artifacts` column stores all working data for the session as a single JSONB document:

```typescript
interface DesignArtifacts {
  description: string
  toolset?: DesignSessionToolset
  requirements: Array<RequirementDraft> // each carries reviewStatus/reviewNote
  bom: BomDraft | null // each node carries reviewStatus/reviewNote
  bomRejections?: Array<BomRejectionEntry> // tombstones of rejected parts
  itemComments?: Array<ItemComment> // per-item feedback threads
  clarifications: Array<ClarificationEntry>
  userMessages: Array<UserMessage>
  pendingClarificationId?: string
  pendingClarification?: { id; question; options?; multiSelect?; context? }
  materializationResult?: MaterializationResult
  cadGenerationState?: CadGenerationState
  // Reserved for the electronics, firmware and simulation stages and the
  // correction loop (design-engine/multidomain-types.ts)
  electronics?: ElectronicsArtifacts
  firmware?: FirmwareArtifacts
  simulation?: SimulationArtifacts
  iteration?: IterationArtifacts
}
```

**Per-item review state**: AI proposals carry
`reviewStatus: 'proposed' | 'accepted' | 'rejected' | 'edited'`. The
`confirm_requirements` / `confirm_bom` gates refuse while any item is still
`proposed` (pass `force: true` to override). Rejected requirements stay in
the list (struck through, excluded from BOM prompts, coverage, and
materialization); rejected BOM nodes are removed and tombstoned into
`bomRejections`. Rejections — with the user's reasons — are injected into
the stage prompts so re-runs don't re-propose them, and AI mutations of an
accepted node reset it to `proposed` (the acceptance covered the old
content).

**Item comments**: unresolved `itemComments` render as "Item-Specific
Feedback" in the requirements/BOM prompts, fold into `regenerate_part`
feedback, and pass to the assembly planner as user notes.

This design keeps all stage data in one place, avoids extra tables/joins, and allows the engine to resume from any point by reloading the session.

### Session Service

`DesignSessionService` provides CRUD operations:

- `create(userId, input)` -- Create a new session with initial artifacts
- `getById(id)` -- Fetch a session
- `updateArtifacts(id, artifacts)` -- Update the artifacts JSONB
- `updateStage(id, stage)` -- Transition to a new stage
- `updateStatus(id, status, errorMessage?)` -- Set session status
- `saveLlmHistory(id, history)` -- Persist LLM conversation history
- `getUserSessions(userId)` -- List all sessions for a user
- `getUserActiveSessionsForProgram(userId, programId)` -- Active sessions in a program
- `setMaterializedDesign(id, designId, stage)` -- Mark session as materialized and move it to the stage that follows
- `fork(id, userId, options?)` -- Copy a session, with its own staged file rows, to explore an alternative
- `deriveVariant(id, userId, { changeBrief, title? })` -- Start a variant of a materialized session (see [Variants](#variants))

### Session Statuses

| Status      | Meaning                              |
| ----------- | ------------------------------------ |
| `active`    | Session is in progress               |
| `paused`    | User paused the session              |
| `completed` | All stages finished and materialized |
| `failed`    | An error occurred                    |

### Session Stages

| Stage                   | Description                      |
| ----------------------- | -------------------------------- |
| `idle`                  | Session created, not yet started |
| `requirements_drafting` | LLM is generating requirements   |
| `requirements_review`   | User is reviewing requirements   |
| `bom_drafting`          | LLM is building the BOM          |
| `bom_review`            | User is reviewing the BOM        |
| `electronics_drafting`  | Circuit boards being designed    |
| `electronics_review`    | User is reviewing the boards     |
| `cad_generation`        | STEP files being generated       |
| `cad_review`            | User is reviewing generated CAD  |
| `assembly_composition`  | Assemblies being composed        |
| `assembly_review`       | User is reviewing assemblies     |
| `firmware_drafting`     | Firmware being written and built |
| `firmware_review`       | User is reviewing the firmware   |
| `simulation`            | Checks planned, chosen and run   |
| `simulation_review`     | Results, and any corrections     |
| `materialization`       | Preview/execute materialization  |
| `complete`              | Session finished                 |
| `error`                 | Terminal error state             |

The table is in pipeline order. The electronics, firmware and simulation
stages are visited only by sessions they apply to (`stage-flow.ts`,
`stage-applicability.ts`).

## SSE Streaming

The design engine uses Server-Sent Events (SSE) for real-time streaming of stage execution to the client.

### Architecture

```
Client (useDesignEngineStream)
  |
  |-- POST /api/v1/design-engine/sessions/:id/stream
  |     body: { action, questionId?, answer?, message?, tempId?, feedback? }
  |
  v
Server (stream.ts)
  |-- Validates action
  |-- Dispatches to engine method (runRequirementsStage, runBomStage, etc.)
  |-- Creates ReadableStream from AsyncGenerator<StageEvent>
  |-- Encodes as SSE: "event: stage_event\ndata: {...}\n\n"
  |-- Returns Response with Content-Type: text/event-stream
  |
  v
Client
  |-- Reads stream with ReadableStream reader
  |-- Parses SSE events from text buffer
  |-- Dispatches StageEvent to handleStageEvent reducer
  |-- Updates React state (artifacts, stage, events, errors)
```

### Stream Actions

| Action                       | Type          | Description                                                                                                                                                                                                                                         |
| ---------------------------- | ------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `start_toolset`              | Streaming     | Start toolset establishment                                                                                                                                                                                                                         |
| `start_requirements`         | Streaming     | Start requirements drafting                                                                                                                                                                                                                         |
| `start_bom`                  | Streaming     | Start BOM drafting                                                                                                                                                                                                                                  |
| `start_cad_generation`       | Streaming     | Start CAD file generation                                                                                                                                                                                                                           |
| `start_assembly_composition` | Streaming     | Start assembly composition                                                                                                                                                                                                                          |
| `regenerate_part`            | Streaming     | Regenerate a single part's CAD                                                                                                                                                                                                                      |
| `resume`                     | Streaming     | Resume whatever stage was in progress (drafting + generation stages; the generation stages skip already-completed parts/assemblies)                                                                                                                 |
| `answer_clarification`       | Streaming     | Answer a clarification question and resume                                                                                                                                                                                                          |
| `send_message`               | Streaming\*   | Send user guidance. With `queue: true` (sent while the client holds an open drafting stream) it enqueues into the steering mailbox instead — the running generation picks it up mid-stream without restarting                                       |
| `confirm_toolset`            | Non-streaming | Advance from toolset_review to requirements_drafting (snapshots artifacts)                                                                                                                                                                          |
| `confirm_requirements`       | Non-streaming | Advance from requirements_review to bom_drafting (snapshots; gated on per-item review, `force` to override)                                                                                                                                         |
| `confirm_bom`                | Non-streaming | Advance from bom_review to cad_generation, or to materialization when the BOM needs no generated geometry (snapshots; gated on per-item review, `force` to override)                                                                                |
| `confirm_cad`                | Non-streaming | Advance from cad_review to assembly_composition (snapshots artifacts)                                                                                                                                                                               |
| `confirm_assembly`           | Non-streaming | Advance from assembly_review to materialization (snapshots artifacts)                                                                                                                                                                               |
| `reopen_stage`               | Non-streaming | Move back to a previously confirmed review gate (`targetStage`), from any later stage including CAD and assembly review, restoring that gate's snapshot and truncating llmHistory to match. Refused once the session is materialized — fork instead |

The actions of the electronics, firmware and simulation stages and of the
correction loop are listed in
[their own page](./design-engine-multidomain.md#stream-actions).

**Other session endpoints**:

- `GET /sessions/:id/snapshots` — snapshot metadata (id, stage, seq, createdAt), newest first
- `GET /sessions/:id/snapshots/:snapshotId` — full snapshot payload (the diff base for review panels)
- `POST /sessions/:id/variant` — start a variant of a materialized session (`{ changeBrief, title? }`): a new session with the source's requirements, BOM and geometry that re-enters at `requirements_drafting`. `400` if the source has not been materialized. See [Variants](#variants).
- `POST /sessions/:id/fork` — copy the session (`{ title?, includeLlmHistory? }`) to explore an alternative. Pending clarifications are cleared. An unmaterialized source is copied as it stands — stage, generated geometry and its own copies of the staged file rows. A materialized source is stripped of materialization/CAD state and re-enters at `bom_review`, so the fork never touches the original's PLM items. Snapshots copy over.

### Stage Events

All events are typed as a discriminated union (`StageEvent`):

| Event Type             | Payload                              | Purpose                                                                                                                                            |
| ---------------------- | ------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `stage_change`         | `{ stage }`                          | Notify stage transition                                                                                                                            |
| `artifact_update`      | `{ artifacts }`                      | Partial artifact update                                                                                                                            |
| `llm_text`             | `{ text }`                           | Streamed LLM text output (delta)                                                                                                                   |
| `tool_call`            | `{ toolName, args }`                 | LLM invoked a tool                                                                                                                                 |
| `tool_result`          | `{ toolName, result }`               | Tool returned a result                                                                                                                             |
| `clarification_needed` | `{ questionId, question, options? }` | LLM is asking the user a question                                                                                                                  |
| `stage_complete`       | `{ stage, summary }`                 | Stage finished with summary message                                                                                                                |
| `error`                | `{ message }`                        | Error occurred                                                                                                                                     |
| `paused`               | `{ reason }`                         | Stream paused (awaiting user input)                                                                                                                |
| `user_message`         | `{ id, text }`                       | User sent a message                                                                                                                                |
| `progress`             | `{ text }`                           | What the stage is doing right now; transient, shown on the status line while a long model turn writes its tool calls, never stored in `llmHistory` |

### Client Hook: `useDesignEngineStream`

The `useDesignEngineStream` hook manages the SSE connection lifecycle:

- Maintains React state: `events`, `isStreaming`, `currentStage`, `artifacts`, `error`
- Provides `sendAction(action, extra?)` to trigger streaming and non-streaming actions
- Provides `sendMessage(text)` for user guidance
- Provides `pause()` to abort the current stream
- Provides `initializeArtifacts(artifacts, stage)` to restore state from a loaded session
- Handles `AbortController` for stream cancellation on unmount or re-invocation

## Requirements Coverage Matrix

The requirements coverage matrix tracks which requirements are satisfied by which BOM parts. It is computed continuously during BOM drafting and displayed during BOM review.

**Data structure**:

```typescript
interface BomDraft {
  // ...
  requirementsCoverage: Record<string, Array<string>> // reqTempId -> [partTempIds]
  uncoveredRequirements: Array<string> // reqTempIds with no linked parts
}
```

The coverage map is rebuilt every time a BOM tool modifies the tree (via the `rebuildAndNotify()` callback). When the BOM is validated, uncovered requirements generate warning-level validation issues.

**UI**: The `RequirementsCoverage` component renders:

- A coverage ratio (`N of M requirements covered`)
- A progress bar (green when 100%, yellow otherwise)
- A list of uncovered requirement names

## Materialization Preview

Before committing anything to PLM, the materialization stage — reached after assembly review, or straight after BOM review when there is no geometry to generate — shows a preview of what will be created. The `MaterializationPreview` component displays:

- **Summary cards**: New parts count, reused parts count, requirements count, BOM relationships count
- **ECO notice**: If the target design has released items, an ECO will be auto-created (shown with a branch icon and explanation)
- **Items list**: Scrollable list of all items to be created, each with name, type badge, and NEW/existing item number badge
- **Two-step confirmation**: "Review & Materialize" button reveals a detailed warning and "Confirm & Create" / "Cancel" buttons

After execution, the `MaterializationResult` component shows what was created with links to navigate to the design and ECO. The generated STEPs are on the created items by then, as vault files.

## Interface Definitions

Interfaces are the bridge between BOM structure and CAD assembly. They describe physical connection features that parts use to mate with each other.

### InterfaceIntent (per-part)

Defined on Manufacture parts via `set_part_interfaces`:

```typescript
interface InterfaceIntent {
  id: string // Unique within the part
  description: string // "4x M4 mounting holes on bottom face"
  mateType:
    | 'coaxial'
    | 'coincident'
    | 'concentric'
    | 'insert'
    | 'parallel_offset'
    | 'tangent'
    | 'fixed_offset'
  geometry: {
    shape: 'circular' | 'rectangular' | 'linear' | 'planar' | 'cylindrical'
    nominalDimensions: Record<string, number> // { diameter: 6, depth: 12 }
    units: 'mm' | 'in'
    count?: number
    patternType?: 'linear' | 'circular' | 'rectangular_grid'
    patternSpacing?: number
  }
  locationHint: string // "bottom face", "left side"
}
```

### InterfaceMapping (per-assembly)

Defined on assembly nodes via `set_assembly_interface_mappings`:

```typescript
interface InterfaceMapping {
  id: string // Unique within the assembly
  partATempId: string // First child part
  interfaceAId: string // Interface on part A
  partBTempId: string // Second child part
  interfaceBId: string // Interface on part B
  mateType: string // How they connect
  positioningIntent: string // LLM's natural-language description
}
```

### Interface Propagation

When a sub-assembly is composed, interfaces consumed by internal mappings are marked as used. Remaining "exposed" interfaces are propagated up for the parent assembly to use. This is computed by `computeExposedInterfaces()` in `cascadia-design-engine/src/cad-generation/interface-propagation.ts`.

### Cascade Recomposition

When a part's CAD is regenerated, all ancestor assemblies become stale and need recomposition. `findAffectedAssemblies()` walks up from the changed part, and `markAssembliesStale()` resets their composition status.

## BOM Validation

The `validateBomDraft()` function runs after BOM drafting completes and checks for:

**Errors (block confirmation)**:

- Root assembly has no name
- Circular references in the tree
- Quantity <= 0 on any node
- New parts with no name
- Parametric spec parameters that are not positive numbers
- Interface dimensions that are not positive numbers
- Interface mappings referencing non-children

**Warnings (informational)**:

- Duplicate find numbers within a parent
- Phantom nodes with no children (incomplete decomposition)
- Manufacture parts with no interfaces or parametric spec
- Interface mappings referencing interface IDs not found on the part
- Children with no interface mappings in an assembly
- Uncovered requirements

## UI Workspace

### Route

`/designs/collaborative/$sessionId` -- Full-page workspace loaded via the route at `cascadia-design-engine/src/routes/designs/collaborative/$sessionId.tsx`. The route loader fetches the session from the API and passes it to `CollaborativeWorkspace`.

### Layout

The workspace is a full-height two-panel layout:

```
+-------------------------------------------------------+
| [icon] Session Title    [Stage Indicator]  [Pause] [X] |
+---------------------------+---------------------------+
|                           |                           |
|   Left Panel:             |   Right Panel:            |
|   Artifacts               |   Activity Feed           |
|                           |                           |
|   - Description (edit)    |   - Start button          |
|   - Requirements list     |   - LLM text stream       |
|   - BOM tree              |   - Tool call/results      |
|   - CAD review            |   - Clarification Q&A      |
|   - Assembly review       |   - User messages          |
|   - Materialization       |   - Error display          |
|                           |                           |
+---------------------------+---------------------------+
```

**Column ratio**: 3:2 (left panel wider for artifact display).

### Stage Indicator

The `StageIndicator` component renders a horizontal stepper in pipeline order: Toolset, Requirements, BOM, CAD, Assembly, Materialize — with Electronics (after BOM), Firmware and Simulate (after Assembly) appearing only for a session that visits those stages. Each stage shows:

- Completed (cyan checkmark) if the current stage index is past it
- Active (cyan ring + dot) if the current stage falls within it
- Pending (gray) otherwise

Connecting lines between stages are cyan (completed) or gray (pending). Completed Toolset, Requirements and BOM steps are clickable to reopen that gate until the session is materialized.

### Components by Stage

| Stage                   | Left Panel Component                                | Right Panel                          |
| ----------------------- | --------------------------------------------------- | ------------------------------------ |
| `idle`                  | `ArtifactPanel` (description only)                  | Start Requirements button            |
| `requirements_drafting` | `ArtifactPanel` (requirements appearing)            | ActivityFeed with LLM stream         |
| `requirements_review`   | `ArtifactPanel` (editable requirements)             | ActivityFeed                         |
| `bom_drafting`          | `ArtifactPanel` (BOM tree building)                 | ActivityFeed with LLM stream         |
| `bom_review`            | `ArtifactPanel` (BOM tree + coverage + confirm)     | ActivityFeed                         |
| `cad_generation`        | `CadGenerationPanel` (progress)                     | Generate CAD button, then the stream |
| `cad_review`            | `CadReviewPanel` (per-part review + regenerate)     | ActivityFeed                         |
| `assembly_composition`  | `AssemblyPanel` (progress)                          | ActivityFeed                         |
| `assembly_review`       | `AssemblyReviewPanel` (confirm)                     | ActivityFeed                         |
| `electronics_*`         | `ElectronicsReviewPanel` (boards, rails, pin map)   | Design-boards button, then stream    |
| `firmware_*`            | `FirmwareReviewPanel` (build, tests, source)        | Write-firmware button, then stream   |
| `simulation`            | `SimulationPanel` (choose checks, run)              | Plan-checks button, then stream      |
| `simulation_review`     | `SimulationPanel` (results, proposed changes)       | ActivityFeed                         |
| `materialization`       | `MaterializationPreview` or `MaterializationResult` | ActivityFeed                         |

## API Endpoints

### Session Management

| Method  | Endpoint                             | Description                             |
| ------- | ------------------------------------ | --------------------------------------- |
| `GET`   | `/api/v1/design-engine/sessions`     | List current user's sessions            |
| `POST`  | `/api/v1/design-engine/sessions`     | Create a new session                    |
| `GET`   | `/api/v1/design-engine/sessions/:id` | Get session by ID                       |
| `PATCH` | `/api/v1/design-engine/sessions/:id` | Update description, artifacts, or stage |

**POST body** for creating a session:

```json
{
  "description": "A portable widget for...",
  "programId": "uuid",
  "designId": "uuid (optional)",
  "aiChatSessionId": "uuid (optional)"
}
```

### Streaming

| Method | Endpoint                                    | Description                        |
| ------ | ------------------------------------------- | ---------------------------------- |
| `POST` | `/api/v1/design-engine/sessions/:id/stream` | Send action and receive SSE stream |

### Materialization

| Method | Endpoint                                         | Description             |
| ------ | ------------------------------------------------ | ----------------------- |
| `GET`  | `/api/v1/design-engine/sessions/:id/materialize` | Generate preview        |
| `POST` | `/api/v1/design-engine/sessions/:id/materialize` | Execute materialization |

All endpoints require authentication. Session access is restricted to the owning user.

## Source File Map

| Area                  | Path                                                                             |
| --------------------- | -------------------------------------------------------------------------------- |
| Engine orchestrator   | `cascadia-design-engine/src/design-engine/engine.ts`                             |
| Type definitions      | `cascadia-design-engine/src/design-engine/types.ts`                              |
| Session service       | `cascadia-design-engine/src/design-engine/session-service.ts`                    |
| Materialization       | `cascadia-design-engine/src/design-engine/materialize.ts`                        |
| Requirements stage    | `cascadia-design-engine/src/design-engine/stages/requirements.ts`                |
| BOM stage             | `cascadia-design-engine/src/design-engine/stages/bom.ts`                         |
| CAD generation stage  | `cascadia-design-engine/src/design-engine/stages/cad-generation.ts`              |
| Assembly stage        | `cascadia-design-engine/src/design-engine/stages/assembly-composition.ts`        |
| Requirements tools    | `cascadia-design-engine/src/design-engine/tools/requirements-tools.ts`           |
| BOM tools             | `cascadia-design-engine/src/design-engine/tools/bom-tools.ts`                    |
| Requirements prompt   | `cascadia-design-engine/src/design-engine/prompts/requirements-prompt.ts`        |
| BOM prompt            | `cascadia-design-engine/src/design-engine/prompts/bom-prompt.ts`                 |
| BOM validator         | `cascadia-design-engine/src/design-engine/validation/bom-validator.ts`           |
| DB schema             | `cascadia-design-engine/src/db/schema/design-engine.ts`                          |
| Part generator        | `cascadia-design-engine/src/cad-generation/part-generator.ts`                    |
| Assembly planner      | `cascadia-design-engine/src/cad-generation/assembly-planner.ts`                  |
| Assembly script       | `cascadia-design-engine/src/cad-generation/assembly-script.ts`                   |
| Assembly order        | `cascadia-design-engine/src/cad-generation/assembly-order.ts`                    |
| Interface propagation | `cascadia-design-engine/src/cad-generation/interface-propagation.ts`             |
| Cascade recompose     | `cascadia-design-engine/src/cad-generation/cascade-recompose.ts`                 |
| Part / assembly rules | `cascadia-design-engine/src/design-engine/bom-structure.ts`                      |
| Session branch        | `cascadia-design-engine/src/design-engine/session-branch.ts`                     |
| Mate solver           | `cascadia-design-engine/src/cad-generation/mate-solver.ts`                       |
| Plan resolver         | `cascadia-design-engine/src/cad-generation/assembly-plan-resolver.ts`            |
| Plan verification     | `cascadia-design-engine/src/cad-generation/assembly-verification.ts`             |
| FreeCAD agent         | `cascadia-design-engine/src/cad-generation/freecad-agent.ts`                     |
| FreeCAD execution     | `cascadia-design-engine/src/cad-generation/freecad-execute.ts`                   |
| FreeCAD prompts       | `cascadia-design-engine/src/cad-generation/freecad-system-prompt.ts`             |
| SSE hook              | `cascadia-design-engine/src/hooks/useDesignEngineStream.ts`                      |
| Workspace component   | `cascadia-design-engine/src/components/design-engine/CollaborativeWorkspace.tsx` |
| Workspace route       | `cascadia-design-engine/src/routes/designs/collaborative/$sessionId.tsx`         |
| Design engine API     | `cascadia-design-engine/src/server/routes/design-engine.ts`                      |
