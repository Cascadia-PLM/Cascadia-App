# Change Management: ECO-as-Branch

Cascadia's change management system is modeled after Git's branching model. Every change order — ECO, ECN, MCO or Deviation by change type — creates an isolated branch where engineers make changes to items without affecting the released baseline on `main`. When the change order is approved, the branch is merged back, revision letters are assigned, and items transition to their released states. This document covers the full system from schema to service layer.

---

## Table of Contents

1. [Overview](#overview)
2. [Change Order Types](#change-order-types)
3. [Change-Order Lifecycle](#change-order-lifecycle)
4. [Change Actions](#change-actions)
5. [Creating a Change Order](#creating-a-change-order)
6. [Adding Affected Items](#adding-affected-items)
7. [Making Changes](#making-changes)
8. [Impact Analysis](#impact-analysis)
9. [Approval and Release](#approval-and-release)
10. [Conflict Detection](#conflict-detection)
11. [Change-Order Cancellation](#change-order-cancellation)
12. [API Reference](#api-reference)
13. [Key Files](#key-files)

---

## Overview

Traditional PLM systems treat change management as a metadata process: you fill out a form, someone clicks "Approve," and item states update in place. Cascadia takes a fundamentally different approach inspired by version control. (Coming from Aras or Windchill? There is no separate workflow object here — a change order runs an instance of a lifecycle definition; the [lifecycle engine guide](./workflow-engine.md#coming-from-aras-or-windchill) explains the unification.)

**ECO-as-Branch** means:

- Each change order gets one or more isolated branches (one per affected design).
- Engineers edit working copies of items on the branch, not the released originals.
- The released baseline on `main` is never touched until the change order merges.
- Revision letters (A, B, C...) are assigned only at merge time, preventing collisions between parallel change orders.
- After merge, the branch is archived for audit.

This gives you concurrent engineering by default. Two change orders can modify different items in the same design simultaneously. Conflict detection catches the case where two change orders touch the same item and the same field.

### Core Data Tables

| Table                         | Purpose                                                                      |
| ----------------------------- | ---------------------------------------------------------------------------- |
| `change_orders`               | change-order-specific fields (change type, priority, reason, timestamps)     |
| `change_order_affected_items` | Items included in the change order with their change action                  |
| `change_order_designs`        | Links a change order to each design it affects, with branch and merge status |
| `change_order_impacted_items` | Items discovered by impact analysis (not directly changed)                   |
| `change_order_risks`          | Risks identified during impact assessment                                    |
| `change_order_impact_reports` | Stored impact analysis reports                                               |
| `branches`                    | change-order branches (`branchType = 'eco'`) forked from main                |
| `branch_items`                | Per-branch item overrides (working copies, change tracking)                  |

Schema definitions: `cascadia-api/src/db/schema/items.ts` (lines 118-275).

---

## Change Order Types

Cascadia supports four change order types, defined in `cascadia-commons/src/items/types/change-order.ts`:

| Type        | Name                       | Purpose                                                                                                |
| ----------- | -------------------------- | ------------------------------------------------------------------------------------------------------ |
| `ECO`       | Engineering Change Order   | Standard change to released items. Creates branch, requires approval, merges with revision assignment. |
| `ECN`       | Engineering Change Notice  | Notification of a change. Lighter process, same underlying mechanics.                                  |
| `MCO`       | Manufacturing Change Order | Manufacturing-specific change. Same branch mechanics, different approval routing.                      |
| `Deviation` | Deviation                  | Temporary departure from released configuration. May not assign new revisions.                         |

All four types use the same `ChangeOrderService`, `ChangeOrderMergeService`, and branch infrastructure. The difference is in lifecycle routing: `ChangeOrderService.autoStartWorkflow()` looks up the lifecycle definition configured for each `changeType` in the ChangeOrder's `RuntimeItemTypeConfig`.

```typescript
// cascadia-api/src/items/services/ChangeOrderService.ts
static async autoStartWorkflow(
  changeOrderId: string,
  changeType: 'ECO' | 'ECN' | 'Deviation' | 'MCO',
  userId: string,
) {
  const config = ItemTypeRegistry.getRuntimeConfig('ChangeOrder')
  const workflowId = config.lifecyclesByChangeType[changeType]
  return this.startWorkflow(changeOrderId, workflowId, userId)
}
```

Each type can map to a different lifecycle definition (or share one). Administrators configure this in Admin > Item Types > ChangeOrder.

---

## Change-Order Lifecycle

The shipped `Change Order - Standard` lifecycle has four states:

```
                Submit for Review          Approve
  +-------+    =================>    +-----------+    =============>    +----------+
  | Draft |                          | In Review |                     | Approved |
  +-------+    <=================    +-----------+                     +----------+
       \          Return to Draft         /                             (isFinal,
        \                                /                            release)
         \===========================\  /
                    Cancel            \/
                              +-------------+
                              |  Cancelled  |
                              +-------------+
                            (isFinal, cancel)
```

### State Definitions

| State       | `isFinal` | `finalKind` | Description                                                                                                               |
| ----------- | --------- | ----------- | ------------------------------------------------------------------------------------------------------------------------- |
| `Draft`     | No        | —           | The change order is being prepared. Affected items can be added/removed. Items can be checked out and edited.             |
| `InReview`  | No        | —           | The change order is under review. Scope is locked (no new affected items). Editing continues on existing working copies.  |
| `Approved`  | Yes       | `release`   | The change order is approved. Triggers `close()` which merges branches to main, assigns revisions, and archives branches. |
| `Cancelled` | Yes       | `cancel`    | The change order is abandoned. Branches are archived unmerged; no revisions are consumed.                                 |

`Return to Draft` is rework: it sends the change order back to the initial state and reopens its scope,
so the items the reviewer asked for can actually be added.

### Scope Locking

When a change order leaves the Draft state (transitions to InReview), the lifecycle instance's `scopeLocked` flag is set to `true`. This prevents:

- Adding new affected items (`ChangeOrderService.addAffectedItem()` checks `scopeLocked`)
- Removing affected items (`ChangeOrderService.removeAffectedItem()` checks `scopeLocked`)
- Checking out new items to the change order (`ChangeOrderService.checkoutItem()` checks `scopeLocked`)
- Adding new design associations
- Bringing a **new** item onto the change order's branch by any route — the plain checkout,
  create-on-branch and delete-on-branch paths (`POST /api/v1/items/:id/checkout`, batch
  checkout, the AI tools) check the owning change order's scope too. Without that, content
  could be added to a change order already in review and would release without ever appearing in
  the affected items list. Deleting counts: a delete of a master the branch does not track
  yet mints branch content for it, which is new scope like any other.

Existing working copies can still be edited while scope is locked. This separation ensures reviewers evaluate a fixed scope while engineers can continue refining the details — the lock freezes _what_ the change covers, not the work on it.

**Rework reopens scope.** A transition back into the lifecycle's initial state clears
`scopeLocked`. A lifecycle that can return a change order to Draft is asking for its scope to be
corrected there, so leaving the lock set made that transition a trap.

### Flexible Lifecycle

Cascadia also ships an "XCO - Flexible Change Order" lifecycle (`workflowType: 'flexible'`) with just two states: Start and Complete. Users can add custom review steps per-instance at runtime, tailoring the process to each change order's complexity.

### Transition Endpoint

All change-order state changes go through one canonical endpoint on the lifecycle instance:

```
POST /api/v1/change-orders/:id/workflow/transition
Body: { toStateId: "Approved", comments: "LGTM" }
```

When the target state has `isFinal: true`, the endpoint:

1. Executes the transition (validates guards, records history)
2. Calls `ChangeOrderService.close()` which triggers `ChangeOrderMergeService.merge()`
3. Returns the merge result including revisions assigned

There are no separate `/submit`, `/approve`, `/reject` endpoints. Everything flows through the transition endpoint.

**Advancing a change order requires reach to every design it links.** Reading a change
order needs reach to only one of them — the rest is redacted — but submitting,
releasing or cancelling one needs all of them, because a release merges every
linked branch and stamps permanent revisions across all of them and a cancel
archives every linked branch. The gate lives in
`ChangeOrderService.executeWorkflowTransition`, not the route, so the AI tools
and MCP paths are covered too; cross-program authority bypasses it. See
[programs-and-designs.md](./programs-and-designs.md#how-permissions-cascade)
for the full three-tier rule.

---

## Change Actions

Change actions describe what the change order intends to do to each affected item. They are defined in `cascadia-commons/src/items/types/change-order.ts` and their state mappings live in lifecycle definitions (`cascadia-commons/src/types/lifecycle.ts`).

### `release`

**Purpose**: First release of a new item (Draft -> Released).

- Validates: Item must be in `Draft` state.
- At merge: Sets state to `Released`, assigns initial revision letter (typically `A`).
- Use case: Releasing new parts created during initial design.

### `revise`

**Purpose**: Create a new revision of an already-released item.

- Validates: Item must be in `Released` state.
- At add-time: Creates a working copy on the change-order branch with a placeholder revision (`-{branchId8}`). The original stays on main unchanged.
- At merge: Marks old revision as `Superseded` (`isCurrent = false`), assigns next revision letter (A -> B, B -> C), sets working copy to `Released` and `isCurrent = true`.
- Use case: Changing the weight of a released part, updating a drawing.

The placeholder revision format (e.g., `-abc12345`) allows multiple change orders to have working copies of the same item simultaneously without violating the unique constraint on `(item_number, revision)`.

### `obsolete`

**Purpose**: End-of-life an item (Released -> Obsolete).

- Validates: Item must be in `Released` state. If item is used in released assemblies, a replacement item ID is required.
- At merge: Sets state to `Obsolete`. Does not assign a new revision.
- Validation performs a recursive where-used query to check for active usage.

### BOM membership is not a change action

`add` and `remove` used to sit alongside these as membership actions. They did
nothing at merge, so an item recorded under one was silently never released —
which is what happened to every item created on a workspace and converted to a
change order. They have been retired.

Membership is edited on the change order's branch, via
`POST /api/v1/change-orders/:id/bom-changes`, and released when the branch
merges: the merge replaces the released item's structure with the branch's, so a
line added or deleted there is exactly what ships. A brand-new item on a branch
is a `release`.

Affected-item rows written before the retirement keep their stored action; every
release loop skips an action it does not recognise, which leaves them as inert as
they always were rather than failing the release.

### `promote`

**Purpose**: Transition an item across lifecycle phase boundaries (e.g., Prototype -> Production).

- Validates: Item must be in the `fromState` configured in the promote mapping.
- At add-time: Calculates target revision based on the phase's revision scheme, including reset logic.
- At merge: Sets state to the target phase's state, optionally resets or increments revision per the phase configuration.
- Use case: Promoting a prototype part to production readiness.

### Lifecycle Configuration Example

```typescript
// From cascadia-commons/src/types/lifecycle.ts
const partLifecycle: ChangeActionMappings = {
  release: {
    fromState: 'Draft',
    toState: 'Released',
    assignsRevision: true,
  },
  revise: {
    fromState: 'Released',
    newVersionState: 'Released',
    oldVersionState: 'Superseded',
    assignsRevision: true,
  },
  obsolete: {
    fromState: 'Released',
    toState: 'Obsolete',
    assignsRevision: false,
  },
}
```

---

## Creating a Change Order

Change-order creation is a two-phase process: first create the ChangeOrder item — with its designs and its running lifecycle instance, as one step — then add affected items.

### Step 1: Create the ChangeOrder Item

A ChangeOrder is an item type like Part or Document. It is created through `ChangeOrderService.create()`, the one door, against one or more designs: creation links each design (creating its branch) and starts the lifecycle instance, and if any of that fails the change order is removed and the error raised. A change order never exists without its designs or its lifecycle instance. It has additional fields in the `change_orders` extension table:

| Field               | Type                                   | Purpose                                   |
| ------------------- | -------------------------------------- | ----------------------------------------- |
| `changeType`        | `ECO` / `ECN` / `Deviation` / `MCO`    | Determines lifecycle routing              |
| `priority`          | `low` / `medium` / `high` / `critical` | Priority level                            |
| `reasonForChange`   | text                                   | Why the change is needed                  |
| `impactDescription` | text                                   | Expected impact                           |
| `isBaseline`        | boolean                                | Whether to create a design tag on release |
| `baselineName`      | string                                 | Name for the baseline tag                 |

### Step 2: Lifecycle Instance Start (part of creation)

`ChangeOrderService.create()` calls `autoStartWorkflow()`, which looks up the lifecycle definition for the given `changeType` from the ChangeOrder's runtime configuration and starts a lifecycle instance; the change order's own `state` is stamped from that instance's initial state in the same transaction. A change type with no lifecycle configured is a creation error — reported as one — not a change order with no instance. The manual-start endpoint (`POST /api/v1/change-orders/:id/workflow`) exists to repair a change order that lost its instance, and accepts only a Driving definition.

### Step 3: Branch Creation (Lazy)

Branches are **not** created when the change order is created. They are created lazily when the first affected item is added that belongs to a design. This is handled by `ChangeOrderService.ensureDesignAssociation()`:

1. Checks if a `change_order_designs` record exists for this change order + design pair.
2. If not, calls `BranchService.getOrCreateChangeOrderBranch(designId, changeOrderId, userId)`.
3. `getOrCreateChangeOrderBranch` creates a branch named `eco/{ECO-number}` forked from main's HEAD.
4. Creates an initial "ChangeOrder created" commit on the branch.
5. Inserts the `change_order_designs` record linking the change order to the design with the new branch ID.

If the change order affects items across multiple designs, a separate branch is created for each design.

```
After ECO creation + first affected item:

Design "Motor Assembly"
  main:         [...C5 (Released items)]
                 /
  eco/ECO-001: C5  (forked from main HEAD)
                └── "ChangeOrder ECO-001 created" commit
```

---

## Adding Affected Items

Adding an affected item is the core operation that connects a change order to the items it will change. This is handled by `ChangeOrderService.addAffectedItem()`.

### Flow

Target state and revision are **not** accepted from the caller: the route
(`POST /:id/affected-items`) validates the body against a Zod schema that has no
such fields, and `LifecycleService.resolveActionTarget()` resolves both from the
item's lifecycle. `GET`-equivalent preview of the same resolution is available at
`POST /:id/affected-items/preview`, which is what the intake dialogs render.

1. **Scope lock check**: If the lifecycle instance has `scopeLocked = true`, the operation is rejected.

2. **Lifecycle validation**: `LifecycleService.canApplyAction()` validates the change action is valid for the item's current state (e.g., cannot `release` an already-Released item).

3. **Design association**: If the item belongs to a design, `ensureDesignAssociation()` creates the change-order branch (or reuses an existing one).

4. **Cross-design association**: `associateRelatedDesigns()` finds the other designs that contain usage copies of the same definition item and creates `change_order_designs` records for them, so the change order shows in those designs. Not for a `release`.
   - Submitting, releasing or cancelling takes access to every linked design, and nobody named these. So one is linked only when the person adding the item and the creator of the change order can both open it. When some were left out, the answer carries `hasRestricted: true` and the dialog says so, without naming them.
   - A design that was left out gets no change-order branch, no commit that registers the change order and no baseline at the release, and its members do not see the change order. The release itself is the same: it changes no usage copy. A copy goes on naming the version of the definition it was made from, in a linked design as in any other.

5. **Working copy creation** (for `revise` action on Released items):
   - Creates a new `items` row with `state = 'Draft'`, `revision = -{branchId8}` (placeholder).
   - Copies type-specific data (parts, documents, requirements tables).
   - Creates a `branch_items` record with `changeType = 'modified'`, `baseItemId = sourceItem.id`.
   - Creates a commit recording the revision start.

6. **Target revision calculation** (for `promote` action):
   - Looks up the lifecycle's promote mapping.
   - Determines if the phase boundary resets revision numbering.
   - Calculates the target revision from the appropriate scheme.

7. **Record creation**: Inserts into `change_order_affected_items` with:
   - `changeOrderId`, `affectedItemId`, `affectedItemMasterId`
   - `changeAction` (release, revise, obsolete, promote)
   - `currentState`, `currentRevision` (snapshot of item state at add-time)
   - `targetState`, `targetRevision` (server-resolved prediction; for `revise`
     the merge recomputes the revision against main's current version at release
     time, so this column is for display, never for release)
   - `initialRevisionOverride` (optional, administrator-approved source-system
     revision used only for an item's first formal `release`)
   - `workingCopyId` (if a working copy was created for revise)

An item without a released revision is judged and listed as the version the change order's own
branch has of it, where there is one, whichever row was named. An item listed for its first
release is listed as a revision instead as soon as the change order opens a version that another
change order has released in the meantime; an initial revision set for it is dropped then.

### Drafts of Another Branch

An item that was created on a change order or in a workspace is that branch's until a change order
has released it, and the working copy a branch has of an item on main stays that branch's. A change
order lists neither from another branch: `addAffectedItem()` refuses it, one at a time, in a batch
and from the assistant, and `getChangeActionOptions()` says the same beforehand as the item's
`blockedReason`. The branches a change order has in several designs count as one, and an archived
branch counts like an open one. The Add Parts and Add Child dialogs do not offer such a draft
either. `cascadia-api/src/services/foreign-drafts.ts` is the one answer to whose a row is; see also
[Branch Isolation](./versioning.md#how-isolation-works).

To carry a workspace's drafts into a change order, merge the workspace into it.

### Imported Initial Revisions

When existing products enter Cascadia after they have already reached revisions
such as `R2` or `R3`, an administrator can set an initial revision override on
each eligible affected item. Items without an override continue to use the
lifecycle scheme's configured initial revision, so one Initial Release change
order may release a mixed imported baseline without creating fictitious ECOs.

This is a migration exception, not ordinary revision editing:

- it is available only for the `release` action while the item still carries a
  working/unreleased revision;
- the entire master lineage must contain no formal revision;
- the value must match the item's lifecycle revision scheme;
- the change-order scope must still be open and only an Administrator may set
  or clear it;
- release preview and merge consume the same persisted value and revalidate it
  at release time.

`targetRevision` remains a server-derived display prediction. The persisted
`initialRevisionOverride` is the approved release intent. Clearing it restores
the lifecycle default.

### Batch Operations

`addAffectedItemsBatch()` adds several items with deduplication — items already present in the change order are skipped (idempotent). An item may appear at most once per change order; adding the same item twice is rejected, since two rows for one item (say `revise` and `obsolete`) would each validate on their own and then be applied in unspecified order at merge.

> **Not atomic, by design.** Each addition commits independently — a mid-batch failure leaves
> the earlier ones in place. This is safe because the loop is idempotent: items already on the
> change order are skipped, so re-running the batch completes the remainder without duplicating rows.
> (An earlier wrapping `db.transaction` was decorative — the calls inside ran on the global
> `db` handle — and was removed rather than made real.)

---

## Making Changes

Once items are on an change-order branch, engineers edit them through the checkout/save/checkin cycle.

### Checkout

`CheckoutService.checkout(itemMasterId, branchId, userId)`:

1. Validates that the branch is not locked and not archived, and that main allows the edit when the branch is `main`.
2. Takes the lock (`checkedOutBy`, `checkedOutAt`) on the `branch_items` record, which it creates from the version main holds when the branch does not track the item yet. If another user has the lock, it throws an error (exclusive lock). An item main no longer holds, and one the branch deletes, are refused.
3. Gives the branch a row of its own when it has none: a working copy with the type-specific fields, relationship lines and files of main's version, for a draft as for a released item. Types outside branch protection are edited in place and get none.
4. Lists the item on the change order that owns the branch.

All of it is one transaction, so somebody who does not get the lock leaves nothing behind. It answers with the `branch_items` record, whose `currentItemId` is the row to edit. Asking again as the holder changes nothing. See [A Branch Edits a Row of Its Own](./versioning.md#a-branch-edits-a-row-of-its-own).

### Save Changes

`CheckoutService.saveChanges(branchId, itemId, changes, commitMessage, userId)`:

1. Validates the user has the item checked out on this branch.
2. Edits the working copy the checkout made in place — a row per save would
   collide on the items unique constraint. Lifecycle and identity fields
   (`state`, `revision`, `itemNumber`) are stripped from the change set rather
   than rejected. Where the branch still shares main's row (an exempt type, or a
   checkout from before the checkout made the copy), the first save makes it:
   new `id`, same `masterId`, branch-scoped working revision `-{branchId8}`.
3. Computes field-level differences via `computeFieldChanges()`.
4. Creates a commit with `itemFieldChanges` for full audit trail.

Each save is a commit. The branch accumulates a linear commit history, just like Git.

### Check In

`CheckoutService.checkin(itemMasterId, branchId, userId)`:

- Clears `checkedOutBy` and `checkedOutAt` on the `branch_items` record.
- The working copy remains on the branch; only the lock is released.

### Cancel Checkout

`CheckoutService.cancelCheckout(itemMasterId, branchId, userId)`:

- Clears the checkout lock. What was saved stays on the branch.
- Takes the working copy of a never-released item away again when nobody changed
  it: fields, lines, incoming links, files and source are compared with the
  version it was made from. The branch then shows main's version, and main is
  free to be edited. The copy of a released item stays; it is to be the next
  revision, and taking the item off the change order is what gives it up.
- Decides under the lock on the `branch_items` record, so a save that got there
  first is seen and kept.
- The affected-items list does not change: an item listed for its first release
  is still released with the change order.

The holder can always cancel, whatever their role allows by then. An
administrator (`system:manage`) can cancel anybody's, through
`POST /api/v1/items/:id/cancel-checkout` with the branch.

### Creating New Items on a Branch

`CheckoutService.createOnBranch()`:

- Generates a new `masterId` and creates the item with the branch-scoped
  working revision and the lifecycle's initial state.
- Creates a `branch_items` record with `changeType = 'added'` and `baseItemId = null`.
- Creates a commit recording the addition.
- Lists the item on the change order that owns the branch
  (`ChangeOrderService.registerBranchChange()`), as a `release` carrying the
  scheme's initial revision.

**A first release is recorded whatever state the new item is in.** The branch
merge gives every `'added'` row the release state and the initial revision
without consulting the `release` mapping's `fromState`, so the scope row has to
say the same thing. Inferring the action from the item's state instead recorded
nothing for any type whose release starts later than its initial state —
Requirement releases from `Approved` — and the change order then refused to
release, naming items it had never been given the chance to list.

### Deleting Items on a Branch

`CheckoutService.deleteOnBranch()`:

- Refuses when someone else holds the item's checkout, with the same
  named-holder `ResourceLockedError` a contended checkout returns. A delete is
  a write to the working copy, so it answers to the exclusive lock exactly as
  `cancelCheckout`, `saveChanges` and `checkin` do. There is no bypass flag:
  the holder cancels their own checkout, or an administrator does it for them.
- Runs the scope gate above when the branch does not track the master yet,
  because minting branch content for it is new scope.
- If the item was added on this branch (`changeType = 'added'`), removes the
  `branch_items` record, and drops the item from the change order's scope
  (`ChangeOrderService.unregisterBranchChange()`) when no branch of that change
  order carries the master any more — the item existed only on the branch, so
  leaving the scope row would have the branchless merge path release a draft
  that no longer exists. The lines on the branch that name the item go with it,
  or name main's usage of the same definition when main has one by now (see
  [Two change orders that bring in the same part](#two-change-orders-that-bring-in-the-same-part)).
  Taking the item off the change order with its branch changes does the same.
- Otherwise, sets `branch_items.changeType = 'deleted'` and records the master
  on the owning change order as an `obsolete` affected item
  (`ChangeOrderService.registerBranchChange()`), so deletions appear in the
  scope reviewers approve instead of turning up as unlisted branch content the
  release refuses. Recorded whether or not the item's lifecycle configures an
  obsolete action — the merge's branch path already handles the unmapped case
  by marking the item deleted and leaving its state alone.
- Creates a commit recording the deletion.

The whole sequence is one transaction, and the `branch_items` row it decides
from is re-read under `FOR UPDATE` inside it: the row can be claimed, minted
or removed between the first read and the write, and the insert on the
no-row path carries `ON CONFLICT DO NOTHING` against `branch_items_unique`
so a lost race resolves onto the winner's row rather than surfacing a
constraint violation.

### Taking an Item off a Change Order

Removing an affected item with its changes, and skipping it as a conflict, take the branch's version of the item off the branch. An assembly that stays on the change order can name that version in a line. The line then names main's version of the item, with the same quantity, position and condition, as it did before the item was put on the change order. If the assembly lists main's version in the same place already, one line of the two is left; if the two differ, the item stays on the change order until one of them is removed. Removing an item from a workspace does the same. The lines to an item the branch itself added are settled as described under [Deleting Items on a Branch](#deleting-items-on-a-branch).

---

## Impact Analysis

Impact analysis discovers the ripple effects of changing items within and across designs. It is performed by `ImpactAssessmentService.analyzeImpact()` in `cascadia-api/src/items/services/ImpactAssessmentService.ts`.

### Where-Used Traversal

For each affected item, a recursive CTE query walks the BOM relationships upward:

```sql
WITH RECURSIVE where_used AS (
  -- Base: direct parents via BOM relationships
  SELECT r.source_id, i.*, 1 as depth, ARRAY[...] as path
  FROM item_relationships r JOIN items i ON ...
  WHERE r.target_id = :itemId AND r.relationship_type = 'BOM' AND i.is_current = true

  UNION ALL

  -- Recursive: parents of parents
  SELECT r.source_id, i.*, wu.depth + 1, wu.path || r.source_id
  FROM item_relationships r JOIN items i ON ... JOIN where_used wu ON ...
  WHERE wu.depth < :maxDepth AND NOT r.source_id = ANY(wu.path)
)
SELECT wu.*, d.code, d.name FROM where_used wu LEFT JOIN designs d ON ...
```

Key properties:

- **Max depth**: Configurable, defaults to 15 levels.
- **Cycle prevention**: The `path` array prevents infinite loops in circular BOMs.
- **Design context**: Joins to the `designs` table to include `designCode` and `designName` for cross-design visibility.
- **Branch context**: The traversal walks the change order's own branches, not
  main. A `resolved_items` CTE overlays each branch's version of every master it
  changed on top of main's current versions and drops the masters it deleted, so
  a BOM line added on the branch is visible in its children's where-used and one
  deleted there is not. Without it, impact analysis answered about the structure
  the change order started from rather than the one it is proposing.

### Cross-Design Impact

`buildCrossDesignImpacts()` identifies when affected items have usage copies in external designs. It follows the definition-usage chain:

1. If the affected item is a usage copy (`usageOf` is set), the definition is the `usageOf` target.
2. If the affected item is a definition (no `usageOf`), look for all items with `usageOf = item.id`.
3. Group impacted items by their design, excluding the change order's own designs.

The report is one per change order and holds every design. Each reader is shown the ones they can open; `hasRestricted` says that there are others.

The result includes relationship types: `bom_where_used`, `definition_instance`, `definition_source`, `usage_cousin`, `cross_design_ref`.

### Deduplication

The where-used results are deduplicated by `masterId:depth`. When the same logical part appears at the same BOM depth from multiple affected items, it is consolidated into one row with an `affectedByCount` and a list of `sourceAffectedItems`.

### Risk Identification

`identifyRisks()` evaluates the impact data and generates risk records:

| Condition                  | Risk Category  | Severity |
| -------------------------- | -------------- | -------- |
| Where-used count > 50      | `production`   | `high`   |
| BOM depth > 7              | `production`   | `medium` |
| Released items affected    | `quality`      | varies   |
| Cross-design impacts found | `cross-design` | varies   |

Critical risks with `requiresAcknowledgement = true` must be explicitly acknowledged before the change order can be released (`ChangeOrderService.executeWorkflowTransition()` refuses a releasing transition while one is unacknowledged).

### Stored Results

Impact analysis results are persisted in three tables:

- `change_order_impacted_items`: Each discovered item with type, severity, depth, and path.
- `change_order_risks`: Identified risks with category, severity, mitigation, and acknowledgement status.
- `change_order_impact_reports`: The full report as JSONB with generation timing.

The `change_orders` table is updated with `impactAssessmentStatus = 'completed'` and the calculated `riskLevel`.

---

## Approval and Release

When a change order transitions to its final state (e.g., Approved), the transition endpoint triggers the release process.

### Pre-Release Checks

`ChangeOrderService.assertReleaseGates()` runs from `executeWorkflowTransition` before a
transition into a `finalKind: 'release'` state takes its release claim — so a refusal leaves
nothing to clean up. That claim is a 15-minute lease, not a permanent lock; see
[`workflow-engine.md`](./workflow-engine.md#initial-and-final-states) for the takeover policy:

1. **Critical risk acknowledgement**: All risks with `severity = 'critical'` and `requiresAcknowledgement = true` must have `acknowledgedBy` set.

2. **Blocking conflict check**: `ConflictDetectionService.detectConflictsForChangeOrder()` is called. If any conflicts have `severity = 'error'` — field conflicts, concurrent modification, or branch_not_found — the release is blocked with a `ValidationError` listing the conflicting items. Held checkouts are warnings: step 1 of the merge checks every item in automatically.

Cancelling deliberately skips both: it merges nothing, and a change order being abandoned _because_ of
its conflicts must not be trapped by them.

The merge then applies its own checks — the driver allow-list, scope reconciliation, and
per-branch `validateMerge`, which compares extension-table fields, files and relationship lines
as well as the base item row (see [What counts as a change on main](#what-counts-as-a-change-on-main)).

Scope reconciliation (`assertScopeMatchesBranchContent`) refuses to release branch content the
change order does not list. `previewMerge()` reports the same finding as a `validationIssue`
with `canRelease: false`, so `GET /api/v1/change-orders/:id/release` — and the release preview
in the transition dialog — show it before anyone approves, rather than at the release itself.

The same goes for a line or link that would leave an item of main naming something main does not
have (`cascadia-api/src/services/line-targets.ts`). Every line of a version the release puts on
main has to name an item that is on main, in this revision or an earlier one, or one that the same
change order releases. A version of another change order or of a workspace is neither, and an item
main has deleted since is not either. The refusal names the assembly and the item, for as many
lines as there are, and comes before the first design is merged. The way out is to remove the line
from the assembly on the change order, and to add the item again if main has it. For that, the
relationships of an unreleased version also list a line whose item was deleted. A line that the
released revision on main has already does not hold up the next one.

A change order from an earlier version may still list an item that exists only on another branch.
Its release refuses that before it writes anything, and the preview names the item as a blocking
`validationIssue`. Take the item out of the change order; the branch that has it keeps it.

It may also hold a file it attached to main's own draft, from before a branch edited a version of
its own. Where the release would neither publish that draft nor a version of the branch's, it
refuses in the same way and names the file (`cascadia-api/src/services/working-copy.ts`). Checking
the item out again gives the change order a version with the file on it.

An item on main that is listed for release without a branch of its own is in the preview's items
like any other, and "no changes to merge" is said only of a design in which the release finds
nothing to do.

For each revised item the preview lists `lineChanges`: every BOM line or link main's current
version has that the release would remove or change, with what it says now and what it will say.
The transition dialog shows them, so a revision that drops a part says so before it is approved.
It reads main's version as it is at that moment, not the version the branch started from.
`fieldChanges` says the same of the item's fields. Where such a difference is something main
changed after the branch took its copy, it is a conflict as well, also for an unreleased item
that main edits in the same row. The dialog names a field that holds the id of another record
without its values, and calls a software item's `manifestId` "Source files". For an item the
change order deletes, the preview shows the revision main has now, which is the one the release
retires.

An item the change order adds and main has already, saying the same, is not in the preview's
items. A `validationIssue` that does not block says that the release uses main's.

The preview also carries `traceImpact`: the trace claims the release will leave suspect — the
working copies' claims nobody affirmed on the branch, released `source_revised`, and every claim
affirmed against a row the release supersedes, `target_revised` the moment the new row is
current. It is the live suspect rule applied to the edges as step 5b will write them
(`TraceImpactService`), never a second rule, so the count a reviewer approves from is the count
read back after the merge. It never blocks the release: a stale claim is something to affirm or
fix afterwards. See [Suspect links](versioning.md#suspect-links-affirmed-trace-claims).

### Release Flow

After the transition succeeds, `ChangeOrderService.close()` calls `ChangeOrderMergeService.merge()`:

#### Branch Merge Path (designs with branches)

Each design's release is **one serializable transaction**: item versions, BOM
structure, cross-design references, the merge commit, file promotion, branch
archival, and the change order's `mergeStatus` record of it. `mergeStatus` has to
commit with the release it describes, because the retry guard trusts it to know a
design is done — a release that landed its items but not its status would be
re-released, with fresh revisions, on the next attempt. Outbound side effects
(the work-instruction alert job, derived-MBOM notification) run after it commits:
a queue publish cannot be rolled back, and holding the transaction open across a
network call would extend the lock window for no benefit.

A multi-design release is not one transaction across designs. Each design commits
independently, and the `mergeStatus` guard makes a retry after a partial failure
skip the designs that already landed. The affected-item pass that follows records
its own completion the same way: it stamps `change_orders.implementedAt` inside
its final transaction, and `merge()` returns early when it is set, so a retry
after the lifecycle instance's own state write failed re-runs nothing — in particular not
the branchless `revise` arm, which would otherwise base a second letter on the
version the first pass created.

From the moment the first design has landed, the change order can only be completed
(`cascadia-api/src/services/released-already.ts`). It cannot be cancelled or deleted, and what
the landed design released cannot be taken off its affected items: that content is on main, and
the change order is what says why. Each of these refusals, and the one that stopped the release,
names the design that is released already. Releasing again completes the rest. If a conflict in
another design is what stopped it, settle that conflict, or move the change order back to its
initial state, take the item in conflict off it, and submit and release it again. A design with
nothing left on its branch is then skipped.

For each `change_order_designs` record with a branch:

1. **Auto-checkin**: All checked-out items on the branch are automatically checked in.

2. **Validate merge**: `validateMerge()` checks for checkout locks, concurrent modifications, and no-changes conditions.

3. **Merge branch to main** via `mergeBranchToMain()`, running in a serializable transaction:

   It begins by holding every item it is going to release, and reads what the branch changed only then. A save, a line or a file that was accepted before that is part of the release. One that comes later waits, and is refused with `409`, because its item has been released. Several change orders of one design that are released at the same moment go one after the other.

   Then, an added item that main has by now is replaced by main's (see [Two change orders that bring in the same part](#two-change-orders-that-bring-in-the-same-part)). After that, for each remaining changed `branch_items` record:
   - **`added` items**: Creates a new released item version with the initial revision letter (e.g., `A`). Updates or creates the main branch's `branch_items` record. Marks the draft item as `isCurrent = false`.

   - **`modified` items** (with working copy): If the working copy has a placeholder revision (starts with `-`), calculates the next revision from main's current version (not the base, since another change order may have released a newer revision between branch creation and now). Updates the working copy to `Released` state with the final revision. Marks the old version on main as `Superseded`.

   - **`modified` items** (legacy, no working copy): Creates a new item version with the next revision letter. This is the fallback path for backward compatibility.

   - **`deleted` items**: Marks main's version of the item, as it is at that moment, as deleted, sets its state to `Obsolete` and removes the item from main's `branch_items`. The merge commit names that version. It can be a newer one than the branch started from: another change order may have released a revision in between that says the same, and one that says something else is a conflict. If main no longer has the item, there is nothing left to retire.

4. **Create merge commit**: Records the merge on main with:
   - `mergeParentId` pointing to the change-order branch HEAD (two-parent merge, like Git)
   - `revisionsAssigned`: JSONB map of `{ itemNumber: newRevision }`
   - `changeOrderItemId` linking to the change order

5. **Update design tracking**: Sets `change_order_designs.mergeStatus = 'merged'`, records `mergedAt` and `mergeCommitId`.

6. **Update BOM relationships**: Remaps item relationship source/target IDs from draft items to their released counterparts. For an item's first release that covers whatever named the draft: the lines of every other item, usages, issues, and the columns a module keeps (`first-release.ts`).

7. **Promote vault files**: `FileService.promoteFilesToMain()` makes the files the
   branch attached to the items it released visible on main. A file it attached
   to a row it did not release stays out of main.

#### Affected Items Path (no branches)

If no branches were merged (either no branches exist or all were skipped), the system falls back to processing affected items directly:

- For each affected item, applies the change action (`release`, `revise`, `obsolete`, `promote`) using `ItemService.update()` with `bypassBranchProtection: true`.
- Creates release commits on the main branch.
- Archives any associated change-order branches.

Like the branch merge, this pass is **one serializable transaction under
`withSerializableRetry`**, and for the same reason: every action is a
check-then-act — read the item's state and revision, decide from them, write
both back — so at a weaker isolation level two change orders listing the same
master each read the pre-release row and each act on it, minting one revision
letter twice. A change order cannot race itself (the instance's claim CAS
serializes repeat transitions of one instance); distinct change orders sharing
a master is the exposure. Because a retry re-runs the whole pass, the count of
revisions it assigned and the released-items map behind the release commits
live _inside_ the retry closure and are folded into the result only once it
resolves — an accumulator outside would report the aborted attempt's work
alongside the successful one's.

#### Affected Items Path (alongside a branch merge)

A branch merge releases branch **content** — it creates the new version for every item the
branch changed. That covers `revise` for items that actually have a working copy on a merged
branch, and nothing else. So after the branch merges, every affected item the merge did not
handle is applied here: `promote`, `release`, `obsolete`, and `revise` for an item that was
listed but never checked out. Each is validated with `canApplyAction` first, and items already
in their target state are skipped so a retry after a partial release stays idempotent.

The division is structural, not a list of actions: whatever the branch merge released is its,
and everything else belongs to this pass.

This pass is serializable and retried on the same terms as the two above, with the same
per-attempt accumulator. The set of masters the branch merge already handled is computed
before the transaction and deliberately stays there: it records what has already committed,
which no retry of this pass can change.

Both passes begin like the branch merge, by holding the items they act on. If somebody makes
the first change on one of the change order's branches after the release found that branch
empty, the pass stops with `409`: it would release main's version and leave the change behind.
Releasing again merges it.

#### Scope reconciliation

Before any branch merges, the release checks that every item changed on the change order's branches
appears in its affected items list, and refuses otherwise. The merge releases branch content
while reviewers approve the affected items list, so without this the two could describe
different changes. It is one-directional — affected items with no branch content are normal,
since `obsolete`, `promote` and `release` change state without touching a branch. Each merge
checks again in its own transaction, for an item changed on the branch in the meantime.

#### Baseline Tags

If the change order has `isBaseline = true` and a `baselineName`, a design tag is created on each affected design using `DesignService.createTag()` with `tagType: 'eco-release'`.

#### Post-Merge

- change-order branches are archived (`BranchService.archiveBranch()`), one that held no
  changes included. Archived branches are
  ignored by conflict detection: they are finished work, and walking one compared
  its base against the very row the merge promoted onto main.
- `change_orders.implementedAt` is set inside the affected-item pass — the record
  that the release's work is done, which a retry reads.
- `change_orders.closedAt` is set, once; a retry keeps the first value.
- The lifecycle instance's final-state write follows, in one transaction with the history row
  and the `approvedAt` milestone (see the lifecycle engine guide). If it fails, the
  merge above stays committed and the same transition is retried to completion.

### Revision Assignment Rules

Revisions are assigned only during the merge, never during branch work:

| Action     | Revision Behavior                                                                                                                                                             |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `release`  | Assigns the lifecycle's initial revision (for example `A` or `1`), unless an administrator approved an imported initial-revision override for the item's first formal release |
| `revise`   | Assigns next revision (A -> B, B -> C, Z -> AA)                                                                                                                               |
| `obsolete` | No revision change                                                                                                                                                            |
| `promote`  | May reset revision (when crossing phase boundaries) or increment                                                                                                              |

The revision scheme is configurable per lifecycle and per phase:

- `alpha`: A, B, C, ..., Z, AA, AB (traditional PLM)
- `numeric`: 1, 2, 3
- `prefixed-numeric`: X1, X2, X3 (prototype revisions)
- `none`: No revision tracking

---

## Conflict Detection

`ConflictDetectionService` in `cascadia-api/src/services/ConflictDetectionService.ts` detects conflicts before a change order can be approved.

### Conflict Types

| Type                      | Severity  | Description                                                                                              |
| ------------------------- | --------- | -------------------------------------------------------------------------------------------------------- |
| `checkout`                | `error`   | Item still checked out on the branch. Must be checked in before merge.                                   |
| `concurrent_modification` | `error`   | Main changed this item after the branch was created, but nothing the branch changed too. Suggest rebase. |
| `field_conflict`          | `error`   | Same field modified differently on both the branch and main (or another change order). Blocks approval.  |
| `cross_eco`               | `warning` | Another active change order is modifying the same item. Coordinate with that change order's owner.       |
| `no_changes`              | `info`    | No changes to merge. Branch is skipped during merge.                                                     |
| `branch_not_found`        | `error`   | Invalid branch reference.                                                                                |

### Three-Way Field Comparison

For `concurrent_modification` and `field_conflict` detection, the service performs a three-way comparison:

```
Base (when branch was created)  <-->  Ours (working copy on branch)
          |                                      |
          v                                      v
     Main (current released)  <-->  Field-level diff
```

1. **Base**: The item version recorded in `branch_items.baseItemId` (snapshot at branch creation).
2. **Ours**: The item at `branch_items.currentItemId` (the working copy).
3. **Theirs**: The current item on main's `branch_items.currentItemId`.

For each field (excluding metadata fields like `id`, `masterId`, `revision`, timestamps, etc.):

- If **we** changed a field and **they** did not: no conflict.
- If **they** changed a field and **we** did not: no conflict (auto-mergeable).
- If **both** changed the same field to **different** values: `field_conflict` (blocking).
- If **both** changed the same field to the **same** value: no conflict.

### Files

Files hang off an item _version_, not the item, so they are compared separately (`planFileMerge()` in `cascadia-api/src/vault/services/file-merge.ts`), by name and applicability, across the same three versions:

- **Only main changed the file** — added, replaced or deleted it: `concurrent_modification`, and the rebase takes main's.
- **Only we changed it:** no conflict, ours stays.
- **Both changed it**, or one changed what the other deleted: `field_conflict`, under the name `File <name>`, answered like any other field. The version not chosen is kept in the working copy's file history.
- **Both uploaded the same content:** no conflict.

A model the CAD converter made (`bracket.step.glb`) raises no conflict of its own. It goes with the file it was made from.

### Relationship lines

BOM lines and links hang off an item _version_ as well, and are compared the same way (`planLineMerge()` in `cascadia-api/src/services/line-merge.ts`), for every relationship type:

- **Only main changed the line** — added, changed or removed it: `concurrent_modification`, listed line by line, and the rebase takes main's.
- **Only we changed it:** no conflict, ours stays.
- **Both changed it**, or one changed what the other removed: one `field_conflict` for the line, under a name such as `BOM line BOLT-10 at R1`, answered like any other field. Without an answer nothing is rebased.
- **Both made the same change:** no conflict.

Two lines are the same line when they have the same type, child, option condition, execution (`targetMakeCode`) and, on a BOM line, reference designators. The child counts by its master: a line that only names another version of its child was changed by nobody, and after a rebase it names the branch's own version of the child if there is one, else main's. A usage the branch added and main's usage of the same definition under the same number count as one child as well, so two change orders that put the same part into one assembly are asked about one line, `4` against `2`, and are asked nothing where both say the same.

An assembly can hold the same line twice, under two versions of one child. Lines are counted, not only looked up: each line of one side stands for at most one of the other, the one that names the same version of the child first. A branch that left such lines alone ends with exactly main's, and both keep the version they name.

Editing the designators, the option or the execution gives a line another identity. If both sides did that to one line, or one did and the other changed the line, it is still **one** question: main's answer leaves exactly main's lines for it, and ours exactly ours. The child's other lines are not part of it.

What is recorded about a line rather than by it — its dates and authors, and the affirmation of a trace link — is not a difference.

The merged structure answers to the rules a hand edit does. A rebase or a pull is refused, with nothing written, if a line taken from main would put the item beneath itself, or if an option condition or execution would name something the other side retired.

### Two change orders that bring in the same part

A design has one usage of a definition. Two change orders that need the same part of another design each bring in a copy, because neither sees the other's until it is released. `cascadia-api/src/services/duplicate-usages.ts` settles that for whichever is released second. An item the branch **adds** whose number and type main's design has by then is one of three things:

- **A usage of the same definition that says the same.** Fields, type-specific fields and lines are compared, and a file uploaded to the branch's copy counts as a difference. Lines are compared with such pairs taken as one item, so an assembly both change orders brought in pairs as a whole. The release uses main's item: the lines of the change order's items name it, the copy is not published, and the affected items list shows main's item in its place. Nobody is asked.
- **A usage of the same definition that says something else.** A blocking `field_conflict` that names what differs. The definition's revision, a different approved initial revision, main's item being out of service, and an assembly that names both items are such differences as well. **Keep main** and **Skip item** both put main's item in the copy's place; the first keeps it on the change order's list and is allowed after submit, the second is a change of scope. **Keep ours** is refused: use main's item, and edit that one on the change order. Where an assembly has a line to each of the two, the line to main's item is the one that stays.
- **Another item with that number**, or a number that was given out before in this design. A blocking conflict that only taking the item out settles. An item keeps the number it was created with, so create it again under another number.

Bringing a part in is refused with `409`, before anything is written, when a release has already given out the number the copy would get, to an item of that type that is not a usage of the same definition, that was deleted since, or that this change order deletes. The refusal names what does work: taking that deletion off the change order, or adding the copy with the design's suffix on its number.

The release asks again inside its transaction, so two change orders released at the same moment also end with one item.

### What counts as a change on main

`ConflictDetectionService.changesOnMain()` decides, and the conflict list, the release preview and the release itself all ask it: fields, type-specific fields, files and lines. A release rewrites the revision and the state of what it touches, so those two do not count. Main having **deleted** the item, or moved it to a state no release leaves a version in, does, and blocks the release; an item deleted on main can only be skipped. What a type declares as derived (`derivedFields` of its type handler), such as the verification status and the waiver of a requirement, is a record about the item and no change to it.

Main can also take the very version the branch started from **out of service**, by an `obsolete` action for instance: into a state that is neither one a release or a revision starts from or leaves behind, nor one that the lifecycle's transitions, or a promotion, lead on from to such a state. A requirement whose text is still in review on main, or was sent back, is therefore in service there, and a change order that carries the approved text releases it. An item out of service is reported and blocks the release in the same way, and the item can only be skipped. A change order that deletes the item itself is not held up by it.

The version the branch started from can also be **changed where it stands**, because main edits an item that was never released in the same row, and releases it there. Main then holds no newer version to compare with, and the branch's copy is compared with what that row said when the copy was taken: `cascadia-api/src/services/version-taken.ts` works it out from main's history, by undoing what was recorded about the row since. What only main changed, and what both sides changed, is reported and blocks the release as it does for an item main released again, and a rebase settles it. If something wrote to the row and the history does not say what, a field in which main's row and the copy differ, and whose value either side is not known to have changed, is a conflict between the two with "not recorded" as the value they started from: somebody decides which one stays. It is no different once another change order has released the item, because that release carries what main had changed. This holds for change orders that were opened before the check existed too. Being released where it stands is no change by itself, and neither is a model converted from a file that stayed the same.

### Cross-change-order Conflict Detection

`detectCrossChangeOrderConflicts()` finds other active change orders (lifecycle instance not completed) that affect the same items:

1. Gets all `branch_items` with `changeType != null` on this change order's branches.
2. Queries `change_order_affected_items` for other change orders targeting the same `affectedItemMasterId`.
3. If both change orders have working copies, performs three-way field comparison.
4. Field conflicts across change orders are `severity: 'error'`. Simple co-modification is `severity: 'warning'`.

### Resolution

**Rebase** (`ConflictDetectionService.rebaseItem()`): Rewrites the branch's working copy to start from main's current version with our non-conflicting changes applied. For conflicting fields, accepts resolution values passed by the user. Main's files and lines are merged in as described under [Files](#files) and [Relationship lines](#relationship-lines); a file or a line both sides changed must be given a resolution, or nothing is rebased. A file somebody has checked out on the branch is never replaced: the rebase is refused until it is checked in or the checkout is cancelled.

**Pull from main** (`ConflictDetectionService.pullChangesFromMain()`): Simpler operation where main's values always win. Files and lines are the exception to main winning: ours are kept and main's are merged in, and the pull is refused when both sides changed the same one.

Both make main's current version the working copy's base, and create a commit on the branch that records the fields and lines they changed. An item the branch still shares with main gets its working copy here. The copy keeps its own lifecycle state: main's is never copied onto it. A line taken from main, or removed because main removed it, is published as `relationship.added` or `relationship.removed` like an edit by hand.

Both operations use `REPEATABLE READ` transaction isolation to prevent phantom reads during conflict resolution. Their first statement locks the working copy and the branch, in the order a save takes them, so somebody saving another item of the same change order waits for the merge to end and is not refused, nor is the merge. A merge that had to wait itself starts its transaction again, up to six times. What was compared beforehand is checked at each start: if the working copy, its base or main's version was changed in the meantime, the answer is a conflict (`409`) that asks for the comparison to be repeated.

Both take only the version of this same item that main holds now, and ask for it twice: before the merge is worked out, and again under the branch row's lock in the transaction that writes it. Any other item is refused with a validation error, and a version main has since replaced with a conflict (`409`), which asks the caller to reload and compare again. Both are refused (`423`) while another user holds the item's checkout on the branch, and need the role permission to update the item's type.

**From the release-conflicts dialog** (`POST /api/v1/change-orders/:id/resolve-conflicts`, `ChangeOrderService.resolveConflicts()`): the three choices map onto those operations rather than onto raw branch writes. **Keep ours** and **Keep theirs** are the rebase, with every conflicting field, file and line resolved to the branch's value or main's respectively; changes made on one side only survive either way, and the item stays in scope and is released with main's changes underneath its own. What is chosen for a line is exactly what the release publishes. The source of a Software item is one value: an answer takes the whole source tree of one side, also the files only the other side changed, so carry those over by hand. The choices can also be made one by one, in `fieldResolutions`, and `resolution` for the whole item is then left out unless somebody chose one. Every file and every line in conflict needs a choice of its own: one without is named, the conflicts have to be reloaded, and nothing is written for that item. A field without one follows the item-level choice, if there is one. **Skip item** removes the item from the change order — its scope row and its branch content — through `removeAffectedItem()`, so it is refused once the scope is locked like any other scope change, and the refusal says that the change order has to go back to its initial state first. Branch content the affected items do not list is skipped by dropping it from the branch directly, which is refused once the change order's workflow has completed. The rebase and that drop act only on the change order's live branches, the ones detection walks, so neither writes to an archived branch. Each item reports its own outcome (`207 Multi-Status` when some failed).

---

## Change-Order Cancellation

Change-order cancellation is a lifecycle transition like any other. When a change order transitions to a final state whose kind is `cancel` (or is abandoned), the associated branches are archived.

A change order that has released one of its designs already cannot be cancelled any more, only completed: see [Branch Merge Path](#branch-merge-path-designs-with-branches).

### What Happens on Cancellation

1. **Transition**: The change order transitions to a final state whose
   `finalKind` is `'cancel'` (`Cancelled` in the shipped lifecycle). The
   semantics come from `finalKind`, never from the state's name.

2. **Branch archival**: `BranchService.archiveBranch()` sets `isArchived = true` and `archivedAt` on every branch the change order owns, in whatever design it lies and whether or not that design is linked to the change order. Archived branches:
   - Accept no further writes. A checkout, a save, creating or deleting an item, a revision working copy, a commit, a rebase or pull from main, and a usage or cross-design reference pulled in on the branch are all refused with a validation error (`BranchService.assertNotArchived`), and so is an edit, a relationship change or a hard delete addressed to a working copy the branch left behind. Releasing a lock still on the branch — check-in or cancel checkout — stays allowed: it writes no content, and a lock can outlive its branch (see [Archiving a Branch by Hand](#archiving-a-branch-by-hand)).
   - Do not appear in branch selectors
   - Remain in the database for audit trail

3. **Working copies**: Items created on the change-order branch keep their placeholder revision and remain in the database but are orphaned -- they are never merged to main, and what reads main leaves them out. They serve as historical evidence of what was attempted. A file the branch attached to a row main holds is removed instead: that row is not part of the evidence, and the file was never published.

4. **No revision consumption**: Because revisions are only assigned at merge time, cancelling a change order wastes no revision letters.

5. **Checkout locks released**: Cancelling releases every checkout lock still held on the change order's branches, in the transaction that archives them, and records each release as `item.checkout_cancelled`. A release does the same inside each design's merge transaction, recording `item.checked_in`.

### Deleting a Change Order

A change order can also be deleted outright, but only while it is still in its initial state; past that it is cancelled instead (see [Deleting an Item, and What Survives](./versioning.md#deleting-an-item-and-what-survives)). One that has released a design already cannot be deleted either, also when it is back in its initial state. Deleting retires the change order's branches exactly as cancelling does, in the transaction that removes it: every checkout lock still held on them is released and recorded as `item.checkout_cancelled`, and each branch is archived and recorded as `branch.archived`. The working copies stay behind on the archived branches, inert. A delete waits for a checkout that is under way on the change order, and a checkout that comes after it is refused.

`ItemService.delete` finds the branches by `branches.change_order_item_id`, the column the delete clears — it is `SET NULL` so that a draft change order can be deleted at all. Before the delete retired them, that left each branch live with no owner: still offered in the version picker of every item it touched, still holding its locks, with no change order left to cancel.

### Archiving a Branch by Hand

`PUT /api/v1/branches/:id` with `{ isArchived: true }` archives one branch on its own, through `BranchService.retireBranch()`. It releases every checkout lock still held on the branch in the transaction that archives it, and records each release as `item.checkout_cancelled`, as cancelling and deleting do. It used to archive the branch and nothing else, and every lock on it stayed held.

It refuses a branch an open change order owns: one whose workflow has not completed, whether the change order is in its initial state, in review, partway through a release, or has no workflow instance at all. Archiving one of those left the change order open on a branch that takes no more work, while its affected items still listed the content there and its release would still merge it. Cancel the change order instead, which archives every branch it owns. A workspace, a branch whose change order has completed, and a branch no change order owns any more can still be archived by hand. A branch that is already archived keeps its `archivedAt`, and only the locks left on it are released.

---

## API Reference

### Core Endpoints

| Method | Path                                          | Purpose                                        |
| ------ | --------------------------------------------- | ---------------------------------------------- |
| `GET`  | `/api/v1/change-orders/:id`                   | Get change order details                       |
| `GET`  | `/api/v1/change-orders/editable`              | List change orders that can still accept items |
| `GET`  | `/api/v1/change-orders/:id/affected-items`    | List affected items                            |
| `POST` | `/api/v1/change-orders/:id/affected-items`    | Add affected item                              |
| `GET`  | `/api/v1/change-orders/:id/designs`           | List associated designs and branches           |
| `GET`  | `/api/v1/change-orders/:id/conflicts`         | Detect conflicts                               |
| `POST` | `/api/v1/change-orders/:id/resolve-conflicts` | Resolve conflicts (rebase/pull)                |
| `GET`  | `/api/v1/change-orders/:id/impact-assessment` | Run/get impact analysis                        |
| `GET`  | `/api/v1/change-orders/:id/risks`             | Get identified risks                           |
| `GET`  | `/api/v1/change-orders/:id/release`           | Preview merge (dry run)                        |
| `GET`  | `/api/v1/change-orders/:id/summary`           | Get change-order summary                       |

### Lifecycle Instance Endpoints

| Method | Path                                                     | Purpose                                                   |
| ------ | -------------------------------------------------------- | --------------------------------------------------------- |
| `GET`  | `/api/v1/change-orders/:id/workflow`                     | Get lifecycle instance                                    |
| `GET`  | `/api/v1/change-orders/:id/workflow/transition`          | Get available transitions                                 |
| `POST` | `/api/v1/change-orders/:id/workflow/transition`          | Execute a transition (release or cancel on a final state) |
| `GET`  | `/api/v1/change-orders/:id/workflow/history`             | Get transition history                                    |
| `POST` | `/api/v1/change-orders/:id/workflow/validate-transition` | Validate a transition before executing                    |
| `GET`  | `/api/v1/change-orders/:id/workflow/structure`           | Get effective instance structure                          |

### Branch and History Endpoints

| Method | Path                                                    | Purpose                                      |
| ------ | ------------------------------------------------------- | -------------------------------------------- |
| `GET`  | `/api/v1/change-orders/:id/branch-history`              | Get commit history for change-order branches |
| `GET`  | `/api/v1/change-orders/:id/branch-history/graph`        | Get visual graph data                        |
| `GET`  | `/api/v1/change-orders/:id/designs/:designId/structure` | Get design structure on change-order branch  |
| `GET`  | `/api/v1/change-orders/:id/checkout`                    | Get checkout status                          |
| `POST` | `/api/v1/change-orders/:id/checkout`                    | Checkout item to change-order branch         |
| `GET`  | `/api/v1/change-orders/:id/bom-changes`                 | Get BOM changes on change-order branch       |
| `GET`  | `/api/v1/change-orders/:id/items/:itemId/ancestors`     | Get ancestor chain for an item               |

---

## Key Files

| File                                                         | Purpose                                                                                                 |
| ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------- |
| `cascadia-api/src/items/services/ChangeOrderService.ts`      | Core change-order operations: creation, affected items, working copies, scope gates, transitions, close |
| `cascadia-api/src/services/ChangeOrderMergeService.ts`       | Branch merge and release: merge to main, revision assignment, BOM remapping                             |
| `cascadia-api/src/services/CheckoutService.ts`               | Item checkout, save changes, checkin, create/delete on branch                                           |
| `cascadia-api/src/services/ConflictDetectionService.ts`      | Three-way conflict detection, cross-change-order conflicts, rebase                                      |
| `cascadia-api/src/services/line-merge.ts`                    | The three-way merge of an item's relationship lines, as a pure function                                 |
| `cascadia-api/src/services/item-structure.ts`                | Loading an item's lines, and writing the merged ones onto a working copy                                |
| `cascadia-api/src/items/services/ImpactAssessmentService.ts` | Where-used traversal, cross-design impact, risk identification                                          |
| `cascadia-api/src/services/BranchService.ts`                 | Branch CRUD, change-order branch creation, lock, archive                                                |
| `cascadia-api/src/services/CommitService.ts`                 | Commit creation, merge commits, field change tracking                                                   |
| `cascadia-api/src/services/VersionResolver.ts`               | Resolve items per-branch context                                                                        |
| `cascadia-api/src/services/LifecycleService.ts`              | Change action validation, state transitions, revision schemes                                           |
| `cascadia-api/src/services/RevisionService.ts`               | Revision letter calculation (A->B, Z->AA, numeric, prefixed)                                            |
| `cascadia-commons/src/items/types/change-order.ts`           | Type definitions: ChangeAction, ChangeOrderType, schemas                                                |
| `cascadia-commons/src/types/lifecycle.ts`                    | Lifecycle types: ChangeActionMappings, RevisionScheme, phase config                                     |
| `cascadia-api/src/db/schema/items.ts`                        | Schema: change_orders, change_order_affected_items, change_order_designs                                |
| `cascadia-api/src/db/schema/versioning.ts`                   | Schema: branches, branch_items, commits                                                                 |
| `cascadia-api/src/server/routes/change-orders.ts`            | Canonical transition endpoint                                                                           |
