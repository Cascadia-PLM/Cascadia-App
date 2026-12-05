# CLAUDE.md — @cascadia/system-architecture

Systems engineering: the `SystemElement` and `Interface` item types, the
architecture tree and block diagram on a design, and SysML v2 exchange.
AGPL-3.0-or-later like the rest of the repository.

**Read first:** the root `CLAUDE.md`, "The extension boundary".

**Why a module and not part of core.** It is the pilot for making a feature
optional by construction instead of by flag: core contains no system
architecture, so a deployment that does not serve it has nothing to hide.
`npm run boundary:check` fails if any core file imports this package, and
core's own typecheck cannot even name `'system-architecture'` or
`'system_elements'` — those ids exist only through declaration merging here.

**Two layers, and only one is switchable.**

- **Definitions and data — always registered.** The item types, their
  numbering, lifecycles and type handlers, the three edge types
  (`DECOMPOSES`, `REALIZED_BY`, `CONNECTS`), the `system_elements` permission
  resource. A deployment that switched the module off still holds whatever was
  created while it was on, and a change order carrying a system element still
  has to release it.
- **Surface — only where the module is enabled.** The API routes are mounted
  only when `CASCADIA_DISABLED_MODULES` does not name `system-architecture`;
  switched off, they answer 404 because they do not exist. The browser
  registers its nav group and design tab tagged with the module id, and core's
  registries drop them for a session whose server says the module is off.

"Off" is therefore not "not installed". Removing the package from the
composition roots is a third state nothing tests yet: rows of its item types
would then have no handler.

**How it attaches to core.** From four composition roots in `cascadia-app/src/`:

- `modules.definitions.ts` → `defineSystemArchitecture()`
  (`src/system-architecture/definitions.ts`). **Imported first by every entry
  point**: core derives lists from the item-type, relationship and permission
  tables as its files are first evaluated, and a definition that arrives later
  is silently missing from each.
- `modules.server.ts` → `registerSystemArchitecture()` (`src/register.server.ts`):
  the data layer, then the routes if enabled. `registerModuleData()` is the
  data layer alone, for scripts.
- `modules.client.ts` → `registerSystemArchitectureClient()`
  (`src/register.client.ts`).
- `modules.schema.ts` re-exports `src/db/schema/system-architecture.ts`
  (`system_elements`, `interfaces`, `architecture_layouts`).

**What it depends on.** The `@cascadia/requirements` package
(`requires: ['requirements']` — boot refuses a configuration with requirements
off and this on), which this one imports: an element is what a requirement is
allocated to. The link runs through a registry that package owns: this module
registers an _allocation hop_ (`registerAllocationHop`), and
`RequirementsMatrixService` follows requirement → element → realizing part
without naming either. Requirements never imports this package.

**Rules that are easy to break.**

- No file here may share a relative path with a core file — `@/` searches the
  application packages first — nor with another module's. `register.server.ts`
  exists in every module package, so import it relatively, never as
  `@/register.server`.
- Scripts that read roles, item types or default lifecycles run through
  `scripts/with-modules.ts`; run bare they see core alone.
- The lifecycle ids (`…115`, `…116`) are held by existing databases. They do
  not change.

**Tests** run in their own Vitest project (`system-architecture`), whose setup
(`src/system-architecture/testing/setup.ts`) loads the definitions and the data
layer before core's setup — after Requirements' own setup, which the project
lists first. Core's suite runs without this package.

```bash
npx vitest run cascadia-system-architecture
```
