# Collaborative Design Engine

## Overview

The Collaborative Design Engine is an AI-assisted product design workflow that transforms a natural-language product description into fully materialized PLM items -- requirements, a hierarchical Bill of Materials (BOM), individual CAD files, and assembled geometry. The process is human-in-the-loop: the AI drafts each artifact, the user reviews, edits, and confirms before the engine advances to the next stage.

The engine runs as a multi-stage pipeline:

```
Description
  -> Requirements Drafting -> Requirements Review
  -> BOM Drafting          -> BOM Review
  -> Materialization
  -> CAD Generation        -> CAD Review
  -> Assembly Composition  -> Assembly Review
  -> Complete
```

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

When satisfied, the user clicks **Confirm BOM** to advance to materialization.

### Stage 5: Materialization

**Stage key**: `materialization`

This stage converts the draft BOM into real PLM data. It has three phases: plan, preview, and execution.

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

**Execution** (on user confirmation): `MaterializationService.execute()` re-derives the plan, then:

1. Creates the target Design if the session has none (mode `create_design`)
2. In `eco_required` mode, creates the ECO (`ItemService.create('ChangeOrder', …)`), starts its workflow, and creates its branch (`ChangeOrderService.addDesign`); items are then created on that branch instead of `main`
3. Creates Requirement items in `Draft` state (mapping priority and type enums to PLM equivalents)
4. Creates Part items in `Draft` state depth-first (leaves before parents) so BOM relationships can be established bottom-up
5. Creates BOM relationships between parent and child parts
6. Updates the session with the materialization result

In `eco_required` mode, items are created via `ItemService.createOnBranch()` (as `added` working copies) and each is registered on the ECO with the `release` change action so it appears in the Affected Items tab. Nothing is written to `main` until the ECO is approved and merged.

The materialization result is persisted in `artifacts.materializationResult` and provides the `tempId -> itemId` mapping needed by subsequent CAD generation.

### Stage 6: CAD Generation

**Stage key**: `cad_generation`

Generates a STEP file for every new part that needs geometry. Two generation paths are available.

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
3. The workers write the resulting STEP files into the vault (CadQuery for parametric and mechanism parts, the FreeCAD runner for agent parts)
4. Stream progress events (`[n/total] Part CAD generated/failed`)
5. Update `cadGeneration` status on each BOM node
6. Transition to `cad_review`

### Stage 7: CAD Review

**Stage key**: `cad_review`

The user reviews generated CAD files in the `CadReviewPanel`. For each part:

- A status icon shows success (checkmark), failure (alert), or pending
- A **generation method badge** distinguishes parametric vs AI-generated parts
- A **Regenerate** button allows re-generating with optional user feedback text

**Regeneration** invokes `regeneratePartCad()`, which:

1. Re-generates the STEP file (parametric via job, or the FreeCAD agent with the feedback appended to the specification and the previous script handed back for revision)
2. Uploads the replacement file to the vault
3. Marks ancestor assemblies as **stale** via `cascade-recompose`, since the child geometry changed

When satisfied, the user clicks **Confirm CAD & Proceed to Assembly**.

### Stage 8: Assembly Composition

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
7. **STEP rendering**: `renderAssemblyStep()` submits a `generation.cad.assemble` job to the CadQuery/OCCT worker, which imports each child STEP from the vault, applies the plan's transforms, and stores one composed STEP assembly back in the vault. On success the node gets `status: 'complete'` with `assemblyStepFileKey` and a `boundingBox` (used by the parent assembly's planning). Files are attached on the ECO's branch when materialization created one, and otherwise on the design's `main` branch (`session-branch.ts`) — a session that created its own design has no ECO. Only with no materialized item at all does the node fall back to `status: 'code_only'` (plan + script, no geometry). See [cad-services.md](./cad-services.md) for the rendering details and rotation convention.

### Stage 9: Assembly Review

**Stage key**: `assembly_review`

The user reviews the composed assemblies in the `AssemblyReviewPanel`. They can:

- View the assembly composition status for each node
- Trigger **recomposition** if changes are needed
- Click **Confirm Assembly** to complete the session

On confirmation, the session transitions to `complete` and its status is set to `completed`.

## BOM Drafting Tools

The BOM stage provides ten LLM-callable tools:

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
- `setMaterializedDesign(id, designId)` -- Mark session as materialized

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
| `materialization`       | Preview/execute materialization  |
| `cad_generation`        | STEP files being generated       |
| `cad_review`            | User is reviewing generated CAD  |
| `assembly_composition`  | Assemblies being composed        |
| `assembly_review`       | User is reviewing assemblies     |
| `complete`              | Session finished                 |
| `error`                 | Terminal error state             |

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

| Action                       | Type          | Description                                                                                                                                                                                                   |
| ---------------------------- | ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `start_toolset`              | Streaming     | Start toolset establishment                                                                                                                                                                                   |
| `start_requirements`         | Streaming     | Start requirements drafting                                                                                                                                                                                   |
| `start_bom`                  | Streaming     | Start BOM drafting                                                                                                                                                                                            |
| `start_cad_generation`       | Streaming     | Start CAD file generation                                                                                                                                                                                     |
| `start_assembly_composition` | Streaming     | Start assembly composition                                                                                                                                                                                    |
| `regenerate_part`            | Streaming     | Regenerate a single part's CAD                                                                                                                                                                                |
| `resume`                     | Streaming     | Resume whatever stage was in progress (drafting + generation stages; the generation stages skip already-completed parts/assemblies)                                                                           |
| `answer_clarification`       | Streaming     | Answer a clarification question and resume                                                                                                                                                                    |
| `send_message`               | Streaming\*   | Send user guidance. With `queue: true` (sent while the client holds an open drafting stream) it enqueues into the steering mailbox instead — the running generation picks it up mid-stream without restarting |
| `confirm_toolset`            | Non-streaming | Advance from toolset_review to requirements_drafting (snapshots artifacts)                                                                                                                                    |
| `confirm_requirements`       | Non-streaming | Advance from requirements_review to bom_drafting (snapshots; gated on per-item review, `force` to override)                                                                                                   |
| `confirm_bom`                | Non-streaming | Advance from bom_review to materialization (snapshots; gated on per-item review, `force` to override)                                                                                                         |
| `confirm_cad`                | Non-streaming | Advance from cad_review to assembly_composition (snapshots artifacts)                                                                                                                                         |
| `confirm_assembly`           | Non-streaming | Advance from assembly_review to complete (snapshots artifacts)                                                                                                                                                |
| `reopen_stage`               | Non-streaming | Move back to a previously confirmed review gate (`targetStage`), restoring that gate's snapshot and truncating llmHistory to match. Refused after materialization — fork instead                              |

**Other session endpoints**:

- `GET /sessions/:id/snapshots` — snapshot metadata (id, stage, seq, createdAt), newest first
- `GET /sessions/:id/snapshots/:snapshotId` — full snapshot payload (the diff base for review panels)
- `POST /sessions/:id/fork` — copy the session (`{ title?, includeLlmHistory? }`) to explore a variant. Pending clarifications are cleared; a materialized source is stripped of materialization/CAD state and re-enters at `bom_review` so the fork never touches the original's PLM items. Snapshots copy over.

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

Before committing changes to the database, the materialization stage shows a preview of what will be created. The `MaterializationPreview` component displays:

- **Summary cards**: New parts count, reused parts count, requirements count, BOM relationships count
- **ECO notice**: If the target design has released items, an ECO will be auto-created (shown with a branch icon and explanation)
- **Items list**: Scrollable list of all items to be created, each with name, type badge, and NEW/existing item number badge
- **Two-step confirmation**: "Review & Materialize" button reveals a detailed warning and "Confirm & Create" / "Cancel" buttons

After execution, the `MaterializationResult` component shows what was created with links to navigate to the design and ECO.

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
|   - Materialization       |   - Clarification Q&A      |
|   - CAD review            |   - User messages          |
|   - Assembly review       |   - Error display          |
|                           |                           |
+---------------------------+---------------------------+
```

**Column ratio**: 3:2 (left panel wider for artifact display).

### Stage Indicator

The `StageIndicator` component renders a horizontal stepper with five stages: Requirements, BOM, Materialize, CAD, Assembly. Each stage shows:

- Completed (cyan checkmark) if the current stage index is past it
- Active (cyan ring + dot) if the current stage falls within it
- Pending (gray) otherwise

Connecting lines between stages are cyan (completed) or gray (pending).

### Components by Stage

| Stage                   | Left Panel Component                                | Right Panel                         |
| ----------------------- | --------------------------------------------------- | ----------------------------------- |
| `idle`                  | `ArtifactPanel` (description only)                  | Start Requirements button           |
| `requirements_drafting` | `ArtifactPanel` (requirements appearing)            | ActivityFeed with LLM stream        |
| `requirements_review`   | `ArtifactPanel` (editable requirements)             | ActivityFeed                        |
| `bom_drafting`          | `ArtifactPanel` (BOM tree building)                 | ActivityFeed with LLM stream        |
| `bom_review`            | `ArtifactPanel` (BOM tree + coverage + confirm)     | ActivityFeed                        |
| `materialization`       | `MaterializationPreview` or `MaterializationResult` | ActivityFeed                        |
| `cad_generation`        | `CadGenerationPanel` (progress)                     | ActivityFeed with generation stream |
| `cad_review`            | `CadReviewPanel` (per-part review + regenerate)     | ActivityFeed                        |
| `assembly_composition`  | `AssemblyPanel` (progress)                          | ActivityFeed                        |
| `assembly_review`       | `AssemblyReviewPanel` (confirm)                     | ActivityFeed                        |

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
