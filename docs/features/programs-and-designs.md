# Programs and Designs

Cascadia PLM organizes engineering data into a clear hierarchy: **Organization > Program > Design > Items**. Programs are the top-level permission boundary, designs contain versioned engineering data (parts, documents, requirements), and items live within designs on branches tracked by commits.

This document covers how programs and designs work, how access is controlled, and how cross-design references link data across organizational boundaries.

---

## Organizational Hierarchy

```
Organization (implicit, single-tenant)
  |
  +-- Program (permission boundary, e.g. "F-35 Joint Strike Fighter")
  |     |
  |     +-- Design (version container, e.g. "F-35A EBOM")
  |     |     |
  |     |     +-- Branch: main (default)
  |     |     +-- Branch: eco/ECO-2024-001
  |     |     +-- Items (Parts, Documents, Requirements, etc.)
  |     |
  |     +-- Design (e.g. "F-35B EBOM")
  |     +-- Design Family (container grouping related designs)
  |
  +-- Program (e.g. "Widget Product Line")
  |
  +-- Standard Library (global, no program -- accessible to all users)
  +-- Unassigned Designs (no program -- accessible to all authenticated users)
```

**Key rules:**

- A user must be a **member** of a program to access its designs and items.
- Users with **cross-program authority** (the RBAC `programs:manage` permission — the built-in Administrator role) bypass all program membership checks.
- **Global Libraries** (designType = `Library`, no program) are readable by all authenticated users.
- **Unassigned designs** (designType = `Engineering`, no program) are accessible to all authenticated users until assigned to a program.

---

## Programs

Programs are the top-level organizational unit and the primary permission boundary in Cascadia. They typically correspond to contracts, product lines, or major engineering efforts.

### Data Model

| Field            | Type         | Description                                                              |
| ---------------- | ------------ | ------------------------------------------------------------------------ |
| `id`             | UUID         | Primary key                                                              |
| `name`           | varchar(200) | Display name                                                             |
| `code`           | varchar(50)  | Unique identifier (uppercase alphanumeric with hyphens, e.g. `PWR-CART`) |
| `description`    | text         | Optional description                                                     |
| `contractNumber` | varchar(100) | Customer contract number                                                 |
| `customer`       | varchar(200) | Customer name                                                            |
| `startDate`      | timestamp    | Program start date                                                       |
| `targetEndDate`  | timestamp    | Target completion date                                                   |
| `status`         | varchar(50)  | One of: `Active`, `On Hold`, `Completed`, `Cancelled`                    |
| `settings`       | jsonb        | Program-level settings (approval workflow, ECO number format)            |
| `attributes`     | jsonb        | Flexible custom attributes (GIN-indexed for fast queries)                |

Program codes are **system-wide unique**. The code format is enforced as `^[A-Z0-9-]+$` (uppercase letters, digits, hyphens only).

### Program CRUD

| Operation                | Endpoint                      | Permission                                                           |
| ------------------------ | ----------------------------- | -------------------------------------------------------------------- |
| List accessible programs | `GET /api/v1/programs`        | Authenticated (returns only user's programs; Administrator sees all) |
| Create program           | `POST /api/v1/programs`       | `programs:create` permission                                         |
| Get program              | `GET /api/v1/programs/:id`    | Program member, `programs:manage`, or `programs:update`              |
| Update program           | `PUT /api/v1/programs/:id`    | Program admin or `programs:update` permission                        |
| Delete program           | `DELETE /api/v1/programs/:id` | Program admin or `programs:delete` permission; see below             |

A design outlives its program: deleting the program leaves each design it held in no program, where every user can open it. Deleting a program that still holds designs, archived ones included, therefore takes `system:manage` as well, as [moving one out](#moving-a-design-between-programs) does, and records each of them as moved. Move the designs to another program first, and the program admin can delete the empty one.

When a program is created, the creator is automatically added as an **admin** member with full permissions.

### Program Status Lifecycle

Programs support four statuses:

- **Active** (default) -- The program is actively accepting work.
- **On Hold** -- Work is paused; data is preserved.
- **Completed** -- The program has concluded.
- **Cancelled** -- The program was cancelled.

Status is a simple string field without a formal state machine. Any admin can set any status directly.

### Program Search

Programs support server-side search with:

- **Global search** across code, name, description, and customer fields (ILIKE).
- **Column-specific filters** with text matching (ILIKE) or multi-select (IN) for status.
- **Sorting** by any visible column with configurable direction.
- **Pagination** with limit/offset.
- **Access control** filtering -- non-admin users only see programs they belong to.

---

## Program Membership

Access to a program's data is controlled through the `program_members` table. Each membership record links a user to a program with a role and fine-grained permission flags.

### Roles

| Role       | Default Permissions                     | Intended Use                                         |
| ---------- | --------------------------------------- | ---------------------------------------------------- |
| `admin`    | Create ECO, Approve ECO, Manage Designs | Program managers and leads with full control         |
| `lead`     | Create ECO, Approve ECO                 | Engineering leads who review and approve changes     |
| `engineer` | Create ECO                              | Working engineers who create and modify items        |
| `viewer`   | None (read-only)                        | Stakeholders who need visibility without edit access |

### Permission Flags

Each membership has three boolean permission flags that override role defaults when needed:

| Flag               | Description                                               |
| ------------------ | --------------------------------------------------------- |
| `canCreateEco`     | Can create Engineering Change Orders in this program      |
| `canApproveEco`    | Can approve ECOs for release                              |
| `canManageDesigns` | Can create, update, and delete designs within the program |

Default values are set based on role (see the table above), but can be overridden per-member for fine-grained control.

### Membership API

| Operation     | Endpoint                                      | Who Can Do It             |
| ------------- | --------------------------------------------- | ------------------------- |
| List members  | `GET /api/v1/programs/:id/members`            | Any program member        |
| Add member    | `POST /api/v1/programs/:id/members`           | Program `admin` or `lead` |
| Update member | `PUT /api/v1/programs/:id/members/:userId`    | Program `admin` only      |
| Remove member | `DELETE /api/v1/programs/:id/members/:userId` | Program `admin` only      |

**Safety rule:** The last admin cannot be removed from a program. Attempting to do so returns a validation error.

### How Permissions Cascade

Permissions flow downward through the hierarchy:

1. **Cross-program authority** (`programs:manage`, the Administrator role) -- Bypasses all program membership checks. Can access all programs, all designs, all items.
2. **Program membership** -- Required to access any design in a program. The membership role determines what actions are available.
3. **Design access** -- Checked via `requireDesignAccess()`. If a design has a `programId`, the user must be a member of that program (or hold cross-program authority).
4. **Design operations** -- Creating/updating/deleting designs within a program requires the `canManageDesigns` flag on the membership, or the global `designs` permission of a role on top of access to the design. Moving a design to another program requires the flag at both ends (see [Moving a Design Between Programs](#moving-a-design-between-programs)).
5. **ECO operations** -- Creating ECOs requires `canCreateEco`; approving requires `canApproveEco`; advancing one through its workflow requires reach to every design it changes (see below).

#### A change order spans designs, so its reach rule has three tiers

A change order can list designs in more than one program, and the designs are
equal. How much of it you must reach depends on what you are doing to it -- the
rule is widest for reading and narrowest for acting:

| Doing this                                 | Requires                                                                                                                                            |
| ------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Reading** it                             | Reach to **any one** linked design. What you cannot reach is redacted, and `hasRestricted` says something was withheld -- never how much, or whose. |
| **Voting** on it                           | Membership with `canApproveEco` in the program of **every** design it changes. Approving half a change order is not a thing.                        |
| **Advancing** it (submit, release, cancel) | Reach to **every** design it changes.                                                                                                               |
| **Deleting** it                            | Reach to **every** design it changes, as for cancelling: its branches go with it.                                                                   |

The designs a change order _changes_ are the ones it links, those of the items
on its branches and those of its affected items (`designsChangedBy`). For a
change order built through the application the three are the same set.

Advancing sits with voting rather than with reading because of what a final
transition does: a release merges every linked design's branch and assigns
permanent revision letters across all of them, and a cancel archives every
linked branch. Neither is undoable, and neither can be scoped down to the half
of the ECO you can see. The approval vote is not a fallback here -- a workflow
may legally declare a releasing transition requiring no votes at all -- so the
reach check is the gate. Submit is included because it locks the ECO's scope;
unlike the other two it is reversible, since rework back to an initial state
clears the lock again.

Taking one item out of a change order acts on one design, and is asked about
that one: reach to the design of the branch that holds the item's changes, or to
the item's own design when no branch of the change order holds any. It takes the
item off that branch, so it is refused (`423`) while another user has the item
checked out there.

What a release would do -- the preview, the conflict list and its reviews, the
branch history -- is read by the first row of the table: only what lies in
designs you may open is listed, with `hasRestricted: true` when something is
left out. The verdicts are not cut down with it. `canRelease`,
`hasBlockingConflicts` and the conflict counts always speak for the whole change
order, and when what stops the release is not yours to see, one neutral sentence
in `validationIssues` says so. A line that names an item you may not open is
left out the same way. The impact report and the risks drawn from it cannot be
cut that way, because their sentences name items of any design, so they need
reach to every design the change order changes. The one place for these rules is
`cascadia-api/src/items/change-order-visibility.ts`.

Designs outside any program (Library and Unassigned) are reachable by everyone,
so they never make an ECO unadvanceable. Cross-program authority bypasses all
three tiers. A partial-reach caller who needs to advance an ECO has two
remedies, both immediate: be added to the other program, or have someone with
cross-program authority do it.

A change order's view of one of its designs
(`GET /api/v1/change-orders/:id/designs/:designId/structure`) is a read of
both, so it needs reach to the change order and to that design. What the change
order holds elsewhere follows the reading rule: the tree lists and marks only
the affected items you can see, with the same `hasRestricted` flag, and a BOM
line or cross-design reference into another of its designs shows that design's
drafts on the change order's branch only if you can read that design --
otherwise it is withheld altogether, as in any structure read (see [What a
Viewer Cannot Read](#what-a-viewer-cannot-read)). A design that is not one of the
change order's own answers `404`, but only once both reach checks have passed,
so a design you cannot read is refused alike whether or not the change order
touches it.

```
programs:manage? ──yes──> Full access
       |
       no
       |
       v
Design has programId? ──no──> Accessible (Library or Unassigned)
       |
       yes
       |
       v
User is program member? ──no──> Access denied
       |
       yes
       |
       v
Check role + permission flags for specific operations
```

---

## Program Dashboard

The program history graph endpoint (`GET /api/v1/programs/:id/history/graph`) provides a visual commit history across all designs within a program. This powers the program-level history view, showing:

- Commits across all designs in the program, organized by design column.
- ECO branch activity, merge commits, and tag/baseline creation.
- Cross-design ECO links where a single ECO affects items in multiple designs.
- Commit consolidation to collapse rapid sequences of edits into summary nodes.

Program-level statistics (item counts, ECO counts, design counts) are computed on-demand by querying designs associated with the program.

---

## Designs

Designs are version containers that hold engineering items. Each design has its own branch history, starting with a `main` branch and an initial commit created automatically.

### Data Model

| Field                 | Type               | Description                                                 |
| --------------------- | ------------------ | ----------------------------------------------------------- |
| `id`                  | UUID               | Primary key                                                 |
| `programId`           | UUID (nullable)    | Owning program (null for libraries and unassigned designs)  |
| `name`                | varchar(200)       | Display name                                                |
| `code`                | varchar(50)        | System-wide unique identifier (e.g. `PWR-CART-EBOM`)        |
| `description`         | text               | Optional description                                        |
| `designType`          | varchar(50)        | One of: `Engineering`, `Library`, `Family`, `Manufacturing` |
| `parentDesignId`      | UUID (nullable)    | Parent family design (for family hierarchy)                 |
| `cloneSourceDesignId` | UUID (nullable)    | Source design when created via clone                        |
| `sourceDesignId`      | UUID (nullable)    | Source engineering design (for Manufacturing designs)       |
| `sourceTagId`         | UUID (nullable)    | Specific tag used as derivation point                       |
| `sourceCommitId`      | UUID (nullable)    | Specific commit used as derivation point                    |
| `plannedQuantity`     | integer (nullable) | Planning info                                               |
| `defaultBranchId`     | UUID (nullable)    | Points to the main branch                                   |
| `isArchived`          | boolean            | Soft delete flag                                            |
| `sysmlProjectId`      | UUID (nullable)    | External SysML tool sync                                    |
| `attributes`          | jsonb              | Custom attributes (GIN-indexed)                             |

### Design Types

| Type            | Description                                        | Has Branches? | Can Be Parent? |
| --------------- | -------------------------------------------------- | ------------- | -------------- |
| `Engineering`   | Standard engineering design containing EBOM        | Yes           | No             |
| `Library`       | Standard Library, globally accessible to all users | Yes           | No             |
| `Family`        | Container for grouping related designs (no items)  | No            | Yes            |
| `Manufacturing` | MBOM design derived from an Engineering design     | Yes           | No             |

### Design CRUD

| Operation      | Endpoint                     | Permission                                                                                          |
| -------------- | ---------------------------- | --------------------------------------------------------------------------------------------------- |
| List designs   | `GET /api/v1/designs`        | Authenticated (filtered by program access)                                                          |
| Create design  | `POST /api/v1/designs`       | In a program: `canManageDesigns` there, or cross-program authority. In no program: `designs:create` |
| Get design     | `GET /api/v1/designs/:id`    | Program member or cross-program authority                                                           |
| Update design  | `PUT /api/v1/designs/:id`    | Access to it, and `canManageDesigns` or `designs:update`                                            |
| Archive design | `DELETE /api/v1/designs/:id` | Access to it, and `canManageDesigns` or `designs:delete` (soft delete)                              |

A global `designs:update` or `designs:delete` says what kind of thing a role may change, not which programs it reaches: every write under `/api/v1/designs/:id` first needs access to that design. And every write under `/api/v1/designs` through an API key needs the matching scope on the key -- `designs:create`, `designs:update` or `designs:delete`, or for the structure routes `parts:update` -- including where the key's owner is allowed by program membership rather than by a role.

**On creation**, Engineering, Library, and Manufacturing designs automatically get:

1. A `main` branch.
2. An initial commit on that branch.
3. `defaultBranchId` set to the main branch.

**Family designs** do not get branches or commits -- they are purely containers.

**The Standard Library** (`code: STD-LIB`) is a special Library design with no program association. It is accessible to all authenticated users and cannot be archived.

### Moving a Design Between Programs

The program decides who can open a design, so changing `programId` in `PUT /api/v1/designs/:id` hands the design, and everything in it, from one program's members to another's. It takes more than editing the design does:

| Move                        | Who can make it                                                                          |
| --------------------------- | ---------------------------------------------------------------------------------------- |
| From one program to another | `canManageDesigns` in **both** programs, or cross-program authority                      |
| Into a program, from none   | The design's creator with `canManageDesigns` in that program, or cross-program authority |
| A Library, into a program   | Cross-program authority                                                                  |
| Out of its program, to none | `system:manage` -- a design in no program is open to every user                          |

An update that repeats the current program, as the edit form does, is not a move. A move must leave the design's [family](#design-families) in the same program as the design: change or clear `parentDesignId` in the same request, and take a family's members out of it before moving the family. If the design was moved by someone else in the meantime, the request answers `409` and changes nothing.

Every move is recorded on the domain event log as `design.program_changed` -- who moved which design, from which program and to which -- in the same transaction as the move.

The rule is held by `DesignService.update`, below the routes, so it binds every caller that acts for a user.

### Design Listing with Access Control

The `GET /api/v1/designs` endpoint returns designs filtered by the user's access:

- **Administrator** (cross-program authority): Sees all non-archived designs.
- **Regular user**: Sees designs from their programs, plus global libraries, plus unassigned designs.
- **Query parameters**: `programId`, `designType`, `includeArchived`, `includeHierarchy`.

When `includeHierarchy=true`, the response nests child designs under their Family parents, providing a tree structure.

---

## Design Families

Family designs are containers that group related Engineering designs. They follow parent-child hierarchy rules:

- Only `Family` type designs can be parents.
- Families cannot have parents themselves (no nested families).
- Parent and child must be in the same program (or both unassigned).
- Children cannot be `Family` type.

### Family API

| Operation              | Endpoint                                          | Description                          |
| ---------------------- | ------------------------------------------------- | ------------------------------------ |
| Get available families | `GET /api/v1/designs/families?programId=...`      | List families in a program           |
| Get family members     | `GET /api/v1/designs/:id/members`                 | List child designs of a family       |
| Add design to family   | `POST /api/v1/designs/:id/members`                | Set parentDesignId on a child design |
| Remove from family     | `DELETE /api/v1/designs/:id/members?designId=...` | Clear parentDesignId                 |

Naming a family, whether through these routes or as `parentDesignId` when updating a design, needs the same access and authority on the family as editing it does, and adding or removing a member needs them on the member too. A design the caller cannot open answers `403`; one they can open but which is in another program is a `400`.

Family members are returned with enriched data: item count, release status (has any Released items), and latest tag name.

---

## Design Status and Protection

Each design has a **protection status** that determines how items can be modified.

### Protection Phases

| Phase            | Condition                         | Main Branch | Allowed Operations                                                                                       |
| ---------------- | --------------------------------- | ----------- | -------------------------------------------------------------------------------------------------------- |
| **Pre-Release**  | No Released items in the design   | Unprotected | Edit items directly on main, unless an open change order has changed the item; create workspace branches |
| **Post-Release** | At least one Released item exists | Protected   | Must use ECO branches for changes; workspace and release branches also available                         |

The status endpoint:

```
GET /api/v1/designs/:id/status
```

Returns:

```json
{
  "protection": {
    "designId": "...",
    "phase": "post-release",
    "hasReleasedItems": true,
    "releasedItemCount": 42,
    "draftItemCount": 3,
    "totalItemCount": 45,
    "isMainBranchProtected": true
  },
  "branchOptions": {
    "phase": "post-release",
    "canEditMainDirectly": false,
    "availableBranchTypes": ["eco", "workspace", "release"]
  }
}
```

The UI displays this as a **DesignPhaseIndicator** badge:

- **Pre-Release** (unlocked icon, warning color) -- "Create and edit items directly on main branch."
- **Change Control** (locked icon, success color) -- "Main branch is protected. Use ECO branches to make changes."

### Branch Types

| Type        | Purpose                                            | When Available          |
| ----------- | -------------------------------------------------- | ----------------------- |
| `main`      | Default branch, created with the design            | Always (one per design) |
| `eco`       | Isolated workspace for an Engineering Change Order | Always                  |
| `workspace` | Private development branch (informal, no ECO)      | Both phases             |
| `release`   | Snapshot from a specific tag/baseline              | Post-release only       |

---

## Design Statistics

Design-level statistics are available through several endpoints:

### Item Counts

`GET /api/v1/designs/:id/items` returns items with total count: what main has, and with `branch` also the items created on that branch. An item created on another change order or workspace is in neither. Supports filtering by type, state, and search. Also supports historical views via `tag` or `commit` query parameters for point-in-time queries.

### ECO Activity

`GET /api/v1/designs/:id/ecos` lists Engineering Change Orders affecting the design. For each ECO, the response includes:

- ECO item number, name, and state.
- Reason for change.
- Count of affected items.
- Owner information.
- Timestamps (created, submitted).

Supports filtering by ECO status (Draft, In Review, Approved, Released, etc.).

### Branch Listing

`GET /api/v1/designs/:id/branches` returns all branches for the design with optional `includeArchived` filter. Each branch includes its type, head/base commit IDs, and lock/archive status.

`POST /api/v1/designs/:id/branches` starts one, and is a change to the design whatever kind it starts: it takes `can_manage_designs` in the design's program (or cross-program authority), or the `designs:update` permission, and through an API key the `designs:update` scope. `POST /api/v1/workspaces` asks the same.

| `branchType` | What it does                                                                                                                                                                                                                                                                                                                     |
| ------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `workspace`  | A branch of the caller's own.                                                                                                                                                                                                                                                                                                    |
| `release`    | A branch from a tag of this design. Another design's tag is treated as one that does not exist.                                                                                                                                                                                                                                  |
| `eco`        | Puts the design on the change order named, exactly as `POST /api/v1/change-orders/:id/designs` does: `change_orders:update`, a change order the caller may open, its scope still open and its workflow not finished. The design is linked to it. On a change order that has the design already, the branch it has is the answer. |

### Tags and Baselines

`GET /api/v1/designs/:id/tags` lists named baselines for the design. Each tag points to a specific commit and has a type:

| Tag Type      | Description                                   |
| ------------- | --------------------------------------------- |
| `baseline`    | General-purpose snapshot                      |
| `release`     | Formal release point                          |
| `milestone`   | Project milestone (e.g., PDR, CDR)            |
| `eco-release` | Automatically created when an ECO is released |

Creating tags requires program `admin` or `lead` role (or cross-program authority), and through an API key its `designs:update` scope. A design in no program has no such roles: there it requires the `designs:update` permission.

---

## Clone Design

Cloning creates a new design by duplicating items as **usage copies** following the SysML v2 definition/usage pattern. Clones maintain traceability back to the original definitions.

### How It Works

1. User submits a clone request with a new code, name, and optional target program.
2. A background job (`design.clone`) is queued via RabbitMQ.
3. The job:
   - Creates the target design with `cloneSourceDesignId` pointing to the source.
   - For each item main shows, creates a **usage** in the target design.
   - Each usage's `usageOf` field points to the canonical **definition** (not the source's usage).
   - Field values are copied inline from the source, including any modifications.
   - All cloned items start at revision `-` and state `Draft`.
   - Relationships are copied with remapped IDs. A line to an item of another design, such as a library part, goes on naming that item. The links between an EBOM and the manufacturing BOM made from it are not copied: nothing was made from the clone.
   - The current version of each file is copied as version 1. The stored file is shared, not duplicated on disk.
   - What an item names inside the design — the parent of a requirement or a task, the part a work instruction builds and the parts and files its steps show, the build output of a software item — is named by its clone. What it names in another design stays, except that a work instruction is not attached to parts of other designs in the clone. Nor is it attached to a part that has it only on a change order.

A clone is the source **as main shows it** when the job starts. Lines and files that belong to an earlier revision, or to a change order that is open or was cancelled, are not in it. If somebody edits an item while the job runs, its clone can have some of the new field values and some of the old. The items appear in the clone all at once. Work in the source goes on meanwhile, with one exception: deleting, moving or releasing an item that a work instruction, a requirement or a task of the source names can wait until the items are copied. A clone that fails leaves a design that is archived and renamed, so the code can be used again. The cloned items are removed from it, unless somebody has already opened one or put an item of their own under one: then all of them stay in the archived design.

Three kinds of line are left out, and the dialog lists them when the job is done, as `relationshipsLeftOut` in the job's result does:

- A line to an item main does not have, for example because a change order deleted it. The clone has nothing for it to point at.
- A link from a test case that was made on a change order or in a workspace, for the draft that is there. It counts for main once that draft is released.
- One of two lines for the same place (same type, reference designators, option and make) that name two revisions of an item. The clone has one revision of each item, so it gets the line that names the one main shows, or else the newer one. The other is listed only if it says something else, such as a different quantity.

### Item Number Suffixing

When `suffixItemNumbers: true`, cloned item numbers are suffixed with the target design code:

- `P-1001` becomes `P-1001-TARGET-CODE`
- If the source item already has a suffix from a previous clone (e.g. `P-1001-SOURCE-CODE`), the old suffix is replaced with the new one rather than double-suffixing.

### Clone API

```
POST /api/v1/designs/:id/clone
```

Request body:

```json
{
  "code": "NEW-DESIGN",
  "name": "New Design Name",
  "description": "Optional description",
  "programId": "uuid (optional, defaults to source program)",
  "suffixItemNumbers": true
}
```

Returns `202 Accepted` with a job ID for tracking progress.

**Restrictions:**

- Only `Engineering` designs can be cloned (not Family or Library).
- Read access to the source design is required.
- Permission to create a design in the target program is required: `canManageDesigns` there, or cross-program authority. A clone that lands in no program, because the source is in none and no target is named, requires `designs:create`.

---

## Cross-Design References

Cross-design references are lightweight, read-only links to items in other designs. Unlike usage copies (which duplicate items), cross-design references display external items in the BOM tree without creating new item records.

### How They Differ from Usage Copies

| Aspect                 | Usage Copy          | Cross-Design Reference                 |
| ---------------------- | ------------------- | -------------------------------------- |
| Creates new items      | Yes                 | No                                     |
| Editable independently | Yes                 | No (read-only)                         |
| Appears in BOM tree    | Yes (as local item) | Yes (marked as external)               |
| Tracks branch changes  | Via branchItems     | Via changeType on the reference record |
| Traceability           | `usageOf` field     | `referencedItemId` + `sourceDesignId`  |

### Branch Tracking

Cross-design references follow the same branch-tracking pattern as `branchItems`:

| `branchId`  | `changeType` | Meaning                                           |
| ----------- | ------------ | ------------------------------------------------- |
| `NULL`      | `NULL`       | On main (baseline)                                |
| branch UUID | `added`      | Added on this branch                              |
| branch UUID | `deleted`    | Removed on this branch (masks baseline reference) |

When an ECO is released, branch-specific references are merged:

- `added` references are promoted to main (branchId and changeType set to null).
- `deleted` references cause both the marker and the baseline reference to be physically deleted.

### Cross-Design Reference API

| Operation             | Endpoint                                                           | Method |
| --------------------- | ------------------------------------------------------------------ | ------ |
| List references       | `GET /api/v1/designs/:id/cross-references?branch=...`              | GET    |
| Create reference      | `PUT /api/v1/designs/:id/cross-references`                         | PUT    |
| Remove reference      | `DELETE /api/v1/designs/:id/cross-references?refId=...&branch=...` | DELETE |
| Pull in as usage copy | `POST /api/v1/designs/:id/cross-references`                        | POST   |

**Permissions.** Every request that writes a design's structure -- the three writes above, and `POST`, `DELETE` and `PATCH /api/v1/designs/:id/items` -- needs the `parts:update` permission. One that copies items in also needs the create permission of each type it copies: `parts:create` for a part, `documents:create` for a document.

**Where a structure write lands.** It is an edit, and is held to the rules of one:

- With no branch named it is made on main, and refused (`403`, `BRANCH_PROTECTED`) where main is [protected](./versioning.md#branch-protection): a copy or a reference as a new item on main is, a re-pointed line or a change to the top level as an edit of that part is.
- With a branch named -- `branchId` in a body, `branch` in a query -- everything it writes is that branch's, and main does not change until the branch is released. The usages it creates are listed on the change order as new items, each with the `changeDescription` the request gave. A change order whose scope is closed, and a branch that is locked, takes no usage, and no reference can be added to it or removed from it. On a workspace they are tracked and listed nowhere.
- A line or a part it changes must be checked out to the caller on that branch: `409` (`ITEM_CHECKOUT_REQUIRED`) when it is not, `423` when somebody else holds it. The line may be named by main's id; the matching line of the branch's working copy is the one written.
- "Already used in this design" means used on main or on the branch the request names. A copy that exists only on another branch, open or cancelled, is neither found nor changed, and does not stop this request from making its own.
- Everything is checked before anything is written, and written in one transaction. What another request can change in between -- the change order submitted, the branch locked or archived, main protected by a first release -- is checked once more at the start of that transaction, and a submit that arrives while a copy is being written waits for it.
- A copy whose number a release has given out before in the design is refused with `409` before anything is written, also when the item that had it is deleted. The refusal says what works instead: the copy with the design's suffix on its number, or, where the same change order deletes the item, taking that deletion off it.
- Of several requests that copy one part to the same place at the same moment one succeeds. The others get `409` (`RESOURCE_ALREADY_EXISTS`), as does a copy whose item number another item of the design has.

**Access.** A request that brings an item into a design — creating a reference, the usage copy behind `POST /api/v1/designs/:id/items`, or a pull-in — needs read access to that item, not only to the design in the path, and a usage copy needs it to every item in the BOM subtree it copies. An item the caller cannot read and an id that names no item are refused alike, so the refusal does not say which ids exist: `403`, or `404` to a caller with cross-program authority. An item that is itself a usage is copied for what it is: the copy is a usage of the same definition, and takes the definition's current fields if the caller can read the definition too, or the fields of the usage named if not. The other ids these requests carry — a reference to remove or pull in, a BOM line to re-point, a branch — must belong to the design in the path, and another design's is treated as one that does not exist.

**Creating a reference** validates that:

- The referenced item exists and has not been deleted.
- The referenced item belongs to a different design.
- The referenced item is part of its design — not a draft that exists only on a workspace or change-order branch. The structure tree resolves a reference on the source design's main, where such a draft is not, so no design could show the reference, and the draft's owner can discard the draft at any time. A change order's release makes it referenceable.

**Pulling in a reference** converts a cross-design reference to a usage copy:

1. The cross-design reference is removed (branch-aware). A branch can remove main's references and its own; another branch's is treated as one that does not exist.
2. A usage copy is created from the referenced item.
3. BOM relationships are remapped to the new usage copy, and with `parentBomRelationshipId` the line that pointed at the original points at the copy.
4. Supports batch chain mode (`itemIds` array) for pulling in an entire ancestor chain at once.

An item of the chain the design already has a usage of is that usage, as it stands: its own lines are not copied again. An item that would hang only under such a usage is refused with `409`, because the change to make is to that usage.

**Deleting the referenced item** — the hard delete behind `DELETE /api/v1/parts/:id`, and `DELETE /api/v1/items/:id` without a branch — is refused while any design still references it, on that design's main or on a change-order or workspace branch that is still open. The refusal names the referencing designs the caller can read and counts the rest. `referenced_item_id` carries no foreign key, so nothing would cascade: a reference left behind would name nothing, the structure tree would resolve no node for it, and there would be no node to remove it from. Remove the references first. A branch's `deleted` marker, or an addition on a branch that has since been archived, is bookkeeping rather than a reference, and goes with the item. [Versioning](./versioning.md#deleting-an-item-and-what-survives) covers everything else that bounds a hard delete.

**Discarding a workspace draft** — deleting the workspace (`DELETE /api/v1/workspaces/:id`), or removing the draft from it (`DELETE /api/v1/workspaces/:id/items/:masterId`) — is a hard delete of the draft, and follows the same rule: it is refused, and writes nothing, while a live reference or a line of an item outside the workspace names the draft, and the bookkeeping rows naming a draft it does discard go with it. Only a reference made before references to drafts were refused can name one, and no structure tree has shown it, so Remove Reference cannot reach it. Remove it through the API — `GET /api/v1/designs/:id/cross-references` lists its `id` — or keep the draft by converting the workspace to a change order, which moves the draft rather than discarding it.

### In the Design Structure Tree

Cross-design references appear in the BOM tree as additional root nodes marked with:

- `isCrossDesignRef: true`
- `crossReferenceId` for the reference record ID
- `designCode` and `designName` of the source design
- Full subtree expansion (children from the source design are recursively loaded)

---

## Design Structure API

The design structure endpoint returns the full hierarchical BOM tree for a design.

```
GET /api/v1/designs/:id/structure
```

### Query Parameters

| Parameter        | Type    | Default     | Description                                    |
| ---------------- | ------- | ----------- | ---------------------------------------------- |
| `branch`         | UUID    | main branch | View structure from a specific branch          |
| `tag`            | UUID    | (none)      | Historical view at a specific tag              |
| `commit`         | UUID    | (none)      | Historical view at a specific commit           |
| `expandExternal` | boolean | `true`      | Recursively expand children from other designs |

**Access.** `branch`, `tag` and `commit` must each belong to the design in the path. Another design's is answered as one that does not exist (`404`) — to every caller, including one who can read both designs, because the answer would present that design's contents as this one's. `GET /api/v1/designs/:id/items` and `GET /api/v1/items?designId=...` hold `tag` and `commit` to the same rule.

### Response Structure

```json
{
  "roots": [
    {
      "itemId": "uuid",
      "itemNumber": "P-1001",
      "name": "Top Assembly",
      "revision": "B",
      "state": "Released",
      "itemType": "Part",
      "children": [
        {
          "itemId": "uuid",
          "itemNumber": "P-1002",
          "name": "Sub-Assembly",
          "quantity": 2,
          "findNumber": 1,
          "relationshipId": "uuid",
          "children": [...]
        },
        {
          "itemId": "uuid",
          "itemNumber": "LIB-BOLT-M6",
          "name": "M6 Bolt",
          "isExternal": true,
          "designCode": "STD-LIB",
          "designName": "Standard Library"
        }
      ]
    },
    {
      "itemId": "uuid",
      "isCrossDesignRef": true,
      "crossReferenceId": "uuid",
      "designCode": "OTHER-DESIGN",
      "designName": "Other Design",
      "children": [...]
    }
  ],
  "orphans": [
    {
      "id": "uuid",
      "itemNumber": "DOC-001",
      "itemType": "Document",
      "state": "Draft"
    }
  ],
  "hasRestricted": false
}
```

### How Roots and Orphans Are Determined

- **Roots**: Parts that are _designated_ top-level parts of the design (`inDesignStructure=true`) and that no BOM line in the design points at, plus cross-design reference items.
- **Orphans** (the Structure tab's "Non-Structure Items"): every non-Part item (Documents, Requirements, …), and every Part that is neither a root nor a child of one.

A part is a top-level part only because something designated it:

| Gesture                                                                                                                          | Effect on `inDesignStructure`                             |
| -------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| Creating a Part in a design (`POST /api/v1/items` with `designId` — the part form, or the Structure tab's Add Part → Create New) | set — the new part is a root until something nests it     |
| Adding a part from another design (`POST /api/v1/designs/:id/items`)                                                             | set on the copied subtree's root, cleared on its children |
| "Add to Structure" (`PATCH /api/v1/designs/:id/items`)                                                                           | set                                                       |
| "Remove from Structure" (`DELETE /api/v1/designs/:id/items`)                                                                     | cleared                                                   |
| Nesting the part under a parent in its own design (a BOM line)                                                                   | cleared                                                   |

"Add to Structure" and "Remove from Structure" are edits of the part: with a branch named (`branchId` in the body, `branch` in the query) they write the working copy the caller has checked out there; with none, they write the item named, main's or a working copy. On a protected main they are refused.

Nesting clears the designation so that removing the line later does not promote the child: a part whose only parent dropped it is listed with the non-structure items, where "Add to Structure" makes it a root on purpose. The column defaults to `false`, so a row minted by a path that never considered the structure is not silently a top-level part.

On a change-order branch the clearing is confined to the branch: nesting a main row under a branch's working copy leaves main's row alone (main has not changed), and the release clears it when the line is merged. A child removed from an assembly's working copy on the branch therefore shows as a non-structure item on that branch, and stays one on main after the release.

### Taking Something Out of a Design

Every row of the Structure tab, in the tree and in Non-Structure Items, has an actions menu (⋮) that repeats its right-click menu. Three of its actions take something out, and they are not interchangeable:

| Action                    | Offered on                                                 | Effect                                                                                                                                                                                                                   |
| ------------------------- | ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Remove from Structure** | A root part of this design                                 | Clears the designation, on the branch's working copy when the page is viewing a branch. The part stays in the design, listed with the non-structure items, and "Add to Structure" puts it back.                          |
| **Remove Reference**      | A cross-design reference                                   | Removes the reference (`DELETE /api/v1/designs/:id/cross-references`), confined to the branch when the page is viewing one. The part it names, in its own design, is untouched.                                          |
| **Delete Part**           | A part of this design, while the design has no release yet | Deletes the part (`DELETE /api/v1/parts/:id`) and its BOM lines with it: assemblies that used it lose the line, and parts under it stay in the design — as non-structure items, unless another assembly still uses them. |

Delete Part is offered only where the delete behind it can succeed: the page on main, main unprotected because nothing in the design is released, and a user holding `parts:delete`. It is the hard delete described in [Versioning](./versioning.md#deleting-an-item-and-what-survives), which refuses a released item and a protected main, and a part another design still references — the menu cannot tell that from this design, so the refusal arrives as an error naming the referencing designs, and Remove Reference on those designs clears the way. Once a design has a release behind it, a part leaves it on a change-order branch, where the deletion is recorded and the release carries it to main.

### ECO Branch Resolution

When viewing the structure on an ECO branch:

1. Items from the main branch are loaded first.
2. ECO branch items override main items where they share the same `masterId`.
3. BOM relationships are resolved through the `masterId` mapping, so working copies on the branch correctly appear in the tree.

### External Item Expansion

With `expandExternal=true` (default), the structure endpoint:

1. Finds BOM children that point to items in other designs.
2. Recursively follows those items' BOM trees (up to depth 10).
3. Marks external items with `isExternal: true` and includes the source design's code and name.

### What a Viewer Cannot Read

A design's structure reaches into other designs through its cross-design references and through BOM lines whose child lives elsewhere, and those designs can sit in programs the viewer is not a member of. Being able to open a design does not extend to everything it points at, so each read that follows those pointers — `GET /api/v1/designs/:id/structure`, `GET /api/v1/designs/:id/cross-references`, and a change order's `GET /api/v1/change-orders/:id/designs/:designId/structure` — is filtered for the viewer:

- An item in a design the viewer cannot read is left out, together with everything beneath it. Its BOM is its own to disclose, so a child goes with it even when that child sits in a design the viewer could open.
- A reference is left out of the references list when its item, or the source design recorded on it, is out of the viewer's reach.
- What was left out is reported with one `hasRestricted` flag, never with a count or a placeholder, either of which would say how much of the design reaches outside the viewer's programs, and where. It is the rule a change order spanning programs follows (see [A change order spans designs](#a-change-order-spans-designs-so-its-reach-rule-has-three-tiers)). The Structure tab and a change order's design trees show a notice while it is set.
- Designs with no program (Library and Unassigned) are readable by everyone, and cross-program authority is shown everything.

On a change order's view of a design the flag also covers what the change order withholds elsewhere — affected items the viewer cannot read, or a linked design out of their reach — by the rule its summary follows (see the paragraph after the table in [A change order spans designs](#a-change-order-spans-designs-so-its-reach-rule-has-three-tiers)). The change order's page already says that once, above its designs, so there the design trees and the graph show their own notice only while that one is not showing.

A reference into a program the viewer cannot read is left out of their Structure tab, so they cannot remove it there. Someone who can read both designs, or an administrator, can.

---

## Related Documentation

- [Change Orders](../api/change-orders.md) -- ECO workflow details
- [Versioning](./versioning.md) -- Branch, commit, and version resolution internals
- [Service Patterns](../../docs/development/service-patterns.md) -- How ProgramService and DesignService follow common patterns
- [Permissions](../admin/access-control.md) -- Role-based access control details
