# Native DWG conversion — status and next session

**Branch:** `test/native-dwg-converter`
**Last commit:** `cfb3672` (add opt-in acadrust conversion worker)
**Status:** test build only. DWG → GLB works through the jobs worker; BOM
identity and viewer integration are not finished.

## What works today

- `CAD_DWG_CONVERTER=acadrust` enables DWG conversion on the app and jobs
  worker; `off` refuses DWG requests.
- The jobs-worker image builds a static `acadrust` binary at
  `/app/dwg-converter`.
- `.dwg` files are accepted by `POST /api/v1/files/:fileId/convert`.
- The converter reads the drawing directly through the `acadrust` crate and
  writes GLB. No STEP export and no BricsCAD on this path.
- The test Unraid compose builds the jobs worker locally and defaults
  `CAD_DWG_CONVERTER=acadrust`.

Verified locally:

- app image: `cascadia-app:acadrust-test`
- jobs-worker image: `cascadia-jobs-worker:acadrust-test`
- converter runs inside the worker image
- 100 mm box: 12 triangles, exact 100 mm bbox
- TypeScript typecheck, ESLint and license checks pass

## Known gaps — work here next

### 1. BOM/node mapping

The OCCT path post-processes its GLB with
`cascadia-workers-job/src/handlers/glb-nodes.ts` and stores a
`cadMetadata.nodes` manifest. The native path does neither.

Next:

- emit unique `cascadiaNodeKey`, `cascadiaPartName`, `cascadiaPath` in node
  extras
- store the same `cadMetadata.nodes` manifest shape
- reuse the native DWG identity join (DWG handle chain + the joined row's exact
  item number) and `cad_model_node_links`; name matching is only the
  handle-less (STEP/OCCT, legacy GLB) path
- decide how block names, attributes and handles map to BOM parts

### 2. Part tree and picking

The native GLB has one root and one child per top-level DWG entity
(`Solid3D#handle`, or a block name for an insert). Nested block internals are
still flattened into their top-level parent.

Next:

- recursively expand block definitions into leaf component nodes
- match the OCCT converter's leaf granularity
- expose `/api/v1/files/:id/cad-nodes` and viewer picking
- preserve instance paths for repeated blocks

### 3. Viewer orientation/frame

The native GLB is stored as written by acadrust. It is not yet put through the
viewer's canonical frame (millimetres, Y-up root rotation). The OCCT rewrite
also handles metres → millimetres; that must not be reused blindly.

Next:

- confirm the native GLB's units and axes against the viewer contract
- add a root Z-up → Y-up rotation without scaling
- verify the item viewport and revision compare overlay

### 4. STL output from DWG

The API forces `outputFormats: ['glb']` for DWG; the worker produces no STL.

Next:

- add STL export from the native GLB or from acadrust triangles
- decide whether DWG requests for STL should be rejected explicitly
- update the conversion result and stored formats

### 5. Preview quality/limitations

The native path keeps the top-level DWG tree but does not yet provide:

- clickable component mapping
- BOM-part highlighting
- split assemblies into separately addressable parts

For now, expect the model to render without the BOM part tree.

## Benchmark reference

Corpus: 36 files from `DWGTESTFILES`, both paths at 0.5 mm deflection.

|                     | acadrust DWG→GLB | BricsCAD STEP → OCCT |
| ------------------- | ---------------: | -------------------: |
| Files               |            36/36 |                35/35 |
| Conversion          |           27.5 s |              189.0 s |
| STEP export         |                — |              355.0 s |
| End-to-end          |           27.5 s |              544.0 s |
| Peak memory (large) |           ≈96 MB |              ≈1.3 GB |
| GLB output          |          68.2 MB |              31.2 MB |

Important: the acadrust default tessellation is far too fine for production
exports. Always pass `--tolerance 0.5` (or a selected quality) to the native
converter. Default output produced 139 MB GLBs and hit the 300 s timeout on
structural drawings.

Full report: `research/dwg-benchmark/REPORT.md` outside this repository.

## How the integration is wired

- API: `cascadia-api/src/server/routes/files.ts` accepts `.dwg` only when
  `CAD_DWG_CONVERTER=acadrust`.
- Env parser: `cascadia-api/src/jobs/definitions/conversion/dwg.ts`.
- Worker: `cascadia-workers-job/src/handlers/conversion.ts` routes DWG to
  `/app/dwg-converter`, stores GLB only and skips the OCCT GLB rewrite.
- Image: `cascadia-workers-job/Dockerfile` builds the static musl binary.
- Test compose: `deploy/unraid/docker-compose.yml` builds the jobs worker
  locally and defaults `CAD_DWG_CONVERTER=acadrust`.
- Standalone converter: `cascadia-workers-dwg/`.

## Test environment notes

Conversion handler tests need a database; locally they failed because
`TEST_DATABASE_URL` was not available. TypeScript checks and the image build
passed. The next session should run the handler tests against the test
database before merging anything.

## Unraid test deployment

1. Back up
   `/boot/config/plugins/compose.manager/projects/cascadia/git.json`.
2. Change `"branch"` to `test/native-dwg-converter`.
3. Compose Manager → Pull and Redeploy. The test branch builds the app and a
   local jobs-worker image.
4. Ensure `.env` has `CAD_DWG_CONVERTER=acadrust`.
5. Upload a `.dwg` and run Convert.
6. Roll back the branch to `main` and redeploy when finished.

Expect a heavy first build: the Rust musl compile and jobs-worker image layer
take several minutes.
