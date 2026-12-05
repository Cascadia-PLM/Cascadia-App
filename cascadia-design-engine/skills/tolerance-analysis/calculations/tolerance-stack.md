---
name: tolerance-stack
description: >-
  Worst-case and root-sum-square (RSS) totals of a tolerance stack-up of up to
  eight contributors, and the resulting minimum and maximum of the gap they
  set.
inputs:
  nominal_gap:
    unit: mm
    description: Nominal value of the gap or closing dimension, from the nominal sizes with their signs
    default: 0
  t1:
    unit: mm
    description: Tolerance of contributor 1, as the ± value (0.1 for ± 0.1)
    default: 0
    min: 0
  t2:
    unit: mm
    description: Tolerance of contributor 2
    default: 0
    min: 0
  t3:
    unit: mm
    description: Tolerance of contributor 3
    default: 0
    min: 0
  t4:
    unit: mm
    description: Tolerance of contributor 4
    default: 0
    min: 0
  t5:
    unit: mm
    description: Tolerance of contributor 5
    default: 0
    min: 0
  t6:
    unit: mm
    description: Tolerance of contributor 6
    default: 0
    min: 0
  t7:
    unit: mm
    description: Tolerance of contributor 7
    default: 0
    min: 0
  t8:
    unit: mm
    description: Tolerance of contributor 8
    default: 0
    min: 0
outputs:
  worst_case:
    unit: mm
    description: Sum of the tolerances (±)
  rss:
    unit: mm
    description: Root-sum-square of the tolerances (±)
  gap_min_worst_case:
    unit: mm
    description: Smallest gap with every contributor at its worst limit; negative is interference
  gap_max_worst_case:
    unit: mm
    description: Largest gap with every contributor at its worst limit
  gap_min_rss:
    unit: mm
    description: Smallest gap expected statistically
  gap_max_rss:
    unit: mm
    description: Largest gap expected statistically
  largest_share:
    description: Share of the RSS variance that comes from the largest single contributor
examples:
  - inputs: { nominal_gap: 0.5, t1: 0.1, t2: 0.05, t3: 0.2, t4: 0.05 }
    expect:
      worst_case: 0.4
      rss: 0.23452
      gap_min_worst_case: 0.1
      gap_max_worst_case: 0.9
      gap_min_rss: 0.26548
      gap_max_rss: 0.73452
      largest_share: 0.72727
    tolerance: 0.0005
---

# Tolerance stack-up

```calc
worst_case = t1 + t2 + t3 + t4 + t5 + t6 + t7 + t8
sum_of_squares = t1^2 + t2^2 + t3^2 + t4^2 + t5^2 + t6^2 + t7^2 + t8^2
rss = sqrt(sum_of_squares)
gap_min_worst_case = nominal_gap - worst_case
gap_max_worst_case = nominal_gap + worst_case
gap_min_rss = nominal_gap - rss
gap_max_rss = nominal_gap + rss
largest = max(t1, t2, t3, t4, t5, t6, t7, t8)
largest_share = if(sum_of_squares > 0, largest^2 / sum_of_squares, 0)
```

**RSS assumes** each contributor varies independently, is centred on its
nominal, and is made by a process whose ± tolerance spans about three
standard deviations. Parts made in ones and twos, or by a process that
drifts to one side (tool wear, a printer that always prints holes small),
do not meet that: use the worst case, or widen the RSS result by 1.5.

**Reading `largest_share`.** Above about 0.5, one contributor dominates:
tightening any other does almost nothing.

For more than eight contributors, combine several into one first (their
worst-case sum for a worst-case study, their RSS for a statistical one).
