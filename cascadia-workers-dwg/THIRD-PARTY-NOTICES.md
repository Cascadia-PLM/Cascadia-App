# Third-party notices â€” native DWG converter

This package is part of Cascadia PLM. Cascadia's own code here is licensed
**AGPL-3.0-or-later** (SPDX headers in every source file; full text in [`LICENSE`](LICENSE)).
It statically links the Rust crates pinned in [`Cargo.lock`](Cargo.lock); those crates keep
their own licences, and nothing in this package changes them.

The built image carries this file and the licence texts below at
`/usr/share/licenses/cascadia-dwg-converter/`.

## Direct dependencies

| crate        | pinned version                                                                                                             | licence           | upstream                                |
| ------------ | -------------------------------------------------------------------------------------------------------------------------- | ----------------- | --------------------------------------- |
| `acadrust`   | `0.6.9` (git revision `3814f46096cb1b82b27675c93f5439165d7a4ef4`, features `export`) | MPL-2.0 | <https://github.com/hakanaktt/acadrust> |
| `serde_json` | `1.0.157` (lock checksum `debc07d7854b58dfc9e9b75c1ed833dbc8fa7e5a1458fc0c7e33d217567eb9cc`)                               | MIT OR Apache-2.0 | <https://crates.io/crates/serde_json>   |

### acadrust 0.6.9 (upstream git revision 3814f46096cb1b82b27675c93f5439165d7a4ef4) -- Mozilla Public License 2.0

The DWG/DXF reader and ACIS/ASM tessellator are the upstream acadrust crate, pinned by git
revision (feature branch merge of the tee trimmed-cone and torus half-band fixes). It is used
**unmodified** from <https://github.com/hakanaktt/acadrust>; no vendored copy and no
`[patch.crates-io]`. MPL-2.0 is a file-level copyleft and is compatible with distributing
this package under AGPL-3.0-or-later; acadrust's own files stay under MPL-2.0. Upstream
LICENSE/THIRD_PARTY_NOTICES apply as published in the repository at that revision.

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
