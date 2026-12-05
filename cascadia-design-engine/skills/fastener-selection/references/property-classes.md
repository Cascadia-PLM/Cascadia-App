# Bolt and screw strength

## ISO 898-1 property classes (carbon and alloy steel)

The marking is two numbers. The first is the nominal tensile strength in
hundreds of MPa; the second is the ratio of yield to tensile strength in
tenths. Class 8.8 is 800 MPa nominal tensile, yield 0.8 of that.

Proof strength `Sp` is the stress the fastener carries with no permanent
set, and is the basis for preload. All values in MPa, minimums.

| Class | Sizes      | Tensile strength | Yield strength | Proof strength Sp | Typical use                             |
| ----- | ---------- | ---------------- | -------------- | ----------------- | --------------------------------------- |
| 4.6   | M5 – M39   | 400              | 240            | 225               | Low-carbon steel, covers and light duty |
| 4.8   | M1.6 – M16 | 420              | 340            | 310               | Small commercial screws                 |
| 5.8   | M5 – M24   | 520              | 420            | 380               | Commercial, low load                    |
| 8.8   | up to M16  | 800              | 640            | 580               | General machine joints                  |
| 8.8   | over M16   | 830              | 660            | 600               | General machine and structural joints   |
| 9.8   | up to M16  | 900              | 720            | 650               | Automotive                              |
| 10.9  | M5 – M39   | 1040             | 940            | 830               | High preload, structural                |
| 12.9  | M1.6 – M39 | 1220             | 1100           | 970               | Socket head cap screws; highest preload |

Match the nut to the screw: a class 8 nut with an 8.8 screw, class 10 with
10.9, class 12 with 12.9. A nut of the right class is stronger than the
screw's thread, so the screw breaks before the nut strips.

## Stainless steel, ISO 3506-1

The marking is the steel group and the tensile strength in tens of MPa.
A2 is 304-type austenitic stainless; A4 is 316-type, for chlorides.

| Class | Tensile strength (MPa) | 0.2 % proof stress (MPa) | Notes                      |
| ----- | ---------------------- | ------------------------ | -------------------------- |
| A2-50 | 500                    | 210                      | Soft; large sizes and bar  |
| A2-70 | 700                    | 450                      | The stocked default        |
| A2-80 | 800                    | 600                      | High strength, less common |
| A4-70 | 700                    | 450                      | Marine and chemical        |
| A4-80 | 800                    | 600                      | Marine, high strength      |

Stainless has no defined proof strength in the sense of ISO 898-1. For
preload, use 0.2 % proof stress in place of `Sp` and stay at or below 65 %
of it. Lubricate: stainless on stainless galls.

## SAE J429 and ASTM grades (inch fasteners)

Head markings are radial lines: none for Grade 2, three for Grade 5, six
for Grade 8.

| Grade                      | Sizes (in)  | Tensile strength (ksi) | Yield strength (ksi) | Proof strength (ksi) | Nearest metric class |
| -------------------------- | ----------- | ---------------------- | -------------------- | -------------------- | -------------------- |
| SAE Grade 2                | 1/4 – 3/4   | 74                     | 57                   | 55                   | 4.8 / 5.8            |
| SAE Grade 5                | 1/4 – 1     | 120                    | 92                   | 85                   | 8.8                  |
| SAE Grade 8                | 1/4 – 1 1/2 | 150                    | 130                  | 120                  | 10.9                 |
| ASTM A574 socket cap screw | up to 1/2   | 180                    | 153                  | 140                  | 12.9                 |
| ASTM A574 socket cap screw | over 1/2    | 170                    | 153                  | 135                  | 12.9                 |

1 ksi = 6.895 MPa.

## Preload and reuse

- Reusable joints: preload to 75 % of proof load (`0.75 × Sp × At`).
- Permanent joints: up to 90 % of proof load.
- Tightening by torque wrench scatters preload by about ± 25 %, by hand
  feel by ± 35 % or more. Where preload matters more than that, specify
  torque-plus-angle, a tension-indicating washer, or measured bolt stretch.
- A fastener that has been tightened to yield is not reused.
