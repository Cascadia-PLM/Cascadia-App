# UI Component Patterns

This guide covers the UI component conventions, base primitives, and common patterns used in Cascadia's React frontend.

## Technology Stack

- **Styling**: Tailwind CSS 4
- **Primitives**: Radix UI (accessible, unstyled components)
- **Forms**: TanStack Form + Zod validation
- **Tables**: TanStack Table (via DataGrid wrapper)
- **Icons**: Lucide React

## Base Components

Base UI primitives live in `cascadia-web/src/components/ui/`. These are low-level building blocks used throughout the application.

### Available Components

| Component        | File                 | Description                   |
| ---------------- | -------------------- | ----------------------------- |
| `Button`         | `Button.tsx`         | Standard button with variants |
| `Input`          | `Input.tsx`          | Text input field              |
| `Textarea`       | `Textarea.tsx`       | Multi-line text input         |
| `Select`         | `Select.tsx`         | Dropdown select (Radix)       |
| `Checkbox`       | `Checkbox.tsx`       | Checkbox (Radix)              |
| `Switch`         | `Switch.tsx`         | Toggle switch (Radix)         |
| `RadioGroup`     | `RadioGroup.tsx`     | Radio button group (Radix)    |
| `Label`          | `Label.tsx`          | Form label (Radix)            |
| `FormField`      | `FormField.tsx`      | Label + input + error wrapper |
| `Card`           | `Card.tsx`           | Content card container        |
| `Badge`          | `Badge.tsx`          | Status/label badges           |
| `Dialog`         | `Dialog.tsx`         | Modal dialog (Radix)          |
| `AlertDialog`    | `AlertDialog.tsx`    | Confirmation dialog (Radix)   |
| `Popover`        | `Popover.tsx`        | Floating popover (Radix)      |
| `Tooltip`        | `Tooltip.tsx`        | Hover tooltip (Radix)         |
| `DropdownMenu`   | `DropdownMenu.tsx`   | Dropdown menu (Radix)         |
| `ContextMenu`    | `ContextMenu.tsx`    | Right-click menu (Radix)      |
| `Tabs`           | `Tabs.tsx`           | Tab navigation (Radix)        |
| `Table`          | `Table.tsx`          | Raw HTML table primitives     |
| `DataGrid`       | `DataGrid.tsx`       | Full-featured data table      |
| `Skeleton`       | `Skeleton.tsx`       | Loading skeleton              |
| `LoadingSpinner` | `LoadingSpinner.tsx` | Spinner animation             |
| `Progress`       | `Progress.tsx`       | Progress bar (Radix)          |
| `Avatar`         | `Avatar.tsx`         | User avatar (Radix)           |

### Import Pattern

Import from the component file directly:

```typescript
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { FormField } from '@/components/ui/FormField'
import { Card, CardHeader, CardContent } from '@/components/ui/Card'
```

Or from the barrel export:

```typescript
import { Button, Input, Card } from '@/components/ui'
```

## Design tokens

Colour in the UI comes from a small set of named tokens defined in
`cascadia-web/src/styles.css`. A token is named for what it is for, has a light
value and a dark value, and switches with the theme by itself, so a component
that uses tokens needs no `dark:` variant for colour.

```tsx
// Wrong: a raw palette class, plus a second class for dark mode
<div className="bg-white text-slate-900 border-slate-300 dark:bg-slate-950 dark:text-slate-50 dark:border-slate-700" />

// Correct: tokens
<div className="bg-surface text-fg border-border-strong" />
```

| Token                                                 | Use for                                                    |
| ----------------------------------------------------- | ---------------------------------------------------------- |
| `canvas`                                              | The page behind everything                                 |
| `surface`                                             | Cards, tables, dialogs, inputs: whatever sits on the page  |
| `surface-muted`, `surface-strong`, `surface-stronger` | Hover and selected rows, chips, tracks, in rising emphasis |
| `surface-inverse` with `fg-inverse`                   | Tooltips and other dark-on-light reversals                 |
| `fg`, `fg-secondary`, `fg-muted`, `fg-subtle`         | Text, from primary down to placeholder-level               |
| `border`, `border-strong`                             | Dividers; edges of controls and cards                      |
| `accent`, `accent-hover` with `on-accent`             | The primary button and the selected state                  |
| `accent-fg`, `accent-soft`                            | Links and accent-coloured text; a tinted accent background |
| `ring`                                                | Focus rings                                                |
| `danger`, `success`, `warning` (+ `-hover`)           | Solid status fills, with `on-accent` text                  |
| `…-fg`, `…-soft`, `…-border` for each status          | Status text and icons; a tinted status panel and its edge  |
| `overlay`                                             | The scrim behind a dialog                                  |

Each works with any colour utility: `bg-surface`, `text-fg-muted`,
`border-border`, `ring-ring`, `bg-accent/50`.

Two ramps sit under the tokens: `graphite` (the neutrals) and `blueprint` (the
one accent). Components do not use the ramps directly.

**The lint rule.** Every screen is on the tokens, and `npm run lint` keeps it
that way: `local/no-raw-palette-class` (in `scripts/eslint-rules/`) reports a
class such as `bg-slate-100`, `text-red-600` or `border-amber-300` anywhere in
the web package or a module package. It covers the neutrals and the families
behind accent, danger, success and warning. Purple, violet and teal are still
allowed: they are used as categorical colours (one colour per kind of thing)
and have no token yet.

`styles.css` still points the stock `slate`, `gray` and `zinc` scales at
graphite, and `cyan` and `blue` at blueprint. That bridge carried unmigrated
screens through the change of palette; nothing in the app depends on it now.

Colours handed to a library as a literal (chart series, graph edges, the CAD
viewer) are not covered by either mechanism and are still stock values.

## The cn() Utility

Use `cn()` from `@/utils` to merge class names. It wraps `clsx` for conditional and composable class strings and `tailwind-merge`.

```typescript
import { cn } from '@/utils'

function MyComponent({ className, isActive }: Props) {
  return (
    <div className={cn(
      'rounded-lg border p-4',        // Base classes
      isActive && 'border-blue-500',    // Conditional class
      className,                        // Allow overrides from parent
    )}>
      ...
    </div>
  )
}
```

## FormField Component

`FormField` wraps a form control with a label, error message, and help text. It automatically handles accessibility attributes (`aria-invalid`, `aria-describedby`, `aria-required`):

```typescript
import { FormField } from '@/components/ui/FormField'
import { Input } from '@/components/ui/Input'

<FormField label="Part Number" required error={errors.partNumber}>
  <Input
    value={value}
    onChange={(e) => setValue(e.target.value)}
  />
</FormField>
```

## Forms with TanStack Form + Zod

### The zodValidator Wrapper

Zod v4 does not implement `StandardSchemaV1` which TanStack Form expects. Use the `zodValidator()` wrapper from `cascadia-web/src/form-validation.ts`:

```typescript
import { useForm } from '@tanstack/react-form'
import { zodValidator } from '@/form-validation'
import { partCreateSchema } from '@/api/schemas'

function PartForm({ onSubmit }: Props) {
  const form = useForm({
    defaultValues: {
      itemNumber: '',
      name: '',
      description: '',
      partType: '',
    },
    validators: {
      onSubmit: zodValidator(partCreateSchema),
    },
    onSubmit: async ({ value }) => {
      await onSubmit(value)
    },
  })

  return (
    <form onSubmit={(e) => { e.preventDefault(); form.handleSubmit() }}>
      <form.Field name="itemNumber">
        {(field) => (
          <FormField
            label="Item Number"
            required
            error={field.state.meta.errors?.[0] as string | undefined}
          >
            <Input
              value={field.state.value}
              onChange={(e) => field.handleChange(e.target.value)}
              onBlur={field.handleBlur}
            />
          </FormField>
        )}
      </form.Field>

      <Button type="submit" disabled={form.state.isSubmitting}>
        Save
      </Button>
    </form>
  )
}
```

### Getting Field Error Messages

Errors are strings, not objects. Cast them directly:

```typescript
// CORRECT
error={field.state.meta.errors?.[0] as string | undefined}

// WRONG — .message does not exist
error={field.state.meta.errors?.[0]?.message}
```

### Accessing Form State with useStore

`form.useStore()` does not exist. Import `useStore` and pass `form.store`:

```typescript
import { useForm, useStore } from '@tanstack/react-form'

const form = useForm({ ... })

// CORRECT — import useStore and pass form.store
const partType = useStore(form.store, (state) => state.values.partType)

// WRONG — form.useStore() does not exist
const partType = form.useStore((state) => state.values.partType)
```

### Helper Functions

`cascadia-web/src/form-validation.ts` exports additional helpers:

```typescript
import { zodValidator, getFieldError, hasErrors } from '@/form-validation'

// Get error for a specific field from the error array
const nameError = getFieldError(form.state.errors, 'name')

// Check if there are any validation errors
if (hasErrors(form.state.errors)) {
  // Show error summary
}
```

## DataGrid Component

`DataGrid` in `cascadia-web/src/components/ui/DataGrid.tsx` wraps TanStack Table with sorting, filtering, pagination, global search, row expansion, and context menus.

### Basic Usage

```typescript
import { DataGrid } from '@/components/ui/DataGrid'
import type { DataGridColumn } from '@/components/ui/DataGrid'

interface Part {
  id: string
  itemNumber: string
  name: string
  state: string
}

const columns: Array<DataGridColumn<Part>> = [
  {
    id: 'itemNumber',
    header: 'Item Number',
    accessorKey: 'itemNumber',
    enableSorting: true,
    meta: { width: '150px' },
  },
  {
    id: 'name',
    header: 'Name',
    accessorKey: 'name',
    enableSorting: true,
    meta: { width: '250px' },
  },
  {
    id: 'state',
    header: 'State',
    accessorKey: 'state',
    enableFiltering: true,
    filterType: 'select',
    filterOptions: [
      { label: 'Draft', value: 'Draft' },
      { label: 'Released', value: 'Released' },
    ],
  },
  {
    id: 'actions',
    header: '',
    cell: ({ row }) => (
      <Button size="sm" onClick={() => navigate(`/parts/${row.original.id}`)}>
        View
      </Button>
    ),
    meta: { width: '80px' },
  },
]

<DataGrid
  data={parts}
  columns={columns}
  getRowId={(row) => row.id}
  enablePagination
  enableSorting
  enableGlobalFilter
/>
```

### Column Configuration

The `DataGridColumn` interface:

```typescript
interface DataGridColumn<T> {
  id: string
  header: string
  accessorKey?: keyof T | string // Simple field access
  accessorFn?: (row: T) => unknown // Custom accessor
  cell?: (props) => ReactNode // Custom cell renderer
  enableSorting?: boolean
  enableFiltering?: boolean
  enableEditing?: boolean
  filterType?: 'text' | 'select' | 'multiselect' | 'range' | 'date'
  filterOptions?: Array<{ label: string; value: string }>
  filterPlaceholder?: string
  meta?: {
    align?: 'left' | 'center' | 'right'
    width?: string // CSS width value, e.g., '150px', '20%'
  }
}
```

Column widths use `meta.width` as an inline style, not `size`/`minSize`/`maxSize`.

### Column layout

A `DataGrid` given a `layoutKey` lets a person resize columns and choose which
ones show (`enableColumnLayout` turns it on or off explicitly). Dragging a header's right edge resizes
the column, double-clicking it fits the widest value on the page, and dragging
a header's label moves the column. The **Columns** menu in the toolbar hides
columns, moves them with its up and down buttons (the keyboard way to reorder)
and resets the layout. The expand column stays first and the row actions last;
a column with an empty header stays where it is declared.

`meta.width` is the starting width only. Until a column is resized the browser
lays the table out; from the first resize every column has a stated width.

The layout is kept between visits in the browser's local storage under the
`layoutKey`, so use one key per list (`parts`, `documents`, …). Small grids
inside a panel (a part's files, say) pass no key and get neither control. A column with an empty `header` (a thumbnail) can be neither
resized nor hidden. The logic lives in `DataGridLayout.tsx`.

### DataGrid Features

| Feature           | Prop                 | Description                  |
| ----------------- | -------------------- | ---------------------------- |
| Pagination        | `enablePagination`   | Client-side page controls    |
| Server pagination | `serverPagination`   | Server-side with total count |
| Sorting           | `enableSorting`      | Column header sort           |
| Global filter     | `enableGlobalFilter` | Full-text search bar         |
| Column filter     | `enableFiltering`    | Per-column filter popover    |
| Row expansion     | `enableHierarchy`    | Expandable rows (tree/BOM)   |
| Row actions       | `enableRowActions`   | Context menu on rows         |
| Row click         | `onRowClick`         | Navigate on row click        |

### Controlled State

For URL-persisted state, pass controlled props:

```typescript
const [sorting, setSorting] = useState<SortingState>([])
const [pagination, setPagination] = useState({ pageIndex: 0, pageSize: 20 })

<DataGrid
  data={parts}
  columns={columns}
  sorting={sorting}
  onSortingChange={setSorting}
  pagination={pagination}
  onPaginationChange={setPagination}
  enablePagination
  enableSorting
/>
```

## Shared Type Definitions

Export types from one source and import elsewhere. Do not duplicate interfaces:

```typescript
// CORRECT — single source of truth
// In DesignPhaseIndicator.tsx
export interface DesignStatus { ... }

// In other files
import { type DesignStatus } from '@/components/versioning/DesignPhaseIndicator'

// WRONG — duplicating types
// In FormA.tsx
interface DesignStatus { ... }
// In FormB.tsx
interface DesignStatus { ... }  // Can drift
```

## Common Patterns

### Loading States

```typescript
import { Skeleton } from '@/components/ui/Skeleton'
import { LoadingSpinner } from '@/components/ui/LoadingSpinner'

// Skeleton for layout placeholders
<Skeleton className="h-8 w-48" />

// Spinner for async operations
<LoadingSpinner size="sm" />
```

### Confirmation Dialogs

```typescript
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/AlertDialog'

<AlertDialog>
  <AlertDialogTrigger asChild>
    <Button variant="destructive">Delete</Button>
  </AlertDialogTrigger>
  <AlertDialogContent>
    <AlertDialogHeader>
      <AlertDialogTitle>Delete Part?</AlertDialogTitle>
      <AlertDialogDescription>
        This action cannot be undone.
      </AlertDialogDescription>
    </AlertDialogHeader>
    <AlertDialogFooter>
      <AlertDialogCancel>Cancel</AlertDialogCancel>
      <AlertDialogAction onClick={handleDelete}>Delete</AlertDialogAction>
    </AlertDialogFooter>
  </AlertDialogContent>
</AlertDialog>
```

### Lifecycle State Badges

State names and colours are lifecycle configuration, so components never map them in code:

```typescript
import { StateBadge } from '@/components/items/StateBadge'

<StateBadge itemType="Part" state={part.state} />
```

`StateBadge` resolves the configured display name and colour through the per-item-type lifecycle cache. For raw spans (graph nodes), `useLifecycleState(itemType, state)` returns `{ label, className }`. `FreeTransitionControl` renders the transitions a Free-lifecycle item may take from its current state; `LifecycleStateChips` draws a list page's per-state chips, which can filter the list; `useReleasedFamily(itemType, state)` answers "is this released lineage" for presentation gates (the server's `ItemEditPolicy` remains the authority); `lifecycleByItemTypeQuery` is the loader-safe query behind all of them.

## Component size, and refactor-on-touch

**New components target ~400 lines at review.** Not a lint rule — a number to
notice. Past it, ask what the file is doing twice.

A file over the line is not automatically wrong, but it needs a **named seam**:
a sentence in its header comment saying where it would split and why it has not
yet. "It is big" is not a plan; "the CAD viewer state and the field cards are
independent, split there when either grows" is.

**Touching a large file means splitting what you touch.** A PR that adds a
feature to a 1,500-line component extracts the region it is working in — not
the whole file. This is how the big ones come down: `PartDetail.tsx` went from
1,833 lines to under 1,000 by extracting the four things that were independent
of each other, and each extraction was legible on its own.

Seams worth looking for, in the order they usually pay:

1. **State with no other reader.** A dozen `useState`s that only one region
   consumes is a hook, not a component's business. Extracting the _state_
   rather than only the markup is what stops the split turning into twelve
   props down and twelve setters back up — see
   `components/parts/useCADViewerState.ts`.
2. **A mode the rest of the file does not have.** Create-only, edit-only,
   admin-only branches are usually a component the caller renders conditionally.
3. **A region with its own data.** If a block owns a query nothing else reads,
   it can own that query somewhere else. Two components reading the same query
   factory share one request — that is the layer working as designed, not a
   duplicate fetch. See
   [data-fetching.md](./data-fetching.md).
4. **Repeated field groups.** A card of `ViewEdit*` fields with its own option
   constants is a component and its constants, together.

The same rule covers mutations: a PR that rewrites a mutation handler moves it
to `useResourceMutation` (see [data-fetching.md](./data-fetching.md)). Both are
convention enforced by review, not by lint — the exceptions are too legitimate
and too varied to reach zero warnings.

## Common Pitfalls

### Zod v4 + TanStack Form

Always use `zodValidator()` wrapper. Passing a Zod schema directly does not work:

```typescript
// WRONG
validators: {
  onSubmit: myZodSchema
}

// CORRECT
validators: {
  onSubmit: zodValidator(myZodSchema)
}
```

### Error Access

Errors are strings, not objects with `.message`:

```typescript
// WRONG
error={field.state.meta.errors?.[0]?.message}

// CORRECT
error={field.state.meta.errors?.[0] as string | undefined}
```

### useStore

`form.useStore()` does not exist:

```typescript
// WRONG
const value = form.useStore((state) => state.values.fieldName)

// CORRECT
import { useStore } from '@tanstack/react-form'
const value = useStore(form.store, (state) => state.values.fieldName)
```

### Server-Only Imports in Client Code

Importing database modules in client code causes build failures. Keep database imports in `routes/api/`, services, and `*.server.ts` files only. Use `import type` when you only need the type.

### API Response Structure

API responses are wrapped in `{ data: { ... } }`. When consuming from the client:

```typescript
// CORRECT
const response = await fetch('/api/v1/parts')
const json = await response.json()
const parts = json.data?.items ?? []

// WRONG — skipping the data wrapper
const parts = json.items // undefined
```
