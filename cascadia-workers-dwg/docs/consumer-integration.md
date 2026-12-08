# Consumer integration — how Cascadia-App uses the native DWG converter

This document records the exact way the Cascadia-App monorepo consumes
`cascadia-dwg-converter` today, which parts of the interface the consumer depends on, and the
minimal change a repository/registry split requires. It is written so the consumer side can be
reviewed without reading the converter source.

The authoritative converter ↔ PDM contract is
[`native-dwg-node-contract.md`](native-dwg-node-contract.md); this file only describes the wiring.

## 1. Today: source build inside the jobs worker image

The converter is **not** consumed as a published image today. The monorepo builds the crate source
in the jobs-worker Dockerfile and installs the binary next to the OCCT WASM assets:

- `cascadia-workers-job/Dockerfile`, stage **4b "Native DWG converter (test branch)"**:
  ```dockerfile
  FROM docker.io/library/rust:1.90-alpine AS dwg-converter
  RUN apk add --no-cache musl-dev && rustup target add x86_64-unknown-linux-musl
  WORKDIR /src
  COPY cascadia-workers-dwg/Cargo.toml cascadia-workers-dwg/Cargo.lock ./
  COPY cascadia-workers-dwg/src ./src
  RUN cargo build --release --locked --target x86_64-unknown-linux-musl
  ```
  The paths are monorepo-root relative because the jobs-worker build context is the repository
  root. This stage does not use `cascadia-workers-dwg/Dockerfile`.
- Production stage:
  ```dockerfile
  COPY --from=dwg-converter /src/target/x86_64-unknown-linux-musl/release/cascadia-dwg-converter /app/dwg-converter
  ENV DWG_CONVERTER_PATH=/app/dwg-converter
  ```
- The production worker image is Alpine/musl, which is why the binary is built static musl.

## 2. Worker invocation (`cascadia-workers-job/src/handlers/conversion.ts`)

For a DWG conversion (`operation === 'dwg'`), the handler:

1. Retrieves the source DWG from the vault through the storage adapter and writes it to the job's
   temporary directory as `input.dwg`.
2. Stages xrefs (§3) and builds the converter argument list:
   ```text
   <temp>/input.dwg <temp> --tolerance <deflectionMm> --xref-depth <depth> [--xref-map <temp>/xref-map.json]
   ```
   - `deflectionMm` comes from the request's mesh quality mapping; production DWG requests use
     `0.5` drawing units (the same value the OCCT path uses as a millimetre deflection).
   - `depth` comes from `CAD_DWG_XREF_DEPTH` (default `1`, clamped to 1–4) or the staging result.
   - `DWG_CONVERTER_PATH` defaults to `/app/dwg-converter`.
   - The child process runs with the job deadline (`JOB_TIMEOUT`, image default `300000` ms) and a
     64 MiB stdout/stderr buffer. A non-zero exit or timeout fails the job with
     `acadrust conversion failed: …`.
3. Reads `<temp>/input.glb`, `<temp>/input.report.json` and — for this route — **`<temp>/input.nodes.json`**.
4. Stores the GLB in the vault (`cad_model`, `model/gltf-binary`) with metadata:
   - `cad_metadata.software = "acadrust 0.6.9"` (constant `DWG_CONVERTER_VERSION`),
   - `cad_metadata.polygonCount`, `cad_metadata.hasColors` (read from the GLB JSON, not the report),
   - `cad_metadata.nodes` = the parsed `<stem>.nodes.json` array (the worker's
     `CadNodeManifestEntry[]`, including the additive `handles`/`partName` members).
5. Stores the GLB **exactly as written**; for DWG it does **not** run the OCCT glb rewrite
   (`glb-nodes.ts`). The native GLB is already in the canonical millimetre frame (root scale 1000,
   no rotation, Y-up), so no frame rewrite is applied.
6. Reports `parts = nodes.length`, `polygonCount`, `conversionTimeMs`; sets the GLB as the item's
   primary model.
7. The `<stem>.report.json` and `<stem>.nodes.json` files are temporary and are deleted with the
   job's temporary directory; only the GLB and its `cad_metadata` persist.

The worker reads the **report** for xref counters only (`xrefDepth`, `xrefDocuments`,
`xrefResolved`, `xrefMissing`, `xrefUnresolved`, `xrefPlaceholders`, `xrefDepthTruncated`,
`xrefDepthTruncatedInstances`, `xrefSkipped`) and logs them; missing xrefs are warnings, never job
failures.

## 3. Xref staging (PDM-side, not converter-side)

All external references come from the PDM; the converter never reads a network drive or the vault.
`stageXrefs()` in the worker:

1. Reads the item's latest `*bom.json` vault file (the connector-produced BOM snapshot; for 10272:
   8 rows / 16 entity paths / 14 xref records) and takes its `xrefs[]` records. Without a snapshot
   it falls back to the item's BOM children (`item_relationships`, type `BOM`) by item number.
2. For each record: resolves `targetItemNumber` (or the basename number) to an item, picks that
   item's current `.dwg` vault file, reads it through the storage adapter, verifies the snapshot
   `sha256` (a mismatch is a logged warning; the current DWG is staged anyway), and copies it into
   `<temp>/xrefs/` mirrored by the drawing's relative path (`COMMON-PARTS/…`; absolute Windows paths
   become `abs/<basename>`).
3. Writes `<temp>/xref-map.json` keyed by the xref path/basename/block name and passes it as
   `--xref-map`.
4. Counters logged: `xrefRecords`, `xrefStaged`, `xrefUnresolved`, `xrefReadFailed`,
   `xrefShaMismatch`, `xrefStagedBytes`. Nothing is written to the vault; the temporary directory is
   removed by the existing job janitor.

## 4. Interface the consumer depends on (do not change without the contract)

| surface      | what the worker relies on                                                                                                                                                                                               |
| ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| CLI          | positional `<input> <outputDir>`; `--tolerance`, `--xref-depth`, `--xref-map`; exit `0` = all converted, non-zero = failure; stdout format not parsed                                                                   |
| output names | exactly `<stem>.glb`, `<stem>.report.json`, `<stem>.nodes.json` in the output directory; for the worker the stem is `input`                                                                                             |
| GLB          | valid glTF 2.0 binary; stored bytes unmodified; canonical frame (root scale 1000, no rotation)                                                                                                                          |
| sidecar      | JSON array; each entry `nodeKey` (unique, equals glTF node name/`cascadiaNodeKey`), `name`, `path`, `handles` (uppercase hex, outside-in chain), `polygonCount`, optional `partName`/`xrefMissing`/`xrefDepthTruncated` |
| report       | `status`, `mode`, `triangle_count`, `materials`, `frame`, and the xref counters listed above                                                                                                                            |
| xref map     | case-insensitive keys covering raw path, normalised path, basename, block name; values are absolute paths to staged files                                                                                               |
| frame        | root scale 1000, no rotation; `extras.source.bbox_mm` in drawing millimetres                                                                                                                                            |

The consumer does not call `--flat`, `--dump-structure` or `--version` today; `--flat` is probe-only,
and `--version` exists for packaging/CI (added with the split-ready packaging; it does not affect
conversion).

## 5. What changes when the converter moves to its own repo/registry image

Recommended: **vendor the published binary**, keep the worker code untouched.

1. Publish `cascadia/dwg-converter:<DWGCONV_VERSION>` (registry TBD: GHCR under `Cascadia-PLM` or
   Docker Hub) and pin the tag **and digest** in the monorepo.
2. Replace jobs-worker Dockerfile stage 4b with a stage that pulls the published image:
   ```dockerfile
   FROM ghcr.io/cascadia-plm/cascadia-dwg-converter:<pinned-tag> AS dwg-converter
   # ... production stage:
   COPY --from=dwg-converter /usr/local/bin/cascadia-dwg-converter /app/dwg-converter
   ENV DWG_CONVERTER_PATH=/app/dwg-converter
   ```
   The converter image's runtime is Alpine and the binary is static musl, so the copied binary runs
   unchanged in the Alpine jobs-worker image (do **not** copy from a glibc-only build). A private
   registry needs build-time auth for the monorepo build.
3. Bump `DWG_CONVERTER_VERSION` in `conversion.ts` if the crate version changes; it is only display
   metadata (`cad_metadata.software`), but it must not lie. `--version` on the pinned image is the
   cheap check.
4. Keep the source-build stage available behind a documented rollback until the published image has
   passed the acceptance checks below; do not run both paths at once (the worker binary path is a
   single `DWG_CONVERTER_PATH`).

Alternative (larger change, not recommended for the first switch): run the converter image as a
queue-consuming service and make `conversion.ts` call it over HTTP. That moves the staging/contract
logic out of the worker and needs the sidecar/storage interface reworked; it is a separate project,
not a packaging step.

The split repository's `docker-compose.yml` is a **CLI-only** composition; it is not a service
wrapper for the queue.

## 6. Acceptance checks for the consumer switch

Run against the pinned image (the same checks the packaging verification uses):

1. `docker run --rm <image> --version` prints the expected crate version.
2. 10271 smoke: exit 0; GLB parses; 47 manifest entries (34 chains of length 2, 13 of length 1);
   7,560 triangles; 47 materials; root scale `[1000,1000,1000]` and no root rotation; `extras.handle`
   and `extras.cascadiaHandles` are uppercase hex.
3. 10272 depth-1 smoke with staged xrefs: all 16 expected top-level handles present as nodes,
   12 missing placeholders, nested chains `[xref insert, child top-level, leaf]` — the B2 acceptance
   in the contract (§7.2, §13).
4. A worker job (not just the binary) stores the GLB with `cad_metadata.nodes` populated and the
   viewer part tree resolves handles (`resolution: "handle"`), with STEP/OCCT models unchanged.
5. Keep the `:rollback` image tag policy the deployment rules require; record the image digest next
   to the deployed worker image revision.

## 7. Operational limits

| limit                          | value / source                                                           |
| ------------------------------ | ------------------------------------------------------------------------ |
| converter process timeout      | job deadline, image default `JOB_TIMEOUT=300000` ms                      |
| converter stdout/stderr buffer | 64 MiB in the worker `execFile` call                                     |
| xref depth                     | default 1, `CAD_DWG_XREF_DEPTH` clamped 1–4                              |
| xref documents per conversion  | 64 (converter), shared targets reused                                    |
| tessellation tolerance         | use `0.5` drawing units; the default is too fine for structural drawings |
| DWG output formats             | GLB only (the API forces `glb` for DWG; no STL from this binary)         |
