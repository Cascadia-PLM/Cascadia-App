# Cutting data: starting values

For rigid industrial machines with flood coolant (dry or air blast for
plastics and cast iron). Start at the low end on light machines, long
tools, thin parts or poor clamping. The tool maker's data for the exact
cutter comes first.

## Cutting speed

Surface speed `Vc` at the cutting edge, in m/min.

| Material                          | Carbide tools | High-speed steel tools | Specific cutting force kc (N/mm²) |
| --------------------------------- | ------------- | ---------------------- | --------------------------------- |
| Aluminium alloys (6061, 7075)     | 200 – 400     | 60 – 120               | 800                               |
| Brass, free-cutting               | 150 – 300     | 60 – 90                | 800                               |
| Copper, bronze                    | 100 – 200     | 30 – 60                | 1100                              |
| Low-carbon steel (1018, S235)     | 100 – 180     | 25 – 35                | 1800                              |
| Medium-carbon steel (1045)        | 90 – 150      | 20 – 30                | 2000                              |
| Alloy steel (4140 pre-hardened)   | 80 – 140      | 15 – 25                | 2200                              |
| Stainless steel (304, 316)        | 60 – 120      | 12 – 20                | 2300                              |
| Tool steel, annealed              | 60 – 100      | 12 – 18                | 2400                              |
| Grey cast iron                    | 80 – 150      | 20 – 30                | 1200                              |
| Titanium (Ti-6Al-4V)              | 40 – 70       | 8 – 15                 | 1500                              |
| Acetal, nylon, ABS, polycarbonate | 150 – 400     | 60 – 150               | 250                               |
| Acrylic                           | 100 – 250     | 50 – 100               | 250                               |
| Hardwood, MDF, plywood (router)   | 400 – 900     | —                      | 50 – 100                          |

Spindle speed is `n = 1000 × Vc / (π × D)` with `D` the cutter diameter
(milling, drilling) or the work diameter (turning), in mm.

## Feed per tooth for end mills

Chip load `fz` in mm per tooth, carbide end mills, slotting or wide cuts.

| Cutter diameter (mm) | Aluminium, brass, plastics | Low- and medium-carbon steel | Stainless, alloy steel, titanium |
| -------------------- | -------------------------- | ---------------------------- | -------------------------------- |
| 2                    | 0.010 – 0.020              | 0.005 – 0.010                | 0.004 – 0.008                    |
| 3                    | 0.015 – 0.030              | 0.010 – 0.020                | 0.006 – 0.012                    |
| 6                    | 0.030 – 0.060              | 0.020 – 0.040                | 0.015 – 0.030                    |
| 10                   | 0.050 – 0.100              | 0.030 – 0.060                | 0.025 – 0.045                    |
| 12                   | 0.060 – 0.120              | 0.040 – 0.080                | 0.030 – 0.060                    |
| 16                   | 0.080 – 0.150              | 0.050 – 0.100                | 0.040 – 0.070                    |
| 20                   | 0.100 – 0.180              | 0.060 – 0.120                | 0.050 – 0.080                    |

- When the width of cut is under half the cutter diameter the chip thins:
  raise the feed per tooth by `1 / √(1 − (1 − 2 × ae / D)²)` — about 1.25 ×
  at 20 % width, 1.7 × at 10 %.
- Flutes: 2 or 3 for aluminium and plastics (chip room), 4 or more for
  steels.
- Never let a cutter rub: too little feed work-hardens stainless and
  titanium and melts plastics. Reduce speed, not feed, when in doubt.

## Depth and width of cut for end mills

| Strategy                            | Axial depth ap               | Radial width ae |
| ----------------------------------- | ---------------------------- | --------------- |
| Slotting (full width)               | 0.5 × D (1 × D in aluminium) | 1 × D           |
| Conventional roughing               | 1 × D                        | 0.3 – 0.5 × D   |
| High-efficiency (adaptive) roughing | 2 – 3 × D                    | 0.08 – 0.15 × D |
| Finishing a wall                    | Full depth, up to 3 × D      | 0.1 – 0.3 mm    |
| Finishing a floor                   | 0.1 – 0.3 mm                 | 0.5 – 0.7 × D   |

## Drilling

Twist drills, feed in mm per revolution.

| Drill diameter (mm) | Aluminium, brass | Steel       | Stainless, titanium |
| ------------------- | ---------------- | ----------- | ------------------- |
| 2                   | 0.04 – 0.08      | 0.03 – 0.05 | 0.02 – 0.04         |
| 4                   | 0.08 – 0.15      | 0.06 – 0.10 | 0.04 – 0.08         |
| 6                   | 0.12 – 0.20      | 0.08 – 0.15 | 0.06 – 0.10         |
| 10                  | 0.18 – 0.30      | 0.12 – 0.22 | 0.08 – 0.15         |
| 16                  | 0.25 – 0.40      | 0.18 – 0.30 | 0.12 – 0.20         |
| 20                  | 0.30 – 0.45      | 0.22 – 0.35 | 0.15 – 0.25         |

Use the cutting speeds above (the high-speed steel column for ordinary
jobber drills). Peck every 1 – 1.5 × diameter once deeper than 3 ×
diameter. Spot or centre drill first for position better than ± 0.1 mm.

Reaming: half the drilling speed, two to three times the drilling feed,
leaving 0.1 – 0.2 mm on diameter up to 10 mm and 0.2 – 0.3 mm above.

Tapping: a third to a half of the drilling speed; feed per revolution
equals the pitch.

## Turning

Carbide inserts, feed in mm per revolution.

| Operation | Depth of cut (mm) | Feed (mm/rev) | Finish Ra (µm), 0.8 mm nose radius |
| --------- | ----------------- | ------------- | ---------------------------------- |
| Roughing  | 2 – 5             | 0.25 – 0.5    | 6.3 or rougher                     |
| General   | 1 – 2             | 0.15 – 0.25   | 1.6 – 3.2                          |
| Finishing | 0.2 – 0.5         | 0.05 – 0.12   | 0.4 – 1.6                          |

Theoretical roughness from turning is `Ra ≈ 32 × f² / r` µm, with `f` the
feed in mm/rev and `r` the nose radius in mm: halving the feed gives a
finish four times finer.

## Standard tool sizes

- End mills, metric: 1, 1.5, 2, 3, 4, 5, 6, 8, 10, 12, 16, 20 mm. Inch:
  1/16, 1/8, 3/16, 1/4, 3/8, 1/2, 5/8, 3/4 in.
- Usable flute length is typically 2 – 3 × the diameter; long-series
  cutters reach 4 – 5 × but deflect.
- Drills: every 0.1 mm to 10 mm, every 0.5 mm above; inch sets by
  fraction, number and letter.
- Reamers: whole millimetres in H7, plus dowel sizes.
- Chamfer and spot drills: 90°. Countersinks: 90° metric, 82° inch.
- Slitting saws, T-slot, dovetail and woodruff cutters exist in standard
  sizes only: check before designing an undercut.
