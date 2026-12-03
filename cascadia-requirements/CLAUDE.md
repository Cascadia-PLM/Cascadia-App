# CLAUDE.md — @cascadia/requirements

Requirements and their verification: the `Requirement`, `TestPlan` and
`TestCase` item types, the six trace relationships, the traceability matrix,
coverage, gap analysis, requirement import, and the evidence that ties a
physical part to a requirement. AGPL-3.0-or-later like the rest of the
repository.

**Read first:** the root `CLAUDE.md`, "The extension boundary".

**Why a module and not part of core.** A deployment that does not do
requirements management should have nothing to hide: core contains no
requirement type, table, edge or screen. `npm run boundary:check` fails if a
core file imports this package, and core's own typecheck cannot name
`'requirements'` as a feature module, a permission resource or a cache
resource — those ids exist only through declaration merging here.

**Two layers, and only one is switchable.**

- **Definitions and data — always registered.** The item types, numbering,
  lifecycles and type handlers; the edge types (`SATISFIES`, `VERIFIED_BY`,
  `DERIVES_FROM`, `ALLOCATED_TO`, `VALIDATED_BY`, `Evidences`); the
  `requirements` permission resource; the import job definition; and
  everything this module contributes to core's registries (below). A
  deployment that switched the module off still holds what was created while
  it was on, and a change order carrying a requirement still has to release it.
- **Surface — only where the module is enabled.** The API routes are mounted
  only when `CASCADIA_DISABLED_MODULES` does not name `requirements`. The
  browser registers the nav group and the design tab tagged with the module
  id; a slot carries no tag, so each slot contribution asks
  `useModuleEnabled` itself.

**What it registers into core** (`src/register.server.ts`,
`src/services/thread-contributions.ts`, the type handlers):

| Core asks                                                                    | This module answers                                                                                           |
| ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| What sits in the thread's requirements and validation lanes                  | `registerThreadItemType`, `registerThreadLane`, `registerThreadCoverage`, `registerPhysicalReach`             |
| What a change to a part puts at risk                                         | `registerImpactRule` for `SATISFIES`, `VERIFIED_BY`, `VALIDATED_BY`                                           |
| What follows a `VERIFIED_BY` link or unlink                                  | `registerRelationshipEffect` — the verification rollup, in the same transaction                               |
| Which rows a work order's qualification holds                                | `registerQualificationSource` — `EvidenceService.qualificationFor`                                            |
| Search columns, report tables, SysML types, usage inheritance, clone fix-ups | `TypeHandler.filterColumns` / `reportTableNames` / `sysml` / `usageFields` / `repointClone`                   |
| How a requirement sheet is validated and sent                                | `registerImportType` in `src/requirements/definitions.ts`                                                     |
| Routes beneath core resources                                                | `registerRoutes` on `designs`, `programs`, `parts`, `items`, `import`, `physical-parts`                       |
| Cards on core pages                                                          | `registerSlot` — design header, part relationships, program overview, physical part, work-order qualification |

The lane _names_ (`requirements`, `validation`) and the wire field names of a
qualification row stay core vocabulary: the API response shapes did not change
when the code moved.

**Where it meets other optional features.**

- **MES — through a registry, with no import either way.** Gap analysis asks
  for a design's EBOM→MBOM mapping via `mbomMappingFor()`
  (`src/services/mbom-mapping.ts`); `cascadia-app/src/modules.server.ts`
  registers `MbomService.mappingFor` as the provider. With no provider, gap
  analysis reports no mapping gaps. The other direction — requirement
  satisfaction on a work order — is the qualification source above.
- **System Architecture — it imports this package.** That module declares
  `requires: ['requirements']`, registers an allocation hop
  (`registerAllocationHop`, `src/services/allocation-hops.ts`) and extends the
  ends of `ALLOCATED_TO`. This package never names it.

**Rules that are easy to break.**

- No file here may share a relative path with a core file — `@/` searches the
  application packages first — nor with another module's. `register.server.ts`
  and `register.client.ts` exist in every module package, so import them
  relatively.
- A route file here must not import a core _router_ module: that builds the
  router and reads its mount point before this module has registered into it.
  Shared helpers live in router-free files (`@/server/routes/design-context`,
  `@/server/routes/import-helpers`).
- Scripts that read roles, item types or default lifecycles run through
  `scripts/with-modules.ts`; run bare they see core alone.
- The lifecycle ids (`…105`, `…107`, `…108`) are held by existing databases.
  They do not change. Neither do the table names: moving the schema file
  minted no migration.

**Tests** run in their own Vitest project (`requirements`), whose setup
(`src/requirements/testing/setup.ts`) loads the definitions, the data layer
and the MBOM mapping provider before core's setup. The System Architecture
and design-engine projects list that setup ahead of their own. Core's suite
runs without this package, so a core test cannot create a requirement — a
test of core behaviour that needs one lives here, named
`<Subject>.requirements.test.ts`. Fixtures: `testing/lifecycles.ts`
(`seedRequirementLifecycle`), `testing/fixtures.ts` (`insertTestRequirement`).

```bash
npx vitest run cascadia-requirements
```
