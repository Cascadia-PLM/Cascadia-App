# CLAUDE.md — @cascadia/manufacturing

Manufacturing: the `WorkInstruction`, `WorkOrder`, `PhysicalPart` and `Tool`
item types, the work-order traveler and its executions, serialized units and
lots with their genealogy, the qualification rollup, and the manufacturing BOM
(deriving a Manufacturing design from an engineering one and keeping it in
step). AGPL-3.0-or-later like the rest of the repository.

**Read first:** the root `CLAUDE.md`, "The extension boundary".

**Why a module and not part of core.** A deployment that does only
engineering PLM should have nothing to hide: core contains no manufacturing
item type, table, service or screen. `npm run boundary:check` fails if a core
file imports this package, and core's own typecheck cannot name
`'manufacturing'` as a feature module, a permission resource, a cache
resource or a route mount point — those ids exist only through declaration
merging here.

**What stayed in core, on purpose.**

- The approved-manufacturer list (`manufacturer_parts`,
  `part_manufacturer_parts`) and a part's `trackingMode` — facts about a
  part, which engineering keeps whether or not anything is built here.
- `'Manufacturing'` as a value of the design-type enum. This package owns
  everything that creates or shows such a design; core knows only that the
  type belongs to a module (`FeatureModuleDef.designTypes`) and hides those
  designs when it is off.
- The work-instruction content schema
  (`@cascadia/commons/items/types/work-instruction-content`,
  `items/work-instruction-assembly`) and the tool subtype catalog
  (`@cascadia/commons/items/tool-subtypes`). Both are shared vocabulary: the
  design engine writes instruction content and plans around tool
  capabilities without importing this package.
- The wire types of a qualification row
  (`@cascadia/commons/services/types/qualification`) and of an upstream
  change (`@cascadia/commons/thread/upstream`).

**Two layers, and only one is switchable.**

- **Definitions and data — always registered** (`registerManufacturingData`).
  The item types, numbering, lifecycles, type handlers and update schemas;
  the four permission resources; the `work_order.*` events; the
  work-instruction change-alert job and extension; and every gate and hook
  below. A deployment that switched the module off still holds what was
  created while it was on. A gate registered only with the routes would not
  exist for a caller that reaches the same write another way, so none is.
- **Surface — only where the module is enabled** (`registerManufacturing`).
  The API routes are mounted only when `CASCADIA_DISABLED_MODULES` does not
  name `manufacturing`, and Tool enrichment is offered only then. The browser
  registers the nav group, the part tab and the setup step tagged with the
  module id; a slot carries no tag, so each slot contribution asks
  `useModuleEnabled` itself.

**What it registers into core** (`src/register.server.ts` and the files it
calls):

| Core asks                                                      | This module answers                                                                                                     |
| -------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| Who may reach an item that has no design of its own            | `registerItemAccessRule` for WorkOrder and PhysicalPart — the by-id gate and the list predicate as one rule             |
| What a create request needs before it is written               | `registerItemCreatePreparer` — a work instruction borrows its output part's design                                      |
| What gates or follows a Free-lifecycle transition              | `registerFreeTransitionHook` — the traveler gates a work order's completion; `completedAt` is stamped on the way in     |
| Who hears that a change order merged into a design             | `registerMergedDesignObserver` — derived MBOMs get an upstream change to accept or defer                                |
| Which keys of a read are computed, not stored                  | `registerComputedReadKeys('WorkInstruction', ['steps'])`                                                                |
| What sits in the thread's manufacturing and physical lanes     | `registerThreadItemType`, `registerThreadLane`, `registerThreadDesignType`, `registerThreadDerivation`, coverage        |
| Which derived edges the item graph draws                       | `registerGraphEdgeSource`, `registerGraphPinnedSourceEdgeTypes` (`Consumes`, `Produces`)                                |
| What a change to an engineering item puts at risk              | `registerImpactRule` for `EBOM_SOURCE`                                                                                  |
| Which item types the enrich endpoint can fill from a page      | `registerEnrichableItemType('Tool', …)`                                                                                 |
| Search columns                                                 | `TypeHandler.filterColumns`                                                                                             |
| Routes beneath core resources                                  | `registerRoutes` on `api-root` and `parts`                                                                              |
| Tabs, steps and cards on core pages (`src/register.client.ts`) | `registerPartTab`, `registerSetupStep`, `registerSlot` — design header and banners, the part configurator's MBOM action |

The lane _names_ (`manufacturing`, `physical`) stay core vocabulary: the API
response shapes did not change when the code moved.

**A mount point of its own.** `/api/v1/physical-parts` is this module's
router _and_ somewhere another module adds routes. The package declares the
mount point (`src/server/mount-points.ts`, merged into
`PackageRouteMountPoints`) and registers its router lazily, so contributions
registered after this module are still there when the router is built.

**Where it meets other optional features — never by import.**

- **Requirements.** Two registries, each owned by the side that asks, joined
  in `cascadia-app/src/modules.server.ts`: this package's
  `registerQualificationSource` (what a work order's output is judged
  against) is handed `EvidenceService.qualificationFor`, and Requirements'
  `registerMbomMapping` is handed `MbomService.mappingFor`. The evidence
  routes under `/physical-parts/:id` are Requirements' router, mounted by the
  app on this package's mount point with this package's permissions. In the
  browser the slots `physical-part-sections` and
  `work-order-qualification-sections` are declared here
  (`src/ui/manufacturing-slots.ts`) and filled by the app.
- **Design engine.** It asks for the shop's equipment through its own
  `registerToolLibrary`; the app hands it `ToolLibraryService`. It writes
  work instructions when the type is available
  (`isItemTypeAvailable('WorkInstruction')`) through `ItemService`, like any
  other client, and skips its Work Instructions stage otherwise.

**Rules that are easy to break.**

- No file here may share a relative path with a core file — `@/` searches the
  application packages first — nor with another module's. `register.server.ts`
  and `register.client.ts` exist in every module package, so import them
  relatively.
- This package's tables are not in core's Drizzle client: there is no
  `db.query.workOrders`. Use `db.select().from(…)` and import tables from
  `@/db/schema/{manufacturing,work-orders,upstream-changes}`.
- A route file here must not import a core _router_ module: that builds the
  router and reads its mount point before this module has registered into it.
- The extension id `core.wi-change-alerts` keys an event-log cursor in
  existing databases. It does not change, and neither do the lifecycle ids
  (`…109`, `…111`, `…113`, `…114`) or the table names: moving the schema
  files minted no migration.

**Tests** run in their own Vitest project (`manufacturing`), whose setup
(`src/manufacturing/testing/setup.ts`) loads the definitions and the data
layer before core's setup. Core's suite runs without this package, so a core
test cannot create a work order — a test of core behaviour that needs one
lives here, named `<Subject>.manufacturing.test.ts`. A test that needs
Requirements as well lives in `cascadia-app/src/integration/`, whose project
registers and joins every module. Fixtures: `testing/lifecycles.ts`
(`seedWorkOrderLifecycle`).

```bash
npx vitest run cascadia-manufacturing
```
