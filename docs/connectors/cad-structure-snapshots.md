# CAD structure snapshots

> **Status:** implemented in migration `0019` (`cad_file_structures`). A CAD
> connector sends a drawing's own BOM structure to the file version it
> describes; the **BOM Structure** tab shows it beside the linked PDM tree.
> The contract was agreed in [#201](https://github.com/Cascadia-PLM/Cascadia-App/issues/201)
> and replaces the `items.attributes.CAD_BOM` design proposed in
> [#180](https://github.com/Cascadia-PLM/Cascadia-App/pull/180).

## What this is (and is not)

A CAD drawing contains its own bill of materials: rows read from its blocks,
attributes and XREFs. Those rows are not the same thing as the PDM BOM, which is
a tree of item relationships. The connector already captures the drawing's
structure (BricsCAD `BomStructure` / `BomStructureSnapshot`); this feature gives
it a first-class, versioned home on the **file version** it describes.

- **One snapshot per native file version.** `PUT` replaces the whole snapshot
  for that version; `GET` returns it verbatim, or `snapshot: null` when the
  connector has not sent one.
- **Read-only in the UI.** Only a connector writes snapshots; the BOM tab
  renders them. There is no snapshot editor.
- **No sidecar dependency.** `.bom.json` uploads are not read, migrated or
  removed by this feature. The connector switch from uploading `.bom.json` to
  `PUT …/structure` is a separate connector PR; older files simply have no
  snapshot.
- **No row-identity join yet.** The CAD STRUCTURE section lists the drawing's
  rows; it does not merge them into the linked PDM tree and does not reorder or
  deduplicate them. Matching rows to PDM items is the next step (slice 3).
- **No viewer/GLB changes.** `CadModelNode` (`/cad-nodes`) and the GLB
  occurrence-path output are unchanged; xref depth/consumption is slice 4.

## Endpoint mapping

The issue thread named the route `/api/v1/vault/files/:fileId/structure`. The
files router is actually mounted at **`/api/v1/files`** — every sibling
(`/cad-nodes`, `/annotations`, `/checkin`, `/checkout`) lives there — so the
implemented routes are:

```
GET /api/v1/files/:fileId/structure[?resolve=true]
PUT /api/v1/files/:fileId/structure
```

`/vault/files/:fileId/structure` is therefore the same resource under the
thread's spelling; no alias is mounted.

## Connector flow

```
upload native DWG  ──► POST /api/v1/items/:itemId/files/upload      → new fileId
capture structure  ──► PUT  /api/v1/files/:fileId/structure          (after upload)
check in new bytes ──► POST /api/v1/files/:fileId/checkin            → new fileId (new version)
capture structure  ──► PUT  /api/v1/files/<new fileId>/structure
```

- The snapshot belongs to the **new file id** a check-in returns. The previous
  version keeps its snapshot; the new version starts with none until the
  connector sends one.
- A superseded version refuses `PUT` with `409 RESOURCE_CONFLICT`; send the
  snapshot to the current version's id instead.
- A rename at check-in moves the name (and any snapshot) only as the file row
  does: the old version keeps its old `originalFileName` and its snapshot; the
  new version has the new name and starts without a snapshot.
- A schema/validation failure leaves the previously stored snapshot untouched.

## Contract (`schemaVersion: 2`)

The enforced schema is `cadFileStructureSchema` in
`cascadia-commons/src/vault/file-structure.ts`; the OpenAPI document carries the
same shape. Objects are **strict**: unknown keys are rejected, so older
connector fields (`level`, `childRowKeys`, `paths`, `number`, `source`,
`columns`, `xrefs`, top-level `sourceFileSha256` / `dwgFileName` / `generatedAt`
/ `connectorVersion`) must not be sent.

```jsonc
{
  "schemaVersion": 2, // required, literal 2
  "cadSystem": "BricsCAD V27.1", // required, non-blank, ≤ 200 chars
  "generator": "cascadia-bricscad-connector/1.5.15", // required, ≤ 200 chars
  "rows": [
    // required; 0..20000 rows, in display order
    {
      "rowKey": "r1", // required, unique, ≤ 128 chars; stable row identity
      "cadLine": "1", // optional, ≤ 64 chars
      "parentRowKey": null, // required (null for top level); must name an EARLIER row
      "class": "external", // "external" | "library" | "local"
      "name": "10271", // required, non-blank, ≤ 1000 chars — the CAD/block name
      "label": "10271", // required, non-blank, ≤ 1000 chars — finished human label
      "quantity": 1, // required number > 0
      "unit": "pcs", // optional, non-blank, ≤ 32 chars
      "occurrencePaths": [["499"]], // required (may be []); ≤ 1000 paths, ≤ 64 tokens each, token 1..256 chars
      "itemNumber": "10273", // optional, non-blank, ≤ 200 chars — only when the connector knows the PDM identity
      "itemName": "Flange EN 1092-1 type 11 DN80 PN16", // optional, non-blank, ≤ 1000 chars
      "properties": {
        // optional; string values only, ≤ 500 keys, key ≤ 128 chars, value ≤ 4000 chars
        "Type": "SheetMetal",
        "Material": "1.4307",
      },
    },
  ],
  "references": [
    // optional; 0..5000 direct references to other drawings
    {
      "path": "..\\01 Parts\\10271.dwg", // required, non-blank, ≤ 2000 chars; opaque to core
      "fileName": "10271.dwg", // required, non-blank, ≤ 500 chars; basename / match key
      "occurrencePaths": [["499"]], // required (may be []); same shape as a row's
      "fileId": "…uuid…", // optional exact vault_files.id
    },
  ],
}
```

### Nesting and order — the one rule to get right

`rows` is in **display order**, and **every parent must appear before its
children** (pre-order). Nesting is expressed **only** by `parentRowKey`:

- There is no `level`, no `childRowKeys`, no `paths` tree and no duplicate
  nesting. `level` / `childRowKeys` are rejected as unknown fields.
- A child whose parent is missing → `400 PARENT_ROW_NOT_FOUND`.
- A child whose parent appears later in the array → `400 PARENT_ROW_AFTER_CHILD`.
- A duplicate `rowKey` → `400 DUPLICATE_ROW_KEY`.
- Depth is capped at 64 → `400 NESTING_TOO_DEEP`.

The BricsCAD capture already emits parent-before-child order, so the connector
maps its existing row order straight into `rows` and sets `parentRowKey` from
its parent link. The real `10272` capture (8 rows, R1–R8, all top-level) and the
adapted sample below both satisfy the rule. The adapter should not re-sort:
hidden/extra rows or a `level`-based reconstruction that emits a child before
its parent will be refused (correctly — the table would otherwise show a child
above its parent).

### Field mapping from BricsCAD `BomStructure`

| BricsCAD / old snapshot                                                                  | Contract              | Notes                                                                              |
| ---------------------------------------------------------------------------------------- | --------------------- | ---------------------------------------------------------------------------------- |
| `rowKey`, `cadLine`, `parentRowKey`, `itemNumber`, `itemName`                            | same                  | already the contract names                                                         |
| `class: "xref"`                                                                          | `class: "external"`   | `library` and `local` unchanged                                                    |
| `level`                                                                                  | **dropped**           | derive nothing; order + `parentRowKey` is the tree                                 |
| `childRowKeys`                                                                           | **dropped**           | `parentRowKey` is the only link                                                    |
| `paths` (`Array<Array<string>>`)                                                         | `occurrencePaths`     | same array-of-token-arrays shape                                                   |
| `pathInDrawing`                                                                          | `path`                | reference path, opaque to core                                                     |
| `number`                                                                                 | `name`                | CAD/block name                                                                     |
| `label`                                                                                  | `label`               | finished human label (ISO/EN/DIN, lengths, `Solid3D#` rules stay in the connector) |
| `source`                                                                                 | **dropped**           | the PDM knows the file; the row exposes `class`                                    |
| `quantity`                                                                               | `quantity`            | **number**, not a string (the one numeric field)                                   |
| `unit`                                                                                   | `unit`                | optional string                                                                    |
| `properties`                                                                             | `properties`          | string values only; numbers stay formatted strings (`"3.000000"`)                  |
| `Type` inside `properties`                                                               | stays in `properties` | shown as the dedicated **Type** column; not duplicated as a property column        |
| `columns`, `xrefs`, `sourceFileSha256`, `dwgFileName`, `generatedAt`, `connectorVersion` | **dropped**           | top-level `cadSystem` + `generator` identify the producer                          |

### Limits

| Thing                                        | Limit                         |
| -------------------------------------------- | ----------------------------- |
| rows                                         | 20,000                        |
| references                                   | 5,000                         |
| occurrence paths per row/reference           | 1,000                         |
| tokens per occurrence path                   | 64                            |
| nesting depth                                | 64                            |
| properties per row                           | 500                           |
| property value                               | 4,000 chars                   |
| serialized snapshot (UTF-8 JSON, whole body) | **8 MiB** (`8,388,608` bytes) |

Exceeding a field/schema cap is a `400 VALIDATION_FAILED` naming the field
(e.g. `rows.0.properties.p0`, `too_big`). Exceeding the whole-body cap — with
every field itself valid — is `400 VALIDATION_FAILED` with field `snapshot`,
code `SNAPSHOT_TOO_LARGE`.

## Reference resolution

A reference either names an exact `fileId` or is path-only. Core never guesses
a version for an explicit id, and never guesses between two files with the same
basename.

| Reference              | `PUT` validation                                                                                                                                                                                                                                                                                                                                                                            | `GET ?resolve=true`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| explicit `fileId`      | must exist and be readable by the writer (`REFERENCE_FILE_NOT_FOUND` — a file whose item the writer may not read is reported exactly as a missing one), be undeleted (`REFERENCE_FILE_DELETED`) and be visible in the snapshot file's branch context (`REFERENCE_FILE_OTHER_BRANCH`). Any version and any item the writer can read are allowed — cross-design references must use `fileId`. | resolves to that exact file version, or `resolved: false` with `file-not-found` / `file-deleted` / `file-other-branch`. A file the **reader** may not read is `file-not-found`, with no item identity. **No path fallback.**                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| path-only (`fileName`) | accepted as recorded (path-only cannot be validated at write time; it may legitimately point at a file not created yet)                                                                                                                                                                                                                                                                     | matched case-insensitively on `fileName` (= `originalFileName`) against the current, undeleted files of the **item versions current in the snapshot's context**, in the same design as the snapshot's item (for a design-less item: the same item). On `main` that is each item's released version; on a change-order branch, the branch's working copy where it has one and main's version otherwise. An earlier revision, or main's copy of an item the branch has checked out, is never a second candidate. Exactly one → resolved to its exact item/version. None → `reference-not-found`. More than one (two different items with that file name) → `reference-ambiguous`. |

Branch context: a snapshot file on `main`/branchless sees `main`, branchless
files and its own branch (if any); a **branch** snapshot sees branchless files,
`main` files and files on **that branch**, never another open change order's
files. The explicit reference validation applies the same rule.

`resolve=true` is read-only: the resolved item/version is computed per request
and never stored. The stored snapshot keeps exactly what the connector sent.
Resolution is what the slice-4 DWG worker will consume; the BOM tab does not
resolve references today.

## API behaviour

### `GET /api/v1/files/:fileId/structure`

- Auth: session or API key; `documents:read` + same file read gate as
  `GET …/cad-nodes` (the owning item's design/program scope).
- Query `resolve=true|false` (default `false`).
- `200 { data: { fileId, snapshot: CadFileStructure | null, resolvedReferences?: [...] } }`.
  `resolvedReferences` is present whenever `resolve=true` (empty array when
  `snapshot` is `null`); absent when `resolve` is not true.
- A missing/inaccessible file is `404 RESOURCE_NOT_FOUND`; a soft-deleted file
  is `400 VALIDATION_FAILED` (`File has been deleted`, same as the file read
  gate).

### `PUT /api/v1/files/:fileId/structure`

- Body: the strict contract above (no envelope).
- Auth: same gate as content mutations —
  `requireFileMutation(request, fileId, userId, { requireEditable: true })`:
  owning item RBAC (`parts:update` for a Part file, `documents:update` for a
  Document, …), design editability/release protection, branch context. A
  route-level `documents:update` is deliberately not required, so a Part file
  is governed by `parts:update`.
- Preconditions inside the transaction (file row locked `FOR UPDATE`):
  1. file exists and is not deleted;
  2. it is the **current** version (`isLatestVersion`) — otherwise
     `409 RESOURCE_CONFLICT` (the snapshot of a superseded version is history);
  3. it is a **native CAD** authoring document (`isNativeCadFile`; DWG/DXF and
     the other native formats — STEP/STL/GLB/PDF are not) — otherwise
     `400 STRUCTURE_FILE_NOT_NATIVE` on field `fileId`;
  4. every explicit reference `fileId` passes the table above.
- Upsert: one row per `vault_file_id`; re-`PUT` replaces `snapshot`, updates
  `updated_by`/`updated_at`, keeps `created_by`/`created_at`. Idempotent.
- `200 { data: { fileId, snapshot } }` returns what was stored.

### Status summary

| Situation                                                 | Status | Code / field                                                                                                                        |
| --------------------------------------------------------- | ------ | ----------------------------------------------------------------------------------------------------------------------------------- |
| no snapshot yet (legacy, or new version)                  | `200`  | `snapshot: null`                                                                                                                    |
| invalid body / unknown key / field cap                    | `400`  | `VALIDATION_FAILED`, field + `unrecognized_keys` / `invalid_value` / `too_big` / …                                                  |
| serialized body > 8 MiB (fields valid)                    | `400`  | `VALIDATION_FAILED`, `snapshot` / `SNAPSHOT_TOO_LARGE`                                                                              |
| duplicate/missing/forward `rowKey`/`parentRowKey`, depth  | `400`  | `VALIDATION_FAILED`, `DUPLICATE_ROW_KEY` / `PARENT_ROW_NOT_FOUND` / `PARENT_ROW_AFTER_CHILD` / `NESTING_TOO_DEEP`                   |
| non-native file                                           | `400`  | `VALIDATION_FAILED`, `fileId` / `STRUCTURE_FILE_NOT_NATIVE`                                                                         |
| explicit ref missing / deleted / other branch             | `400`  | `VALIDATION_FAILED`, `references[i].fileId` / `REFERENCE_FILE_NOT_FOUND` / `REFERENCE_FILE_DELETED` / `REFERENCE_FILE_OTHER_BRANCH` |
| file missing / no access                                  | `404`  | `RESOURCE_NOT_FOUND` (or `403` per item gate)                                                                                       |
| superseded version (`isLatestVersion=false`)              | `409`  | `RESOURCE_CONFLICT`                                                                                                                 |
| another user's checkout on the item                       | `423`  | `RESOURCE_LOCKED`                                                                                                                   |
| branch working copy without the branch checkout           | `409`  | `ITEM_CHECKOUT_REQUIRED`                                                                                                            |
| released file / protected main, or locked/archived branch | `403`  | `BRANCH_PROTECTED`                                                                                                                  |
| file on another branch than the editable item             | `400`  | `VALIDATION_FAILED` (branch context)                                                                                                |
| viewer/no update permission                               | `403`  | `PERMISSION_DENIED`                                                                                                                 |
| no session/API key                                        | `401`  | —                                                                                                                                   |

The snapshot never requires its own checkout: a connector writes it after an
upload or check-in through the same editability gate the upload/check-in used.
On a released `main`, a new snapshot is not possible without a change order —
the BOM tab shows the snapshot released with the version.

## Lifecycle — how snapshots follow files

| Event                                                     | Snapshot effect                                                                                                                                                                   |
| --------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| upload native file (new row)                              | none (new row starts null); connector `PUT`s afterwards                                                                                                                           |
| check-in new version / replace content                    | new row starts null; old version keeps its snapshot                                                                                                                               |
| rename at check-in                                        | old version keeps old name + snapshot; new version starts null                                                                                                                    |
| delete file (soft)                                        | row and snapshot retained; file GET refuses until restored                                                                                                                        |
| restore file                                              | same row id → same snapshot; visible again                                                                                                                                        |
| checkout / check-in on a branch                           | per-version as above; nothing is shared between versions                                                                                                                          |
| change-order working copy (`FileService.copyFilesToItem`) | every copied file row copies its snapshot (audit columns carried); references inside the copy set are rewritten to the copy, references outside keep the recorded id              |
| design clone (`design.clone` job)                         | clone file rows copy their snapshots; references to files in the clone set are rewritten to the clone; references outside keep the recorded id; deleted source files copy neither |
| merge from main into a branch                             | new rows start null; existing rows keep their snapshots                                                                                                                           |
| release / merge to main                                   | branch version rows become main's latest rows **with their snapshots**; previous released rows keep their snapshots                                                               |
| promotion / soft delete                                   | row id unchanged → snapshot unchanged                                                                                                                                             |
| hard delete (no app path today)                           | FK `ON DELETE CASCADE` removes the snapshot                                                                                                                                       |

Copying preserves `created_by`/`created_at` of the source snapshot (it was
authored when/by whom the original was, like `uploadedBy`/`uploadedAt` on
copied file rows) and sets `updated_by`/`updated_at` to the same values.

## BOM tab

`Part detail → Relationships → BOM Structure`.

- **Drawing selection.** The section considers the item's current, undeleted
  native CAD files (`primaryFileIds` first, then the newest drawing with DWG
  before DXF, then most recent upload). If more than one qualifies, a
  **Drawing** selector lists them by file name and version; the section opens
  on the first drawing that has a snapshot.
- **CAD STRUCTURE section.** A separate section below **LINKED PARTS** (the PDM
  BOM tree). Every snapshot row is shown in snapshot order (no sorting, so a
  parent stays above its children); depth from `parentRowKey` is shown as
  indentation + a corner marker. Classes render as `External` / `Library` /
  `Local`; `Qty` shows `quantity` plus `unit` when present; `Type` comes from
  `properties.Type`.
- **Columns menu.** Default visible: Name, Class, Qty, Type (when present), and
  the well-known property keys `Subcategory`, `Size`, `Thickness`, `Standard`,
  `Material` when the snapshot carries them. Every other property key is
  available from **Columns**, together with the hidden connector fields
  **CAD name**, **Line**, **Item #** and **Item name**. Name is always shown.
  The default order is the one above; a snapshot's extra properties follow in
  first-appearance order.
- **Caption.** The section states that these are the drawing's rows and that
  linked PDM items stay in the tree above; row-identity matching is a follow-up.
- **Legacy items.** When no native file of the item has a snapshot, the tab is
  exactly the pre-existing BOM view — no section, no selector. If one drawing
  has a snapshot and the selected drawing does not, the section and selector
  stay and a note says no structure has been sent for that drawing.
- **Errors stay local.** A failed structure fetch shows a note in the section;
  the linked tree is unaffected. A deleted file's section follows the file
  visibility rules of the page.

## Body size and reverse proxies

The whole request body is capped at **8 MiB** by the contract. On the isolated
VM (app served directly and via the deployment's Caddy `v2.11.9` config, which
has **no** `request_body` limit), a valid-field **9.58 MiB** snapshot produced:

```
400 VALIDATION_FAILED
fieldErrors: [{ "field": "snapshot", "code": "SNAPSHOT_TOO_LARGE",
                "message": "Structure snapshot is larger than 8388608 bytes" }]
```

No `413` was returned by the app or by Caddy: Caddy v2's default does not limit
request body size, so the payload reaches the route and is rejected by the
service after validation. If a deployment puts a reverse proxy in front with an
explicit request-body limit, keep it **above the 8 MiB contract cap** (≥ 9–10
MiB) so the connector gets the actionable `400 SNAPSHOT_TOO_LARGE` instead of a
proxy `413`. Payloads that violate a field cap (e.g. a property value longer
than 4,000 chars) are rejected earlier with that field's `too_big` error; both
are `400 VALIDATION_FAILED`.

## Measured performance (reference, not a guarantee)

Isolated VM, PostgreSQL 18, app served directly, measured from a Windows client
through a local tunnel:

| Case                                              | Payload | Result                                                                                 |
| ------------------------------------------------- | ------- | -------------------------------------------------------------------------------------- |
| 2,000-row snapshot (441,386 B, ~0.42 MiB) `PUT`   | 441 KB  | `200` in **111 ms**                                                                    |
| same snapshot `GET`                               | —       | `200` in **26 ms**                                                                     |
| same snapshot `GET ?resolve=true` (no references) | —       | `200` in **31 ms**                                                                     |
| BOM tab, 2,000 rows, headless Edge 1680×1100      | —       | full page load + 2k rows rendered **1,124 ms**; unmount + remount BOM panel **831 ms** |

## Adapted 10272 sample

Adapted from the real `10272` BricsCAD capture (the thread's `bom-structure`
sample; the original also had `.bom.json`-era fields `level`, `childRowKeys`,
`paths`, `pathInDrawing`, `class: "xref"`, string quantities, and 14 xrefs).
The 6-row / 2-reference subset below is what the fixture and the VM tests use;
`r6` is a child of `r5` (parent first), `r3` is a library part with a known PDM
identity and properties, `r4` is a local sheet-metal part, and the references
are path-only (they resolve to 10271 and 10292 in the same design).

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
    },
    {
      "rowKey": "r2",
      "cadLine": "4",
      "parentRowKey": null,
      "class": "external",
      "name": "10292",
      "label": "10292",
      "quantity": 5,
      "occurrencePaths": [
        ["1EC17"],
        ["1EC5A"],
        ["1EC66"],
        ["1EC72"],
        ["1EC7E"]
      ],
      "properties": {}
    },
    {
      "rowKey": "r3",
      "cadLine": "20",
      "parentRowKey": null,
      "class": "library",
      "name": "EN 1092-1 TYPE 11 DN80 PN16",
      "label": "Flange EN 1092-1 type 11 DN80 PN16 1.4307",
      "quantity": 2,
      "occurrencePaths": [["3B1D"], ["3B22"]],
      "itemNumber": "10273",
      "itemName": "Flange EN 1092-1 type 11 DN80 PN16",
      "properties": {
        "Size": "DN80",
        "Standard": "EN 1092-1",
        "Pressure": "PN16",
        "Material": "1.4307"
      }
    },
    {
      "rowKey": "r4",
      "cadLine": "6",
      "parentRowKey": null,
      "class": "local",
      "name": "Bukket Bundplade v. Indløb",
      "label": "Bukket bundplade v. indløb 4.0 mm 1.4307",
      "quantity": 1,
      "occurrencePaths": [["206B9"]],
      "properties": {
        "Type": "SheetMetal",
        "Thickness": "4.000000",
        "ThicknessUnit": "mm",
        "Material": "1.4307"
      }
    },
    {
      "rowKey": "r5",
      "cadLine": "30",
      "parentRowKey": null,
      "class": "local",
      "name": "Cyklon Krop",
      "label": "Cyklon krop 3.0 mm 1.4307",
      "quantity": 1,
      "occurrencePaths": [["8A5"]],
      "properties": {
        "Type": "SheetMetal",
        "Thickness": "3.000000",
        "ThicknessUnit": "mm",
        "Material": "1.4307"
      }
    },
    {
      "rowKey": "r6",
      "cadLine": "31",
      "parentRowKey": "r5",
      "class": "local",
      "name": "Body_3",
      "label": "Body 3 3.0 mm 1.4307",
      "quantity": 1,
      "occurrencePaths": [["8A5", "5B2C"]],
      "properties": {
        "Type": "Solid",
        "Thickness": "3.000000",
        "ThicknessUnit": "mm",
        "Material": "1.4307"
      }
    }
  ],
  "references": [
    {
      "path": "..\\01 Parts\\10271.dwg",
      "fileName": "10271.dwg",
      "occurrencePaths": [["499"]]
    },
    {
      "path": "..\\01 Parts\\10292.dwg",
      "fileName": "10292.dwg",
      "occurrencePaths": [["1EC17"], ["1EC5A"], ["1EC66"], ["1EC72"], ["1EC7E"]]
    }
  ]
}
```

The real capture's minimal 8-row shape (R1–R8, all top-level, external xrefs,
`10292`/`10293` quantity 5) was also accepted unchanged by the endpoint in the
VM run — its existing row order is already valid pre-order.

## Versioning and out of scope

- `schemaVersion` is `2` and is checked as a literal; there is no v1 and no
  sidecar fallback. Unknown fields are rejected, so a contract change is a new
  `schemaVersion` and a coordinated connector release.
- Out of scope for this change: row-identity join / `CadModelNode` /
  `CADPartTree` / `cad-nodes` / viewer changes (slice 3); GLB occurrence-path
  emission and xref-depth consumption (slice 4); removing or migrating
  `.bom.json` uploads and `CAD_BOM` attributes (connector PR + later cleanup);
  editing snapshots in the UI; cross-design path guessing; snapshot history
  beyond the per-version row.
