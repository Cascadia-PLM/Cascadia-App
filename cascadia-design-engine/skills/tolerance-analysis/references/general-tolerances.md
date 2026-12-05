# General tolerance tables

Permissible deviations for dimensions with no tolerance of their own. All
values in millimetres unless marked.

## ISO 2768-1: linear dimensions

Classes f (fine), m (medium), c (coarse), v (very coarse). Size ranges are
"over … up to and including …".

| Nominal size | f      | m     | c     | v     |
| ------------ | ------ | ----- | ----- | ----- |
| 0.5 – 3      | ± 0.05 | ± 0.1 | ± 0.2 | —     |
| 3 – 6        | ± 0.05 | ± 0.1 | ± 0.3 | ± 0.5 |
| 6 – 30       | ± 0.1  | ± 0.2 | ± 0.5 | ± 1   |
| 30 – 120     | ± 0.15 | ± 0.3 | ± 0.8 | ± 1.5 |
| 120 – 400    | ± 0.2  | ± 0.5 | ± 1.2 | ± 2.5 |
| 400 – 1000   | ± 0.3  | ± 0.8 | ± 2   | ± 4   |
| 1000 – 2000  | ± 0.5  | ± 1.2 | ± 3   | ± 6   |
| 2000 – 4000  | —      | ± 2   | ± 4   | ± 8   |

## ISO 2768-1: radii and chamfer heights

| Nominal size | f and m | c and v |
| ------------ | ------- | ------- |
| 0.5 – 3      | ± 0.2   | ± 0.4   |
| 3 – 6        | ± 0.5   | ± 1     |
| over 6       | ± 1     | ± 2     |

## ISO 2768-1: angles

By the length of the shorter side of the angle.

| Shorter side | f and m  | c        | v        |
| ------------ | -------- | -------- | -------- |
| up to 10     | ± 1°     | ± 1° 30′ | ± 3°     |
| 10 – 50      | ± 0° 30′ | ± 1°     | ± 2°     |
| 50 – 120     | ± 0° 20′ | ± 0° 30′ | ± 1°     |
| 120 – 400    | ± 0° 10′ | ± 0° 15′ | ± 0° 30′ |
| over 400     | ± 0° 5′  | ± 0° 10′ | ± 0° 20′ |

## ISO 2768-2: straightness and flatness

Classes H, K, L. By the length of the feature (for flatness, the longer
side of the surface).

| Nominal length | H    | K    | L   |
| -------------- | ---- | ---- | --- |
| up to 10       | 0.02 | 0.05 | 0.1 |
| 10 – 30        | 0.05 | 0.1  | 0.2 |
| 30 – 100       | 0.1  | 0.2  | 0.4 |
| 100 – 300      | 0.2  | 0.4  | 0.8 |
| 300 – 1000     | 0.3  | 0.6  | 1.2 |
| 1000 – 3000    | 0.4  | 0.8  | 1.6 |

## ISO 2768-2: perpendicularity

By the length of the shorter side.

| Shorter side | H   | K   | L   |
| ------------ | --- | --- | --- |
| up to 100    | 0.2 | 0.4 | 0.6 |
| 100 – 300    | 0.3 | 0.6 | 1   |
| 300 – 1000   | 0.4 | 0.8 | 1.5 |
| 1000 – 3000  | 0.5 | 1   | 2   |

A title-block note "ISO 2768-mK" applies class m of part 1 and class K of
part 2.

## ISO 13920: welded fabrications, linear dimensions

Classes A (tightest) to D.

| Nominal size | A   | B   | C    | D    |
| ------------ | --- | --- | ---- | ---- |
| 2 – 30       | ± 1 | ± 1 | ± 1  | ± 1  |
| 30 – 120     | ± 1 | ± 2 | ± 3  | ± 4  |
| 120 – 400    | ± 1 | ± 2 | ± 4  | ± 7  |
| 400 – 1000   | ± 2 | ± 3 | ± 6  | ± 9  |
| 1000 – 2000  | ± 3 | ± 4 | ± 8  | ± 12 |
| 2000 – 4000  | ± 4 | ± 6 | ± 11 | ± 16 |

Class B suits ordinary fabricated frames; class A needs fixtures and
straightening. Where a weldment needs anything tighter than class A, leave
machining stock (3 – 5 mm) on those faces and machine them after welding
and stress relief.

## Surface finish

Ra, the arithmetic mean roughness, in micrometres. The nearest inch value
in microinches is 40 × the metric figure.

| Ra (µm)   | Looks and feels like               | Typical use                                                             |
| --------- | ---------------------------------- | ----------------------------------------------------------------------- |
| 12.5 – 25 | Sawn, flame cut, rough cast        | Non-contact surfaces                                                    |
| 6.3       | Rough machined, visible tool marks | Clearance surfaces, weld preparation                                    |
| 3.2       | Standard machined finish           | General mating faces, default for machined parts                        |
| 1.6       | Fine machined                      | Close fits, housing bores for bearings, static seal faces               |
| 0.8       | Very fine machined or ground       | Bearing seats on shafts, sliding fits, O-ring grooves for dynamic seals |
| 0.4       | Ground                             | Running surfaces for lip seals, precision fits                          |
| 0.1 – 0.2 | Fine ground, honed, lapped         | Hydraulic bores, gauge surfaces                                         |

Each step finer roughly adds a machining or finishing pass. Specify 3.2 as
the general finish for machined parts and call out anything finer only on
the surfaces that need it.
