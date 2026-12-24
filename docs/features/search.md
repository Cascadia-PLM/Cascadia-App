# Search

Cascadia PLM provides a layered search system that ranges from a global
enterprise search bar to type-specific, server-side filtered grids. All search
operations respect the user's program memberships and design access, so results
never leak data across permission boundaries.

---

## Enterprise Search

The enterprise search bar lives in the top navigation and is accessible from any
page via **Cmd+K** (macOS) or **Ctrl+K** (Windows/Linux).

When you type at least two characters the bar fires a debounced request to the
enterprise search API, which fans out in parallel across every registered item
type you may read (Part, Document, ChangeOrder, Requirement, Task, TestPlan,
TestCase, Issue, etc.). Results are grouped by type and rendered in a dropdown
with keyboard navigation (arrow keys + Enter).

Each result displays:

- Item number (monospace)
- Name
- Lifecycle state badge
- Originating design code and name (when searching across designs)

Selecting a result navigates directly to the item detail page.

### How It Works

1. The client calls `GET /api/v1/enterprise-search?q=<query>&limit=20`.
2. The server resolves which item types the current user may read, and which
   designs they can access (from their program memberships plus any
   Library-type designs).
3. For each readable item type, `ItemService.searchByItemNumber()` is called
   concurrently, scoped to the accessible designs.
4. Results are enriched with design metadata (design code, design name) before
   being returned.

### Access Scoping

Two independent gates apply, the same pair the results grid enforces.

**Item type (RBAC).** Only types the user holds `read` on are searched. A
withheld type contributes no group at all — not an empty one — and a user with
no read grants gets an empty `results`.

**Design (program membership).** Within a readable type, only items from designs
the user can access come back:

- Designs belonging to programs the user is a member of
- Designs with `designType = 'Library'` (e.g., the Standard Library)

Items in designs outside the user's program memberships are excluded.

---

## How Text Is Matched

Enterprise search, its results page, the item pickers and the item listing pages
match text by one rule, `itemTextCondition()` in
`cascadia-api/src/items/services/item-text-search.ts`. It covers the **item
number and the name** and ignores case. Descriptions and other fields are not
searched.

- **Every word typed must start a word of the number or the name**, in any order.
  `socket m5` finds "M5×16mm Socket Head Cap Screw"; `ocket` does not.
- **A size matches however it is written.** `M5x16`, `M5×16`, `M5*16` and
  `M5 x 16` all find each other.
- **Punctuation is part of the text.** An item number such as `AB.100/2` is found
  as it is typed, and so is `PUC-1510` from its digits alone, `1510`.
- **One or two characters match anywhere** in the number or the name. The
  enterprise search bar and the pickers start at two.
- **A term with no letter or digit in it matches nothing**, not everything.

Behind it is the PostgreSQL full-text index `idx_items_fts`. PostgreSQL splits
stored text into words by its own rules, so a typed word is handed over whole for
it to split the same way, never cleaned up first.

Views inside one design are the exception: they match the text as a plain
substring. See [VersionResolver Filtering](#versionresolver-filtering).

---

## Type-Specific Search

Each item listing page (Parts, Documents, Requirements, etc.) uses the
`GET /api/v1/items` endpoint with the `itemType` parameter. This provides
richer filtering than the enterprise search bar and is backed by
`ItemSearchService.search()`.

### Search Criteria

The following criteria can be combined in a single request:

| Parameter           | Type           | Description                                             |
| ------------------- | -------------- | ------------------------------------------------------- |
| `query`             | string         | Text to find in `itemNumber` and `name`                 |
| `state`             | string         | Exact lifecycle state match (e.g., `Draft`, `Released`) |
| `createdBy`         | UUID           | Filter to items created by a specific user              |
| `designId`          | UUID           | Restrict to a single design                             |
| `designIds`         | UUID[]         | Restrict to multiple designs (cross-design search)      |
| `currentOnly`       | boolean        | Only return `isCurrent=true` items (default: `true`)    |
| `definitionsOnly`   | boolean        | Exclude usage items, show only definitions              |
| `includeUsageCount` | boolean        | Include count of usages for each definition             |
| `globalSearch`      | string         | The same as `query`; both apply when both are given     |
| `columnFilters`     | object         | Column-level filters (see below)                        |
| `sortField`         | string         | Column to sort by                                       |
| `sortDirection`     | `asc` / `desc` | Sort direction                                          |
| `limit`             | number         | Page size (default: 50)                                 |
| `offset`            | number         | Pagination offset                                       |

### Global Search

Text is matched against `itemNumber` and `name` as described in
[How Text Is Matched](#how-text-is-matched). The two endpoints name the parameter
differently:

```
GET /api/v1/items?itemType=Part&search=motor
GET /api/v1/items/search?itemType=Part&query=motor
```

Both return any Part with a word starting with "motor" in its item number or name.
`GET /api/v1/items` also takes it as `globalSearch`, which is what the listing
pages send.

### Column Filters

Column filters allow fine-grained filtering on individual fields. Three filter
modes are supported:

**Text filter** -- string value, performs ILIKE `%value%`:

```json
{ "columnFilters": { "name": "bracket" } }
```

**Multi-select filter** -- array of exact values, performs SQL `IN`:

```json
{ "columnFilters": { "state": ["Draft", "In Review"] } }
```

**Range filter** -- object with `min` and/or `max`, performs `>=` / `<=`:

```json
{ "columnFilters": { "weight": { "min": 0.5, "max": 10 } } }
```

#### Filterable Columns

Base item columns available for all types:

| Column       | Filter Modes       |
| ------------ | ------------------ |
| `itemNumber` | text               |
| `name`       | text               |
| `state`      | text, multi-select |
| `revision`   | text               |

Part-specific columns:

| Column         | Filter Modes       |
| -------------- | ------------------ |
| `description`  | text               |
| `partType`     | text, multi-select |
| `material`     | text               |
| `weight`       | range              |
| `cost`         | range              |
| `leadTimeDays` | range              |

> **Note:** Column filter support for Document, Requirement, Task, ChangeOrder,
> and other types is recognized in the `hasTypeSpecificFilters` method but the
> `buildColumnFilterCondition` method currently only maps Part-specific columns.
> See the [issues log](../issues/search-and-reporting.md) for details.

### Server-Side Sorting

Pass `sortField` and `sortDirection` to sort results at the database level:

```
GET /api/v1/items/search?itemType=Part&sortField=cost&sortDirection=desc&limit=25
```

Sortable fields for all types: `itemNumber`, `name`, `state`, `revision`,
`createdAt`, `modifiedAt`.

Additional sort fields for Parts: `description`, `partType`, `material`,
`weight`, `cost`, `leadTimeDays`.

When no sort is specified, results default to `createdAt` descending.

### Pagination

All search endpoints support offset-based pagination:

```
GET /api/v1/items/search?itemType=Part&limit=25&offset=50
```

The response includes:

```json
{
  "data": {
    "items": [...],
    "total": 142
  }
}
```

The `total` field reflects the full count matching the current filters, so the
UI can calculate page count and render pagination controls. The DataGrid
component supports both client-side and server-side pagination modes.

---

## Autocomplete Search

The autocomplete endpoint is used by dialogs that need to link items -- for
example, the Affected Items Manager on change orders, the Add Part to Design
dialog, and the BOM child picker.

```
GET /api/v1/items/search?q=MTR-001&types=Part,Document&limit=10
```

This calls `ItemSearchService.searchByItemNumber()` which:

- Requires at least 2 characters in the query
- Matches `itemNumber` and `name` as in [How Text Is Matched](#how-text-is-matched)
- Returns only `isCurrent=true` items by default
- Optionally filters by item types and design IDs
- Enriches each result with type-specific data
- Results ordered by `itemNumber`

### Design Scope

The `designScope` query parameter controls which designs are searched:

| Value       | Behavior                                                         |
| ----------- | ---------------------------------------------------------------- |
| `current`   | Only the design specified by `contextDesignId`                   |
| `library`   | Every library design: the Standard Library and user-created ones |
| `all`       | All designs accessible to the user                               |
| _(omitted)_ | No design filter applied                                         |

An explicit `designIds` parameter (comma-separated UUIDs) overrides the scope.

A requested scope that resolves to no designs matches nothing rather than
falling back to an unfiltered search — so `library` on an instance with no
library at all, or `all` for a user in no program, returns no results.

---

## Design Metadata Enrichment

Search results are enriched with design metadata when returned through the API:

```json
{
  "id": "abc-123",
  "itemNumber": "PRT-001",
  "name": "Motor Bracket",
  "designCode": "WIDGET",
  "designName": "Widget Assembly",
  "isExternal": false
}
```

The `isExternal` flag is `true` when the item belongs to a design different from
the `contextDesignId` parameter, which the UI uses to visually distinguish items
from other designs.

---

## VersionResolver Filtering

For design-scoped views (the structure tab, BOM trees, ECO affected item lists),
filtering is handled by `VersionResolver.applyFilters()` rather than
`ItemSearchService`. This method operates on an in-memory item list that has
already been resolved for a specific branch, commit, or tag.

It supports the same filter vocabulary:

- `itemType` -- exact type match
- `state` -- exact state match
- `search` / `globalSearch` -- case-insensitive substring match on
  `itemNumber` and `name`
- `columnFilters` -- text, multi-select, and range filters
- `limit` / `offset` -- pagination
- `sortField` / `sortDirection` -- sorting
- `includeDeleted` -- whether to include soft-deleted items

---

## Search API Reference

### `GET /api/v1/enterprise-search`

Cross-type search for the navigation bar.

| Parameter | Required | Description                               |
| --------- | -------- | ----------------------------------------- |
| `q`       | yes      | Search query (minimum 1 character)        |
| `limit`   | no       | Max results per type, 1-100 (default: 50) |

**Response:**

```json
{
  "data": {
    "results": [
      {
        "itemType": "Part",
        "label": "Parts",
        "icon": "Package",
        "items": [...],
        "total": 3
      },
      {
        "itemType": "Document",
        "label": "Documents",
        "icon": "FileText",
        "items": [...],
        "total": 1
      }
    ]
  }
}
```

### `GET /api/v1/items/search`

Type-specific search with full filtering, sorting, and pagination.

**Autocomplete mode** (when `q` is present):

| Parameter         | Required | Description                      |
| ----------------- | -------- | -------------------------------- |
| `q`               | yes      | Search text (min 2 chars)        |
| `types`           | no       | Comma-separated item types       |
| `limit`           | no       | Max results (default: 50)        |
| `designScope`     | no       | `current`, `all`, or `library`   |
| `contextDesignId` | no       | Design UUID for scope/enrichment |
| `designIds`       | no       | Comma-separated design UUIDs     |
| `branchId`        | no       | List this branch's drafts too    |

**Full search mode** (when `q` is absent):

| Parameter         | Required | Description                      |
| ----------------- | -------- | -------------------------------- |
| `itemType`        | yes      | Item type to search              |
| `query`           | no       | Search query                     |
| `state`           | no       | Lifecycle state filter           |
| `limit`           | no       | Page size (default: 50)          |
| `designScope`     | no       | `current`, `all`, or `library`   |
| `contextDesignId` | no       | Design UUID for scope/enrichment |
| `designIds`       | no       | Comma-separated design UUIDs     |
| `branchId`        | no       | List this branch's drafts too    |
