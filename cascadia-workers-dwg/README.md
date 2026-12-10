# Native DWG converter (`cascadia-dwg-converter`)

A small, self-contained Rust CLI that reads a DWG/DXF drawing directly through
[`acadrust`](https://crates.io/crates/acadrust) and writes a glTF binary (GLB) plus a machine-readable
node/report sidecar. It is the native DWG â†’ GLB path used by Cascadia PLM, replacing the
`DWG â†’ STEP â†’ OCCT` detour for DWG inputs. No BricsCAD and no OCCT are involved.

This directory is packaged to become its **own repository**: it carries its build, image, tests,
contracts and licence notices, and its Docker build context is this directory (the future repository
root). Nothing outside this directory is required to build or run it.

## Contents

```
Cargo.toml, Cargo.lock     # acadrust pinned `=0.6.9` in both
src/main.rs                # CLI, report/sidecar writing, --dump-structure probe, --version
src/structure.rs           # block/insert walk, node tree, handle chains, root-scale frame
src/xref.rs                # xref map/root/depth resolution, placeholders
Dockerfile                 # static-musl build + non-root runtime image
docker-compose.yml         # standalone CLI composition (no monorepo dependency)
build.sh, test.sh          # docker build / smoke conversion
scripts/verify_output.py   # GLB + sidecar validator used by test.sh
docs/native-dwg-node-contract.md   # authoritative converter â†” PDM contract
docs/node-manifest-schema.md       # <stem>.nodes.json schema v1
docs/consumer-integration.md       # how Cascadia-App consumes the binary
docs/SPLIT.md                      # git subtree split + registry checklist
THIRD-PARTY-NOTICES.md, licenses/  # third-party licence texts (acadrust =0.6.9)
```

## Build

### Native binary

Rust 1.90 is the build toolchain (the same as the Cascadia worker image). The dependency set is
pinned by `Cargo.lock`.

```bash
cargo build --release --locked
./target/release/cascadia-dwg-converter --version
```

The binary is `target/release/cascadia-dwg-converter`.

### Docker image

The Dockerfile builds a **static musl** binary in `rust:1.90-alpine` and copies it onto an
`alpine:3.22` runtime. That keeps the image small and lets the same binary be copied into another
musl image (the Cascadia jobs worker, see [`docs/consumer-integration.md`](docs/consumer-integration.md)).
The runtime runs as non-root user `dwg` (uid/gid 1000), with `/data/input` and `/data/output` as the
conventional mount points and the CLI as entrypoint.

```bash
# Standalone (context = this directory, tag defaults to cascadia/dwg-converter:dev)
docker build -t cascadia/dwg-converter:dev .
./build.sh                       # same, honours DWGCONV_VERSION
DWGCONV_VERSION=0.1.0 ./build.sh # tag + OCI version label

# Or the standalone composition
docker compose build
docker compose up                # prints `cascadia-dwg-converter 0.1.0` and exits 0
```

In the Cascadia-App monorepo the equivalent build is
`docker build -f cascadia-workers-dwg/Dockerfile cascadia-workers-dwg`; the monorepo image build
does **not** consume this Dockerfile (it builds the crate source in its own Rust stage).

### Compose

`docker-compose.yml` is standalone and has no dependency on the monorepo. It tags the image
`cascadia/dwg-converter:${DWGCONV_VERSION:-dev}`, mounts `./data:/data`, and defaults the
`dwg-converter` service to `--version` so `docker compose up` proves the image. A one-shot conversion
is the opt-in `convert` profile:

```bash
mkdir -p data/input data/output          # on Linux, owned by your user (uid 1000)
cp drawing.dwg data/input/
docker compose --profile convert run --rm convert
# -> data/output/drawing.glb, drawing.report.json, drawing.nodes.json
```

Any CLI invocation works too:

```bash
docker run --rm -v "$PWD/data:/data" cascadia/dwg-converter:dev /data/input /data/output --tolerance 0.5
```

The bind-mounted directory must be writable by uid 1000 (the image's non-root user). On a normal
Linux desktop `mkdir -p data/input data/output` as your own user is enough; Windows/macOS Docker
Desktop maps ownership automatically. An empty directory created by Docker itself is root-owned and
the converter cannot write to it.

## CLI contract

```text
cascadia-dwg-converter <input .dwg/.dxf or folder> <output folder>
    [--recursive] [--flat]
    [--tolerance <drawing units>] [--unit <INSUNITS>]
    [--xref-map <json>] [--xref-root <dir>] [--xref-depth <1-4>]
    [--xref-missing placeholder|skip]
```

| argument                | meaning                                                                                                                                |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `<input>`               | one `.dwg`/`.dxf` file, or a folder of drawings                                                                                        |
| `<output>`              | output folder; created if missing                                                                                                      |
| `--recursive`           | with a folder input, walk subfolders (mirrors the relative layout under the output folder)                                             |
| `--flat`                | write the single flattened acadrust scene instead of the recursive node tree; **no** `.nodes.json` sidecar and no PDM-joinable handles |
| `--tolerance <n>`       | tessellation chord tolerance in drawing units; use **0.5** for production drawings (the acadrust default is far too fine â€” see Limits) |
| `--unit <INSUNITS>`     | override the drawing's INSUNITS code for the export                                                                                    |
| `--xref-map <json>`     | map of xref path/basename/block name â†’ staged DWG file (see Xref staging)                                                              |
| `--xref-root <dir>`     | fallback root for relative xref paths when no map entry matches                                                                        |
| `--xref-depth <1-4>`    | xref recursion depth; default 1, clamped to 1â€“4                                                                                        |
| `--xref-missing <mode>` | `placeholder` (default) keeps a zero-polygon node for an unresolved xref; `skip` omits it                                              |
| `--version`, `-V`       | print `cascadia-dwg-converter <crate version>` and exit 0                                                                              |

Two probe modes are accepted as the **first** argument instead of a conversion:

```bash
cascadia-dwg-converter --dump-structure <input .dwg> <output .json>   # block/insert/ATTRIB/XDATA dump
cascadia-dwg-converter --version
```

The default route (no `--flat`) is the contract route: a recursive node tree whose mesh leaves
carry the DWG handle chains the PDM BOM joins on. `--flat` is the legacy single-scene export and is
not BOM-addressable.

Exit codes: `0` all drawings converted; `1` at least one conversion failed; `2` usage, argument or
output-path error. Progress is printed on stdout (`[i/n] ok <name> <triangles> triangles, <materials>
materials, <skipped> skipped, <fallbacks> fallbacks, <ms> ms`, then `k of n drawings converted`);
failures go to stderr.

## Outputs

For `<input>`/`<stem>.dwg`, `<output>` receives:

| file                 | when                   | contents                                                                                                         |
| -------------------- | ---------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `<stem>.glb`         | always (default route) | glTF 2.0 binary; scene root applies the canonical frame                                                          |
| `<stem>.report.json` | always                 | mode, counters, frame, triangle/material/skip/fallback counts, xref counters, status, milliseconds               |
| `<stem>.nodes.json`  | default route only     | node manifest for `cad_metadata.nodes`; schema in [`docs/node-manifest-schema.md`](docs/node-manifest-schema.md) |

A folder input mirrors its relative layout under the output folder; a single-file input writes
`<stem>.glb` directly in the output folder. The GLB is written once and never rewritten by the
worker for the native path (unlike the OCCT route).

The report is the source of the counters the worker logs; the `xref*` counters are listed in
[Counters](#counters) and described in the contract (Â§7.1, Â§13).

## Frame and orientation contract

- acadrust exports vertices in **glTF Y-up metres** (drawing `(x,y,z)` is written as `(x,z,âˆ’y)`).
- The converter adds a uniform root scale of **1000** to the GLB scene root and **no rotation**,
  so the stored model is in the canonical Cascadia frame: CAD-authored coordinates in
  **millimetres**, Y-up.
- Leaf extras carry the source `bbox_mm`; the verification checks that root-scale Ã— vertex bounds
  reproduces it. The axis swap is already baked into the vertices, so adding the OCCT-frame rotation
  would tip the model. Consumers that need CAD Z-up millimetres (for example an STL writer) must
  convert back explicitly.

`--dump-structure` and `--flat` are probe/legacy routes, not the stored frame contract.

## Xref staging (PDM resolves, converter reads)

The converter never reads the network or the PDM vault. The PDM resolves the drawing's external
references and **stages the target DWGs** into a temporary directory, then passes
`--xref-map <json>` (and/or `--xref-root`) so the converter reads only local files:

- `--xref-map` accepts `{"<key>": "<absolute staged file>", ...}` or
  `{"root": "<dir>", "map": {...}}`. Keys are matched case-insensitively against the raw xref path,
  its normalised (`\`â†’`/`) form, the basename, the block name and `<block>.dwg`, so a Windows path
  only needs its basename mapped.
- `--xref-root` is the fallback for relative paths only (basename/normalised path joined to the
  root); absolute paths (`H:\â€¦`) are never resolved against it.
- `--xref-depth` defaults to 1 (the drawing's own references); nested references need depth 2. Up
  to 64 documents are loaded per conversion, shared targets are loaded once, and deeper/cyclic
  references are marked truncated instead of followed.
- An xref that cannot be resolved is **not a failure**: the conversion still completes with a
  grouping node `extras.xrefMissing=true` (or `xrefDepthTruncated=true` at the depth limit) and a
  manifest entry with `polygonCount: 0`, so the BOM row stays addressable. `--xref-missing skip`
  omits the placeholder instead (counted as `xrefSkipped`).
- Leaf handle chains of resolved xrefs start at the xref insert handle, e.g. `["499","4B0","2519"]`;
  the xref instance node itself carries `cascadiaHandles=[<insert handle>]`, so a depth-1 BOM join
  works before nested geometry is expanded.

In the Cascadia worker the staged map is written to the job's temporary directory
(`xrefs/` + `xref-map.json`) from the item's BOM snapshot / item edges; missing or stale targets are
warnings, never job failures. See [`docs/consumer-integration.md`](docs/consumer-integration.md).

## Counters

The report (and the worker log) carry:

| counter                                               | meaning                                                                                |
| ----------------------------------------------------- | -------------------------------------------------------------------------------------- |
| `triangle_count`, `materials`, `skipped`, `fallbacks` | export totals                                                                          |
| `nodes`, `leaves`, `groups`                           | node-tree totals (default route)                                                       |
| `xrefDepth`, `xrefDocuments`                          | requested depth and documents loaded                                                   |
| `xrefResolved`, `xrefMissing`, `xrefUnresolved`       | resolved targets / unresolved block occurrences / unresolved map entries               |
| `xrefPlaceholders`, `xrefSkipped`                     | placeholder nodes written / omitted by `--xref-missing skip`                           |
| `xrefDepthTruncated`, `xrefDepthTruncatedInstances`   | depth-limit hits (documents / instance nodes)                                          |
| `frame`                                               | `{scale: 1000, rotation: null, source: "acrust Y-up metres"}` (sic, historical string) |
| `status`, `milliseconds`, `file`                      | per-input result                                                                       |

## Versioning and consumption

- The crate version lives in `Cargo.toml` (`version = "0.1.0"`) and is printed by `--version`; it is
  independent of the image tag.
- **`DWGCONV_VERSION`** is the packaging version: `build.sh`, `docker compose` and the Dockerfile's
  `org.opencontainers.image.version` label all read it (default `dev`). Release images are tagged
  `cascadia/dwg-converter:<DWGCONV_VERSION>` and, once a registry is chosen, pinned by digest.
- Today Cascadia's `cascadia-workers-job/Dockerfile` compiles the crate's source in its own
  static-musl stage and installs the binary at `/app/dwg-converter`
  (`DWG_CONVERTER_PATH`); the worker's `conversion.ts` invokes it and stores `<stem>.nodes.json` as
  `cad_metadata.nodes`. The worker never uses this Dockerfile.
- After the split, the monorepo can replace that Rust stage with
  `COPY --from=cascadia/dwg-converter:<pinned tag> /usr/local/bin/cascadia-dwg-converter /app/dwg-converter`
  (same static binary, no source build) or run the image as a service. The sidecar, frame, xref and
  pointer/`--version` contracts above do not change. Details and the exact pinning rule:
  [`docs/consumer-integration.md`](docs/consumer-integration.md).

## Licence and third-party notices

Cascadia's code here is **AGPL-3.0-or-later** (SPDX headers in every source file; full text in
[`LICENSE`](LICENSE)). The binary statically links `acadrust =0.6.9` (**MPL-2.0**, used unmodified),
its bundled ACadSharp MIT notice, and `serde_json` (MIT OR Apache-2.0); `Cargo.lock` pins the exact
dependency set. The MPL-2.0 text and acadrust's own third-party notice ship in
[`licenses/acadrust-0.6.9/`](licenses/acadrust-0.6.9/), with the summary in
[`THIRD-PARTY-NOTICES.md`](THIRD-PARTY-NOTICES.md); the runtime image carries them under
`/usr/share/licenses/cascadia-dwg-converter/`. A generated full transitive-licence inventory is a
release gate for the public split repository (`cargo metadata`/`cargo deny`), not hand-written.

## Repository split

`docs/SPLIT.md` has the full checklist. The short form, from the Cascadia-App repository root:

```bash
git subtree split --prefix=cascadia-workers-dwg -b split/cascadia-workers-dwg
git ls-tree --name-only split/cascadia-workers-dwg | sort   # inspect the tree first
git remote add dwg-converter git@github.com:Cascadia-PLM/cascadia-dwg-converter.git
git push -u dwg-converter split/cascadia-workers-dwg:main
```

The GitHub repository creation (empty repository, private first) and the push require the Lead/user;
this package does not create or push anything. After the split, the monorepo consumer switches to the
published image as described in [`docs/consumer-integration.md`](docs/consumer-integration.md).

## Limits and known gaps

- **Tolerance matters.** Always pass `--tolerance 0.5` (drawing units) for production drawings; the
  acadrust default tessellation produced 139 MB GLBs and hit the worker's 300 s timeout on structural
  drawings in the 2026-11 benchmark (`docs/development/native-dwg-conversion.md` in the monorepo and
  `research/dwg-benchmark/REPORT.md` outside it). The native path is fast when the tolerance is set
  (36/36 files, 27.5 s vs 189 s for OCCT in that benchmark).
- `--flat` deliberately has no node sidecar and no BOM-joinable handles.
- Unresolved xrefs are placeholders (`polygonCount: 0`) until the PDM stages a target; the viewer
  shows a selectable-but-empty part.
- The xref depth cap is 4 and the document cap is 64 per conversion; deeper or larger graphs are
  truncated and counted, never silently expanded.
- STL export and thumbnail generation are not part of this binary (the 2026-12 workstream dropped
  STL for the native path; the GLB is the only output, plus the report/sidecar).
- Insert blocks with no 3D faces produce no leaf node (documented, not guessed) â€” they remain
  visible in the BOM snapshot but have no glTF mesh.

## Verification

- `test.sh <drawing>` runs a conversion through the image and then `scripts/verify_output.py`,
  which checks the GLB container, the millimetre frame (root scale 1000, no rotation), the report
  status/triangle count and the manifest shape (unique `nodeKey`, uppercase-hex `handles`, polygon
  sum equals triangles, leaf count).
- The 2026-12 acceptance reference for the 10271 drawing: 47 manifest entries (34 chains of length 2,
  13 of length 1), 7,560 triangles, 47 materials, 422,868-byte GLB. It is the basis of the B1/B2
  acceptance in the contract (Â§13) and was reproduced when this packaging change was verified
  (the only source change is `--version`; the conversion path is untouched).

## Related documents

- [`docs/native-dwg-node-contract.md`](docs/native-dwg-node-contract.md) â€” authoritative
  converter â†” PDM contract (node/manifest shape, handle join, xref semantics, frame, counters).
- [`docs/node-manifest-schema.md`](docs/node-manifest-schema.md) â€” `<stem>.nodes.json` schema v1.
- [`docs/consumer-integration.md`](docs/consumer-integration.md) â€” how Cascadia-App consumes the
  binary today and after the split.
- [`docs/SPLIT.md`](docs/SPLIT.md) â€” repository split steps.

## Upstream acadrust and regression checks (0.2.0)

The converter pins the merged upstream acadrust at git revision `3814f46096cb1b82b27675c93f5439165d7a4ef4` (MPL-2.0, <https://github.com/hakanaktt/acadrust>): the tee trimmed-cone fix and the U-bolt torus half-band fix are upstream, so there is no vendored copy and no `[patch.crates-io]`. Rotationally symmetric surfaces (torus/cone) additionally carry signed normals, and every GLB gets a triangle-winding repair pass (`src/winding.rs`) before it is written: weld by exact f32 position bits, BFS-orient triangles per component, orient components outward by signed volume (area-weighted-normal fallback for open shells), rewrite indices and area-weighted normals in place. Triangle/vertex counts, the JSON chunk, node hierarchy, extras and materials are unchanged; report JSON gains a `winding` object. The regression script asserts a DN80x50 tee at **3,305 triangles** (<=3 welded open edges), the layer colours (layer 0 `#DFDFDF`, `STD_PARTS_THREAD_ZONE` `#00BFFF`) and that winding did not change triangle counts.
