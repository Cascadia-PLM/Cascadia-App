# Items API

The Items API provides CRUD operations for all PLM item types (Part, Document, Requirement, Task, ChangeOrder, etc.). Items are the fundamental data objects in Cascadia and follow a two-table pattern: shared fields in the `items` table and type-specific fields in dedicated tables (`parts`, `documents`, etc.).

## Endpoints

This page explains behaviour; it is not an endpoint inventory. Three generated
surfaces carry that, and none of them can drift from the routes the way a
hand-written table does:

- `GET /api/docs` — the interactive Scalar UI
- `GET /openapi.json` — the live spec, regenerated from route metadata per request
- [`openapi.v1.json`](./openapi.v1.json) — the frozen v1 contract, the one external
  consumers should build against

See [the API README](./README.md) for the versioning policy that governs all three.

## List Items

```
GET /api/v1/items
```

Lists items with optional version context (branch, commit, or tag). Requires authentication.

### Query Parameters

| Parameter            | Type    | Required    | Default | Description                                                                      |
| -------------------- | ------- | ----------- | ------- | -------------------------------------------------------------------------------- |
| `designId`           | UUID    | Recommended | -       | Design scope. Required for version-aware queries.                                |
| `branch`             | string  | No          | -       | Branch name (e.g., `main`, `eco/ECO-2024-001`)                                   |
| `commit`             | UUID    | No          | -       | View items at a specific commit                                                  |
| `tag`                | UUID    | No          | -       | View items at a tagged version                                                   |
| `itemType`           | string  | No          | -       | Filter by type: `Part`, `Document`, `Requirement`, `Task`, `ChangeOrder`         |
| `state`              | string  | No          | -       | Filter by lifecycle state                                                        |
| `search`             | string  | No          | -       | Text to find in the item number and name                                         |
| `includeDeleted`     | boolean | No          | `false` | Include soft-deleted items                                                       |
| `limit`              | integer | No          | `100`   | Maximum results (1-500)                                                          |
| `offset`             | integer | No          | `0`     | Pagination offset                                                                |
| `includeFileSummary` | boolean | No          | `false` | Add `fileSummary`: each item's files counted (see below). Needs `documents:read` |

### Response

```json
{
  "data": {
    "items": [
      {
        "id": "550e8400-e29b-41d4-a716-446655440000",
        "masterId": "660e8400-e29b-41d4-a716-446655440000",
        "itemNumber": "PRT-001",
        "revision": "A",
        "name": "Motor Housing",
        "itemType": "Part",
        "state": "Released",
        "designId": "770e8400-e29b-41d4-a716-446655440000",
        "createdBy": "user-uuid",
        "createdAt": "2025-01-15T10:30:00.000Z",
        "modifiedAt": "2025-01-16T14:00:00.000Z"
      }
    ],
    "total": 42,
    "context": {
      "type": "branch",
      "branchName": "main",
      "description": "Latest on main"
    }
  }
}
```

### File Summary

`includeFileSummary=true` adds `fileSummary`, keyed by item id, with an entry
for every item on the page — so a client that needs to know what each item has
attached (a PDF yet? a STEP export?) asks once per page instead of once per
item:

```json
"fileSummary": {
  "550e8400-e29b-41d4-a716-446655440000": {
    "total": 3,
    "byCategory": {
      "cad_model": 1,
      "drawing": 2,
      "specification": 0,
      "analysis": 0,
      "reference": 0,
      "other": 0
    },
    "byExtension": { "pdf": 2, "step": 1 }
  }
}
```

The counts are the files `GET /api/v1/items/{itemId}/files` lists for that
item in the same version context — files are
[branch-scoped](../features/file-vault.md#branch-aware-storage). A file
uploaded on an open change-order branch is counted when the list is read on
that branch (`branch=eco/...`) and not on main. Each item is counted against
its own design's main branch, so the list without `designId` counts what each
item's detail page shows on main. Like that listing, it leaves out generated
thumbnails and deleted files. Unlike it, each file counts once, at its latest
version: the listing returns a checked-in file's earlier versions as rows of
their own, the summary does not.

`byCategory` always carries every [file category](../features/file-vault.md#file-categories);
`byExtension` only the extensions present, lowercased and without the dot. A
file with no category in the vocabulary, or no extension, counts toward
`total` alone.

### Examples

```bash
# List all parts in a design on the main branch
curl /api/v1/items?designId=UUID&branch=main&itemType=Part

# List items on an ECO branch
curl /api/v1/items?designId=UUID&branch=eco/ECO-2024-001

# Search across all items in a design
curl /api/v1/items?designId=UUID&search=motor&limit=20

# Without designId, searches the current items of every design you can access
curl /api/v1/items?itemType=Part&search=motor

# What each item on an ECO branch has attached
curl /api/v1/items?designId=UUID&branch=eco/ECO-2024-001&includeFileSummary=true
```

## Create Item

```
POST /api/v1/items
```

Creates a new item. Auth required; permission check based on item type.

### Request Body

| Field                  | Type   | Required | Description                                              |
| ---------------------- | ------ | -------- | -------------------------------------------------------- |
| `itemType`             | string | Yes      | `Part`, `Document`, `Requirement`, `Task`, `ChangeOrder` |
| `itemNumber`           | string | Yes      | Unique item number                                       |
| `revision`             | string | No       | Server-assigned when omitted -- see below (max 10 chars) |
| `name`                 | string | No       | Display name (max 500 chars)                             |
| `designId`             | UUID   | Yes\*    | Design context (\*optional for Tasks)                    |
| `description`          | string | No       | Description (max 5000-10000 chars)                       |
| `branchId`             | UUID   | No       | Branch to create on (for ECO workflow)                   |
| `commitMessage`        | string | No       | Commit message if creating on branch                     |
| _type-specific fields_ | varies | No       | See type-specific fields below                           |

**Do not invent a revision.** A brand-new item has none: an ECO-controlled type
(Part, Document, Requirement, Software) is given one by the change order that
releases it, and every other type is never assigned one at all. Omit the field
and the server writes the value the item's lifecycle implies -- the unreleased
marker `-` for the first group, the scheme's initial revision (`A`) for the
second. Sending `"A"` for an ECO-controlled type claims a released revision A
that does not exist, and the first release then revises the item to B.

A revision you do send is honoured on a direct create -- an import carrying a
source system's revisions needs that. A create with `branchId` ignores it and
takes the branch's working revision instead: branch content has no revision
until the change order releasing it assigns one.

### Response

Without `branchId` (direct creation on main):

```json
{
  "data": {
    "item": {
      "id": "new-uuid",
      "itemNumber": "PRT-001",
      "revision": "-",
      "itemType": "Part",
      "state": "In Work",
      ...
    }
  }
}
```

With `branchId` (creation on an ECO branch):

```json
{
  "data": {
    "item": { ... },
    "commit": {
      "id": "commit-uuid",
      "message": "Created Part PRT-001",
      "branchId": "branch-uuid",
      "createdAt": "2025-01-15T10:30:00.000Z"
    }
  }
}
```

**Status:** `201 Created`

### Example

```bash
curl -X POST /api/v1/items \
  -H "Content-Type: application/json" \
  -d '{
    "itemType": "Part",
    "itemNumber": "PRT-001",
    "revision": "A",
    "name": "Motor Housing",
    "designId": "design-uuid",
    "partType": "Manufacture",
    "material": "Aluminum 6061",
    "branchId": "eco-branch-uuid",
    "commitMessage": "Added motor housing"
  }'
```

## Get Item

```
GET /api/v1/items/:id
```

Retrieves a single item by ID with optional version context.

### Query Parameters

| Parameter | Type   | Required | Description              |
| --------- | ------ | -------- | ------------------------ |
| `branch`  | string | No       | View item on this branch |
| `commit`  | UUID   | No       | View item at this commit |
| `tag`     | UUID   | No       | View item at this tag    |

### Response

```json
{
  "data": {
    "item": {
      "id": "item-uuid",
      "masterId": "master-uuid",
      "itemNumber": "PRT-001",
      "revision": "A",
      "name": "Motor Housing",
      "itemType": "Part",
      "state": "In Work",
      "designId": "design-uuid",
      "usageCount": 3,
      "lockedBy": null,
      "lockedAt": null,
      ...
    }
  }
}
```

When version context is provided:

```json
{
  "data": {
    "item": { ... },
    "context": {
      "type": "branch",
      "branchName": "eco/ECO-2024-001",
      "description": "ECO-2024-001 branch"
    }
  }
}
```

## Update Item

```
PUT /api/v1/items/:id
```

Updates an item. When `branchId` is provided, changes are saved on that branch via the checkout/commit workflow: the item has to be checked out to you there.

On a change order's branch the changes go to the branch's own version of the item. On the main branch they go to the item itself, as they do without `branchId`, and the same rules apply: once a release protects the item, a save on main is refused with `403`, also under a checkout that was made before the release.

Where a change order or a workspace works on the item itself and not on a version of its own, as it does for types that are edited in place, the checkout there is the one that counts. A save on main without it is refused with `409`, which names that branch, or with `423` while somebody else holds it.

A `revision` in the body is always ignored. A `state` is ignored with `branchId`. Without it, a value other than the item's own is refused with `400`.

### Query Parameters

| Parameter  | Type | Required | Description               |
| ---------- | ---- | -------- | ------------------------- |
| `branchId` | UUID | No       | Branch to save changes on |

### Request Body

All fields are optional (PATCH-style update):

```json
{
  "name": "Motor Housing v2",
  "description": "Updated housing with improved cooling",
  "commitMessage": "Improved cooling channels"
}
```

### Response

Without `branchId`:

```json
{
  "data": {
    "item": { ... }
  }
}
```

With `branchId`:

```json
{
  "data": {
    "item": { ... },
    "commit": {
      "id": "commit-uuid",
      "message": "Updated PRT-001"
    }
  }
}
```

## Delete Item

```
DELETE /api/v1/items/:id
```

Deletes an item. With `branchId`, performs a soft-delete on the branch (item marked as deleted, recoverable until merge).

### Query Parameters

| Parameter       | Type   | Required | Description                        |
| --------------- | ------ | -------- | ---------------------------------- |
| `branchId`      | UUID   | No       | Branch to delete on                |
| `commitMessage` | string | No       | Commit message for branch deletion |

### Response

```json
{
  "data": {
    "success": true,
    "commit": { "id": "commit-uuid", ... }
  }
}
```

## Get Item at Version Context

```
GET /api/v1/items/:id/at-context
```

Returns the item as it existed at a specific version (commit, tag, or branch HEAD). Useful for comparing versions.

### Query Parameters

| Parameter  | Type    | Description                            |
| ---------- | ------- | -------------------------------------- |
| `commitId` | UUID    | View at this commit                    |
| `tagId`    | UUID    | View at this tag's commit              |
| `branchId` | UUID    | View at this branch's HEAD             |
| `released` | boolean | Resolve to the released (main) version |

### Response

```json
{
  "data": {
    "item": { ... },
    "existsAtContext": true,
    "resolvedItemId": "version-specific-uuid"
  }
}
```

If the item did not exist at the requested version:

```json
{
  "error": "Item did not exist at this version",
  "data": {
    "item": null,
    "existsAtContext": false
  }
}
```

## Item Version History

```
GET /api/v1/items/:id/history
```

Returns the version history for an item across commits.

### Query Parameters

| Parameter  | Type | Description                          |
| ---------- | ---- | ------------------------------------ |
| `commitId` | UUID | Show history up to this commit       |
| `tagId`    | UUID | Show history up to this tag's commit |
| `branchId` | UUID | Show history on this branch          |

### Response

```json
{
  "data": {
    "history": [
      {
        "commit": {
          "id": "commit-uuid",
          "message": "Updated weight specification",
          "createdBy": "user-uuid",
          "createdAt": "2025-01-16T14:00:00.000Z"
        },
        "author": {
          "id": "user-uuid",
          "name": "Jane Smith"
        },
        "changeType": "modified",
        "changes": { "weight": { "old": "2.5", "new": "2.3" } }
      }
    ]
  }
}
```

## Search Items

```
GET /api/v1/items/search
```

Search for items with autocomplete and type filtering.

### Query Parameters

| Parameter         | Type    | Description                             |
| ----------------- | ------- | --------------------------------------- |
| `q`               | string  | Autocomplete search by item number/name |
| `types`           | string  | Comma-separated item types (with `q`)   |
| `itemType`        | string  | Single item type filter (without `q`)   |
| `query`           | string  | Search query (without `q`)              |
| `state`           | string  | State filter                            |
| `limit`           | integer | Max results (default 50)                |
| `designScope`     | string  | `current`, `all`, or `library`          |
| `contextDesignId` | UUID    | Current design (for `isExternal` flag)  |
| `designIds`       | string  | Comma-separated design IDs              |
| `branchId`        | UUID    | List the drafts of this branch as well  |

### Response

```json
{
  "data": {
    "items": [
      {
        "id": "item-uuid",
        "itemNumber": "PRT-001",
        "name": "Motor Housing",
        "itemType": "Part",
        "designId": "design-uuid",
        "designCode": "WIDGET",
        "designName": "Widget Assembly",
        "isExternal": false
      }
    ],
    "total": 5
  }
}
```

## Batch Create

```
POST /api/v1/items/batch-create
```

Create multiple items in a single request, with no limit on how many. The
batch runs as a **background job** on the jobs worker: the request authorizes
the whole batch and queues it, and the job writes the rows.

Everything is checked before anything is queued, against every row: the
`create` permission for each item type in the batch, access to every design
and branch a row names, and `system:manage` for `bypassBranchProtection`.
Change orders are refused (create them with `POST /api/v1/change-orders`). A
batch that fails any check is refused whole and nothing is queued.

### Request Body

```json
{
  "items": [
    {
      "itemType": "Part",
      "data": {
        "itemNumber": "PRT-001",
        "revision": "A",
        "designId": "design-uuid",
        "partType": "Manufacture"
      }
    },
    {
      "itemType": "Document",
      "data": {
        "itemNumber": "DOC-001",
        "revision": "A",
        "designId": "design-uuid"
      }
    }
  ],
  "bypassBranchProtection": false
}
```

### Response

Returns `202 Accepted` with the job's id, and a `Location` header naming
where to watch it:

```json
{ "data": { "jobId": "job-uuid" } }
```

Poll `GET /api/v1/jobs/{jobId}` until its `status` is `completed` (or
`failed`/`cancelled`). The completed job's `result` reports every row —
created, or failed with the reason; one failed row never stops the others:

```json
{
  "created": [
    { "id": "new-uuid-1", "itemNumber": "PRT-001", ... }
  ],
  "errors": [
    {
      "itemNumber": "DOC-001",
      "error": "Failed to create item",
      "details": "Item number already exists"
    }
  ]
}
```

Returns `503` (`EXTERNAL_SERVICE_UNAVAILABLE`) when the job queue cannot be
reached; nothing is queued. A batch job is never retried: rows created before
a failure are kept. See [How an import runs](./import.md#how-an-import-runs)
for the job lifecycle, which batch-create shares.

> In v0.6 and earlier this endpoint wrote the rows inside the request, answered
> `201`/`207`/`400` with the body that is now the job's `result`, and refused
> batches over 100 items.

## Type-Specific Fields

### Part Fields

| Field          | Type    | Description                                      |
| -------------- | ------- | ------------------------------------------------ |
| `partType`     | enum    | `Manufacture`, `Purchase`, `Software`, `Phantom` |
| `material`     | string  | Material specification (max 100)                 |
| `weight`       | string  | Weight value                                     |
| `weightUnit`   | string  | Weight unit (default: `kg`)                      |
| `cost`         | string  | Cost value                                       |
| `costCurrency` | string  | 3-letter currency code (default: `USD`)          |
| `leadTimeDays` | integer | Lead time in days                                |

### Document Fields

| Field      | Type    | Description           |
| ---------- | ------- | --------------------- |
| `fileId`   | UUID    | Associated vault file |
| `fileName` | string  | Original file name    |
| `fileSize` | integer | File size in bytes    |
| `mimeType` | string  | MIME type             |

### Requirement Fields

| Field                | Type   | Description                                       |
| -------------------- | ------ | ------------------------------------------------- |
| `requirementType`    | string | Type category                                     |
| `priority`           | enum   | `low`, `medium`, `high`, `critical`               |
| `verificationMethod` | enum   | `inspection`, `analysis`, `demonstration`, `test` |
| `acceptanceCriteria` | string | Criteria text (max 10000)                         |
| `rationale`          | string | Rationale text (max 5000)                         |

### Task Fields

| Field      | Type   | Description                         |
| ---------- | ------ | ----------------------------------- |
| `taskType` | string | Type category                       |
| `priority` | enum   | `low`, `medium`, `high`, `critical` |
| `dueDate`  | date   | Due date                            |
| `assignee` | UUID   | Assigned user ID                    |

### Change Order Fields

| Field                | Type   | Description                         |
| -------------------- | ------ | ----------------------------------- |
| `changeType`         | enum   | `ECO`, `ECN`, `Deviation`, `MCO`    |
| `priority`           | enum   | `low`, `medium`, `high`, `critical` |
| `reasonForChange`    | string | Reason text (max 10000)             |
| `impactDescription`  | string | Impact text (max 10000)             |
| `implementationDate` | date   | Target date                         |
| `riskLevel`          | enum   | `low`, `medium`, `high`, `critical` |

## Type-Specific Endpoints

Individual item types have shortcut endpoints:

```
GET    /api/v1/parts/:id         # permission: parts.read
PUT    /api/v1/parts/:id         # permission: parts.update
DELETE /api/v1/parts/:id         # permission: parts.delete

GET    /api/v1/documents/:id     # permission: documents.read
PUT    /api/v1/documents/:id     # permission: documents.update
DELETE /api/v1/documents/:id     # permission: documents.delete

GET    /api/v1/change-orders/:id # permission: change_orders.read
PUT    /api/v1/change-orders/:id # permission: change_orders.update
DELETE /api/v1/change-orders/:id # permission: change_orders.delete
```

These follow the same patterns as the generic `/api/v1/items/:id` endpoints but enforce type-specific permissions.

Deleting a change order, on either path, also takes access to every design it
changes, as cancelling one does (`403` otherwise).

## Branch-Aware Operations

Cascadia's versioning model means items can exist on multiple branches simultaneously. Key behaviors:

1. **Without `branchId`**: Operations target the item directly (pre-release or legacy mode).
2. **With `branchId`**: Operations create commits on the specified branch, preserving full history.
3. **Main has one version of an item**: naming the main branch as `branchId` changes the item itself, not a copy of it.
4. **Main branch protection**: Once a design has released items, direct edits on main are blocked. Changes must go through ECO branches.
5. **Version resolution**: When querying with `branch`, `commit`, or `tag` parameters, the API resolves the item to the version that existed at that point.
