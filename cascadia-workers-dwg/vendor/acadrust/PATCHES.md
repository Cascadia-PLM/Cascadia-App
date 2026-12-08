# acadrust 0.6.9 (vendored, patched) — PATCHES

This directory is a **full copy of the crates.io `acadrust` 0.6.9 crate** with one
Cascadia patch applied. It is wired through `[patch.crates-io]` in
`cascadia-workers-dwg/Cargo.toml`; no other dependency is changed.

| item | value |
|---|---|
| upstream crate | `acadrust` 0.6.9, <https://crates.io/crates/acadrust/0.6.9> |
| upstream crate file | `acadrust-0.6.9.crate` (4,393,179 B), SHA-256 `A0DCAB7F550953DFF02252A0B941A47918142097D50071311135253F0C5FD84F` |
| patch file | [`../acadrust-0.6.9-tee-fix.patch`](../acadrust-0.6.9-tee-fix.patch) (8,730 B), SHA-256 `EF0975D489751B4C8F7F0A39442CA975E78E62B1A60A5F4C1A8734349C11EEF5` |
| modified file | `src/render/tess.rs` only (applies clean with `git apply -p1`) |
| licence | MPL-2.0 (upstream `LICENSE` and `THIRD_PARTY_NOTICES.md` are kept verbatim in this directory) |

## What the patch fixes

`src/render/tess.rs::facet_cone` ruled only the first two boundary rings of a
periodic band (`push_ruled(&rings[0], &rings[1], …)`). A butt-weld tee's run
faces have three loops (two end circles plus the branch intersection loop), so
the extra loop was silently dropped and the run was faceted as funnel-shaped
half-tubes. The patch decodes every loop into cone `(angle, height)` parameters,
opens the two winding end rings at a seam that misses the holes, and
triangulates the periodic band with its trim holes
(`facet_trimmed_cone_band`, new). For the EN 10253 DN80x50 tee at tolerance
0.5 mm this changes the exported mesh from 895 triangles / 137 open boundary
edges / 54.63 cm³ to 3315 triangles / 3 open edges / 102.08 cm³, and it renders
as a tee. A Monte-Carlo volume of the intended solid is 102.54 cm³ (±0.25%).

## Blast radius (validated by `acadrust-tess-1`)

13 STD-LIB parts were converted with the deployed (unpatched) image and with the
patched crate: only the three tee drawings change; the other ten are
byte-for-byte identical in triangle count, open boundary edges and signed
volume. The patch also applies to a newer acadrust git revision but that
revision was checked to carry the same `894 → 895` defect; 0.6.9 is the pinned
dependency, hence this vendored copy.

## Updating

Regenerate this directory from the pinned crate file, re-apply the patch, and
update the two digests above; `cargo build --locked` (the worker image build)
proves the vendored path resolves. The regression script
[`cascadia-workers-dwg/scripts/check-regressions.sh`](../../scripts/check-regressions.sh)
asserts the tee triangle count and the layer-colour material values.
