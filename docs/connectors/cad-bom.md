# The `CAD_BOM` Attribute

A CAD assembly drawing contains two kinds of line: parts that are Cascadia items and parts that are not. The first kind already has a home — a `BOM` relationship edge on the assembly item. The second kind does not. There is no item to point an edge at, and creating one just to hold a name would consume an item number for something that will never be released.

`CAD_BOM` is that home. It is a JSON attribute on the assembly item in which a CAD connector reports its **local parts** — components that exist in the drawing but not in the PDM. The attribute is part of the item's existing `attributes` map, so the contract adds no database schema, no API route and no new item type. Local parts are data on the assembly, not items, and not relationship edges.

The contract is CAD-neutral: it names the fields any connector can read from a drawing, not the API of one CAD system. The BricsCAD connector is the reference implementation (see [Reference implementation](#reference-implementation)); a connector for another CAD system fills the same fields from its own drawing walk.

## Why

- **Cascadia items are the source of truth, but a local part is not an item.** It has no part number, no revision, no state and no life cycle. Inventing a virtual item to represent it would give it all of those, and the number is consumed forever.
- **Virtual items would hide the real name.** The drawing calls the part `Flange-EN-1092-1-DN80-PN16`; an item's display name is the PDM name. The name a workshop reads on the drawing must survive into the BOM.
- **Resolved parts already have the right representation.** When an XREF resolves a drawing component to an existing item, the assembly-to-item relationship is a normal `BOM` edge with quantity and reference designator. Nothing about that changes.
- **The connector must not invent PDM data.** It is a client: it reports what the drawing says. Creating items, item numbers or revisions on its own would make the drawing the authority for PDM identity, which it is not.

None of this needs a schema or API change. `attributes` is already a free-form JSON column on every item, and the item update API already writes it.

## The contract

The attribute is named `CAD_BOM`. Its value is an array of rows:

```json
{
  "CAD_BOM": [
    {
      "Line": "1",
      "CadName": "Pipe-DN80",
      "Quantity": "2",
      "Type": "Pipe",
      "Properties": {
        "Size": "DN80",
        "Thickness": "3.6",
        "Standard": "EN 10220",
        "Material": "1.4404"
      },
      "Source": "local"
    },
    {
      "Line": "2",
      "CadName": "Elbow-EN-10253-4-90-DN80x2",
      "Quantity": "1",
      "Type": "Elbow",
      "Properties": {
        "Size": "DN80",
        "Standard": "EN 10253-4"
      },
      "Source": "local"
    },
    {
      "Line": "3",
      "CadName": "FLANGE-EN-1092-1-DN80-PN16",
      "Quantity": "4",
      "Type": "Flange",
      "Properties": {
        "Size": "DN80",
        "Standard": "EN 1092-1"
      },
      "Source": "local"
    }
  ]
}
```

### Fields

| Field        | Type                      | Required | Meaning                                                                                                                                         |
| ------------ | ------------------------- | -------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `Line`       | string                    | No       | The connector's own line number. Preserved verbatim; it is also the default display order. Blank when the connector has no line number.         |
| `CadName`    | string                    | Yes      | The component name as the CAD authored it. A row with a blank or missing `CadName` is not a row and is skipped by every consumer.               |
| `Quantity`   | string                    | No       | Quantity text, verbatim. Never parsed: `"2.0"` stays `"2.0"`, and a unit or format the connector wrote is not lost.                             |
| `Type`       | string                    | No       | The part type the connector read (`Pipe`, `Elbow`, `Flange`, …). Absent means the CAD had none.                                                 |
| `Properties` | object of string → string | No       | The component's mechanical properties, verbatim. The key set is free-form — whatever the CAD component carries — and no consumer hard-codes it. |
| `Source`     | `"local"`                 | No       | Reserved marker for a local CAD part. See below.                                                                                                |

Rules that go with the table:

- **Every value is a string.** A connector does not convert units, do arithmetic, or turn CAD text into numbers. A consumer that needs a number parses it for display and never writes the parsed form back.
- **A blank value means the CAD had nothing.** Leave the field blank or omit it — do not invent `0`, `1`, `"N/A"` or a default material.
- **`Source: "local"` is reserved.** The attribute today holds only local parts, so the field is redundant; it stays in the contract so that a future mixed list — local rows beside rows the PDM should resolve — has a discriminator without changing the shape. A consumer must not treat an absent `Source` as evidence that the row is anything else: `CAD_BOM` is local rows.
- **The contract evolves additively.** A connector may add a field; consumers ignore fields they do not know. Existing fields are never renamed or removed without a contract revision, because old consumers and old payloads live side by side.
- **`Line` is data, not a sort key to own.** Consumers start in `Line` order (numeric-aware) because that is the drawing's order; a user may re-sort in the UI, and nothing rewrites `Line`.
- **One `CAD_BOM` per assembly item.** The local parts belong to the assembly that contains them, so they live on that assembly's item. There is deliberately no child item to attach them to.

### Reading the attribute

The shared parser lives in `cascadia-commons/src/connectors/cad-bom.ts` and is importable as `@cascadia/commons/connectors/cad-bom`:

```ts
import {
  CAD_BOM_ATTRIBUTE,
  CAD_BOM_DEFAULT_COLUMNS,
  cadBomNumberText,
  parseCadBom,
} from '@cascadia/commons/connectors/cad-bom'

const rows = parseCadBom(item.attributes) // never throws; [] when absent or malformed
```

`parseCadBom` accepts the item's `attributes` map or the raw `CAD_BOM` value. It returns only rows with a non-blank `CadName`, keeps every string exactly as written, strips fields the contract does not define, and returns `[]` for an absent or malformed value. `cadBomNumberText` is the display-only trailing-zero trim (`"2.000000"` → `"2"`; `"DN80"` unchanged), and `CAD_BOM_DEFAULT_COLUMNS` is the consumer's default column order — `Name` first and never hideable, then Type, Qty and the common mechanical properties. Those labels are display names; `Name`, `Type` and `Qty` read the `CadName`, `Type` and `Quantity` fields, and every other label is a `Properties` key.

## Writing it: a connector's job

1. **Classify each drawing row.** A row is either resolved (an XREF binds the component to a Cascadia item) or local (it is not, and never was, a PDM item). The connector already needs this classification for its XREF sync.
2. **Resolved rows go to relationship edges.** Write them as ordinary `BOM` edges on the assembly item, with quantity and reference designator. They must **not** also appear in `CAD_BOM`: the local section is for parts with no item.
3. **Local rows go to `CAD_BOM`.** Use the CAD name verbatim as `CadName`, the quantity as the CAD shows it, the part type when the drawing has one, and the component's properties verbatim. Do not trim names into a PDM-looking designation and do not derive an item number.
4. **Merge, never replace.** Read the item's current `attributes`, set `CAD_BOM`, and write the whole map back through the item update API (`PUT /api/v1/items/:id`, with `branchId` when the connector is editing a branch). Other attributes belong to other surfaces and must survive the write.
5. **Remove the attribute when there are no local rows.** Delete the `CAD_BOM` key rather than writing an empty array: absence means "no local parts", an empty array is a claim that the assembly was read and has none — today the two are equivalent, and the removal keeps the payload small and the intent unambiguous.
6. **Never hand-edit it in the UI.** The attribute is machine-written; a human edit can corrupt the payload before the next check-in overwrites it. The web hides the key from the attributes editor (see [Web behaviour](#web-behaviour)) and merges it back untouched on save.
7. **Do not convert units and do not parse the name.** A connector reports what the drawing says. `DN80` in a name is not an item number, `"1.4404"` is a material name rather than a number to compute with, and an unresolved component is not "probably" an item — linking is an explicit XREF resolution, never a name guess.

The reference connector's write path is a small, tested function of its own (it builds one row per local
component from the extracted data); a new connector only has to fill the same row shape from its own
extraction.

## Web behaviour

The part page's **BOM Structure** tab renders the two sources as two sections:

- **LINKED PARTS** — the assembly's `BOM` relationship tree, exactly as before. These are PDM items and have links, expansion and exports.
- **CAD-ONLY PARTS** — the `CAD_BOM` rows, as a flat metadata-driven table. They exist only in the drawing and have no PDM item: no tree, no expansion, no item links.

The table's columns come from the payload: `Name`, `Type` and `Qty` are always present, and one column is added per distinct `Properties` key across the rows. The keys in `CAD_BOM_DEFAULT_COLUMNS` are visible by default when a row carries them; any other key still gets a column, behind the **Columns** menu, so a CAD system with an unusual property set needs no web change.

Number formatting is display-only. `"2.000000"` renders as `2` and `"88.900000"` as `88.9`; the stored value is never rewritten, so an export or a later connector write still sees what the CAD wrote. A blank value renders as the missing marker `-`.

The key is hidden from the part's **Custom Attributes** list and editor. A save of an unrelated attribute writes the whole attribute map, so the hidden value is merged back untouched — otherwise checking in a name change would delete the connector's local-part list.

## Reference implementation

The first implementation of this contract is the BricsCAD connector used in production with Cascadia.
Its relevant steps, for a connector author:

- It reads the assembly's BOM natively — the CAD's own bill-of-materials content (direct children only,
  so a nested XREF stays one row), each component's stored mechanical properties, and its physical
  material — in a native read call.
- It classifies each row by its source entity: a component bound to another drawing/item is resolved and
  becomes a `BOM` relationship edge; everything else is local and becomes a `CAD_BOM` row.
- It writes those rows into `attributes.CAD_BOM` on the assembly item, merging the attribute map, and
  removes the key when the local list is empty.

A connector for another CAD system does not need any of the BricsCAD machinery. It needs the
drawing-side extraction — component names, quantities, types and properties — and the write in step 4
above. The contract is the same JSON whatever produced it.

## See also

- [BOM Management](../features/bom-management.md) — the `BOM` relationships the resolved parts use.
- [File Vault](../features/file-vault.md) — how the native DWG and its derivatives reach Cascadia.
