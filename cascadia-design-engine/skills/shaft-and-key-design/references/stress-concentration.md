# Endurance limit and stress concentration for shafts

## Endurance limit of the material

For steels, the endurance limit of a polished laboratory specimen in
rotating bending is about half the tensile strength, up to a ceiling:

`Se' = 0.5 × Sut`, and no more than 700 MPa.

Aluminium, copper alloys and most stainless steels in corrosive service
have no true endurance limit: use the fatigue strength at the life wanted
(for wrought aluminium about 0.4 × Sut at 5 × 10⁸ cycles, with a ceiling
near 130 MPa) and design for a finite life.

The limit in a real part is lower. Multiply `Se'` by each factor below.
The `endurance-limit` calculation does this.

### Surface factor

`ka = a × Sut^b`, with Sut in MPa.

| Surface                | a    | b      | ka at 400 MPa | ka at 600 MPa | ka at 1000 MPa |
| ---------------------- | ---- | ------ | ------------- | ------------- | -------------- |
| Ground                 | 1.58 | −0.085 | 0.95          | 0.92          | 0.88           |
| Machined or cold drawn | 4.51 | −0.265 | 0.92          | 0.83          | 0.72           |
| Hot rolled             | 57.7 | −0.718 | 0.78          | 0.58          | 0.40           |
| As forged              | 272  | −0.995 | 0.70          | 0.47          | 0.28           |

Stronger steels lose more to a rough surface: a high-strength shaft is
only worth its cost if it is ground.

### Size factor

`kb = 1.24 × d^−0.107` for 2.8 – 51 mm, `1.51 × d^−0.157` for 51 – 254 mm
(d in mm). About 0.9 at 20 mm, 0.85 at 35 mm, 0.8 at 60 mm. For axial
loading there is no size effect: `kb = 1`.

### Load factor

| Loading      | kc   |
| ------------ | ---- |
| Bending      | 1    |
| Axial        | 0.85 |
| Pure torsion | 0.59 |

When bending and torsion are combined through the von Mises stress, as in
`shaft-diameter-fatigue`, use `kc = 1`.

### Reliability factor

| Reliability | ke    |
| ----------- | ----- |
| 50 %        | 1.000 |
| 90 %        | 0.897 |
| 95 %        | 0.868 |
| 99 %        | 0.814 |
| 99.9 %      | 0.753 |
| 99.99 %     | 0.702 |

### Temperature and environment

No reduction for steel up to about 250 °C. Corrosion removes the endurance
limit altogether: a shaft running wet in water or salt needs a corrosion-
resistant material or a coating, not a bigger factor.

## Stress concentration

The nominal stress at a change of section is multiplied by a theoretical
factor `Kt` (bending) or `Kts` (torsion) that depends only on the geometry.

### First estimates, before the geometry is fixed

| Feature                                                 | Kt, bending | Kts, torsion |
| ------------------------------------------------------- | ----------- | ------------ |
| Shoulder with a sharp fillet (r / d ≈ 0.02)             | 2.7         | 2.2          |
| Shoulder with a well-rounded fillet (r / d ≈ 0.1)       | 1.7         | 1.5          |
| Keyway cut with an end mill (profile), r / d ≈ 0.02     | 2.14        | 3.0          |
| Keyway cut with a side cutter (sled runner)             | 1.7         | —            |
| Retaining-ring groove                                   | 5.0         | 3.0          |
| Transverse hole, d_hole / d ≈ 0.1                       | 2.2         | 1.8          |
| Press-fitted hub or bearing ring (fretting at the edge) | 2.0 – 2.5   | 1.5          |

A bearing's corner radius limits the shoulder fillet to r / d of about 0.02
– 0.06, so bearing shoulders are the sharp case. An undercut relief groove
beside the shoulder, or a spacer ring with a large internal radius, gets
round this.

### Shoulder fillet, by radius

For a stepped round shaft, d the smaller diameter and r the fillet radius.
The lower figure is for a small step (larger diameter about 1.2 × d), the
higher for a large one (1.5 – 2 × d).

| r / d | Kt, bending | Kts, torsion |
| ----- | ----------- | ------------ |
| 0.02  | 2.3 – 2.7   | 1.95 – 2.2   |
| 0.05  | 1.9 – 2.05  | 1.6 – 1.75   |
| 0.10  | 1.6 – 1.7   | 1.35 – 1.5   |
| 0.15  | 1.45 – 1.55 | 1.25 – 1.35  |
| 0.20  | 1.4         | 1.2 – 1.3    |

For a final design take the factor from a stress-concentration chart for
the exact geometry, or from a finite-element analysis.

### Notch sensitivity

Real materials do not feel the full theoretical factor at a small radius.
The fatigue factor is `Kf = 1 + q × (Kt − 1)`, with `q` between 0 and 1.
For steels in bending:

| Notch radius (mm) | q, Sut 400 MPa | q, Sut 700 MPa | q, Sut 1000 MPa |
| ----------------- | -------------- | -------------- | --------------- |
| 0.25              | 0.47           | 0.62           | 0.74            |
| 0.5               | 0.55           | 0.70           | 0.80            |
| 1.0               | 0.64           | 0.77           | 0.85            |
| 2.0               | 0.71           | 0.82           | 0.89            |
| 4.0               | 0.78           | 0.87           | 0.92            |

For a first pass take `Kf = Kt`, which is conservative. Refine with `q`
once a radius is chosen. Stronger steels are more notch-sensitive, which is
the second reason a stronger steel does not simply buy a smaller shaft.

## Ways to raise fatigue strength

In rough order of value: move the stress raiser to a low-moment section;
increase the fillet radius; reduce the step in diameter; improve the
surface finish in the fillet; cold roll or shot peen the fillet; only then
change to a stronger steel.
