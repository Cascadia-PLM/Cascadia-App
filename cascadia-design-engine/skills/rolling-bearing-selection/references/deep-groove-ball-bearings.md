# Deep-groove ball bearings: sizes and typical ratings

Boundary dimensions are standard (ISO 15) and the same from every maker.
Load ratings are typical catalogue values for chrome-steel bearings and
differ by a few per cent between manufacturers: confirm against the
catalogue of the bearing actually bought.

`d` bore, `D` outside diameter, `B` width, in mm. `C` dynamic and `C0`
static load rating, in kN.

## Miniature and small

| Designation | d   | D   | B   | C (kN) | C0 (kN) |
| ----------- | --- | --- | --- | ------ | ------- |
| 623         | 3   | 10  | 4   | 0.54   | 0.18    |
| 624         | 4   | 13  | 5   | 0.94   | 0.29    |
| 625         | 5   | 16  | 5   | 1.14   | 0.38    |
| 626         | 6   | 19  | 6   | 2.34   | 0.95    |
| 608         | 8   | 22  | 7   | 3.45   | 1.37    |

## 6000 series (light) and 6200 series (medium)

| Designation | d   | D   | B   | C (kN) | C0 (kN) |
| ----------- | --- | --- | --- | ------ | ------- |
| 6000        | 10  | 26  | 8   | 4.75   | 1.96    |
| 6200        | 10  | 30  | 9   | 5.40   | 2.36    |
| 6001        | 12  | 28  | 8   | 5.40   | 2.36    |
| 6201        | 12  | 32  | 10  | 7.28   | 3.10    |
| 6002        | 15  | 32  | 9   | 5.85   | 2.85    |
| 6202        | 15  | 35  | 11  | 8.06   | 3.75    |
| 6003        | 17  | 35  | 10  | 6.37   | 3.25    |
| 6203        | 17  | 40  | 12  | 9.95   | 4.75    |
| 6004        | 20  | 42  | 12  | 9.95   | 5.00    |
| 6204        | 20  | 47  | 14  | 13.5   | 6.55    |
| 6005        | 25  | 47  | 12  | 11.9   | 6.55    |
| 6205        | 25  | 52  | 15  | 14.8   | 7.80    |
| 6006        | 30  | 55  | 13  | 13.8   | 8.30    |
| 6206        | 30  | 62  | 16  | 20.3   | 11.2    |
| 6007        | 35  | 62  | 14  | 16.8   | 10.2    |
| 6207        | 35  | 72  | 17  | 27.0   | 15.3    |
| 6008        | 40  | 68  | 15  | 17.8   | 11.0    |
| 6208        | 40  | 80  | 18  | 32.5   | 19.0    |

## Reading a designation

For bores of 20 mm and above, the last two digits × 5 give the bore: 6204
is 20 mm, 6208 is 40 mm. Below that the codes are fixed: 00 is 10 mm, 01 is
12 mm, 02 is 15 mm, 03 is 17 mm. The digit before them is the series:
0 extra light, 2 light, 3 medium — a larger outside diameter and width on
the same bore, and a higher rating. Three-digit designations (608, 625) are
miniature bearings whose last digit is the bore in millimetres.

Thin-section series 6700, 6800 and 6900 have the same bores in a much
smaller outside diameter, for light loads where space is short: a 6804 is
20 × 32 × 7 against the 6004's 20 × 42 × 12, with about 40 % of its rating.

## Thrust on a deep-groove ball bearing

The equivalent dynamic load is `P = Fr` when `Fa / Fr ≤ e`, otherwise
`P = 0.56 × Fr + Y × Fa`, with `e` and `Y` depending on the thrust
relative to the static rating:

| Fa / C0 | e    | Y    |
| ------- | ---- | ---- |
| 0.014   | 0.19 | 2.30 |
| 0.028   | 0.22 | 1.99 |
| 0.056   | 0.26 | 1.71 |
| 0.084   | 0.28 | 1.55 |
| 0.11    | 0.30 | 1.45 |
| 0.17    | 0.34 | 1.31 |
| 0.28    | 0.38 | 1.15 |
| 0.42    | 0.42 | 1.04 |
| 0.56    | 0.44 | 1.00 |

These are for normal internal clearance. Keep pure thrust on a deep-groove
bearing under 0.5 × C0 (0.25 × C0 for the smallest and thin-section
sizes); beyond that use an angular-contact pair. The
`ball-bearing-equivalent-load` calculation uses a curve through this table.

The static equivalent load is the larger of `Fr` and `0.6 × Fr + 0.5 × Fa`.

## Speed

Grease-lubricated open or shielded bearings of these sizes run to roughly
`500 000 / dm` rpm, where `dm` is the mean of bore and outside diameter in
mm: about 30 000 rpm for a 608 and 15 000 rpm for a 6204. Contact seals
bring that down by a third. Above half the limiting speed, check the
maker's figure and the grease.

## Minimum load

A rolling bearing needs some load to make the balls roll rather than skid:
about 1 % of `C` for ball bearings. Lightly loaded, fast bearings (a fan
shaft, a spindle idling) get it from a spring preload on the outer ring.
