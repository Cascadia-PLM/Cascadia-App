# Third-party notices â€” native DWG converter

This package is part of Cascadia PLM. Cascadia's own code here is licensed
**AGPL-3.0-or-later** (SPDX headers in every source file; full text in [`LICENSE`](LICENSE)).
It statically links the Rust crates pinned in [`Cargo.lock`](Cargo.lock); those crates keep
their own licences, and nothing in this package changes them.

The built image carries this file and the licence texts below at
`/usr/share/licenses/cascadia-dwg-converter/`.

## Direct dependencies

| crate        | pinned version                                                                                                                                       | licence           | upstream                                |
| ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------- | --------------------------------------- |
| `acadrust`   | `0.6.9` (exact `=0.6.9`; **vendored patched copy** in `vendor/acadrust/` — upstream crate SHA-256 `A0DCAB7F…5FD84F`, one-file patch `EF0975D4…EEF5`) | MPL-2.0           | <https://github.com/hakanaktt/acadrust> |
| `serde_json` | `1.0.157` (lock checksum `debc07d7854b58dfc9e9b75c1ed833dbc8fa7e5a1458fc0c7e33d217567eb9cc`)                                                         | MIT OR Apache-2.0 | <https://crates.io/crates/serde_json>   |

### acadrust 0.6.9 â€” Mozilla Public License 2.0

The DWG/DXF reader and the ACIS/ASM tessellator used for the GLB export come from
`acadrust` 0.6.9. It is used **unmodified** as a Cargo dependency; the corresponding
source is the published crate release
<https://static.crates.io/crates/acadrust/acadrust-0.6.9.crate> (4,393,179 B).

- Full MPL-2.0 text: [`licenses/acadrust-0.6.9/LICENSE`](licenses/acadrust-0.6.9/LICENSE)
  (copied from the crate release; SHA-256 `9e83d639d5f01d42bd019923d48cc485155f10d20c81f6294902976fe2715fca`).
- The upstream third-party notice bundled by acadrust is copied verbatim to
  [`licenses/acadrust-0.6.9/THIRD_PARTY_NOTICES.md`](licenses/acadrust-0.6.9/THIRD_PARTY_NOTICES.md)
  (SHA-256 `1d2aefa0d656aafe286d8601a35d078ddc43bbae72bd40706e3adc8bb57aa9c2`): the DWG
  reader/writer includes code ported from **ACadSharp**, MIT, Copyright (c) 2021
  Albert Domenech; DWG layout references are the Open Design Alliance specification.
- MPL-2.0 is a file-level copyleft licence and is compatible with distributing this
  package under AGPL-3.0-or-later. acadrust's own files stay under MPL-2.0.

### serde_json 1.0.157 â€” MIT OR Apache-2.0

Used for the report and `<stem>.nodes.json` sidecar serialisation. The standard
crate licence files apply (MIT and Apache-2.0; copyright the serde developers).
The crate's canonical licence metadata is at <https://crates.io/crates/serde_json>.

## Transitive dependencies

`Cargo.lock` pins 182 package records (including platform-specific ones). Each
transitive crate keeps the licence declared in its crate registry metadata.
`cargo build --release --locked` resolves exactly that set, so the shipped binary
never contains a crate outside the lockfile.

A complete generated inventory (crate, version, licence, upstream URL) for the
release must be produced with `cargo metadata`/`cargo deny` (or `cargo license`)
before the first public release of the split repository, and shipped next to this
file. It is deliberately not reproduced by hand here: a licence that is guessed is
worse than one that is missing, and the generated inventory is a release gate, not
a packaging-time transcription.
