---
name: engineering-materials
description: >-
  Choosing a material and looking up its properties: aluminium alloys, carbon,
  alloy and stainless steels, cast iron, copper alloys, titanium, engineering
  plastics and printing filaments — density, stiffness, strength, expansion,
  machinability, weldability, corrosion, finishes. Use when a BOM line needs a
  material or finish, when a strength, weight, stiffness or temperature
  requirement must be met, or when a calculation needs a property.
license: AGPL-3.0-or-later
metadata:
  domain: materials
  version: '1.0'
---

# Engineering materials

Choose the material for what the part has to do and how it will be made,
in that order. Property tables are in the reference files; this page is how
to choose.

## What governs the choice

Decide which of these limits the part, because each points to a different
property:

| The part must…                         | Governing property                                          | Remark                                                                                                                                  |
| -------------------------------------- | ----------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| Not bend or deflect too far            | Elastic modulus `E`, and the shape of the section           | All steels are 200 – 210 GPa and all aluminium alloys 69 – 73 GPa, whatever the grade. A stronger alloy is not stiffer.                 |
| Not yield or break under a steady load | Yield strength                                              | Use tensile strength only for brittle materials                                                                                         |
| Survive repeated loading               | Fatigue strength, and above all the notches                 | Steel has an endurance limit near half its tensile strength; aluminium has none                                                         |
| Be light                               | Stiffness or strength per unit weight                       | Steel, aluminium, titanium and magnesium have nearly the same `E / ρ`: for stiffness in bending, a deeper section beats a lighter metal |
| Not wear                               | Hardness, and the pairing of the two surfaces               | Dissimilar hardness, the cheaper part the softer                                                                                        |
| Hold its size with temperature         | Expansion coefficient; for plastics also creep and moisture | Plastics expand 5 – 10 × more than metals                                                                                               |
| Resist corrosion                       | Alloy family and coating                                    | And what it touches                                                                                                                     |
| Be made by the process available       | Machinability, weldability, formability, printability       | Often decides before anything else                                                                                                      |

## Usual first choices

| Part                                           | First choice                                                                      | Why                                                       |
| ---------------------------------------------- | --------------------------------------------------------------------------------- | --------------------------------------------------------- |
| Machined bracket, plate, housing, fixture      | 6061-T6 aluminium (EN AW-6082-T6 in Europe)                                       | Cheap, machines fast, anodises, welds                     |
| Highly loaded light part                       | 7075-T6 aluminium                                                                 | Strength of steel at a third of the weight; not weldable  |
| Bent sheet-metal part, aluminium               | 5052-H32                                                                          | Bends without cracking; 6061-T6 cracks on tight bends     |
| Bent or welded sheet-metal part, steel         | Cold-rolled low-carbon steel (DC01 / 1008), powder coated or zinc plated          | Cheapest, forms and welds well                            |
| Welded frame, base, structure                  | S235 / S355 or A36 structural steel, or 6061 / 6082 extrusion                     | Weldable, available in every section                      |
| Shaft, pin, axle                               | 1045 / C45; 4140 pre-hardened for higher load; 303 or 304 stainless for corrosion | See `shaft-and-key-design`                                |
| Wear plate, tooling, hard pins                 | Hardened tool steel (O1, A2, D2) or bought hardened pins                          | Buy ground and hardened where possible                    |
| Wet, food, medical, outdoor                    | 304 stainless; 316 near salt or chlorides                                         | 303 machines better but corrodes sooner and does not weld |
| Bearing, bush, sliding pad                     | Bearing bronze, sintered bronze, acetal (POM), PTFE-filled polymers               | Runs against steel without galling                        |
| Machined plastic part, gear, roller, insulator | Acetal (POM)                                                                      | Stable, low friction, machines cleanly                    |
| Tough plastic part, impact                     | Polycarbonate, nylon (PA6 / PA66), UHMW-PE                                        | Nylon swells with moisture                                |
| Hot, chemical, high-strength plastic           | PEEK                                                                              | Expensive                                                 |
| Transparent guard or window                    | Polycarbonate (impact) or acrylic (clarity, scratch)                              | Acrylic is brittle; polycarbonate scratches               |
| Printed prototype or indoor fixture            | PLA                                                                               | Easiest to print, stiff, softens at 55 °C                 |
| Printed functional part                        | PETG; ASA outdoors; nylon or carbon-filled nylon for load                         | See `fdm-print-design`                                    |

## Using the numbers

- Tabulated strengths are **minimums or typical values for the stated
  temper and form**. Plate, bar, extrusion and sheet of the same alloy
  differ, and thick sections are weaker than thin. For a final check use
  the supplier's certificate or the governing standard.
- Design against **yield** for ductile metals with a factor of 1.5 – 2
  (well-known loads) to 3 – 4 (estimated loads, shock, or danger to
  people). Design against **tensile strength** with a factor of 3 – 5 for
  cast iron and other brittle materials.
- Welding takes heat-treated aluminium back towards its soft condition:
  6061-T6 falls from 276 to about 105 MPa yield beside a weld. Steel under
  about 0.25 % carbon is not affected.
- **Plastics are not small metals.** Their stiffness falls with
  temperature and with time under load (creep): for a load held for
  months, design with a third to a half of the short-term modulus and keep
  stress under a quarter of the tensile strength. Printed parts are weaker
  again across the layers.
- Hardness and strength of steel go together: tensile strength in MPa is
  about 3.45 × Brinell hardness.

## Materials in contact

**Galvanic corrosion** needs two different metals, electrical contact and
an electrolyte (rain, condensation, salt). The further apart in this list,
the faster the upper one corrodes:

magnesium → zinc (galvanising) → aluminium alloys → carbon steel and cast
iron → lead, tin → brass and bronze → copper → stainless steel (passive) →
titanium → graphite and carbon fibre

- Aluminium against stainless steel or carbon fibre outdoors needs
  isolation: an anodised or painted face, a plastic washer, sealant in the
  joint.
- A small area of the more noble metal is safe (stainless screws in an
  aluminium plate); the reverse is not (aluminium rivets in a stainless
  sheet).
- Indoors and dry, none of this matters.

**Galling.** Stainless on stainless and aluminium on aluminium seize when
they slide under load. Use different alloys or hardnesses, a coating, or
lubricant: see `fastener-selection` for threads.

**Differential expansion.** An aluminium part bolted to a steel one over a
length of 1 m moves 0.12 mm relative to it for every 10 K. Run
`thermal-expansion`, and slot one set of holes if the movement exceeds the
hole clearance.

## Finishes

| Finish                              | On               | Thickness                     | Gives                                                             |
| ----------------------------------- | ---------------- | ----------------------------- | ----------------------------------------------------------------- |
| Clear or coloured anodise (Type II) | Aluminium        | 5 – 25 µm, half of it growth  | Corrosion and scratch resistance, colour; electrically insulating |
| Hard anodise (Type III)             | Aluminium        | 25 – 75 µm, half of it growth | Wear surface; dimensions change, mask fits                        |
| Chromate / conversion coating       | Aluminium        | Negligible                    | Corrosion resistance, conductive, paint base                      |
| Zinc plating                        | Steel            | 5 – 15 µm                     | Indoor corrosion protection; cheap                                |
| Hot-dip galvanising                 | Steel            | 50 – 150 µm                   | Outdoor protection; fills threads and small holes                 |
| Black oxide                         | Steel            | Negligible                    | Appearance, light protection with oil                             |
| Electroless nickel                  | Steel, aluminium | 10 – 50 µm, uniform           | Corrosion and wear, even in bores                                 |
| Powder coating                      | Any metal        | 60 – 120 µm                   | Tough colour coat; mask threads, fits and earth points            |
| Passivation                         | Stainless        | None                          | Restores corrosion resistance after machining                     |

Allow for coating thickness on fits and threads: a diameter changes by
twice the build-up.

## Reference files

- `references/metals.md` — properties of common aluminium alloys, steels,
  stainless steels, cast iron, copper alloys and titanium.
- `references/plastics.md` — properties of engineering plastics and
  3D-printing filaments, with temperature limits.

## Calculations

- `thermal-expansion` — change in length with temperature, and the
  differential movement between two materials.

## Applying this in a design

- **Bill of materials.** Give every made part a material with its temper
  or condition and its stock form: "6061-T6 plate, 10 mm", "304 stainless
  sheet, 1.5 mm, 2B finish", "PETG, printed". A finish is part of the
  specification.
- **Requirements.** Mass, strength, stiffness, temperature range and
  environment requirements each constrain the material; say which
  requirement drove the choice.
- **Simulation.** Take `E`, yield strength and density for a check from
  these tables, and name the temper used.

## Sources

Property values are typical or minimum values of the kind published in
suppliers' data sheets and the relevant material standards (ASTM B209 and
B221 for aluminium, ASTM A36 and EN 10025 for structural steel, ASTM A276
and EN 10088 for stainless steel). They are for preliminary design. Confirm
against the supplier's certificate or the governing standard before
relying on a value for a safety-critical part.
