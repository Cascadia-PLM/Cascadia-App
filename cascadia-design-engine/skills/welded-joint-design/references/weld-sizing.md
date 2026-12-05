# Weld sizing reference

## Weld groups treated as lines

Treat each weld as a line with no thickness. The force per unit length at
any point of the group, in N/mm, comes from the same formulas as stress,
with these line properties in place of area and section modulus:

- direct load `P`: `f = P / Aw`
- bending moment `M`: `f = M / Zw`
- torsion `T`: `f = T × r / Jw`, with `r` the distance from the centroid
  of the group to the point

Combine the components at the worst point as a vector, then divide by the
allowable force per millimetre per millimetre of leg (102 N/mm² for E70)
to get the leg size.

`b` is the dimension parallel to the bending axis, `d` the dimension
perpendicular to it (in the direction of the load).

| Weld pattern                                       | Length Aw (mm) | Bending Zw (mm²) | Torsion Jw (mm³)  |
| -------------------------------------------------- | -------------- | ---------------- | ----------------- |
| One line of length d                               | d              | d² / 6           | d³ / 12           |
| Two parallel lines of length d, a distance b apart | 2 d            | d² / 3           | d (3 b² + d²) / 6 |
| Two parallel lines of length b, a distance d apart | 2 b            | b d              | b (b² + 3 d²) / 6 |
| Rectangle, welded all round, b × d                 | 2 (b + d)      | b d + d² / 3     | (b + d)³ / 6      |
| Circle of diameter D, welded all round             | π D            | π D² / 4         | π D³ / 4          |

Two lines a distance `d` apart (welds on the two flanges of a beam, or
top and bottom of a bracket) resist bending far better than the same
length of weld on the sides: put the weld far from the bending axis.

## Capacity of E70 fillet welds

Allowable load per millimetre of weld length, static loading.

| Leg (mm) | Throat (mm) | Allowable load (N/mm) | Allowable load (kN per 100 mm) |
| -------- | ----------- | --------------------- | ------------------------------ |
| 3        | 2.1         | 307                   | 30.7                           |
| 4        | 2.8         | 409                   | 40.9                           |
| 5        | 3.5         | 511                   | 51.1                           |
| 6        | 4.2         | 613                   | 61.3                           |
| 8        | 5.7         | 818                   | 81.8                           |
| 10       | 7.1         | 1022                  | 102.2                          |
| 12       | 8.5         | 1227                  | 122.7                          |

Inch sizes: a 1/4 in E70 fillet carries 3.71 kip per inch (the familiar
0.928 kip per inch per sixteenth of leg).

## Butt-weld preparations

| Plate thickness (mm) | Preparation                                        | Root gap (mm) |
| -------------------- | -------------------------------------------------- | ------------- |
| Up to 3              | Square edge, welded one side                       | 0 – 1.5       |
| 3 – 6                | Square edge, welded both sides; or single V        | 1.5 – 3       |
| 6 – 20               | Single V, 60° included angle, 1.5 – 3 mm root face | 2 – 3         |
| Over 20              | Double V, or single U                              | 2 – 3         |

A full-penetration butt weld made with matching filler is taken as strong
as the plate in static loading: no calculation beyond the plate's own.
A partial-penetration weld is sized by its actual throat like a fillet.

## Spot welds

| Sheet thickness (mm) | Nugget diameter (mm) | Minimum pitch (mm) | Minimum flange overlap (mm) | Typical shear strength per spot, mild steel (kN) |
| -------------------- | -------------------- | ------------------ | --------------------------- | ------------------------------------------------ |
| 0.8                  | 4.5                  | 12                 | 10                          | 2.5                                              |
| 1.0                  | 5.0                  | 15                 | 11                          | 3.5                                              |
| 1.5                  | 6.0                  | 20                 | 13                          | 6.0                                              |
| 2.0                  | 7.0                  | 25                 | 16                          | 9.0                                              |
| 3.0                  | 8.5                  | 35                 | 20                          | 15                                               |

Nugget diameter is about `5 × √t`. Design spot welds for shear only, with
a factor of at least 3; they are weak in peel.

## Symbols in brief

On a drawing, a weld symbol hangs on a reference line with an arrow to the
joint. The symbol below the line is the weld on the arrow side; above the
line, the other side. A triangle is a fillet, with the leg size to its
left and the length (and pitch, for intermittent welds) to its right. A
circle at the elbow means weld all round; a flag means weld on site. In a
part description, plain words do the same job: "5 mm fillet, both sides,
50 mm stitches at 150 mm centres".
