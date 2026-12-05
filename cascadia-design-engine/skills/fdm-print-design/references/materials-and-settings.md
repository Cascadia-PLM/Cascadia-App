# FDM materials and slicer settings

## Choosing a filament

| Need                                               | Filament                      | Watch for                                                                 |
| -------------------------------------------------- | ----------------------------- | ------------------------------------------------------------------------- |
| Prototype, jig, indoor fixture, stiff and accurate | PLA                           | Softens at 55 °C; brittle; creeps under steady load                       |
| General functional part, some toughness            | PETG                          | Strings; slightly flexible; scratches                                     |
| Outdoor, sunlight, moderate heat                   | ASA                           | Needs an enclosure; fumes                                                 |
| Heat to 90 °C, to be solvent-smoothed or bonded    | ABS                           | Warps; needs an enclosure; fumes                                          |
| Tough, wear resistant: gears, hinges, clips        | Nylon (PA12 easier than PA6)  | Must be dried; absorbs moisture in use; warps                             |
| Stiff and strong, light structural                 | Carbon-fibre nylon or PETG-CF | Abrasive: hardened nozzle; brittle across layers                          |
| Heat to 110 °C, impact                             | Polycarbonate                 | High temperatures, enclosure, dried filament                              |
| Flexible: seals, grips, feet, bumpers              | TPU 95A                       | Slow; direct-drive extruder preferred                                     |
| Food contact, medical, flame-retardant             | A certified grade only        | The process leaves pores; certification is of the filament, not the print |

Properties are in the `engineering-materials` skill,
`references/plastics.md`.

## Typical printing conditions

| Filament           | Nozzle (°C) | Bed (°C)  | Enclosure               | Cooling fan | Dry before printing             |
| ------------------ | ----------- | --------- | ----------------------- | ----------- | ------------------------------- |
| PLA                | 200 – 220   | 55 – 65   | No                      | 100 %       | Rarely                          |
| PETG               | 230 – 250   | 70 – 85   | No                      | 30 – 60 %   | If stringing                    |
| ABS                | 240 – 260   | 95 – 110  | Yes                     | 0 – 20 %    | Sometimes                       |
| ASA                | 240 – 260   | 95 – 110  | Yes                     | 0 – 20 %    | Sometimes                       |
| Nylon              | 250 – 280   | 70 – 100  | Yes                     | 0 – 30 %    | Always, 70 – 80 °C for 6 – 12 h |
| Carbon-fibre nylon | 260 – 290   | 80 – 100  | Yes                     | 0 – 30 %    | Always                          |
| Polycarbonate      | 270 – 300   | 100 – 115 | Yes, heated if possible | 0 – 20 %    | Always                          |
| TPU                | 220 – 240   | 40 – 60   | No                      | 50 – 100 %  | Usually                         |

The filament maker's range takes precedence.

## Slicer settings to state in a procedure

| Setting             | Typical value (0.4 mm nozzle)                 | Effect                                                    |
| ------------------- | --------------------------------------------- | --------------------------------------------------------- |
| Layer height        | 0.2 mm (0.12 – 0.28)                          | Finer: smoother curves, stronger layer bond, longer print |
| Line (bead) width   | 0.42 – 0.45 mm                                | Sets which wall thicknesses print cleanly                 |
| Perimeters (walls)  | 3 general; 4 – 6 for load                     | The main strength setting                                 |
| Top / bottom layers | 4 – 6                                         | Closes the infill; thicker for watertight or sanded faces |
| Infill              | 15 – 30 %; gyroid or cubic                    | Supports the top and stabilises the walls                 |
| Supports            | Off by design; tree or organic where needed   | State which faces may carry support marks                 |
| Bed adhesion        | Brim of 5 – 8 mm for tall or warp-prone parts | Removed afterwards                                        |
| Seam position       | Aligned to a hidden edge                      | Keep the seam off fits and sealing faces                  |
| Orientation         | As designed                                   | Always state it: it decides strength                      |

## Nozzle size

| Nozzle (mm) | Layer height (mm) | Minimum wall (mm) | Use                                                 |
| ----------- | ----------------- | ----------------- | --------------------------------------------------- |
| 0.25        | 0.08 – 0.15       | 0.5               | Fine detail, small text; slow                       |
| 0.4         | 0.12 – 0.28       | 0.8               | General                                             |
| 0.6         | 0.2 – 0.4         | 1.2               | Faster, stronger functional parts; filled filaments |
| 0.8         | 0.3 – 0.5         | 1.6               | Large, fast, coarse                                 |

Layer height should not exceed about 75 % of the nozzle diameter.

## Post-processing

| Operation            | Notes                                                                                                                                |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| Support removal      | Flush cutters and a deburring tool; plan for marks on those faces                                                                    |
| Drilling and reaming | Low speed, sharp tool, no coolant; the plastic melts if rubbed                                                                       |
| Tapping              | Hand tap, into at least four perimeters; M6 and coarser preferably printed                                                           |
| Heat-set inserts     | Soldering iron with an insert tip at 220 – 250 °C for PLA and PETG, 260 – 280 °C for ABS, ASA and nylon; press slowly and stop flush |
| Sanding and filling  | Wet sand; filler primer before paint                                                                                                 |
| Bonding              | Cyanoacrylate for PLA and PETG; solvent cement (acetone) for ABS and ASA; epoxy for nylon and mixed materials                        |
| Annealing            | Raises heat resistance of PLA and nylon; parts shrink and distort                                                                    |
| Vapour smoothing     | Acetone for ABS and ASA; softens detail and fits                                                                                     |
