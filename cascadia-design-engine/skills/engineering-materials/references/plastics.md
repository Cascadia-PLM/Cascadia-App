# Properties of engineering plastics and printing filaments

Typical short-term values at 23 °C for unfilled, dry material. Grades vary
widely; treat these as a guide and take the maker's data sheet for the
grade actually used.

`ρ` density, `E` tensile modulus, `σ` tensile strength (at yield, or at
break for brittle materials), `α` thermal expansion coefficient. Maximum
continuous use is for an unloaded part in air; a loaded part must stay well
below the heat deflection temperature (HDT).

## Solid and moulded plastics

| Plastic                   | ρ (g/cm³) | E (GPa)    | σ (MPa)   | α (µm/m·K) | HDT at 1.8 MPa (°C) | Max continuous use (°C) | Notes                                                                               |
| ------------------------- | --------- | ---------- | --------- | ---------- | ------------------- | ----------------------- | ----------------------------------------------------------------------------------- |
| Acetal (POM), copolymer   | 1.41      | 2.8 – 3.1  | 60 – 70   | 110        | 100 – 110           | 90 – 100                | Stable, low friction, machines well; hard to bond                                   |
| Nylon 6 / 66 (PA), dry    | 1.14      | 2.8 – 3.0  | 70 – 80   | 80 – 90    | 65 – 75             | 90 – 100                | Tough, wear resistant; absorbs water, swells up to 2 % and loses half its stiffness |
| Polycarbonate (PC)        | 1.20      | 2.3 – 2.4  | 60 – 65   | 68         | 130                 | 115                     | Impact-proof, clear; stress-cracks with solvents and threadlocker                   |
| Acrylic (PMMA)            | 1.18      | 2.9 – 3.3  | 65 – 75   | 70         | 95                  | 80                      | Clear, scratch resistant, brittle                                                   |
| ABS                       | 1.04      | 2.0 – 2.3  | 40        | 90         | 85 – 95             | 70 – 80                 | Tough housings; bonds and paints easily                                             |
| Polypropylene (PP)        | 0.90      | 1.3 – 1.8  | 30 – 35   | 100 – 150  | 50 – 60             | 90 – 100                | Living hinges, chemical resistance                                                  |
| HDPE                      | 0.95      | 0.8 – 1.1  | 22 – 30   | 120 – 200  | 45                  | 80                      | Chemical tanks, cutting boards; cannot be bonded                                    |
| UHMW-PE                   | 0.93      | 0.5 – 0.8  | 20 – 40   | 130 – 200  | 45                  | 80                      | Wear strips, slides; very low friction                                              |
| PTFE                      | 2.15      | 0.4 – 0.55 | 20 – 30   | 120 – 135  | 55                  | 260                     | Lowest friction, creeps under load                                                  |
| PEEK                      | 1.31      | 3.6 – 4.0  | 95 – 100  | 47         | 150 – 160           | 250                     | High temperature, strong, chemical-proof; costly                                    |
| PVC, rigid                | 1.40      | 2.4 – 3.3  | 45 – 55   | 50 – 80    | 65 – 70             | 60                      | Pipe, enclosures, chemical resistance                                               |
| Glass-filled nylon (30 %) | 1.36      | 7 – 9      | 150 – 180 | 20 – 40    | 200 – 250           | 120                     | Stiff structural mouldings                                                          |
| FR-4 glass-epoxy laminate | 1.85      | 18 – 24    | 280 – 350 | 13 – 17    | —                   | 130                     | Circuit boards, insulating plates                                                   |

## Filaments for FDM printing

Printed parts are weaker than the moulded material: in the plane of the
layers about 70 – 90 % of these strengths at full infill, and across the
layers 40 – 70 %. The glass transition temperature `Tg` is where the part
softens.

| Filament                   | ρ (g/cm³)   | E (GPa)     | σ (MPa)  | Tg (°C) | Usable to (°C) | Prints                  | Notes                                                                   |
| -------------------------- | ----------- | ----------- | -------- | ------- | -------------- | ----------------------- | ----------------------------------------------------------------------- |
| PLA                        | 1.24        | 3.3 – 3.6   | 50 – 60  | 55 – 60 | 50             | Easiest                 | Stiff, brittle, creeps under steady load; not for outdoor or in-car use |
| PETG                       | 1.27        | 2.0 – 2.2   | 45 – 50  | 80      | 70             | Easy                    | Tough, slightly flexible, good layer bonding; the functional default    |
| ABS                        | 1.04        | 2.0 – 2.3   | 35 – 40  | 105     | 90             | Needs an enclosure      | Warps; vapour-smooths with acetone                                      |
| ASA                        | 1.07        | 2.0 – 2.2   | 45 – 50  | 100     | 90             | Needs an enclosure      | ABS that withstands sunlight                                            |
| Nylon (PA6, PA12)          | 1.01 – 1.14 | 1.4 – 2.8   | 45 – 75  | 50 – 70 | 80 – 100       | Dry filament, enclosure | Toughest; absorbs moisture                                              |
| Carbon-fibre nylon (PA-CF) | 1.15 – 1.25 | 5 – 9       | 80 – 120 | 70      | 120 – 150      | Hardened nozzle         | Stiffest common filament; brittle across layers                         |
| Polycarbonate (PC)         | 1.20        | 2.2 – 2.4   | 55 – 65  | 145     | 110            | Hot enclosure           | Strong and heat resistant; warps                                        |
| TPU (95A)                  | 1.21        | 0.02 – 0.05 | 30 – 50  | −40     | 60             | Slow                    | Rubber-like; seals, feet, bumpers                                       |

## Creep and long-term load

For a load held longer than a few hours, use a reduced modulus:

| Duration of load | Fraction of short-term modulus (unfilled thermoplastic, 23 °C) |
| ---------------- | -------------------------------------------------------------- |
| 1 hour           | 0.8                                                            |
| 1 week           | 0.5 – 0.6                                                      |
| 1 year           | 0.35 – 0.45                                                    |
| 10 years         | 0.3                                                            |

and keep the steady stress under 20 – 25 % of the short-term tensile
strength. PLA and PTFE creep more than this; glass-filled grades and PEEK
less. Above 40 °C, reduce again.
