# Files API

The Files API manages the vault file system in Cascadia PLM. It provides file upload, download, versioning, check-out/check-in, and lock management for CAD files, documents, and other binary assets.

## Endpoints

This page explains behaviour; it is not an endpoint inventory. Three generated
surfaces carry that, and none of them can drift from the routes the way a
hand-written table does:

- `GET /api/docs` — the interactive Scalar UI
- `GET /openapi.json` — the live spec, regenerated from route metadata per request
- [`openapi.v1.json`](./openapi.v1.json) — the frozen v1 contract, the one external
  consumers should build against

See [the API README](./README.md) for the versioning policy that governs all three.

## List Files

```
GET /api/v1/files
```

Lists all files in the vault. Auth required.

### Query Parameters

| Parameter | Type    | Default | Description     |
| --------- | ------- | ------- | --------------- |
| `limit`   | integer | 100     | Maximum results |

### Response

```json
{
  "data": {
    "files": [
      {
        "id": "file-uuid",
        "originalFileName": "motor_housing.step",
        "mimeType": "model/step",
        "fileSize": 2048576,
        "version": 3,
        "itemId": "item-uuid",
        "checkedOutBy": null,
        "createdAt": "2025-01-15T10:30:00.000Z"
      }
    ],
    "count": 42
  }
}
```

## Upload Files

```
POST /api/v1/items/:itemId/files/upload
```

Upload one or more files to an item. Uses `multipart/form-data`. Auth required.

### Request

```bash
curl -X POST /api/v1/items/ITEM_UUID/files/upload \
  -F "file1=@motor_housing.step" \
  -F "file1_description=STEP model of motor housing" \
  -F "file2=@motor_housing.pdf" \
  -F "file2_description=Drawing of motor housing" \
  -F "branchId=branch-uuid"
```

### Form Fields

| Field                          | Type   | Required | Description                                    |
| ------------------------------ | ------ | -------- | ---------------------------------------------- |
| `<key>` (File)                 | File   | Yes      | One or more file uploads                       |
| `<key>_description`            | string | No       | Description for each file (matching key)       |
| `<key>_derivativeSourceFileId` | UUID   | No       | The file this one was derived from (see below) |
| `branchId`                     | UUID   | No       | Branch context for version tracking            |

### Derived Files

A connector that exports a file from another one, such as a STEP from the native CAD file, can say so with `<key>_derivativeSourceFileId`. The source's id and version are stored with the new file, and the CAD converter does the same for the GLB it makes. The file list then puts the source first and marks it `Primary`.

The source may be any version of a file of the same item, on main or on the branch being uploaded to. Upload the source first, since the link needs its id.

### Response

**Status:** `201 Created`

```json
{
  "success": true,
  "files": [
    {
      "id": "new-file-uuid",
      "originalFileName": "motor_housing.step",
      "mimeType": "model/step",
      "fileSize": 2048576,
      "version": 1
    }
  ],
  "count": 1
}
```

## Download File

```
GET /api/v1/files/:fileId/download
```

Downloads a file's binary content. Requires `documents.read` permission. Checks design access through the file's parent item.

### Response

Returns the raw file content with appropriate headers:

```
Content-Type: model/step
Content-Disposition: attachment; filename="motor_housing.step"
Content-Length: 2048576
X-Content-Type-Options: nosniff
```

For files larger than 10 MB, the response is streamed.

### Example

```bash
curl -O /api/v1/files/FILE_UUID/download
```

## File Metadata

```
GET /api/v1/files/:fileId/metadata
```

Returns file metadata without downloading the content. Requires `documents.read` permission.

### Response

```json
{
  "data": {
    "file": {
      "id": "file-uuid",
      "originalFileName": "motor_housing.step",
      "mimeType": "model/step",
      "fileSize": 2048576,
      "version": 3,
      "itemId": "item-uuid",
      "checkedOutBy": null,
      "checkedOutAt": null,
      "storagePath": "vault/ab/cd/file-uuid",
      "checksum": "sha256:abc123...",
      "createdAt": "2025-01-15T10:30:00.000Z",
      "modifiedAt": "2025-01-16T14:00:00.000Z"
    }
  }
}
```

## File Versions

```
GET /api/v1/files/:fileId/versions
```

Lists all versions of a file. Requires `documents.read` permission.

### Response

```json
{
  "data": {
    "versions": [
      {
        "id": "version-uuid-3",
        "version": 3,
        "originalFileName": "motor_housing.step",
        "fileSize": 2148576,
        "createdAt": "2025-01-16T14:00:00.000Z",
        "createdBy": "user-uuid"
      },
      {
        "id": "version-uuid-2",
        "version": 2,
        "originalFileName": "motor_housing.step",
        "fileSize": 2048576,
        "createdAt": "2025-01-15T10:30:00.000Z",
        "createdBy": "user-uuid"
      }
    ],
    "totalVersions": 3
  }
}
```

## Delete File

```
DELETE /api/v1/files/:fileId
```

Soft-deletes a file. Requires `documents.delete` permission.

### Response

```json
{
  "data": {
    "success": true,
    "message": "File deleted successfully"
  }
}
```

## List Item Files

```
GET /api/v1/items/:itemId/files
```

Lists all files associated with an item. Supports branch-aware file listing. Auth required.

### Query Parameters

| Parameter      | Type | Description                              |
| -------------- | ---- | ---------------------------------------- |
| `branchId`     | UUID | Branch context for version-aware listing |
| `mainBranchId` | UUID | Main branch ID to include baseline files |

### Response

```json
{
  "data": {
    "files": [...],
    "count": 3
  }
}
```

## File Check-Out

```
POST /api/v1/files/:fileId/checkout
```

Checks out a file for exclusive editing. Requires `documents.update` permission. Prevents other users from modifying the file until checked in.

### Response

```json
{
  "data": {
    "success": true,
    "message": "File checked out successfully"
  }
}
```

### Errors

| Code                 | Status | Description                                 |
| -------------------- | ------ | ------------------------------------------- |
| `RESOURCE_LOCKED`    | 423    | File is already checked out by another user |
| `RESOURCE_NOT_FOUND` | 404    | File not found                              |

## File Check-In

```
POST /api/v1/files/:fileId/checkin
```

Checks in a file, optionally uploading a new version. Requires `documents.update` permission.

### Without New Version (unlock only)

```bash
curl -X POST /api/v1/files/FILE_UUID/checkin
```

Response:

```json
{
  "data": {
    "success": true,
    "message": "File checked in successfully"
  }
}
```

### With New Version

```bash
curl -X POST /api/v1/files/FILE_UUID/checkin \
  -F "file=@motor_housing_v2.step" \
  -F "description=Updated cooling channels"
```

Response:

```json
{
  "data": {
    "success": true,
    "message": "File checked in with new version",
    "newVersion": {
      "id": "new-version-uuid",
      "version": 4,
      "originalFileName": "motor_housing_v2.step",
      "fileSize": 2248576
    }
  }
}
```

Add `derivativeSourceFileId` to say which file the new version was derived from, as on an upload. A connector that checks in a new native version and then a new STEP of it should send the id of the new native version. Without it, the file keeps the source it had, but the source version is cleared because it is no longer known.

## File Lock Status

```
GET /api/v1/files/:fileId/lock-status
```

Returns the current lock/checkout status for a file. Requires `documents.read` permission. Checks design access through the file's parent item.

### Response (Unlocked)

```json
{
  "data": {
    "isLocked": false
  }
}
```

### Response (Locked)

```json
{
  "data": {
    "isLocked": true,
    "lockType": "file_lock",
    "lockedBy": {
      "id": "user-uuid",
      "name": "John Doe",
      "email": "john@example.com"
    },
    "lockedAt": "2025-01-15T10:30:00.000Z",
    "scope": "file"
  }
}
```

## Batch File Checkout

```
POST /api/v1/files/batch-checkout
```

Check out multiple files at once. Useful for CAD assemblies. Requires `documents.update` permission. Limited to 100 files per batch.

### Request Body

```json
{
  "fileIds": ["file-uuid-1", "file-uuid-2", "file-uuid-3"]
}
```

### Response

Returns `201` (all succeeded), `207` (partial success), or `400` (all failed):

```json
{
  "data": {
    "checkedOut": [
      {
        "fileId": "file-uuid-1",
        "fileName": "assembly.step",
        "checkedOutAt": "2025-01-15T10:30:00.000Z"
      }
    ],
    "errors": [
      {
        "fileId": "file-uuid-2",
        "error": "Failed to checkout file",
        "details": "File is already checked out by another user"
      }
    ]
  }
}
```

## Batch File Checkin

```
POST /api/v1/files/batch-checkin
```

Check in multiple files at once (unlock without new versions). Requires `documents.update` permission. Limited to 100 files per batch.

### Request Body

```json
{
  "fileIds": ["file-uuid-1", "file-uuid-2"]
}
```

### Response

Returns `200` (all succeeded), `207` (partial success), or `400` (all failed):

```json
{
  "data": {
    "checkedIn": [
      {
        "fileId": "file-uuid-1",
        "fileName": "assembly.step"
      }
    ],
    "errors": []
  }
}
```

Note: Batch checkin only unlocks files. To upload new file versions, use the individual file checkin endpoint (`POST /api/v1/files/:fileId/checkin`) with `multipart/form-data`.

## Lock Hierarchy

Cascadia provides three complementary locking systems that work together to manage concurrent access.

### Lock Types

| Lock Type     | Purpose                                     | Scope                           | API Endpoints                                        |
| ------------- | ------------------------------------------- | ------------------------------- | ---------------------------------------------------- |
| **Checkout**  | Branch-scoped edit session for PLM workflow | Item on a specific branch       | `/api/v1/items/:id/checkout`                         |
| **Item Lock** | Exclusive edit rights for concurrent access | Single item across all branches | `/api/v1/items/:id/lock`, `/api/v1/items/:id/unlock` |
| **File Lock** | CAD-specific file lock for external tools   | Individual file                 | `/api/v1/files/:fileId/lock-status`                  |

### Lock Precedence

```
Item Lock (highest - blocks ALL operations)
  |
  +-- Checkout (blocks checkout on same branch only)
        |
        +-- File Lock (blocks file operations only)
```

### Item Lock API

```
POST /api/v1/items/:id/lock      # Lock an item
POST /api/v1/items/:id/unlock    # Unlock an item
GET  /api/v1/items/:id/lock-status  # Get lock status
```

#### Lock Request

```bash
curl -X POST /api/v1/items/ITEM_UUID/lock \
  -H "Content-Type: application/json" \
  -d '{ "force": false }'
```

The `force` option allows overriding another user's lock (intended for administrators).

#### Lock Status Response

```json
{
  "data": {
    "lockStatus": {
      "isLocked": true,
      "lockType": "lock",
      "lockedBy": {
        "id": "user-uuid",
        "name": "John Doe",
        "email": "john@example.com"
      },
      "lockedAt": "2025-01-15T10:30:00.000Z",
      "lockedFor": 45,
      "scope": "item"
    }
  }
}
```

The `lockedFor` field shows lock duration in minutes.

### Item Checkout API

```
POST   /api/v1/items/:id/checkout   # Check out item to branch
GET    /api/v1/items/:id/checkout   # Get checkout status
DELETE /api/v1/items/:id/checkout   # Cancel checkout
POST   /api/v1/items/:id/checkin    # Check in item
```

All checkout operations require a `branchId` parameter.

#### Checkout Request

```bash
curl -X POST /api/v1/items/ITEM_UUID/checkout \
  -H "Content-Type: application/json" \
  -d '{ "branchId": "branch-uuid" }'
```

#### Batch Item Checkout

```bash
curl -X POST /api/v1/items/batch-checkout \
  -H "Content-Type: application/json" \
  -d '{ "itemIds": ["uuid1", "uuid2"], "branchId": "branch-uuid" }'
```

On a change order or a workspace the checkout makes a version of the item for
that branch, and that version is the one to edit. The answer names it:
`branchItem.currentItemId` for one item, `currentItemId` in each entry of
`checkedOut` for a batch.

### Lock Error Codes

| Code                | Message                               | Cause                                 |
| ------------------- | ------------------------------------- | ------------------------------------- |
| `CHECKOUT_CONFLICT` | Item is already checked out by {user} | Another user has the item checked out |
| `ITEM_LOCKED`       | Item is locked by {user}              | Item has a global lock                |
| `FILE_LOCKED`       | File is locked by {user}              | File has an exclusive lock            |
| `NOT_CHECKED_OUT`   | Item is not checked out               | Trying to checkin without checkout    |
| `NOT_YOUR_CHECKOUT` | You do not have this item checked out | Different user's checkout             |

### CAD Integration Workflow

Recommended workflow for CAD tools integrating with Cascadia:

1. **Start editing session** -- batch checkout items:

   ```
   POST /api/v1/items/batch-checkout
   ```

   Keep `currentItemId` of each entry in `checkedOut`. It is the id for step 3.

2. **Make changes locally in CAD tool**

3. **Save changes to Cascadia** -- upload files and update metadata:

   ```
   POST /api/v1/items/:currentItemId/files/upload   # form field branchId
   PUT /api/v1/items/:currentItemId?branchId=...
   ```

   `branchId` is the branch the items were checked out to. On main leave it out.

4. **End editing session** -- batch checkin:
   ```
   POST /api/v1/items/batch-checkin
   ```

### Best Practices

1. **Use checkout for normal PLM workflow** -- it is the least restrictive and most common pattern.
2. **Use item locks sparingly** -- they block all users globally.
3. **Always release locks** -- implement automatic release on session timeout for external tools.
4. **Batch operations for CAD** -- use batch checkout/checkin for assembly edits.
5. **Check lock status first** -- before attempting modifications, verify lock status to provide better UX.

## CAD Structure Snapshots

A native CAD file version can carry the drawing's own BOM rows — the structure a
CAD connector read from the drawing's blocks, attributes and XREFs. One snapshot
exists per file version; it is written by a connector only and is displayed
read-only in the BOM tab's **CAD STRUCTURE** section. The full contract, field
mapping, reference-resolution rules and lifecycle are in
[CAD structure snapshots](../connectors/cad-structure-snapshots.md).

```
GET /api/v1/files/:fileId/structure[?resolve=true]
PUT /api/v1/files/:fileId/structure
```

| Request                                            | Result                                                                              |
| -------------------------------------------------- | ----------------------------------------------------------------------------------- |
| `GET` without a snapshot                           | `200 { data: { fileId, snapshot: null } }`                                          |
| `GET` with `resolve=true`                          | same, plus `resolvedReferences` (empty array when `snapshot` is `null`)             |
| `GET` deleted file                                 | `400 VALIDATION_FAILED` (file has been deleted)                                     |
| `GET` unknown/inaccessible file                    | `404 RESOURCE_NOT_FOUND`                                                            |
| `GET` without session/API key                      | `401`                                                                               |
| `PUT` valid contract                               | `200 { data: { fileId, snapshot } }` — replaces the whole snapshot for this version |
| `PUT` non-native file (STEP, STL, GLB, PDF, …)     | `400 VALIDATION_FAILED`, field `fileId`, code `STRUCTURE_FILE_NOT_NATIVE`           |
| `PUT` invalid body / unknown key / field cap       | `400 VALIDATION_FAILED`, field errors (strict schema)                               |
| `PUT` valid fields but serialized snapshot > 8 MiB | `400 VALIDATION_FAILED`, field `snapshot`, code `SNAPSHOT_TOO_LARGE`                |
| `PUT` superseded version (`isLatestVersion=false`) | `409 RESOURCE_CONFLICT`                                                             |
| `PUT` non-current or branch/lock state refused     | `403 BRANCH_PROTECTED` / `409 ITEM_CHECKOUT_REQUIRED` / `423 RESOURCE_LOCKED`       |
| `PUT` without update permission                    | `403 PERMISSION_DENIED`                                                             |
| `PUT` reference `fileId` the writer cannot read    | `400 VALIDATION_FAILED`, code `REFERENCE_FILE_NOT_FOUND` (same as a missing file)   |

`PUT` uses the same gate as a file content mutation (item RBAC such as
`parts:update`, design release protection, branch context, the item's checkout
lock); a route-level `documents:update` is not separately required. The snapshot
is not a replacement for `PATCH /api/v1/files/:fileId/metadata` or for
`/cad-nodes`; the `.bom.json` sidecar and `CAD_BOM` attribute remain untouched
and unread by this feature.

`resolve=true` answers as the caller sees it: a reference to a file whose item
the caller may not read comes back `resolved: false`, `file-not-found`, with no
item identity. A path-only reference matches the file on the item version
current in the snapshot's context (the released version on `main`, the working
copy on a change-order branch), so an earlier revision never makes it
ambiguous. See the [connector guide](../connectors/cad-structure-snapshots.md#reference-resolution).

Example `PUT` body (abridged; full sample in the connector guide):

```json
{
  "schemaVersion": 2,
  "cadSystem": "BricsCAD V27.1",
  "generator": "cascadia-bricscad-connector/1.5.15",
  "rows": [
    {
      "rowKey": "r1",
      "cadLine": "1",
      "parentRowKey": null,
      "class": "external",
      "name": "10271",
      "label": "10271",
      "quantity": 1,
      "occurrencePaths": [["499"]],
      "properties": {}
    }
  ],
  "references": [
    {
      "path": "..\\01 Parts\\10271.dwg",
      "fileName": "10271.dwg",
      "occurrencePaths": [["499"]]
    }
  ]
}
```

`GET …?resolve=true` response shape (reference entries mirror the stored ones
plus resolution fields):

```json
{
  "data": {
    "fileId": "189b99ef-6424-41cb-ae75-a8c736476a50",
    "snapshot": { "schemaVersion": 2, "rows": [], "references": [] },
    "resolvedReferences": [
      {
        "path": "..\\01 Parts\\10271.dwg",
        "fileName": "10271.dwg",
        "occurrencePaths": [["499"]],
        "requestedFileId": null,
        "resolved": true,
        "resolvedFileId": "753ca7e2-fcad-4f74-ad65-aee1ae5ed547",
        "itemId": "6dfe757f-1b6f-4fa5-9538-6a4e6cc71ddc",
        "itemNumber": "10271",
        "itemName": "Stativ f. 3MW rev2 Cyklon",
        "fileVersion": 3
      }
    ]
  }
}
```

**Rules:**

1. If an item has an **item lock**, no checkouts or edits are allowed on any branch.
2. If an item is **checked out** on a branch, other users cannot checkout that item on the same branch. Edits on other change orders and workspaces are unaffected; main accepts no edit of an item while an open change order has a version of it.
3. If a file has a **file lock**, the file cannot be modified, but item metadata changes may still be allowed.
