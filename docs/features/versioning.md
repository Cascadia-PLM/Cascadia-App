# Git-Style Versioning

Cascadia replaces traditional PLM linear revision tracking with a Git-inspired versioning model. Every change is recorded as an immutable commit, work is isolated in branches, and revision letters are assigned only when changes merge to the production baseline.

This document covers the full versioning system from the user's perspective, with enough technical depth to understand the data model driving it.

---

## 1. Overview

### The Problem with Traditional PLM Revision Tracking

Traditional PLM systems track revisions as a linear sequence per item:

```
Part PN-001:  Rev A --> Rev B --> Rev C --> Rev D
```

This linear model creates real engineering problems:

- **Serial bottleneck**: Only one change can be in progress at a time per item. If ECO-001 is revising PN-001 from A to B, ECO-002 must wait.
- **Messy cancellation**: If ECO-001 is cancelled after work has started, the half-done Rev B must be manually cleaned up.
- **Lost context**: Rev C is just "the next revision" -- there is no record of which ECO produced it or what other items changed alongside it.
- **No time travel**: You cannot view the design as it existed at a past milestone without restoring backups.

### Cascadia's Git-Style Approach

Cascadia borrows three foundational ideas from Git:

1. **Branches** isolate concurrent work streams
2. **Commits** create immutable snapshots of every change
3. **Merge** integrates completed work back to the baseline

Applied to PLM, this looks like:

```
main:           [Init] -------- [Merge ECO-001] -------- [Merge ECO-002]
                  |                    ^                        ^
                  |                    |                        |
eco/ECO-001:      +-- [edit] -- [edit]-+                       |
                  |                                            |
eco/ECO-002:      +---------- [edit] -- [edit] -- [edit] ------+
```

Key benefits:

- **Parallel work**: Multiple ECOs can modify the same part simultaneously on separate branches.
- **Clean cancellation**: Deleting a branch discards all uncommitted and committed changes with no cleanup.
- **Grouped changes**: Every commit on an ECO branch records what changed, why, and by whom.
- **Automatic revision assignment**: Revision letters (A, B, C...) are assigned at merge time, not at checkout.
- **Full time travel**: Any historical state can be reconstructed from the commit graph.

---

## 2. Revision Letters

Revision letters are the official identifier for released versions of an item. In Cascadia, they are **only assigned when an ECO merges to the main branch** -- never during the editing process.

### Revision Schemes

Cascadia supports multiple revision schemes, configured per lifecycle:

| Scheme             | Sequence                     | Example                             |
| ------------------ | ---------------------------- | ----------------------------------- |
| `alpha` (default)  | A, B, C, ..., Z, AA, AB, ... | Traditional PLM lettering           |
| `numeric`          | 1, 2, 3, ...                 | Simple numeric versioning           |
| `prefixed-numeric` | X1, X2, X3, ...              | Prefix + number                     |
| `none`             | (no revision tracking)       | For items that don't need revisions |

### How Revision Assignment Works

1. An item exists on main as `PN-001 Rev A (Released)`.
2. An engineer checks it out to an ECO branch. The working copy gets a placeholder revision (`-` and the first characters of the branch's id) and starts over at the lifecycle's initial state. An item that was never released gets a working copy in the same way, in the state it is in.
3. The engineer makes changes and commits them. The placeholder revision stays throughout.
4. When the ECO is approved and released, the system:
   - Looks up the **current** revision on main (which may have advanced if another ECO released first).
   - Calculates the next revision: `A -> B`, `Z -> AA`, `AZ -> BA`.
   - Creates a new released item version: `PN-001 Rev B (Released)`.
   - Marks the previous version as `Superseded`.

### First Release

Items created for the first time have no previous revision. On their first release, they receive revision `A` (or `1`, or the initial value for whatever scheme is configured):

```
On ECO branch:    PN-NEW Rev - (Draft)
After release:    PN-NEW Rev A (Released)
```

It does not matter where the item was made or what was done with it. A new item on the branch, a draft from main that was edited on the branch and one that was only listed all get the initial revision -- or the one an administrator approved for a product that comes with a history of its own (see [Imported Initial Revisions](./change-management.md#imported-initial-revisions)) -- and the release preview names the same one.

This holds for an item created directly on main during the pre-release phase as well, and for the same reason: **a create never states a revision.** `revision` is optional on every create schema, and `ItemService.create` writes the value the item's lifecycle implies -- the placeholder `-` for an ECO-controlled (`Driven`) type, whose revision is the release's to assign, and the scheme's initial revision for anything else, which no release ever revises.

A client that supplies the conventional-looking `"A"` instead breaks this: nothing distinguishes it from a real released revision A, so the first release calculates `A -> B` and the item reaches main as `Rev B` having never been released as `Rev A`. The marker is what makes the first release land on `A` -- `getNextRevision('-')` returns the scheme's first value.

### Concurrent ECO Handling

If two ECOs modify the same part:

- ECO-001 releases first: `PN-001 Rev A -> Rev B`
- ECO-002 releases second: the system sees main is now at `Rev B`, calculates `B -> C`, and assigns `Rev C`.

The placeholder `-` revision is resolved against main's **current** revision at merge time, not the revision at branch creation time. This prevents revision collisions.

---

## 3. Master/Instance Pattern

Every item in Cascadia has two identity fields:

| Field      | Purpose                                                                          |
| ---------- | -------------------------------------------------------------------------------- |
| `id`       | Unique identifier for this specific version (a UUID, changes with each revision) |
| `masterId` | Stable identifier that links all revisions of the same item together             |

When a part is revised from Rev A to Rev B, a new row is inserted with a new `id` but the **same `masterId`**. This allows the system to:

- Track all revisions of the same item across its lifetime
- Resolve "give me the current version of this item" by finding the latest version with a given `masterId`
- Show revision history by querying all items sharing a `masterId`

```
items table:
  id: "abc-111"  masterId: "master-001"  itemNumber: "PN-001"  revision: "A"  isCurrent: false
  id: "abc-222"  masterId: "master-001"  itemNumber: "PN-001"  revision: "B"  isCurrent: false
  id: "abc-333"  masterId: "master-001"  itemNumber: "PN-001"  revision: "C"  isCurrent: true
```

The `isCurrent` flag marks the latest released version. When a new revision is created on merge, the previous version's `isCurrent` is set to `false`.

### Relationship Stability

BOM relationships and cross-references store specific `items.id` values (version-specific). When viewing items at a branch or commit context, the `VersionResolver` translates these to the correct version for that context. This means relationships always point to a concrete version, and the system resolves context-appropriate versions at query time.

### Reading relationships across a revision

A relationship names one item **version**, not a master, and a revision moves
only the source's side of it:

- `createRevisionWorkingCopy` copies the item's **outgoing** edges onto the
  working copy, so the branch can re-quantify or delete a line and have that be
  what ships.
- The merge rebuilds those outgoing edges on the released row, re-pointing a
  target that was revised in the same change order.

An item's **first** release goes further. Whoever named the draft did not mean
one of its versions, so everything that names it -- lines and links of other
items with their affirmations, usages, issues, work orders, instructions -- is
pointed at the revision the release makes of it, in the same transaction
(`cascadia-api/src/services/first-release.ts`).

From revision A on, everything else is left exactly where it was pointing, which
breaks a naive read from either direction:

| Read                                | What goes wrong after a revision                                                                                                                                               |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Incoming** -- who points at me?   | Links the item inherited are missed: a test case still names the requirement revision the release superseded, so the new revision reports zero verifying tests and 0% coverage |
| **Incoming** -- who points at me?   | Links a revision left behind are counted twice: rev A and rev B both claim to satisfy the requirement, so the same part is listed twice, once Released and once Superseded     |
| **Outgoing** -- what do I point at? | The reference is a revision behind: the part still names the requirement row the release superseded, and reads back with its `Superseded` badge                                |

`items/version-lineage.ts` owns all three corrections, keyed on one
predicate -- `findSupersededRows`, meaning _not the master's current row, and
not a working copy_:

| Primitive                 | Direction | Rule                                                                              |
| ------------------------- | --------- | --------------------------------------------------------------------------------- |
| `resolveInheritedLineage` | Incoming  | Walk the lineage backwards, so a row is read together with the rows it superseded |
| `findSupersededRows`      | Incoming  | **Drop** the claims a revision left behind                                        |
| `followSupersededRows`    | Outgoing  | **Follow** a stale reference forward to the revision that replaced it             |

`ItemRelationshipService` applies them to the edge table -- `findIncomingLinks`
and `findOutgoingLinks` for the traceability readers, `followSupersededRows`
alone for the generic BOM / reference reader (`getRelationshipsWithDetails`).

Incoming and outgoing are deliberately not symmetric. A stale **target** is
only a stale _reference_ -- the link is the source's own content and still
means what it says, so it is followed forward. A stale **source** is a stale
_claim_: the new revision carries its own copy of the edge whenever it still
means it, so following rev A's edge forward would re-assert a link the change
order may have deleted on purpose.

The lineage walk runs backwards only. A current row inherits the superseded
rows behind it; a working copy inherits the released lineage it was cut from,
so a requirement opened inside an ECO still shows the coverage it arrived with;
a superseded row names only itself, so an old revision still reports what it
actually had. **Nothing ever inherits from a working revision** -- that is what
keeps a link recorded inside one ECO invisible to main and to every other
branch until the merge promotes it.

The same isolation holds on the **source** side. Checking an item out copies
its claims onto the working copy, and that copy names the released
requirement just as the released row does, so an incoming read on main found
the released part and its branch copy side by side. `findIncomingLinks` keeps
a working-copy source only when the row it answers to is a working copy on
the same branch; from main, and from every other branch, a branch's own edits
are invisible until the merge promotes them.

Thread caches invalidate by lineage for the same reason: a cached thread lists
the rows it resolved to, but the edges behind it can hang off a different
revision of the same item, so a write anywhere in a lineage invalidates the
whole lineage.

#### The same rule for pointer columns

An edge is not the only way one item names another. A few type-specific
columns are foreign keys doing the same job -- `requirements.parent_requirement_id`
is the derive hierarchy -- and they are written once and copied forward by the
type handler onto every later revision of the row that owns them. Only the first
release of what they name moves them, as it moves an edge. They need
the same treatment, and got it late: until this change the reads matched
the id they were handed.

`RequirementService` routes both directions of the derive hierarchy through
the primitives above, then resolves the answer at one context:

- **Children** (`getChildRequirements`) expand the parent row's lineage to
  find every row that named it, then resolve each child **master** at the
  parent row's own context. That is what makes the answer one row per child --
  the extra rows are versions of a child, not siblings.
- **The parent** (`getParentRequirement`) resolves the stored row at the
  child row's context, since the child owns the pointer and only the id in it
  is stale.

A row names its own context -- the ECO/workspace branch it is a working copy
on, or its design's released context -- so neither read takes a branch
parameter. Read from inside a branch, both answer with that branch's rows;
read from main, with the current released ones.

#### Suspect links: affirmed trace claims

A trace edge (`SATISFIES`, `ALLOCATED_TO`, `VERIFIED_BY`, `VALIDATES`) is a
claim one version makes about another, and the same two rules above decide
when the claim has gone stale. The edge carries an **affirmation** in its
`metadata` -- the source row it hung off and the target row it was checked
against when someone last said the claim holds -- written by the author when
the link is created, and re-written by `POST /api/v1/relationships/{id}/affirm`.
The edge is **suspect** when either end has moved on:

| What happened                           | How the readers see it                                                                                                    |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| The target revised                      | The affirmed target row is superseded: `target_revised`, with no write anywhere                                           |
| The source was checked out              | The carried copy hangs off the working copy while its affirmation names the released row: `source_revised`, on the branch |
| Affirmed on the branch, then released   | The merge re-homes the edge with its metadata and re-points the affirmation to the released row: released affirmed        |
| Never looked at on the branch, released | The affirmation still names the superseded row: released suspect                                                          |
| Either end released for the first time  | The affirmation goes to the released row with the edge: a draft has no earlier version to be suspect against              |

Suspicion is judged against released rows -- a target pinned to a working copy
is a branch's own edit and counts as current, as everywhere else here.
Affirming is a review record, not an edit of the link: it runs without the
edit lock, so a released part's claims can be re-affirmed after the requirement
revises with no change order on the part. An edge that predates affirmations
is read as affirmed against the rows it names. The rules live in
`items/trace-affirmation.ts`; `ItemRelationshipService.suspectStatesFor` applies
them, and every trace reader attaches `suspect` and `suspectReasons` to the
links it lists. `POST /api/v1/relationships/affirm` affirms a batch, answering
per link, so one link the caller may not affirm does not refuse the rest.

A relationship copy keeps the affirmation it finds, and where it lands decides
what it means. Taken off a released row -- a checkout -- it still names that
row, so the copy reads `source_revised` on the branch until the person changing
the item affirms it; a claim that predates affirmations gets that reading
written onto the copy (the released row, by its author, when it was made), so
it is suspect there like any other while main's own row is left as it was.
Taken off a working copy -- a rebase or a pull from main minting a fresh row --
it follows the edge onto the new row, so a claim affirmed on the branch stays
affirmed through either. The affirmation is no part of the claim when versions
are compared: a link main removed meanwhile goes, affirmed on the branch or not.

The release preview (`traceImpact` on `GET /api/v1/change-orders/{id}/release`)
lists the claims a release will leave suspect, computed by the same rule
against the edges as the merge will write them, so the count shown before the
release is the count read back after it. Requirements coverage counts the
requirements covered by at least one suspect claim and lists the links, and the
gap analysis reports each as a `suspect_requirement` gap.

---

## 4. Commits

Every change in Cascadia creates a commit -- an immutable snapshot recording what changed, who changed it, and why.

### Commit Structure

```
Commit:
  id:               UUID (unique identifier)
  designId:         UUID (which design this belongs to)
  branchId:         UUID (which branch the commit lives on)
  parentId:         UUID (previous commit on this branch, null for initial)
  mergeParentId:    UUID (second parent for merge commits, null for normal commits)
  message:          "Updated motor mount dimensions for thermal clearance"
  itemsAdded:       0
  itemsChanged:     1
  itemsDeleted:     0
  changeOrderItemId: UUID (links to ECO for release/merge commits)
  revisionsAssigned: { "PN-001": "B", "PN-002": "C" }  (populated on merge to main)
  createdBy:        UUID (the user)
  createdAt:        timestamp
```

### Commit Messages

Commit messages are required and serve as the audit trail. The system generates messages automatically for common operations:

- `"Part PN-001 created"` -- when a new item is created
- `"Part PN-001 updated: weight, material"` -- when fields are modified
- `"Merge ECO-001: Motor mount redesign"` -- when an ECO branch is merged

### Parent Chain

Each commit points to its `parentId` (the previous commit on the same branch). This forms a linked list that can be walked backwards to reconstruct any historical state. The initial commit on a branch has `parentId` set to the branch's `baseCommitId` -- the commit on main where the branch was created.

---

## 5. Commit History

Every design maintains a complete commit history accessible from the design detail view. The history shows:

- All commits on the current branch (or main)
- Author name and timestamp
- Change statistics (items added/modified/deleted)
- Links to the ECO that triggered the change (for release commits)
- Tags (baselines) attached to specific commits

### Per-Item History

Each item also has its own history timeline, visible in the item detail view's History tab. This shows every commit that touched that specific item (by `masterId`), including:

- The commit message
- The change type (added, modified, deleted)
- Field-level diffs showing exactly what changed (e.g., `weight: 10kg -> 20kg`)
- The previous version for comparison

### Branch-Scoped History

When viewing an ECO branch, the history includes:

- Commits made directly on the ECO branch
- Main branch commits up to the fork point (the commit where the branch was created)

This gives engineers context for what the baseline looked like when they started working.

### Deleting an Item, and What Survives

There are two deletes, and only one of them is history.

**Branch-recorded deletion** (`CheckoutService.deleteOnBranch`) is the normal path. The item is marked deleted on the branch, the deletion rides the branch's commits, and the merge carries it to main as an `isDeleted` item. Nothing is destroyed: the item, its versions and its field changes stay readable at any earlier commit or tag, and the deletion itself appears in the history as a change like any other.

**Hard deletion** (`ItemService.delete`) removes the `items` row outright. The row _is_ the version content, so the database cascades from it: `item_versions` and `item_field_changes` go with it, and so do the workflow instance, its history and approvals, a change order's affected and impacted item lists, and a work order's traveler lines and their executions. Per-item history is read from `items` (`CommitService.getItemCommits` selects on `masterId` + `designId`), so a hard-deleted item leaves no readable trace beyond the commits themselves. None of it is recoverable. A change order's branches are the exception to the cascade: their link to it is `SET NULL`, so the delete archives them itself and cancels the checkout locks held on them — as cancelling the change order would — rather than leave them live with no owner.

Because it is unrecoverable, the hard delete is bounded to rows that do not yet carry evidence meant to outlive them. `ItemService.delete` refuses when:

- the item's state is in its lifecycle's **released family** (released, revising, obsolete, superseded) — released lineage is immutable everywhere else, and this is not an exception;
- the item's state is **final with a `finalKind` of `release` or `complete`** — the record that a release or a build happened. Against the shipped lifecycles that is an approved change order and a completed work order; `cancel` finals and finals that declare no kind (a retired tool, a scrapped physical part) stay deletable;
- the item is governed by a **Driving** definition — a change order — and has **left its initial state**. A change order past Draft holds votes, a locked branch and an affected-item list. Back in its initial state it still cannot be deleted once one of its designs is released.
- the item is a working copy an **archived branch** made and never merged, such as a cancelled change order's draft. The branch's history records it, and deleting the row would take that record with it.

Everything past those bounds is retired through its lifecycle instead: cancel the change order, obsolete the part, or delete it on a branch so the deletion is itself recorded. The rules are read from lifecycle configuration, never from state names, so a renamed or custom lifecycle follows them unchanged.

The hard delete is also refused while **another design references the item**: a [cross-design reference](./programs-and-designs.md#cross-design-references) on that design's main, or one added on a change-order or workspace branch that is still open. `design_cross_references.referenced_item_id` carries no foreign key, so nothing cascades to the reference. Left behind, it would name nothing: the referencing design's structure resolves no node for it and silently loses that root, and with no node there is nothing for its Structure tab to offer Remove Reference on.

A **line or link of another item** holds an item back in the same way where whoever deletes may not change that other item: while a released item names it, and while a change order or a workspace has an item open that does. The refusal names those items, and counts the ones the user cannot open. Take the line out there first; on a released item that takes a change order. An item that only an earlier revision still names is deleted on a change order, which keeps its row and with it what that revision says. The lines of unreleased items on main go with the deleted item, and each is recorded as a `relationship.removed` event. The link a derivation writes from a definition to the usage it made is no use of that usage, and goes with it.

The delete refuses rather than taking the reference with it, because the reference belongs to the other design. Its main may be protected, where structure changes only through a change order; it may sit in a program the deleting user cannot read; and a reference removed on main leaves no record. The refusal names the referencing designs the user can read — with the branch, where the reference exists only on one — and counts the rest without naming them. Remove those references, then delete.

Rows that name the item without being a reference anyone sees go with it, in the same transaction: a branch's `deleted` marker, and an addition on a branch that has been archived. The check runs again inside that transaction, under a lock on the item row that `CrossDesignReferenceService.createReference` also takes, so a reference created while the delete runs is either seen, and the delete refused, or finds no item left to reference. References an earlier hard delete had already stranded are removed on upgrade by the data-only migration `0009_dangling_cross_references`.

The same rule bounds the two other hard deletes of `items` rows, both of which discard workspace drafts: deleting a workspace (`BranchService.deleteWorkspaceBranch`) and removing a draft from one (`BranchService.removeWorkspaceItem`). Each refuses, before it writes anything, while another design references a draft it would discard or an item outside the workspace has a line to one, and removes the bookkeeping rows naming the drafts it does discard, under the same lock. It can meet a reference only if the reference is older than the refusal in `CrossDesignReferenceService.createReference`, which turns away an item that exists only as a draft on a workspace or change-order branch. The migration removes the references earlier workspace discards stranded too, since it matches every row whose item is gone.

---

## 6. Design History Graph

Cascadia provides an interactive visual representation of the commit history as a directed acyclic graph (DAG). The graph is built with React Flow (`@xyflow/react`) and laid out using the Dagre graph layout algorithm.

### What the Graph Shows

```
         [main HEAD]
              |
         [Merge ECO-002]  <-- orange dashed merge edge
              |       \
         [Merge ECO-001]  [ECO-002 commit]
              |       \         |
         [Initial]    [ECO-001 commit]
```

- **Nodes**: Each commit is a node showing its message, author, date, and change stats.
- **Solid edges**: Parent relationships (normal commit chain).
- **Orange dashed edges**: Merge relationships (ECO branch merged into main).
- **Color coding**: Green for main, orange for ECO branches, blue for workspace branches, purple for release branches.
- **Tags**: Displayed as badges on the commit node they point to.
- **HEAD marker**: A special node at the top of the main branch column.

### Layout Strategy

The graph uses a bottom-to-top layout (oldest at bottom, newest at top):

1. **Dagre** computes vertical positions based on the commit DAG structure.
2. **Horizontal columns** are assigned by branch type:
   - Column 0: main branch (leftmost)
   - Column 1+: ECO branches, ordered by merge time (first merged = leftmost)
   - Open (unmerged) branches are placed in rightmost columns.
3. **Commit consolidation**: Sequential similar commits (same author, same action type, within 30 minutes) are grouped into a single node to reduce visual clutter. Important commits (merges, ECO-linked, tagged) are never consolidated.

### Navigation

Clicking a commit node navigates to a historical view showing the design as it existed at that commit. This enables reviewing past states without modifying anything.

### Program-Level Graph

At the program level, a cross-design graph shows commits from all designs in the program, with connector edges showing ECOs that span multiple designs.

---

## 7. Branch Isolation

Branch isolation is the core mechanism that enables parallel work. Changes made on an ECO branch are invisible to anyone viewing main (or another branch) until the ECO is released and merged.

### How Isolation Works

The `branchItems` table tracks which items have been modified on each branch:

```
branch_items:
  branchId:      UUID    -- the branch
  itemMasterId:  UUID    -- the item being tracked (stable identity)
  currentItemId: UUID    -- the version being edited on this branch
  baseItemId:    UUID    -- the version when the branch was created (for diff)
  changeType:    string  -- 'added', 'modified', 'deleted', or null (unchanged)
  checkedOutBy:  UUID    -- who has it locked for editing
```

When viewing items on a branch, the `VersionResolver` follows this logic:

1. Check if a `branchItem` exists for the requested item on this branch.
2. If yes, return the `currentItemId` (the branch-specific version).
3. If no, fall back to the released version on main.

This means an ECO branch sees a composite view: its own modified items overlaid on top of the current main baseline. Items not touched by the ECO appear exactly as they do on main.

Two rules keep the rows of one branch apart from those of main and of other branches:

- **A row a branch made is that branch's.** Until a change order releases it, an item created on a branch, or the branch's working copy of an item, is on no other change order's list, on the end of no line outside the branch, and in no dialog that offers items to another branch or to main. A line that is created names its target as its source sees it, whichever version the request named: main's version for an item on main, the branch's own or else main's for an item on a branch. A target that only another branch has is refused with the field error `TARGET_ON_ANOTHER_BRANCH`. A trace link of a test case on main is the exception, because such a link [answers to its other end](./item-types.md#traceability-links-and-branch-protection): it names the requirement or part of the branch where that is checked out to the caller.
- **A row main tracks is main's.** A save on a branch writes a working copy and never the row main has, and discarding or deleting an item on a branch leaves main's row as it is; only the branch's record of it goes.

### A Branch Holds Items of Its Own Design

A branch belongs to one design, and only items of that design go on it. Every
write that puts an item on a branch, or changes one there -- checkout, save,
create, delete, adopting a workspace -- refuses an item of another design with a
validation error, whatever the caller may open. A change order that covers two
designs has a branch on each, and an item goes on the branch of its own design.
There is no exception for an item without a design: it has no main to merge
into.

The rule is `cascadia-api/src/services/design-boundary.ts`. A merge asks it
again inside its transaction. A database written by an earlier version may still
hold such a row: the release preview then reports it, nothing of that change
order is released, and the way out is to remove the item from the change order
together with its branch changes, or to cancel the change order.

A workspace that holds such a row is not stuck either. Its owner removes the
item from the workspace (`DELETE /api/v1/workspaces/:id/items/:masterId`) or
deletes the workspace. Either takes away the row that tracks the item and
nothing else: the item belongs to its own design and stays as it is, whatever
the row says was done to it.

### Lazy Branch Item Creation

Branch items are created lazily -- only when an item is first checked out to a branch. This avoids copying the entire design's item set when a branch is created, which is critical for large designs with thousands of parts.

### A Branch Edits a Row of Its Own

On a branch that is not main, nothing is written to a row main also holds. The checkout gives the branch its own copy of the item -- fields, relationship lines, files and source, under the branch's working revision -- for a draft exactly as for a released item (`CheckoutService.checkout`). What is changed there reaches main with the release, and not before; when the change order is cancelled, main is as it was.

- **The checkout answers with the row to edit** (`branchItem.currentItemId`), which is another one than the caller asked with when the copy was just made. The pages go there. Main refuses an edit to its own row for as long as the change order has a version of the item (see [Branch Protection](#branch-protection)).
- **A cancelled checkout leaves no copy of a draft nobody changed.** The copy is taken away again, main is free, and what came to name the copy meanwhile names main's version. The item stays on the change order's list, and is released with it, until it is taken off. A copy with a change in it stays on the branch, and so does the copy of a released item, which is to be its next revision. The answer to the cancel names the row the branch shows from then on.
- **Opening a draft is no change to it.** When a change order is released with a copy of a draft that nobody changed, and the item is not listed on it, or another change order has released the item meanwhile, the copy is taken away first and main keeps its version. Neither the conflict list nor the release preview mentions it.
- **An item given up can come back.** Taken off a change order or a workspace, skipped, or gone to a change order with the changes of its workspace, it can be listed, checked out and edited there again, and a new part can be created there again under the same number.
- **An item the branch deletes is not edited there.** Taking it off the change order undoes the deletion.
- **Exempt types are edited in place.** An item whose lifecycle is Free or Driving is outside branch protection, and its checkout is a lock and nothing else.

A change order that was open before this rule may hold a checkout of a draft that is still on main's row (`branchItems.changeType` is null). Saving a field there makes the copy. A relationship line or a file is refused with a message that says to check the item out again, and checking it out again, as the person who holds it, makes the copy. A file uploaded there before is carried onto it. Giving the item up removes what the branch attached to main's row. A release does not: where it would publish neither that row nor a copy of the branch's own, it is refused and names the file.

### Branch Types

| Type        | Naming                       | Purpose                              | Who Creates                | Merges To                                  |
| ----------- | ---------------------------- | ------------------------------------ | -------------------------- | ------------------------------------------ |
| `main`      | `main`                       | Released/production baseline         | System (one per design)    | N/A                                        |
| `eco`       | `eco/ECO-001`                | Engineering Change Order work        | System (on first checkout) | main (on release)                          |
| `workspace` | `workspace/thermal-analysis` | Personal drafts and experiments      | User                       | Never directly — adopted into an ECO first |
| `release`   | `release/v1.0`               | Hotfix branch from a tagged baseline | User                       | main                                       |

Workspace branches never merge to main themselves. Their exit path is
**adoption**: converting the workspace to a new ECO
(`POST /api/v1/workspaces/:id/convert-to-eco`) or merging it into an existing
one (`POST /api/v1/workspaces/:id/merge-to-eco`). Both are backed by
`ChangeOrderService.adoptWorkspaceItems()`, which **moves** the workspace's
branch items onto the ECO branch — the drafted versions themselves transfer,
nothing is copied — and registers each one in the ECO's reviewed scope
(created items as `release`, checked-out items as `revise`). From there the
normal ECO release machinery merges them to main and assigns revisions. Items
whose master is already on the ECO are skipped, and a workspace emptied by
adoption can be deleted safely. Deleting a workspace that adoption has not
emptied discards the drafts created on it, except those whose masters a change
order has adopted, and is refused while another design references one of them
— see [Deleting an Item, and What Survives](#deleting-an-item-and-what-survives).

### Branch Lifecycle

```
Created (active) --> Merged/Archived (ECO released or cancelled)
```

- Review freezes the ECO's **scope** (which items it covers), not its branch:
  work on the items already in scope continues throughout. See
  [Scope Locking](./change-management.md#scope-locking).
- **Locked branches** (`isLocked`) prevent further commits. Locking is a manual
  administrative action (`PATCH /api/v1/branches/:id`); no workflow transition
  sets it.
- **Archived branches** are retained for history but hidden from active branch
  lists, and accept no further writes: checkouts, edits, commits, working
  copies and structure changes on one are refused, and so is an edit to a
  working copy one left behind. Releasing a lock still on an archived branch
  stays allowed. See
  [Change-Order Cancellation](./change-management.md#change-order-cancellation).

### Branch Protection

The main branch becomes protected after the first ECO release (when released items exist). Before any items are released (pre-release phase), main is unprotected and allows direct editing for initial setup, except of an item that an open change order has changed (below). Item types whose lifecycle is Free or Driving (work instructions, change orders) are exempt and stay editable on main in either phase.

What a protected main refuses is a per-program setting, `settings.branchProtectionScope`:

| Scope              | On a protected main, these change only through an ECO or workspace branch                                                                                           |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `design` (default) | Every item in the design. Nothing is checked out, created, edited or restructured on main; only the merge (triggered by ECO release) updates it.                    |
| `released-items`   | An item whose state is in its lifecycle's released family, **and every item beneath one in the BOM on main**, at any depth. Everything else stays editable on main. |

The structure rule exists because releasing an assembly does not require its children to be released. Under `released-items` without it, a Draft child of a released assembly could be edited on main, and BOM lines added under it, changing the released assembly with no change order. So the child, its own children, and the lines beneath them are protected exactly like the released item above them. Release rules themselves are unchanged under either scope.

"Released" is decided from the item as main currently resolves it (`VersionResolver.getReleasedVersion`) and from the row being written, by its own lifecycle's released family (`LifecycleService.isReleasedFamilyState`) — never a state name. The structure walk follows BOM lines on main within the design, matching each line to its child by master, the same rule where-used uses. It asks what main holds of each parent (`mainVersions`), so a parent created or copied straight onto main counts before it has any history. A new item may be created on main under `released-items` unless it asks to start in a released state.

**An item an open change order has changed.** Protected or not, main leaves such an item alone until the change order is released, cancelled or lets go of it: the edit is made on that change order. Main edits an unreleased item in the same row, so an edit made there meanwhile would be written over by the release with nothing to notice it by. Checking an item out on a change order is enough, because the branch has its own version from then on; cancelling the checkout before anything was changed lets go of it again. An edit on main at the moment a change order opens the item is in the change order's version, or it is refused. A workspace does not hold an item, and neither does a change order whose lifecycle has completed; what a workspace's version would undo is shown in the release preview of the change order that adopts it. Exempt types stay exempt, and a release, a cancellation and the jobs that attach converted files are not edits in this sense.

**One policy.** `canEditOnMain` in `cascadia-api/src/items/branch-protection.ts` is the only place this is decided. `ItemService.create`, the content-edit gate every field edit, delete and structure edit passes (`ItemEditPolicy.requireContentEditable`), `CheckoutService.checkout` and `.createOnBranch` on main, a part copied or pulled into a design or put on its top level (`design-structure-writes.ts`), `GET /items/:id/edit-context` (which drives the Edit button), and the AI write tools' change-order suggestion all ask it, so none of them can disagree.

**The answer holds until the write.** It is given before the edit is written, and a release can come in between. Every edit therefore begins by holding its item (`holdContent` in `cascadia-api/src/items/hold-content.ts`): it is part of the release, or it is refused with `409`; and with `403` when a change order has opened the item since. See [Editing an Item While It Is Released](../development/database-patterns.md#editing-an-item-while-it-is-released).

**Status surfaces.** The design-wide fields keep their v1 meaning under either scope: `isMainBranchProtected`, `phase: 'post-release'`, `canEditMainDirectly: false` and the main branch's `isEditable: false` all say main is under change control — not every item on it is editable. What that means is carried by fields added beside them: `branchProtectionScope` on `GET /designs/:id/status` (both halves) and `GET /branches/:id/status`, and `branchOptions.canCreateOnMain` for whether a new item may go straight onto main. The per-item answer is the edit-context's `isMainProtected`. Sheet imports still require a branch for any post-release design, under either scope; only an Administrator's `bypassBranchProtection` lifts that, and each existing parent a line goes under passes the per-item edit gate as well.

**Who may change it.** Changing the scope, or creating a program with a non-default one, requires `system:manage` (Administrator) in addition to whatever admits the program edit — a program admin or `programs:update` holder cannot loosen or tighten change control. Every change is recorded as a `program.branch_protection_scope_changed` domain event carrying the previous and new scope, a `loosensProtection` flag, the actor and the program.

---

## 8. Merge Commits

When an ECO is released, its branch is merged into main via a **merge commit**. Merge commits are special because they have two parents:

```
Merge Commit:
  parentId:         UUID  -- the previous HEAD of main (target branch)
  mergeParentId:    UUID  -- the HEAD of the ECO branch (source branch)
  message:          "Merge ECO-001: Motor mount redesign"
  changeOrderItemId: UUID  -- links to the ECO item
  revisionsAssigned: {
    "PN-001": "B",
    "PN-002": "C"
  }
```

The second parent says where the change came from: the history graph draws it, and a comparison of two commits follows it. What main _holds_ is read along `parentId` alone ([Version Resolution](#12-version-resolution)), because the merge commit records every item the release published, and the branch also holds edits that were taken off the change order before it was released.

### What Happens During Merge

The `ChangeOrderMergeService.mergeBranchToMain()` method orchestrates the following within a serializable transaction. It first holds every item it moves and only then reads what the branch changed:

1. **For each modified item on the ECO branch:**
   - Resolve the placeholder revision (`-`) against main's current revision.
   - Create a new released item version with the assigned revision and `Released` state.
   - Mark the previous version on main as `Superseded` (or `isCurrent: false`).
   - Update the main branch's `branchItem` to point to the new released version.

2. **For each added item:**
   - Assign the initial revision (e.g., `A`).
   - Create the released item version on main.

3. **For each deleted item:**
   - Set the item's state to the lifecycle's obsolete state and soft-delete it
     (`isDeleted`), then drop its `branchItem` row from main.

4. **After all items are processed:**
   - Create a merge commit on the main branch recording all changes.
   - Update main's `headCommitId` to point to the merge commit.
   - Update BOM relationships to point to the new released item versions.
   - Archive the ECO branch.

5. **If the ECO is flagged as a baseline:**
   - Create a tag on the merge commit with the specified baseline name.

### Conflict Detection

Before merge, the system runs conflict detection via `ConflictDetectionService`:

| Conflict Type             | Severity | Description                                                                           |
| ------------------------- | -------- | ------------------------------------------------------------------------------------- |
| `checkout`                | Warning  | Item is still checked out; the release checks it in automatically                     |
| `concurrent_modification` | Error    | Main moved on for this item since the branch was created (another ECO released first) |
| `field_conflict`          | Error    | Same field was changed differently on two branches                                    |
| `cross_eco`               | Warning  | Same item is being modified by another active ECO                                     |
| `foreign_item`            | Error    | The branch holds an item of another design (reported by the preview and the merge)    |
| `no_changes`              | Info     | Branch has no changes to merge (skipped)                                              |
| `branch_not_found`        | Error    | Invalid branch reference                                                              |

Error-severity conflicts block the release, and the same verdict is reported by
the Conflicts tab, the release preview, and the merge itself. Resolve them with
rebase or pull-from-main. An item's fields, files and relationship lines are all
compared, and all merged: see
[change-management.md](./change-management.md#relationship-lines).

Warnings do not block. They can be marked reviewed (`conflictReviews`) to record
that someone looked at them -- an audit annotation, not an override: nothing is
gated on it.

---

## 9. Baseline Tags

Tags are named pointers to specific commits, creating permanent bookmarks in the design's history. They serve the same purpose as baselines in traditional PLM systems.

### Tag Types

| Type          | Purpose                                              | Example                        |
| ------------- | ---------------------------------------------------- | ------------------------------ |
| `baseline`    | Design review snapshots                              | `PDR-baseline`, `CDR-baseline` |
| `release`     | Product release milestones                           | `v1.0.0`, `v2.0-RC1`           |
| `eco-release` | Auto-created when ECO with baseline flag is released | `ECO-001-release`              |
| `milestone`   | Project milestones                                   | `Phase-2-complete`             |

### Creating Tags

Tags are created on the HEAD commit of the main branch:

```
Design: Widget Assembly Prototype
  main branch HEAD commit: "Merge ECO-003"
  Tag: "CDR-baseline" -> points to that commit
```

Tags can also be auto-created during ECO release when the change order has the `isBaseline` flag set and a `baselineName` specified.

### Using Tags

Tags enable three key capabilities:

1. **Time travel**: View the entire design as it existed at a tagged commit. The `VersionResolver` resolves all items through the commit ancestry at that point.

2. **Comparison**: Compare two tags to see all commits and changes between them. The `CommitService.compareTags()` method computes the commit diff between two tag points using recursive CTE ancestry queries.

3. **Release branches**: Create a release branch from a tag to enable hotfixes on a specific release without affecting ongoing main development.

---

## 10. Change History Tracking

Cascadia records field-level changes for every item modification, enabling precise audit trails.

### How It Works

When an item is modified and committed, the `CheckoutService` computes field-level diffs by comparing the old and new item versions:

```
itemFieldChanges:
  itemVersionId:  UUID     -- links to the itemVersion record in this commit
  fieldName:      string   -- "weight"
  fieldPath:      string   -- "attributes.customField" (for nested fields)
  oldValue:       JSONB    -- 10.5
  newValue:       JSONB    -- 12.3
  fieldCategory:  string   -- "core", "type", "attribute", or "relationship"
```

### Field Categories

| Category       | Fields                    | Examples                                 |
| -------------- | ------------------------- | ---------------------------------------- |
| `core`         | Base item fields          | name, state, revision, itemNumber        |
| `type`         | Type-specific fields      | weight, material, partType, documentType |
| `attribute`    | Custom attributes (JSONB) | Any key in the `attributes` column       |
| `relationship` | BOM/reference changes     | Parent-child relationship modifications  |

### What Gets Tracked

- **Value changes**: `weight: 10kg -> 20kg`
- **State transitions**: `state: Draft -> Released`
- **Nested attribute changes**: `attributes.thermalRating: "Class A" -> "Class B"`
- **Null-to-value**: `material: null -> "Aluminum 6061"` (for newly set fields)
- **Value-to-null**: `leadTimeDays: 14 -> null` (for cleared fields)

### UI Presentation

The History tab on each item shows a timeline of commits with expandable field-level diffs. Each change displays:

- The field name in human-readable format (camelCase converted to title case)
- Old value and new value side by side
- Color-coded badges for the change type (added, modified, deleted)
- The commit message and author

---

## 11. Relationship Change Tracking

BOM (Bill of Materials) and other relationship changes are tracked through the same commit/field-change mechanism as item property changes.

### How Relationship Changes Are Recorded

When items are added to or removed from a BOM, the changes are recorded via the `relationship` field category in `itemFieldChanges`. The `CheckoutService.computeFieldChanges()` function detects changes to relationship-related fields.

### BOM Updates During Merge

When an ECO branch is merged to main, the `ChangeOrderMergeService` updates BOM relationships to point to the newly created released item versions. This is tracked through:

1. An `itemIdMapping` that maps old item version IDs to new released version IDs.
2. Relationship records are updated to reference the new version IDs.
3. Cross-design references are synchronized via `CrossDesignReferenceService`.

### What Is Tracked

- Adding a child to a BOM (parent-child relationship created)
- Removing a child from a BOM (relationship deleted)
- Changing quantity or other relationship properties
- Cross-design references between items in different designs

---

## 12. Version Resolution

The `VersionResolver` service is responsible for answering the question: "What version of this item should I see right now?" The answer depends on the **version context** -- where in the commit/branch/tag graph the user is looking.

### Version Context Types

```typescript
type VersionContext =
  | { type: 'released'; designId: string } // Main branch HEAD
  | { type: 'branch'; branchId: string } // Any branch HEAD
  | { type: 'commit'; commitId: string } // Specific commit
  | { type: 'tag'; tagId: string } // Tag's commit
```

Priority when parsing from URL parameters: `commit > tag > branch > released`.

### Resolution Strategies

**Released context** (`type: 'released'`):

Returns the item as it exists on the main branch HEAD. Resolution order:

1. Walk the main branch's HEAD commit ancestry to find the item's latest version in the commit graph.
2. Fallback: query items directly with `isCurrent: true` (for pre-commit data).
3. Fallback: query items with `state: 'Released'` (for seed data not yet in commit history).

**Branch context** (`type: 'branch'`):

Returns the working version on a specific branch:

1. Check the `branchItems` table for an entry with this branch and item `masterId`.
2. If found (and not deleted), return the `currentItemId`.
3. If not found, fall back to the released version on main (the item hasn't been touched on this branch).

**Commit context** (`type: 'commit'`):

Returns the item as it existed at a specific point in time:

1. Compute the line of the target commit, following `parentId` back to the design's first commit, using a recursive CTE. The `mergeParentId` of a merge commit is not followed: it leads to a branch cut from an older main, so versions main has since replaced would count as recent again, and so would edits the branch recorded and then dropped.
2. Find all `itemVersion` records for this item's `masterId`.
3. Walk the item versions from the commit nearest the target back.
4. Return the first version whose `commitId` is on that line.
5. If the most recent match is a `deleted` change type, return null.

**Tag context** (`type: 'tag'`):

Resolves to the tag's commit and delegates to the commit strategy.

### Batch Resolution

For listing all items at a context (e.g., the Design Structure view), `getItemsAtContext()` uses optimized batch queries:

- For **branch context**: Fetches all released items, then overlays branch-specific modifications.
- For **commit context**: Fetches all items and `itemVersions` for the design in bulk, then resolves per-masterId in memory using the same commit line.

### Cross-Design Resolution

When resolving relationship targets that point to items in other designs, the `VersionResolver` uses:

- The ECO's design contexts (if the target design is also affected by the same ECO).
- The target design's released version (if the target design is not part of the current ECO).

---

## 13. How Latest Item Per Branch Is Determined

Unlike some PLM systems that use a materialized database view, Cascadia determines the latest item version per `masterId` per branch through the `VersionResolver` service's resolution logic at query time.

### Resolution Logic (Conceptual "currentItemVersions")

The equivalent of a `currentItemVersions` view is computed dynamically:

**For the main branch:**

1. Start from the main branch's `headCommitId`.
2. Compute main's line (the commits reached by walking the `parentId` chain; a merge commit records every item its release published, so the merged branch adds nothing).
3. For each unique `masterId` in the design, find the `itemVersion` record nearest the head on that line.
4. If the most recent record has `changeType: 'deleted'`, the item does not exist at this point.
5. Otherwise, return the `itemId` from that `itemVersion` record.

**For ECO/workspace branches:**

1. Check the `branchItems` table for explicit overrides (items checked out or modified on this branch).
2. For items not in `branchItems`, fall back to the main branch resolution above.
3. The composite view is: branch-specific items overlaid on the main baseline.

**For commit/tag contexts:**

1. Compute the commit's line the same way, from the specific commit.
2. For each `masterId`, find the `itemVersion` nearest it on that line.
3. This gives a point-in-time snapshot that never changes (commits are immutable).

### Why Not a Materialized View?

A database view would need to be recomputed on every commit and would not handle branch-specific overlays or historical point-in-time queries. The recursive CTE approach handles all contexts uniformly and is cached effectively by PostgreSQL's query planner for repeated access patterns.

### Performance Considerations

- Commit ancestry is computed via a single recursive CTE query (`WITH RECURSIVE`), which PostgreSQL executes efficiently.
- For batch operations (listing all items), the system fetches all items and versions in bulk and resolves in memory, avoiding N+1 query patterns.
- The `branchItems` table provides a fast shortcut for branch-context queries, avoiding full ancestry traversal when the answer is a simple lookup.

---

## Data Flow Diagrams

### ECO Lifecycle Through Versioning

```
1. CREATE ECO
   |
   v
2. ADD AFFECTED ITEMS           items table: existing Released items identified
   |
   v
3. CHECKOUT ITEM TO ECO         branches: eco branch created (if first checkout)
   |                            items: working copy created for the branch
   |                            branchItems: baseItemId = main's version, changeType 'modified'
   v
4. EDIT ITEM                    items: working copy updated on branch
   |
   v
5. COMMIT CHANGES               commits: new commit on ECO branch
   |                            itemVersions: links commit to changed items
   |                            itemFieldChanges: records field-level diffs
   v
6. SUBMIT / APPROVE ECO         branches: ECO branch locked
   |
   v
7. RELEASE ECO (MERGE)          items: new Released version created, old marked Superseded
                                commits: merge commit on main with two parents
                                branchItems (main): updated to point to new version
                                branches: ECO branch archived
                                tags: baseline tag created (if isBaseline)
                                revisionsAssigned: { "PN-001": "B" }
```

### Version Resolution Flow

```
User requests item at context
        |
        v
  +-----+------+
  |  Context?   |
  +--+--+--+---+
     |  |  |  |
     v  v  v  v
 released  branch  commit  tag
     |       |       |       |
     v       |       v       v
  main HEAD  |    walk       lookup tag's
  commit     |    commit     commitId, then
  ancestry   |    ancestry   walk ancestry
     |       v       |
     |    branchItems |
     |    lookup +    |
     |    fallback    |
     |    to main     |
     v       v       v
     +---+---+---+---+
         |
         v
   Return item version
   (or null if deleted)
```

---

## Key Database Tables

| Table              | Purpose                                                                       |
| ------------------ | ----------------------------------------------------------------------------- |
| `items`            | All item versions (each revision is a separate row, linked by `masterId`)     |
| `branches`         | Branch metadata: name, type, HEAD commit, base commit, lock/archive state     |
| `commits`          | Immutable commit records with parent chain, stats, and ECO linkage            |
| `tags`             | Named pointers to specific commits (baselines, releases)                      |
| `branchItems`      | Per-branch item tracking: current version, base version, checkout status      |
| `itemVersions`     | Audit log linking commits to the specific item versions they created/modified |
| `itemFieldChanges` | Field-level change records: old value, new value, field category              |
| `conflictReviews`  | Records of acknowledged merge conflicts for audit purposes                    |

---

## Git Analogy Reference

| Git Concept       | Cascadia Equivalent   | Notes                                             |
| ----------------- | --------------------- | ------------------------------------------------- |
| Repository        | Design                | Version container for a set of related items      |
| Branch            | Branch                | `main`, `eco/ECO-001`, `workspace/kai`            |
| Commit            | Commit                | Immutable snapshot with parent chain              |
| HEAD              | `branch.headCommitId` | Latest commit on a branch                         |
| Merge commit      | Merge commit          | Two parents: main HEAD + ECO branch HEAD          |
| Tag               | Tag                   | Named pointer to a commit                         |
| `git checkout`    | Checkout to branch    | Creates `branchItem` entry, copies main's version |
| `git diff`        | Field-level changes   | `itemFieldChanges` table records precise diffs    |
| `git log`         | Commit history        | Walk parent chain from HEAD                       |
| Working directory | Branch items view     | Composite of branch changes + main baseline       |
| `.gitignore`      | N/A                   | All items are tracked                             |
| `git stash`       | N/A                   | Use workspace branches for experimental work      |

---

## See Also

- [Change Orders](./change-management.md) -- ECO workflow and lifecycle
- [Architecture](../architecture/) -- Overall system architecture
- Developer reference: `cascadia-api/src/services/VersionResolver.ts`, `cascadia-api/src/services/CommitService.ts`, `cascadia-api/src/services/BranchService.ts`
