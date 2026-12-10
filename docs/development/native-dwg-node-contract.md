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

## 14. Converter dependency fixes (0.1.1)

Two validated fixes ship in the converter package 0.1.1; neither changes the node/
manifest contract:

- **Vendored patched acadrust 0.6.9** (cascadia-workers-dwg/vendor/acadrust/ via
  [patch.crates-io]): one-file src/render/tess.rs patch for trimmed periodic cone
  bands. A DN80x50 butt-weld tee now tessellates as a tee (3315 triangles, ≤3 open
  boundary edges, 102.08 cm³) instead of 895 triangles/137 open edges/54.63 cm³;
  the other ten STD-LIB parts in the validation set are byte-identical. Upstream crate
  sha256 A0DCAB7F…5FD84F, patch sha256 EF0975D4…EEF5, MPL-2.0 with upstream
  LICENSE/NOTICE kept; see endor/acadrust/PATCHES.md.
- **Layer table in the leaf scratch document** (structure.rs::export_leaf):
  scratch.layers = document.layers.clone(); makes ByLayer colours resolve in the
  structure path (STD_PARTS_THREAD_ZONE → #00BFFF, layer 0 → #DFDFDF) instead of
  falling back to white. The flat exporter was already correct and is untouched.

Regression check: cascadia-workers-dwg/scripts/check-regressions.sh`n(TEE_FIXTURE_DWG=…, optional PARTS_DIR=…; customer DWGs are never committed).

