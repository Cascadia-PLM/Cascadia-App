# Native DWG node manifest (`<stem>.nodes.json`) — schema v1

Written by `cascadia-dwg-converter` next to `<stem>.glb` for every non-`--flat`
conversion. The jobs worker reads it for `operation === 'dwg'` and stores it as
`vault_files.cad_metadata.nodes`; the sidecar itself is temporary. It is the
bridge between the native GLB's node tree and the PDM BOM join (see
`native-dwg-node-contract.md`, sections 4 and 13, in this folder).

## Shape

```jsonc
[
  {
    "nodeKey": "10271/*U35", // instance path, '/' joined, `#2` on repeats
    "name": "10271/*U35", // glTF node name = nodeKey
    "path": ["10271", "*U35"], // raw instance path (labels, no #n suffix)
    "handles": ["1200", "4B0"], // DWG handle chain: top-level insert … leaf
    "polygonCount": 160, // triangles in this leaf
    "partName": "Solid3D#4B0", // authored label (presentation only)
  },
]
```

Only mesh-bearing leaf nodes appear; grouping nodes (INSERT occurrences) are in
the GLB but not in the manifest.

## Field contract

| field          | type     | meaning                                                                                                                                               |
| -------------- | -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `nodeKey`      | string   | unique instance key; equals the glTF node `name` and `extras.cascadiaNodeKey`                                                                         |
| `name`         | string   | same as `nodeKey` (kept for the existing `CadNodeManifestEntry` shape)                                                                                |
| `path`         | string[] | raw instance path from the scene root; repeated siblings are distinguished only by `nodeKey`'s `#n`                                                   |
| `handles`      | string[] | **join key**: DWG handles from the top-level entity down to the leaf; length 1 for model-space geometry, longer for geometry inside block occurrences |
| `polygonCount` | number   | leaf triangle count from the converter report                                                                                                         |
| `partName`     | string?  | authored label for display/fallback matching; never used for identity by the handle join                                                              |

## Handle normalisation (hard rule)

Every handle is **uppercase hexadecimal without `0x` and without leading
zeros** — `format!("{:X}", handle.value())` from acadrust, identical to
BricsCAD `AcDbHandle::getIntoAsciiBuffer` text and to the connector's
`BrxBomContent::rowEntities` path ids. Example: acadrust value `1200` (decimal)
is written `"4B0"`. No decimal or `Handle(...)` debug form appears on the native
path; the old flat GLB's `extras.handle` debug text is not produced any more.

## Join semantics

A node joins a BOM row when the row's `AcDbFullSubentPath` handle chain equals
`handles` (outside-in, exact array equality). Quantity N = N paths = N chains =
N nodes. A node with no matching row is unmatched and renders without a part —
never guessed.

## Xref entries (Phase B2)

An xref that the worker could not stage (no PDM target, read failure, or the
`--xref-depth` limit) still gets a manifest entry so the BOM row stays
addressable:

```jsonc
{
  "nodeKey": "10272/3454_overgang_Indløb_3",
  "path": ["10272", "…"],
  "handles": ["2DDB3"],
  "polygonCount": 0,
  "partName": "3454_overgang_Indløb_3",
  "xrefMissing": true,
  "xrefDepthTruncated": false,
}
```

The corresponding GLB node is a grouping node (no mesh) with
`extras.xrefMissing` / `extras.xrefDepthTruncated`. Resolved xref leaves carry
chains starting at the xref insert handle, e.g. `["499", "<child>"]`; with
`--xref-missing skip` the placeholder is omitted instead and counted
(`xrefSkipped`).
