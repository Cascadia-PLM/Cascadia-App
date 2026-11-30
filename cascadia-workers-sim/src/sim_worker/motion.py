# SPDX-License-Identifier: AGPL-3.0-or-later
# Copyright (c) 2026 Cascadia PLM LLC

"""``sim.motion`` — sweep a joint and find where moving parts hit fixed ones.

At every sampled joint value the moving parts are displaced from their placed
pose and intersected, solid against solid, with every fixed part (a bounding
box test first, then an exact boolean, as the CAD generator's
``find_interferences`` does). Moving parts travel together, so moving-moving
and fixed-fixed pairs are not this job's business — the assembly check covers
those at rest.

The sweep is sampled, so a collision narrower than the step is missed; the
edges of the clear range are then tightened by bisection, so the reported
limits are good to 1/64 of a step rather than to a whole one.

The pure parts (sampling, the clear range) import no CAD kernel; the kernel
is imported inside :func:`compute_motion`, which only the compute child calls.
"""

from __future__ import annotations

import time
from typing import Callable, Optional

from .models import (
    MotionFirstCollision,
    MotionInterference,
    MotionPayload,
    MotionRange,
    MotionResult,
    MotionStep,
)

DEFAULT_MIN_VOLUME_MM3 = 1.0
MAX_STEPS = 361
# Bisections per edge of the clear range: 6 narrows a step to 1/64 of itself.
REFINE_ITERATIONS = 6


def sample_values(minimum: float, maximum: float, steps: int) -> list[float]:
    """``steps`` evenly spaced values from min to max, both included — plus 0
    when it lies strictly inside the range and is not already a sample, since
    0 is the placed pose every other value is measured from."""
    lo, hi = (minimum, maximum) if minimum <= maximum else (maximum, minimum)
    count = max(2, min(int(steps), MAX_STEPS))
    if hi == lo:
        return [lo]
    values = [lo + (hi - lo) * i / (count - 1) for i in range(count)]
    values[-1] = hi
    tolerance = (hi - lo) * 1e-9
    if lo < 0.0 < hi and all(abs(v) > tolerance for v in values):
        values.append(0.0)
        values.sort()
    return [0.0 if abs(v) <= tolerance else v for v in values]


def anchor_index(values: list[float]) -> int:
    """Index of the reference position: 0 when sampled, else the value
    nearest it (a range that does not include the placed pose)."""
    return min(range(len(values)), key=lambda i: (abs(values[i]), i))


def clear_run(collided: list[bool], anchor: int) -> Optional[tuple[int, int]]:
    """The contiguous run of collision-free samples containing ``anchor``, as
    (first index, last index) — or None when the anchor itself collides."""
    if not collided or collided[anchor]:
        return None
    lo = anchor
    while lo > 0 and not collided[lo - 1]:
        lo -= 1
    hi = anchor
    while hi < len(collided) - 1 and not collided[hi + 1]:
        hi += 1
    return lo, hi


def bisect_boundary(
    clear_value: float,
    colliding_value: float,
    collides: Callable[[float], bool],
    iterations: int = REFINE_ITERATIONS,
) -> tuple[float, float]:
    """Narrow the gap between a clear value and a colliding one. Returns
    (last value known clear, first value known to collide)."""
    clear, hit = clear_value, colliding_value
    for _ in range(iterations):
        middle = (clear + hit) / 2.0
        if collides(middle):
            hit = middle
        else:
            clear = middle
    return clear, hit


def _pair_key(a: str, b: str) -> frozenset[str]:
    return frozenset((a, b))


def compute_motion(
    payload: MotionPayload, paths: dict[str, str], budget_s: float
) -> MotionResult:
    """Run the sweep. ``paths`` maps stepFileId to a readable STEP file."""
    from . import geometry  # noqa: PLC0415 — kernel stays out of the worker
    from .transforms import joint_matrix, placement_matrix  # noqa: PLC0415

    started = time.monotonic()
    issues: list[str] = []
    joint = payload.joint
    threshold = DEFAULT_MIN_VOLUME_MM3 if payload.minVolumeMm3 is None else payload.minVolumeMm3

    try:
        joint_matrix(joint.type, _xyz(joint.origin), _xyz(joint.axis), 0.0)
    except ValueError as exc:
        return MotionResult(ok=False, issues=[f"joint: {exc}"])

    if not any(p.moving for p in payload.parts):
        return MotionResult(ok=False, issues=["no part is marked moving: nothing to sweep"])
    if all(p.moving for p in payload.parts):
        return MotionResult(
            ok=False,
            issues=["every part is marked moving: there is nothing fixed to collide with"],
        )

    # Load and place. One kernel read per distinct file.
    loaded: dict[str, object] = {}
    placements: dict[str, object] = {}
    placed: dict[str, object] = {}
    for part in payload.parts:
        label = f"{part.name} ({part.tempId})"
        path = paths.get(part.stepFileId)
        if not path:
            issues.append(f"{label}: STEP file {part.stepFileId} was not found")
            continue
        try:
            if part.stepFileId not in loaded:
                loaded[part.stepFileId] = geometry.load_step(path, label)
            matrix = placement_matrix(_xyz(part.transform.translation), _xyz(part.transform.rotation))
            placements[part.tempId] = matrix
            placed[part.tempId] = geometry.transform_shape(loaded[part.stepFileId], matrix)
        except geometry.GeometryError as exc:
            issues.append(str(exc))
    if issues:
        return MotionResult(ok=False, issues=issues)

    moving = [p for p in payload.parts if p.moving]
    fixed = [p for p in payload.parts if not p.moving]
    ignored = {_pair_key(a, b) for a, b in payload.ignorePairs}
    fixed_boxes = {p.tempId: geometry.bounding_box(placed[p.tempId]) for p in fixed}
    base_shape = {p.tempId: loaded[p.stepFileId] for p in moving}
    failed_pairs: set[str] = set()

    cache: dict[float, list[MotionInterference]] = {}

    def interferences_at(value: float) -> list[MotionInterference]:
        if value in cache:
            return cache[value]
        displacement = joint_matrix(joint.type, _xyz(joint.origin), _xyz(joint.axis), value)
        found: list[MotionInterference] = []
        for mover in moving:
            shape = geometry.transform_shape(
                base_shape[mover.tempId], displacement @ placements[mover.tempId]
            )
            box = geometry.bounding_box(shape)
            for other in fixed:
                if _pair_key(mover.tempId, other.tempId) in ignored:
                    continue
                if not geometry.boxes_overlap(box, fixed_boxes[other.tempId]):
                    continue
                try:
                    volume = geometry.overlap_volume(shape, placed[other.tempId])
                except Exception:
                    failed_pairs.add(f"{mover.name} / {other.name}")
                    continue
                if volume >= threshold and volume > 0.0:
                    found.append(
                        MotionInterference(
                            aTempId=mover.tempId, aName=mover.name,
                            bTempId=other.tempId, bName=other.name,
                            volumeMm3=round(volume, 4),
                        )
                    )
        found.sort(key=lambda item: -item.volumeMm3)
        cache[value] = found
        return found

    values = sample_values(joint.min, joint.max, joint.steps)
    # Leave time to report: stop sampling at 85% of the budget.
    deadline = started + budget_s * 0.85
    steps: list[MotionStep] = []
    for value in values:
        if time.monotonic() > deadline:
            issues.append(
                f"the sweep ran out of time after {len(steps)} of {len(values)} positions; "
                "use fewer steps, fewer parts, or ignorePairs for parts that cannot meet"
            )
            break
        steps.append(MotionStep(value=round(value, 6), interferences=interferences_at(value)))

    if len(steps) < len(values):
        return MotionResult(ok=False, steps=steps, issues=issues)

    collided = [bool(step.interferences) for step in steps]
    anchor = anchor_index(values)
    run = clear_run(collided, anchor)

    clear_range: Optional[MotionRange] = None
    first: Optional[MotionFirstCollision] = None

    def describe(value: float) -> Optional[MotionFirstCollision]:
        hits = interferences_at(value)
        if not hits:
            return None
        worst = hits[0]
        return MotionFirstCollision(
            value=round(value, 6), aName=worst.aName, bName=worst.bName,
            volumeMm3=worst.volumeMm3,
        )

    if run is None:
        first = describe(values[anchor])
    else:
        lo, hi = run
        clear_lo, clear_hi = values[lo], values[hi]
        candidates: list[MotionFirstCollision] = []
        can_refine = time.monotonic() < deadline
        if hi < len(values) - 1:
            hit_value = values[hi + 1]
            if can_refine:
                clear_hi, hit_value = bisect_boundary(
                    clear_hi, hit_value, lambda v: bool(interferences_at(v))
                )
            found = describe(hit_value)
            if found:
                candidates.append(found)
        if lo > 0:
            hit_value = values[lo - 1]
            if can_refine:
                clear_lo, hit_value = bisect_boundary(
                    clear_lo, hit_value, lambda v: bool(interferences_at(v))
                )
            found = describe(hit_value)
            if found:
                candidates.append(found)
        clear_range = MotionRange(min=round(clear_lo, 6), max=round(clear_hi, 6))
        if candidates:
            reference = values[anchor]
            first = min(candidates, key=lambda c: abs(c.value - reference))

    if failed_pairs:
        issues.append(
            "the overlap of these pairs could not be computed at some positions and "
            "was not checked there: " + ", ".join(sorted(failed_pairs))
        )

    return MotionResult(
        ok=not any(collided) and not issues,
        steps=steps,
        clearRange=clear_range,
        firstCollision=first,
        issues=issues,
    )


def _xyz(v) -> tuple[float, float, float]:
    return float(v.x), float(v.y), float(v.z)
