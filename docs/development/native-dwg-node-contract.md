# Native DWG node contract — moved

The authoritative contract moved into the self-contained converter package, so the split
repository carries it:

- [`cascadia-workers-dwg/docs/native-dwg-node-contract.md`](../../cascadia-workers-dwg/docs/native-dwg-node-contract.md)
- Sidecar schema: [`cascadia-workers-dwg/docs/node-manifest-schema.md`](../../cascadia-workers-dwg/docs/node-manifest-schema.md)
- Consumer integration: [`cascadia-workers-dwg/docs/consumer-integration.md`](../../cascadia-workers-dwg/docs/consumer-integration.md)

Read-side identity (native DWG = DWG handle chain + the joined row's exact item number; names are
display labels; an ambiguous or absent identity stays `bom`/`unmatched`, never a guess) is §8.1.1
of the contract. Name matching remains only for handle-less models (STEP/OCCT and GLBs without a
snapshot).

This file is a pointer only; edit the contract in the converter package. Both files are
removed from the monorepo when the split lands.

## 14. Converter dependency and tessellation fixes (0.2.0)

The converter pins the merged upstream acadrust crate at git revision
`3814f46096cb1b82b27675c93f5439165d7a4ef4` (MPL-2.0, unmodified upstream, no vendored
copy and no `[patch.crates-io]`). That revision includes the trimmed-cone third-loop
fix (tee DN80x50 now tessellates as a tee, ~3305 triangles / <=3 open boundary edges)
and the signed torus/cone normal fixes (bought-part signed volumes match the BricsCAD
STEP exports). The node/manifest contract is unchanged; see
`cascadia-workers-dwg/THIRD-PARTY-NOTICES.md`.
