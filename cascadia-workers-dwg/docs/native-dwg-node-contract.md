# Native DWG node contract — Phase A feasibility and design

**Status:** Phase A design (feasibility + contract + probe), including the 10272 xref/assembly
investigation. No node-tree or xref implementation yet; Phase B starts after Lead review.
Branch `feat/native-dwg-structure` (from `f3a45c9d`).

> **Packaging note (split-ready):** this contract now lives in the converter
> package at monorepo `cascadia-workers-dwg/docs/native-dwg-node-contract.md` and
> becomes `docs/native-dwg-node-contract.md` when the package is split into its
> own repository. Paths marked `monorepo` refer to the
> Cascadia-App repository; every other path is relative to the converter package
> root. The monorepo keeps a pointer stub at the old path.

> Status of the implementation: Phases B1/B2 and C are implemented (see §7.1, §8.1 and
> §13); the Phase A plan is kept unchanged as the contract of record.

**SDK GATE:** no BricsCAD API is called by this work (Rust/acadrust, Docker, read-only study of the BRX
SDK header and the connector's existing native code). No SDK file:line is needed for code in this phase;
the `AcBillOfMaterials.h` lines quoted in §6 are read-only evidence for the handle-join design.

**Evidence base**

- acadrust `0.6.9` (pinned in `Cargo.lock`), extracted from
  `https://static.crates.io/crates/acadrust/acadrust-0.6.9.crate` (4,393,179 B).
- `--dump-structure` probe added to the converter (branch commits `4285b2ac`, `58738322`,
  `d6778cb8`, `2580f73f`) and run on: 10271 (475,476 B), 10272 server v15 (7,072,643 B,
  sha256 `8a90165d…83a9`), PN-010331 (321,299 B), LooseFlange EN 1092-1 DN450 (156,659 B), 10162 (730,166 B),
  plus the five 10272 siblings (10284, 10292, 10293, PN-010331, 10271).
- Native GLB parses: stored 10271 GLB (410,260 B, 48 nodes / 47 leaves) and fresh 10272 conversions
  (alone and with sibling xrefs staged, 3,739,000 B each).
- Ground truth handle rows for 10272 from the connector's native BRX `rowEntities` probe (Lead, read-only
  on the same server bytes): 8 data rows / 16 depth-1 entity paths.

## 1. Existing consumer contract (what the native path must join)

monorepo `docs/deployment/cad-converter.md:33-43` and monorepo `docs/features/visualization.md` define one frame and one
part-naming scheme for every converter:
vertex data in the CAD's authored coordinates in **millimetres**, under one root that turns Z-up into
Y-up; each selectable part is a glTF node with `extras.cascadiaNodeKey/cascadiaPartName/cascadiaPath`;
the manifest lives on `vault_files.cad_metadata.nodes`; the viewer reads extras into three.js `userData`
(`CADModel.tsx:54-95`); `CadModelNodeService.listNodes` resolves manifest nodes against the assembly's BOM
(manual overrides in `cad_model_node_links` win; otherwise name/item-number matching in
monorepo `cascadia-commons/src/vault/cad-nodes.ts`; `resolution: manual|auto|excluded|unmatched`).

Manifest entry today (`glb-nodes.ts:95-103`): `{nodeKey,name,path,polygonCount}`; `nodeKey` = instance path
joined `/`, `#2/#3` on repeats (`:180-185`); `node.name = nodeKey` (`:207-229`); OCCT frame root added at
`:262-275` (rotation `[-√½,0,0,√½]`, scale 1000). The native path currently skips that rewrite entirely
(monorepo `cascadia-workers-job/src/handlers/conversion.ts`, DWG branch), so it stores the converter's raw flat
Y-up-metres GLB with `extras.handle` only.

## 2. acadrust 0.6.9 source study

Paths relative to the extracted crate.

| capability             | API (file:line)                                                                                                                                                                                                                                                                                          | finding                                                                                                                                                                                       |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| document + block table | `src/document.rs:1329` `block_records: Table<BlockRecord>`; `:4368` `entities_in_block`; `:4381` `model_space_entities`                                                                                                                                                                                  | block table + per-block/model-space iteration public                                                                                                                                          |
| block definitions      | `src/tables/block_record.rs:47` `BlockRecord`; `:57` `flags`; `:67` `entity_handles`; `:77` `insert_handles`; `:70` `xref_path`; `:167` `is_anonymous()`                                                                                                                                                 | anonymous blocks, xref paths/flags, description/units/base point readable                                                                                                                     |
| block insert           | `src/entities/insert.rs:21` `Insert`; `:48` `attributes`; `:282` `get_transform()` (OCS→WCS: translation·rotation·scale); `:402` `explode`; `:766` `explode_from_document`                                                                                                                               | block name, insert point/rotation/scale, ATTRIB values, full transform                                                                                                                        |
| attributes             | `src/entities/attribute_entity.rs:33`, `:37` `tag`, `:39` `value`; `src/entities/attribute_definition.rs:187`, `:191`                                                                                                                                                                                    | ATTRIB/ATTDEF readable                                                                                                                                                                        |
| XDATA                  | `src/xdata/mod.rs:11` `XDataValue`, `:45` `ExtendedDataRecord{application_name,values}`, `:80` `ExtendedData`, `:195` `records()`; `src/document.rs:4439` `object_xdata(handle)`                                                                                                                         | per-entity XDATA records by app name, typed values                                                                                                                                            |
| extension dictionary   | `src/document.rs:4544` `extension_dictionary_handle`, `:4634` `xrecord`, `:4752` `named_objects_dictionary`; `src/entities/mod.rs:464` `EntityCommon{extended_data, xdictionary_handle, …}`                                                                                                              | extension dictionaries/XRecords reachable                                                                                                                                                     |
| handles                | `src/types/handle.rs:11` `Handle(u64)`, `:27` `value()`, `:62-66` Display `{:#X}`, `:68-77` Lower/UpperHex                                                                                                                                                                                               | value + uppercase hex available; `Debug` = `Handle(<decimal>)`                                                                                                                                |
| xref metadata          | `src/document.rs:1285` `FileDependency{feature,file_name,found_path,…,reference_count}`; `:1317` `file_dependencies`; `src/document/explode.rs:338-359` (MINSERT/xref/xref-dependent/non-explodable refused, fresh handles on explode)                                                                   | xref paths/flags are parsed and preserved, but no external-file loader/resolver exists anywhere in the crate (`src/io/import/` has no DWG-xref importer; the reader only fills block records) |
| export                 | `src/io/export/gltf/mod.rs:83` `GlbOptions` (deflection, unit override, gap closing, XDATA material apps); `:285` `export_document`; `:303-306` doc: one GLB per top-level entity, "an insert counts as one entity with everything in its block" (inserts flattened); `:309` `export_document_by_entity` | no exported hierarchy; per-top-level-entity parts only                                                                                                                                        |
| assembled hierarchy    | `src/io/export/gltf/assembly.rs:19` `AssemblyNode{name,translation,glb,extras,children}`, `:23` translation, `:32` children                                                                                                                                                                              | caller can _write_ an assembly tree; child placement is translation-only                                                                                                                      |

**Recursion feasibility:** the exporter cannot emit nested block children as nodes. Two viable routes:

1. scratch-document export per block occurrence (copy block-definition entities into a scratch model space
   with the insert transform, export per entity, assemble with `AssemblyNode`), carrying source handles
   explicitly because `explode` assigns fresh handles;
2. export each block definition once and instance it under per-insert nodes (translation-only placement,
   so rotation/scale would have to be baked).
   Route 1 is the recommended Phase B spike. Open items: handle fidelity, per-part colours, cost.

## 3. Observed native GLB structure

- 10271 stored GLB: 410,260 B; generator `acadrust 0.6.9 GLB export`; 48 nodes / 47 meshes / 47 leaves;
  scene root `input` with 47 direct children and no transform; leaves depth 1, no children; leaf names are
  anonymous block names (`*U35`, `*U32`, …); extras `{handle:"Handle(1200)", source:{…, insunits:4,
metres_per_unit:0.001, bbox_mm, triangle_count, chord_tolerance, axes:"glTF Y-up metres; drawing (x,y,z)
written as (x,z,-y); bbox_mm in drawing Z-up axes"}}`.
- 10272 server v15: alone and with all five sibling DWGs staged, **identical** output: 89,961 triangles,
  85 materials, 85 mesh leaves (+1 scene root), all leaves `Solid3D#0x…` model-space solids; byte size
  3,739,000 B both runs. No xref geometry and no xref nodes appear.

## 4. Target node/manifest contract (native path)

```jsonc
{
  "name": "<nodeKey>",
  "mesh": 0,
  "extras": {
    "handle": "4B0", // leaf handle, uppercase hex (canonical join form)
    "cascadiaHandles": ["1200", "4B0"], // instance chain: top-level insert handles… then leaf handle
    "cascadiaNodeKey": "10271/ASSY/LEG#2",
    "cascadiaPartName": "ISO 657-SQ PIPE",
    "cascadiaPath": ["10271", "ASSY", "LEG#2"],
  },
}
```

- **Leaf rule:** mesh-bearing node = selectable part; non-mesh nodes are grouping nodes and appear only in
  paths (same as `glb-nodes.ts`). Granularity target: one leaf per geometry-bearing entity in the innermost
  block occurrence (OCCT XCAF leaf granularity).
- **nodeKey/name:** unchanged scheme (instance path, `#2` repeats). Labels are presentation only and fall
  back to `blockname#handle` for anonymous blocks; a readable ATTRIB value may be used as the label.
- **`cascadiaHandles`** is the BOM join key: `[top-level entity handle]` for model-space geometry;
  `[insert1,…,insertN, leafHandle]` for geometry inside N block levels. Insert handles are the INSERT
  entity handles along the chain (from the DWG, not the scratch document).
- **Manifest:** `CadNodeManifestEntry` gains optional `handles?: string[]`; `cadMetadata.nodes` keeps its
  current members so old readers ignore the addition. `polygonCount` unchanged.
- **Unmatched:** a node whose chain has no BOM snapshot row is still a leaf/node and renders; it resolves
  to `part:null, resolution:"unmatched"`. Never guess from a count or a name.
- **Quantities:** one BOM row of quantity N is N instance paths/chains, each its own node (`#2`…), all
  resolving to that row; quantity is read from the BOM row, never inferred from node count.

## 5. Frame normalization (native → canonical)

Observed acadrust output is already glTF **Y-up metres** (`axes` string above: drawing (x,y,z) → glTF
(x,z,−y), `metres_per_unit = 0.001`), root untransformed. Canonical stored frame is CAD-authored vertex
coordinates in **millimetres** under one root that applies the Z-up→Y-up rotation + scale 1000
(`glb-nodes.ts:36-60`, `:262-275`). Therefore native normalization is **scale-only**:
root `scale=[1000,1000,1000]`, **no rotation** (adding the canonical rotation would tip the model). World
space matches the canonical frame; raw vertex frames differ (native already Y-up), which matters only for
consumers reading vertex bytes — notably STL export must convert back to CAD Z-up millimetres. Verification:
bbox in mm against `source.bbox_mm` (e.g. 10271 `*U35` z 280…3520 → 0.28…3.52 m pre-scale) and a
native-vs-OCCT overlay on the same part revision.

## 6. BOM identity — handle join (decision, with evidence)

**Decision: entity handles are the BOM join key. Name matching remains only the fallback for STEP/legacy/
manual models.**

### 6.1 BricsCAD side (read-only evidence)

`BRXSDK/inc/BrxSpecific/AcBillOfMaterials.h`: `:98` `nbDataRows()`, `:101` `nbCols()`,
`:113` `columnTitle()`, `:119` `cellValue()`, **`:122` `AcDbFullSubentPathArray rowEntities(int row) const`**,
**`:131` `BrxBomContent getRowChildContent(int row) const`**, `:137-149` column types
(`kNumber/kName/kQuantity/kLevel/…`). The connector's native module already opens this content
(`bricscad-pdm-connector/native/src/components.cpp:821-828` uses `rowEntities` for xref detection) and
writes handle text with `AcDbHandle::getIntoAsciiBuffer` (`native/src/commands.cpp:1541-1544`,
`native/src/geometry.cpp:115-118` → uppercase hex, no `0x`). `NativeBomRow.cs` currently keeps only
Number/Component/Quantity/ProfileLength; capturing the path handles is an additive change.

### 6.2 acadrust side

`Handle::value()` is the raw 64-bit value; `format!("{:X}", value)` reproduces BricsCAD's handle text
(probe: 10271's first insert = value 1200 → `4B0`; 10272's expected `499`, `1EC17`, … all matched 16/16 by
this normalisation). **Normalisation rule:** uppercase hex, no `0x`, no leading zeros — exactly
`AcDbHandle::getIntoAsciiBuffer` output. The current GLB extra `Handle(1200)` is acadrust's Debug decimal
form and must be replaced/augmented by the hex form in Phase B; the probe already emits both.

### 6.3 Probe results (this phase)

| file              | model-space entities                                                 | block records      | xref blocks | top-level inserts (xref) | attributes/XDATA at top level | GLB leaves | note                                                                                                                          |
| ----------------- | -------------------------------------------------------------------- | ------------------ | ----------- | ------------------------ | ----------------------------- | ---------- | ----------------------------------------------------------------------------------------------------------------------------- |
| 10271             | 50 (37 Insert, 13 Solid3D)                                           | 41 (31 anonymous)  | 0           | 37 (0)                   | 0 / 0                         | 47         | 34 geometry-bearing insert handles + 13 model-space solids; 3 inserts have no 3D faces                                        |
| 10272 server v15  | 154 (61 Insert, 85 Solid3D, 1 Line, 1 MText, 1 LwPolyline, 5 Circle) | 262                | 12          | 61 (15)                  | 0 / 0                         | 85         | all 85 leaves are local Solid3D; 0 of the 16 expected BOM handles appear as nodes                                             |
| PN-010331         | 6 (5 Solid3D, 1 Line)                                                | 217                | 0           | 0                        | 0 / 0                         | –          | single-part drawing                                                                                                           |
| LooseFlange DN450 | 5 (1 Solid3D, 2 Line, 2 Point)                                       | 4                  | 0           | 0                        | 0 / 0                         | –          | single-part drawing                                                                                                           |
| 10162             | 13 (9 Insert, 3 Solid3D, 1 Extended)                                 | 32 (9 with ATTDEF) | 0           | 9 (0)                    | 0 / 0                         | –          | contains named blocks (`10163`,`10164`,`10165`,`Bottomplate`,…) — named identity exists in some files, but not in 10271/10272 |

Interpretation: **DWG geometry exposes handles deterministically, and no readable part identity on the
anonymous-`*U` assembly files** (no model-space ATTRIB, no XDATA, no block descriptions; only 10162 has
ATTDEfs). So the handle join is both necessary and sufficient: handles join cleanly, names cannot.

### 6.4 10271 join rule (local assembly)

10271's BOM rows (Lead/connector evidence: 10 rows / 34 entity paths = ΣQuantity, all depth-1 local
model-space block references) correspond to insert handles. The native GLB emits 34 of its 37 insert
handles as mesh leaves (the 3 missing blocks carry no 3D faces) plus 13 model-space Solid3D leaves that are
not BOM source entities. **Join by handle value, never by count:** the 34 matched handles resolve; the 13
extra nodes stay `unmatched` and render without a part; the 3 BOM rows whose inserts produced no node get
a placeholder/empty node only after xref/empty-node work (§7) or remain invisible — documented as a known
gap, not a name guess.

### 6.5 10272 join table (depth-1, expected from connector ground truth)

| BOM row                              | qty | expected handle(s)              | DWG evidence (probe)                                                  | current GLB                     |
| ------------------------------------ | --- | ------------------------------- | --------------------------------------------------------------------- | ------------------------------- |
| 10271                                | 1   | `499`                           | xref insert `10271`, path `10271.dwg`, 0 entities                     | missing (xref not resolved)     |
| 10284                                | 1   | `1EEDF`                         | xref insert `10284`, path `..\COMMON-PARTS\10284.dwg`                 | missing                         |
| 10292                                | 5   | `1EC17,1EC5A,1EC66,1EC72,1EC7E` | 5 xref inserts `10292`, same path                                     | missing                         |
| 10293                                | 5   | `1EC9E,1ECA1,1ECA4,1ECA7,1ECAA` | 5 xref inserts `10293`, same path                                     | missing                         |
| PN-010331                            | 1   | `2ECB0`                         | xref insert, path `PN-010331.dwg`                                     | missing                         |
| 3454_overgang_Indløb_3 (no PDM edge) | 1   | `2DDB3`                         | xref insert, absolute `H:\…\3454_overgang_Indløb_2.dwg`               | missing                         |
| Overgang_Udløb (no PDM edge)         | 1   | `20556`                         | xref insert, absolute `H:\…\Overgang_Udløb.dwg`                       | missing                         |
| 10290 (local block row)              | 1   | `1EF5A`                         | **not xref**: local insert `*U259` (6 definition entities, anonymous) | missing (block has no 3D faces) |

All 16 expected handles were found among 10272's top-level inserts (16/16 via `value → uppercase hex`).
The current GLB contains **0/16** because the 15 xref inserts have zero definition entities and the one
local anonymous block has no 3D faces — so the exporter emits no node for any BOM row. The 85 GLB leaves
are 10272's own local solids (no BOM row for them; they belong to the assembly item itself) and render as
`unmatched`.

## 7. Xref/assembly resolution (required feature, 10272 reference)

**Fact:** acadrust does **not** resolve external references. `BlockRecord.xref_path`/flags and
`FileDependency` are parsed/preserved, but there is no loader that opens a referenced DWG and merges it;
`explode` refuses xref definitions (`document/explode.rs:338-359`); `export_document_by_entity` only writes
parts for entities with faces (`io/export/gltf/mod.rs:303-306`). Empirically: 10272 converted alone and with
10271/10284/10292/10293/PN-010331 staged in the same directory produces the **same** 3,739,000 B GLB,
89,961 triangles and 85 leaves — sibling files are ignored.

Observed xref paths in 10272 (from block records): `10271.dwg`, `PN-010331.dwg` (same directory),
`..\COMMON-PARTS\{10284,10292,10293,10088,10122,10287}.dwg`, and absolute
`H:\Shared drives\…\{1D2D_Cyklon,Overgang_Udløb,3454_overgang_Indløb_2,10019}.dwg`. The document's
`FileDependency` list is incomplete/partial (6 entries, only 3 xrefs + fonts) — **resolve from block
records, not file_dependencies**.

### 7.1 Worker-side design

1. **Resolution map from PDM:** for the DWG being converted, read its item's BOM children (item numbers)
   and their current DWG vault files; map by xref block name/basename (case-insensitive, `\`→`/`). A
   connector-supplied snapshot may carry the exact xref list later (Phase C); until then item number =
   xref block record name / basename (10271, 10284, 10292, 10293, PN-010331 all match).
2. **Staging:** worker writes the root DWG plus resolved xref files into a temporary directory that mirrors
   the expected relative layout where possible (`<stage>/<drawing>/10272.dwg`, `<stage>/COMMON-PARTS/…`);
   absolute `H:\…` paths cannot be recreated, so the converter receives an explicit
   `--xref-map <json>` (`{"10271":"/stage/…/10271.dwg", …}`) keyed by block name/basename. CLI contract:
   `--xref-map <json>` (preferred), `--xref-root <dir>` (fallback: basename search), `--xref-depth <n>`
   (default 1), `--xref-missing <placeholder|skip>` (default placeholder).
3. **Converter:** for each xref insert, load the mapped DWG with `DwgReader`, read its model space, apply
   the insert transform (`Insert::get_transform`), and export its entities as child parts under an instance
   node (recursive to `--xref-depth`, cycle-detected by canonical path). Handle chain for a leaf =
   `[xrefInsertHandle, childTopLevelHandle, …]`; the xref instance node itself carries
   `cascadiaHandles=[xrefInsertHandle]` and name = block name, so **depth-1 BOM join works even before
   nested geometry is expanded**. Missing file: emit a grouping node with `extras.xrefMissing=true`,
   manifest entry `polygonCount: 0` (keeps the BOM row addressable; viewer shows a selectable-but-empty
   part — Phase B checks the viewer's zero-geometry behaviour and may instead skip the mesh but keep the
   manifest row).
4. **Depth semantics:** depth 1 resolves 10272's own references (15 xref files) → full 10272 render at the
   subassembly level and all 16 BOM rows addressable. Nested xrefs exist in this tree: 10292 and 10293 each
   declare 1 xref (`--xref-depth 2` required for their internal geometry); 10271, 10284, PN-010331 declare
   none (probe). Depth is a conversion parameter, default 1, and the result reports
   `xrefDepth`, `xrefRequested`, `xrefResolved`, `xrefMissing` in `cadMetadata`/logs.
5. **Stability/joins:** xref target changes are a different DWG set for the converter (re-conversion picks
   them up); handle chains are stable for the same bytes of root+targets. Snapshot rows from the root
   drawing are joined by root-level handles; rows of child items belong to those items' own snapshots
   (cross-item BOM matching stays item-level in PDM).

### 7.2 Coverage table (10272)

| scope                          | rows addressable                                              | geometry                                                                                       |
| ------------------------------ | ------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| current native path (no xrefs) | 0/8 BOM rows + 0/3 extra rows                                 | 85 local solids only; 15 xref instances missing                                                |
| depth 1, xrefs resolved        | 16/16 paths (8 BOM rows incl. 10290 local, 3 extra xref rows) | 10272 local solids + 15 resolved child drawings as instance nodes (child model-space geometry) |
| depth 2                        | + 10292/10293 internal xref levels                            | full render for this tree                                                                      |

### 7.1 Implemented map/depth/missing semantics (Phase B2)

- Worker (`conversion.ts`): for `operation === 'dwg'` it reads the item's latest `*bom.json` vault
  file (10272: `c0d44d52…`, 8 rows / 16 paths / 14 xref records), stages each `xrefs[]` record whose
  `targetItemNumber` resolves to an item with a current DWG into `<temp>/xrefs/` mirrored by the
  drawing's relative path (`COMMON-PARTS/...`, `abs/<basename>` for absolute paths never recreated),
  verifies the snapshot `sha256` (mismatch = warning, current DWG staged), and writes
  `<temp>/xref-map.json`. Without a snapshot it falls back to the item's BOM children
  (`item_relationships`, type `BOM`) by item number. Nothing is written to the vault; the temp dir is
  removed by the existing janitor. Depth comes from `CAD_DWG_XREF_DEPTH` (default 1, cap 4).
- Converter (`src/xref.rs`): `--xref-map <json>` (keys: raw path, normalized path, basename, block
  name, item number, all case-insensitive), `--xref-root <dir>` fallback for relative paths,
  `--xref-depth 1..4`, `--xref-missing placeholder|skip`. Breadth-first loading up to depth, one
  `CadDocument` per canonical path (shared targets reused), max 64 documents.
- Expansion: for an xref INSERT with a target, the staged drawing's model space is walked with the
  composed insert transform; leaves get chains `[xrefInsertHandle, targetEntityHandle, …leaf]`. For
  an xref with no target: a **placeholder grouping node** (`extras.xrefMissing=true`) with a manifest
  entry `{handles:[insertHandle], polygonCount:0, xrefMissing:true}` — the conversion still completes;
  `--xref-missing skip` omits it instead. At the depth limit: `xrefDepthTruncated=true` on the
  placeholder/manifest entry.
- Counters in the converter report and worker log: `xrefDepth`, `xrefDocuments`, `xrefResolved`,
  `xrefMissing`, `xrefUnresolved`, `xrefPlaceholders`, `xrefDepthTruncated`,
  `xrefDepthTruncatedInstances`, `xrefSkipped`; worker staging counters: `xrefRecords`, `xrefStaged`,
  `xrefUnresolved`, `xrefReadFailed`, `xrefShaMismatch`, `xrefStagedBytes`. Missing xrefs are
  warnings, never job failures.

## 8. Snapshot payload and PDM-side contract (no schema migration)

Payload `bom-structure.json` (schemaVersion 1), produced by the connector at check-in, uploaded as a
sibling derivative of the DWG in the same item (`<dwgOriginalFileName>.bom.json`, mime `application/json`,
category `cad_model`, latest version):

```jsonc
{
  "schemaVersion": 1,
  "source": "bricscad-brx",
  "sourceFileSha256": "<dwg sha256>",
  "dwgFileName": "10272.dwg",
  "generatedAt": "…",
  "columns": ["Number", "Component", "Quantity", "Level"],
  "rows": [
    {
      "rowKey": "r0",
      "number": "10271",
      "name": "10271",
      "quantity": "1",
      "level": "1",
      "parentRowKey": null,
      "paths": [["499"]],
      "childRowKeys": [],
    },
  ],
}
```

- **Storage without migration:** normal `vault_files` row; nothing new in the schema (fallback if an extra
  file cannot be uploaded: `vault_files.metadata` jsonb on the DWG row).
- **Resolve at read (recommended):** `CadModelNodeService.listNodes` recomputes the identity on
  every read — read the item's latest snapshot and resolve each manifest node by its DWG `handles`
  chain. A native DWG model (snapshot present) has exactly two identity steps: the chain joins the
  node to a snapshot row, and that row's exact `itemNumber` joins the row to at most one BOM
  candidate. Order: **manual > handle > bom > unmatched** for a native model, with **no name
  fallback** (a name is a display label); a handle-less model (no snapshot: STEP/OCCT, legacy GLB)
  keeps **manual > name(auto) > unmatched**. No writes/migration; BOM edits are picked up next read.
  (Optional later materialisation into `cad_model_node_links` keyed by `(assemblyMasterId,nodeKey)`
  if performance requires it.)
- **`/cad-nodes`** gains optional `handles: string[]`, `resolution: "handle"` and (Phase E)
  `resolution: "bom"` with a row-derived `part` plus the matched row echoed as `bomRow`; absent
  snapshot → current behaviour unchanged (STEP/legacy paths unaffected).
- **10272 depth story:** the 16 paths are all depth-1 handles in 10272.dwg. 10271's own children are inside
  10271 (a separate item/model with its own snapshot); 10272's BOM rows are exactly the five item edges
  plus extra xref rows shown in §6.5. Quantity is per row (`10292` ×5 → 5 paths/handles); no child content
  is returned by this BOM calculator (`getRowChildContent` empty, `childrenRows=0`), so hierarchy comes
  from the PDM item edges, not from BOM child content — the matcher already resolves BOM candidates to any
  depth.
- **Unmatched rule:** nodes without a row stay visible and selectable, `part:null, resolution:"unmatched"`.
  Never coerce by count/name; in particular a native node whose chain joins no row does not fall back to
  a name match.

## 8.1 Read-side handle join (Phase C implementation notes)

`CadModelNodeService.listNodes` now resolves native DWG nodes through the
item's latest BOM structure snapshot instead of the name matcher:

- **Snapshot lookup:** any vault file on the same item whose lower-cased name
  ends `bom.json` (the server dot-sanitises `10272.dwg.bom.json` to
  `10272_dwg_bom.json`), latest by `uploadedAt`, `deletedAt IS NULL`. The blob
  is read through the storage adapter and parsed with a tolerant schemaVersion 1
  parser (`parseBomSnapshot` in monorepo `cascadia-commons/src/vault/cad-nodes.ts`);
  malformed/absent → `null` → the previous name behaviour exactly (STEP/OCCT
  untouched, no snapshot read at all unless the manifest entries have
  `handles`). Parsed snapshots are cached in-process by file id + version +
  content hash; nothing is written.
- **Join rule:** a snapshot row path is a **prefix** of the node's `handles`
  chain (`["499"]` joins `["499","4B0","2519"]`); the longest matching prefix
  wins; two different rows tying at that depth is ambiguous → unmatched. A row
  joins all nodes whose chains it prefixes, so quantity is naturally
  `row ↔ N instance nodes`.
- **Row → BOM candidate — exact item number only:** `matchSnapshotRow` compares
  the row's `itemNumber` (normalised with `normalizeCadName`, the same
  normalisation as the candidates' `normalizedNumber`) against the assembly's
  existing `bomCandidates`. Exactly one match resolves the row to that
  candidate (`resolution:"handle"`). No `itemNumber`, no matching candidate, or
  **more than one** candidate with that number all resolve to null, and the row
  becomes a **virtual part** at `resolution:"bom"` — see 8.1.1. The row's
  `name` and `number` cells are display cells and are never compared to
  candidates on this path.
- **Resolution order:** manual override > handle > bom > unmatched for a native
  DWG model (snapshot present); manual override > name(auto) > unmatched for a
  handle-less model (no snapshot). `resolution: "handle"` is the Phase C wire
  value, `resolution: "bom"` the Phase E one, `handles` is echoed on each node
  (`CadModelNode`), and `excluded`/`manual` outrank both paths.
- Tests: monorepo `cascadia-commons/src/vault/cad-nodes-handles.test.ts` (parser
  tolerance, normalisation, prefix join, longest-prefix, ambiguity) covers the
  virtual-part matrix (8.1.1): a joined row with no candidate or no item number
  -> `bom` + row-derived part + echo, a joined row whose exact item number
  matches exactly one candidate -> `handle`, an item number matching two
  candidates -> `bom` row (never a coin flip), a native node whose chain joins
  no row or a node without handles -> `unmatched` without any name fallback,
  manual/excluded precedence, and the unchanged name/path matcher for a model
  with no snapshot. The rules were extracted from the service into
  `resolveNodePart` so they run without a database; DB-backed integration tests
  still need the repository's isolated test database (`TEST_DATABASE_URL`).

### 8.1.1 Row-derived virtual parts (Phase E)

The native DWG BOM snapshot carries rows the PDM has no item for: a local
solid's row, a subassembly whose item was never linked. Phase C left the nodes
of such a row `unmatched`; Phase E makes the row itself the part.

**Identity rule (matching tightened, 2026-12-08).** A native DWG model is one
whose BOM structure snapshot exists. On that path a node is only ever a PDM item
through unique identity: the DWG handle chain joins the node to one snapshot
row, and that row's **exact item number** joins the row to at most one BOM
candidate. Names are display labels and are not used to match. Concretely:

- chain joins a row and the row's `itemNumber` normalises to exactly one
  candidate -> `handle`;
- chain joins a row but the row has no `itemNumber`, no candidate matches it, or
  more than one candidate matches it -> `bom`, the row itself (its own virtual
  identity) — never a name-guessed item, and never a coin flip;
- chain joins no row, or the node has no chain -> `unmatched`. There is no name
  fallback for a native node: the drawing has already had its say, and a label
  cannot turn an absent/ambiguous identity into a confident one.

Name matching survives only for handle-less models (STEP/OCCT and GLBs written
without a DWG BOM snapshot), which have no unique identity to offer; that path
yields `auto` and is unchanged.

- **Wire shape:** `resolution: "bom"`; `part: { kind: "bomRow", name, displayName, number,
quantity?, rowKey?, class?, cadLine?, source?, properties?, itemNumber?, itemName? }` — no
  `itemId`/`masterId`/`revision` is invented, so nothing can navigate to an item that does not
  exist. `part.name` and `part.displayName` are the same row-derived label (below); the raw row
  name stays in the echo. The matched row is echoed on the node as
  `bomRow: { rowKey?, number, name, displayName, quantity?, class?, cadLine?, source?, properties?,
itemNumber?, itemName? }` so a client renders the label/number/quantity and explains it without
  re-reading the snapshot. Only the joined nodes carry the echo (10 of 224 on 10272), and the
  property map is the CAD line's own cells, so the additive payload stays small.
- **Additive snapshot row fields (connector 1.3.30, schemaVersion 1 unchanged):** `class`
  (`"local" | "library" | "xref"`), `cadLine`, `source`, `properties` (string map: `Size`,
  `Length`, `LengthUnit`, `Type`, `Material`, …), `itemNumber`, `itemName`. All are optional: a
  snapshot older than 1.3.30 parses exactly as before, keeps `class: undefined`, and the label
  falls back to the row name. The parser drops malformed additive cells (non-string property
  values, unknown class) instead of losing the row.
- **Display label (row identity → part tree):** the viewer labels a virtual part by
  `displayName`, not by the generic CAD_BOM line name a repeated line shares (`ISO 657-SQ PIPE`).
  The rule is the pure `bomRowDisplayName(row)` in `cascadia-commons/src/vault/cad-nodes.ts`:
  - **Base.**
    - `class:"local"`: if the trimmed row name starts with a bare standard-family token —
      `^(ISO|EN|DIN|ANSI|ASTM|JIS|BS|NF|UNI)\b`, case-insensitive (`ISO`, `ISO 657-SQ PIPE`,
      `EN 10217-7`) — the name is a designation, so the base is `properties.Size` normalised
      (uppercase, whitespace removed, `X`/`×` folded to `x`, a trailing `.0` dropped per dimension
      token: `SHS80 X 80 X 4.0` → `SHS80x80x4`; a real decimal such as `3.2` survives). Otherwise the
      row name is the CAD component name and is the base (`SHS-CF-80x80x4`, `Pipe-EN-10217-7-88.9x2`,
      `L-EN-10056-1-80x80x8`, `Elbow-EN-10253-4-90-DN80x2`). A generic row with no `Size` falls back
      to the row name.
    - `class:"library"`: the PDM `itemNumber`, then `itemName`, then the row name. Displaying the
      PDM identity does **not** create a link: the row still resolves to `bom` (no item id on the
      wire) unless its exact `itemNumber` normalises to exactly one candidate, in which case the
      node is `handle`. The label is a label; the link is only ever the identity match.
    - `class:"xref"`, a missing class, or any unknown class: the row's own name (then number) as
      before — 10272's xref rows are item numbers (`10271`, `10292`, …), and an old snapshot is not
      guessed at.
  - **Length suffixes — profiles and pipes only.** Only a row that is a profile or pipe carries the cut
    length; a bolt/nut/washer/flange already encodes it in its item number (`M5x10`, `DN80x2`) and stays
    plain. A row qualifies when (1) it has a property whose key contains `ProfileLength`
    (case-insensitive — exactly what the STD-LIB profiles/pipes expose as their per-instance length), or
    (2) `properties.Category` is `Profiles` (case-insensitive — a profile CAD line whose length key is
    the plain `Length`), or (3) it is a **local** row whose base used the generic-standard-name → `Size`
    fallback (10271's `ISO 657-…` rows are profile/pipe rows with only `Size`/`Length`/`LengthUnit`).
    For a qualified row append **every numeric property whose key contains `Length`** (case-insensitive),
    **excluding** keys ending in `Unit`, as `-L<value>` in stable property order — so a qualified row
    can carry `ProfileLength` and `Length` both. The value is the raw cell normalised only for zero
    padding (`10.000000` → `10`, `1928.0` → `1928`), never converted or recomputed. The unit comes from
    the matching `<key>Unit` property and is appended only when it is not the implicit millimetre
    (`-L1.928m`); a `*Unit` key is never appended itself. One suffix per distinct value.
  - Examples — local rows: 10271 `ISO 657-SQ PIPE` + Size `SHS80 X 80 X 4.0` + Length `3500` →
    `SHS80x80x4-L3500`; `ISO 657-RECT PIPE` + `RHS80 X 40 X 4.0` + `1928` → `RHS80x40x4-L1928`;
    PN-010328 `SHS-CF-80x80x4` + `ProfileLength: 500` → `SHS-CF-80x80x4-L500`;
    `L-EN-10056-1-80x80x8` + `1250` → `L-EN-10056-1-80x80x8-L1250`;
    `Pipe-EN-10217-7-88.9x2` + `1000` → `Pipe-EN-10217-7-88.9x2-L1000`; `Elbow-EN-10253-4-90-DN80x2`,
    `Tee-…`, `10290` keep their component name. Library rows: the item number is the base; a library
    profile would append its length, while PN-010328's bolts (`ButtonHead-ISO-7380-1-M5x10`),
    collar, nuts, washers and U-bolt stay plain.
  - `displayName` is a display label only: `rowKey`/`number`/`quantity` stay the row identity and
    the tree's uniform-merge key stays the row key, so two BOM lines that happen to display the
    same designation remain two rows.
- **Rule order:** manual > handle > bom > unmatched for a native DWG model; the
  virtual part is the fallback inside the join step — a joined row resolves to
  one BOM candidate as `handle` only when its exact item number matches exactly
  one, and to `bom` otherwise. A recorded `manual` link overrides a `bom` node
  exactly as it overrides any other; a recorded `excluded` still wins over the
  row. Handle-less models keep manual > name(auto) > unmatched.
- **Unchanged surfaces:** STEP/OCCT models have no `handles`, so no snapshot is
  read and their `auto`/`unmatched` behaviour is what it was (the name/path
  matcher is their identity). For a native model a node whose chain joins no row
  reports `unmatched` with `part: null` and is never name-matched; the ambiguous
  cases (no row, ambiguous chain, no/duplicate item number) stay visible as
  such rather than becoming a confidently wrong item.
- **Viewer behaviour (Phase E, labels since the row-identity change):** the part
  tree shows a virtual part by its row-derived `displayName` (a designation such
  as `SHS80x80x4-L3500`, or the PDM item name/number of a library row) with its
  quantity and a small `BOM` badge; the raw CAD line name and the CAD line
  properties stay searchable, and a leaf/merged row's title carries the raw name
  when it differs. It offers no item navigation for a virtual part (there is no
  detail page); right-click "Link to a part..." still works and records a manual
  link. Local `Solid3D#...` leaves with no part are collected under one collapsed
  `Local solids (n)` root; resolved component groups sort above that bucket at
  every level, and the tree opens collapsed. Uniform anonymous chains merge to
  one row labelled with the same display name; the merge identity stays the
  snapshot row key. Picking/highlighting is unchanged: it addresses nodes by
  `nodeKey` from the GLB `cascadiaNodeKey` extra, which a virtual part keeps.

### 8.2 Cross-domain Phase C tasks

| owner               | task                                                                                                                                                                                                                                      | acceptance                                                                                                                                                    |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| connector           | additive `NativeBomRow` fields: `rowEntities` chains (`AcDbFullSubentPath` → handle text) + row hierarchy; emit/upload `bom-structure.json` beside the DWG with DWG sha256; trace                                                         | snapshot validates for 10272 (8 rows/16 paths matching the Lead ground truth), 10271 (10 rows/34 paths), flat `getRowChildContent` recorded; no UI regression |
| PDM                 | snapshot lookup, handle-chain join in `CadModelNodeService.listNodes`, manifest `handles`, `resolution:"handle"`, OpenAPI/types update, tests for 10272 (16/16), 10271 (34 matched, 13 unmatched), quantity-5 instances, missing snapshot | §6.4/6.5 matrices pass; STEP models unchanged; manual override wins; unmatched nodes safe                                                                     |
| converter (Phase B) | `cascadiaHandles` + hex `handle`, xref resolution/`--xref-map`, depth, missing placeholders, manifest                                                                                                                                     | 10272 alone vs staged: depth-1 output has 16 xref instance nodes with expected handles and resolved geometry; 10271 47 leaves with 34 joinable handles        |
| web                 | show resolution source, empty-node handling                                                                                                                                                                                               | picking and part panel agree with `/cad-nodes`                                                                                                                |

## 9. Phased implementation plan

| phase                                    | scope                                                                                                                                                                             | acceptance                                                                                                                                                                                 |
| ---------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **B1 — node tree + manifest (local)**    | recursion via scratch-document export (route 1), instance nodes + leaf meshes, `cascadiaHandles`, hex `handle`, frame root scale 1000 only, `cadMetadata.nodes` on the job result | 10271: nested tree, 34 BOM-joinable handles + 13 unmatched local solids; 3 no-face inserts documented; viewer renders; STEP path untouched                                                 |
| **B2 — xref resolution**                 | `--xref-map/--xref-root/--xref-depth/--xref-missing`, worker staging from item BOM files, cycle detection, missing-xref placeholders, metadata/log counters                       | 10272 depth 1: 16/16 expected handles appear as nodes with resolved child geometry; alone-vs-staged difference quantified; 10292/10293 depth-2 probe; conversion time/memory within limits |
| **C — snapshot + handle join + picking** | §8 contract + §8.1 cross-domain tasks                                                                                                                                             | 10272 `/cad-nodes` 16/16 `resolution:"handle"`; 10271 34 matched + 13 unmatched; quantity/instance/unmatched/manual matrices; no migration                                                 |
| **D — STL from DWG**                     | STL from native triangles converted back to CAD Z-up millimetres; API stops forcing glb-only for DWG                                                                              | STL bbox mm == DWG bbox; triangle count matches GLB; request matrix; STEP unchanged                                                                                                        |
| **E — thumbnail + frame polish**         | offscreen render (acadrust `wgpu` `render` feature feasibility) or documented null-thumbnail fallback; native-vs-OCCT revision overlay/frame checks                               | thumbnail non-null or fallback documented; revision compare aligned; multi-DWG frame sample                                                                                                |

Workstream re-scoping (2026-12-08): phase **D** (STL) was dropped by the user,
and the deployed phase **E** became row-derived virtual parts (8.1.1) plus the
viewer/tree changes listed there, not the thumbnail/frame polish in the row
above. The table itself is kept as the Phase A plan.

## 10. One-folder layout (split-ready packaging)

The split-ready package shipped with this document. In the Cascadia-App monorepo it
is `cascadia-workers-dwg/`; after the split the directory below is the repository
root (see `docs/SPLIT.md`).

```
<converter root>/
  Cargo.toml, Cargo.lock     # acadrust pinned `=0.6.9` in both
  src/main.rs                # CLI: convert (+ --dump-structure probe, --version)
  src/structure.rs           # block/insert walk, node tree, manifest, handle chains
  src/xref.rs                # xref resolution/mapping/depth
  Dockerfile                 # build context = this directory (the split repo root)
  docker-compose.yml         # standalone CLI composition, no monorepo dependency
  .dockerignore
  build.sh, test.sh          # docker build / smoke conversion helpers
  scripts/verify_output.py   # GLB + sidecar validator used by test.sh
  .github/workflows/build.yml
  docs/native-dwg-node-contract.md   # this document
  docs/node-manifest-schema.md       # <stem>.nodes.json sidecar schema v1
  docs/consumer-integration.md       # how the Cascadia-App monorepo consumes the binary
  docs/SPLIT.md                      # git subtree split + remote/registry checklist
  README.md
  THIRD-PARTY-NOTICES.md, licenses/acadrust-0.6.9/
```

The shipped `docker-compose.yml` is a **CLI one-shot** composition: it reads a
drawing and writes GLB + sidecars, and it does not talk to PostgreSQL, RabbitMQ or
the vault. A queue-consuming service wrapper is future work for the split; the
service sketch below is kept as the shape that wrapper would take, not as something
this image already implements.

Thin Cascadia-side adapters a split would replace (OCCT/STEP path untouched):
monorepo `cascadia-workers-job/src/handlers/conversion.ts` (DWG branch only), its Dockerfile Rust stage,
monorepo `cascadia-api/src/jobs/definitions/conversion/dwg.ts` + `server/routes/files.ts` (gate/format forcing),
monorepo `cascadia-workers-job/src/handlers/glb-nodes.ts` (frame/manifest consumer), monorepo `cascadia-commons/src/vault/
cad-nodes.ts` + `CadModelNodeService.ts` (handle resolution types), deploy compose/env entries
(`CAD_DWG_CONVERTER`), monorepo `docs/deployment/cad-converter.md` (DWG section). A split ships crate+contract+
compose as its own repo/image and replaces the worker branch with a service client (or vendored binary),
like the OCCT WASM release is consumed today. Example service sketch:

```yaml
services:
  dwg-converter:
    build: { context: ., dockerfile: Dockerfile }
    environment:
      DATABASE_URL: ${DATABASE_URL}
      RABBITMQ_URL: ${RABBITMQ_URL}
      VAULT_ROOT: /app/vault
      DWG_XREF_DEPTH: '1'
    volumes:
      - vault:/app/vault
```

## 11. Risks / open questions

1. Recursive export has no public per-block API; scratch-document route must be prototyped (handle
   fidelity, colours, cost).
2. Xref resolution is a new converter subsystem (staging, map, depth, cycles, missing files); 10272 needs
   depth 1 for its BOM and render, depth 2 for 10292/10293 internal geometry.
3. Xref handle join is per root-level instance; child-item handles belong to the child drawing's own
   snapshot — cross-item BOM matching stays item-level.
4. Empty-geometry nodes (no-face inserts, missing xrefs) need a viewer/`/cad-nodes` convention; Phase B
   decides zero-polygon manifest rows vs skipped nodes — never guessed parts either way.
5. BOM absence: DWGs without a snapshot keep today's flat behaviour; no invented structure.
6. Performance: recursive + xref expansion multiplies tessellation; must stay inside the worker's
   deadline/memory projection (benchmark 10272 + 10271 + one large local drawing).
7. Frame contract depends on acadrust baking Y-up metres (pinned by Cargo.lock); guard with bbox/overlay
   acceptance.
8. 10272's `FileDependency` is incomplete; always resolve xrefs from block records + PDM map.

## 12. Evidence files (`%TEMP%\CascadiaPdm\agents\pdm-deploy-2612\phase-a-structure\`)

`acadrust-src/` (crate), `probe-repo*.tar.gz` build trees, `probe-build.log`-derived outputs on the VM,
`run-10272.out.txt`, `analysis-10272-10271.out.txt`, `list-10272-xrefs.out.txt`, `probe-run.out.txt`,
`probe-siblings.out.txt`, `summarize-4.out.txt`, `glb-inspect.out.txt`, probe JSONs (`10271.json`,
`10272.json`, `PN-010331.json`, `LooseFlange-DN450.json`, `10162.json`), GLBs (`10271-stored.glb`,
`10272-alone.glb`, `10272-with-xrefs.glb`), analysis scripts (`analyze_structure.py`, `glb_handles.py`,
`summarize_probe.py`, `list_10272_xrefs.py`), build/VM scripts (`vm-*.sh`), `glb_inspect.py`.
Heartbeat: `%TEMP%\CascadiaPdm\agents\pdm-deploy-2612.status`.

## 13. Phase B1 implementation notes (this branch)

Implemented in `src/structure.rs` (converter) and
monorepo `cascadia-workers-job/src/handlers/conversion.ts` (worker), exactly to §4:

- **Tree walk:** model space → INSERT = grouping node (name = block name, extras carry the insert
  handle and chain); block content expanded recursively; each mesh-bearing entity becomes a leaf,
  exported from a scratch `CadDocument` that keeps the source header (INSUNITS/INSBASE) and has the
  composed insert transform applied. Xref inserts (empty definition) are skipped in B1; B2
  (`src/xref.rs`) resolves them from the PDM and writes placeholder nodes with a warning when a
  referenced DWG is missing (conversion still completes).
- **Leaf extras:** `handle` (leaf handle, uppercase hex of `Handle.value()`), `cascadiaHandles`
  (top-level insert handles…leaf), `cascadiaNodeKey`, `cascadiaPartName`, `cascadiaPath`.
  Grouping nodes carry `handle`, `cascadiaHandles`, `cascadiaNodeKey`, `cascadiaPath`.
- **nodeKey:** instance path joined `/` with the existing `#2`, `#3` repeat rule; `node.name` =
  nodeKey; `cascadiaPath` keeps the raw label path.
- **Manifest sidecar:** the converter writes `<stem>.nodes.json` next to `<stem>.glb`:

  ```jsonc
  [
    {
      "nodeKey": "…",
      "name": "…",
      "path": ["…"],
      "handles": ["4B0"],
      "polygonCount": 160,
      "partName": "Solid3D#4B0",
    },
  ]
  ```

  `nodeKey/name/path/polygonCount` are the existing `CadNodeManifestEntry`; `handles` and `partName`
  are additive (optional in the worker type). The worker reads the sidecar for `operation === 'dwg'`
  and stores it as `cad_metadata.nodes` (`handles` included); the sidecar is temporary.

- **Frame:** root scale `[1000,1000,1000]`, no rotation (native vertices are Y-up metres; the axis
  swap is already baked). Leaf `extras.source` (mm, bbox_mm) is preserved by the assembler; bbox in
  millimetres is the acceptance check against `source.bbox_mm`.
- **Hex normalisation:** every handle in extras/manifest is `format!("{:X}", handle.value())` —
  uppercase, no `0x`, no leading zeros; identical to BricsCAD `AcDbHandle::getIntoAsciiBuffer` and to
  the connector's `rowEntities` handle text. No decimal/Debug forms are written on the native path.
- **Backwards compatibility:** `--flat` keeps the old single-scene export; STEP/OCCT path untouched.
  The `--dump-structure` probe mode stays.
