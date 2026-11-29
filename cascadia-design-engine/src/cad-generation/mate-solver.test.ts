// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import {
  applyRigid,
  applyRotation,
  eulerToMatrix,
  matrixToEuler,
  placeFrame,
  solveMate,
  toRigid,
  toTransform3D,
} from './mate-solver'
import type { Frame, Vec3 } from './mate-solver'

const close = (a: Vec3, b: Vec3, tolerance = 1e-6) => {
  expect(Math.abs(a.x - b.x)).toBeLessThan(tolerance)
  expect(Math.abs(a.y - b.y)).toBeLessThan(tolerance)
  expect(Math.abs(a.z - b.z)).toBeLessThan(tolerance)
}

describe('euler convention', () => {
  it('applies X, then Y, then Z about the global axes — the render worker convention', () => {
    // rotateX(90) takes +Y to +Z; rotateZ(90) then takes +X to +Y and leaves +Z.
    const r = eulerToMatrix({ x: 90, y: 0, z: 90 })
    close(applyRotation(r, { x: 0, y: 1, z: 0 }), { x: 0, y: 0, z: 1 })
    close(applyRotation(r, { x: 1, y: 0, z: 0 }), { x: 0, y: 1, z: 0 })
  })

  it('round-trips through matrixToEuler for arbitrary and gimbal-locked angles', () => {
    const cases: Array<Vec3> = [
      { x: 0, y: 0, z: 0 },
      { x: 30, y: -45, z: 120 },
      { x: -170, y: 10, z: -95 },
      { x: 25, y: 90, z: 40 },
      { x: 25, y: -90, z: 40 },
      { x: 180, y: 0, z: 0 },
    ]
    const probe = { x: 0.3, y: -1.2, z: 2.5 }
    for (const angles of cases) {
      const r = eulerToMatrix(angles)
      const back = eulerToMatrix(matrixToEuler(r))
      // Angles are not unique; the rotation they describe must be.
      close(applyRotation(back, probe), applyRotation(r, probe))
    }
  })
})

describe('solveMate', () => {
  const anchor: Frame = {
    origin: { x: 10, y: 20, z: 5 },
    axis: { x: 0, y: 0, z: 1 },
    xAxis: { x: 1, y: 0, z: 0 },
  }

  it('brings the origins together and opposes the axes', () => {
    const child: Frame = {
      origin: { x: 3, y: 0, z: 0 },
      axis: { x: 1, y: 0, z: 0 },
    }
    const placed = solveMate(anchor, child)!
    const frame = placeFrame(placed, child)
    close(frame.origin, anchor.origin)
    close(frame.axis, { x: 0, y: 0, z: -1 })
  })

  it('handles the antiparallel case (child already faces the anchor) without moving it off-axis', () => {
    const child: Frame = {
      origin: { x: 0, y: 0, z: 0 },
      axis: { x: 0, y: 0, z: -1 },
    }
    const placed = solveMate(anchor, child)!
    close(placeFrame(placed, child).axis, { x: 0, y: 0, z: -1 })
    // Already opposed: no rotation at all, so a point beside the origin stays beside it.
    close(applyRigid(placed, { x: 1, y: 0, z: 0 }), { x: 11, y: 20, z: 5 })
  })

  it('handles the parallel case with a half turn', () => {
    const child: Frame = {
      origin: { x: 0, y: 0, z: 2 },
      axis: { x: 0, y: 0, z: 1 },
      xAxis: { x: 1, y: 0, z: 0 },
    }
    const placed = solveMate(anchor, child)!
    const frame = placeFrame(placed, child)
    close(frame.origin, anchor.origin)
    close(frame.axis, { x: 0, y: 0, z: -1 })
  })

  it('aligns the in-plane references when both frames carry one', () => {
    const child: Frame = {
      origin: { x: 0, y: 0, z: 0 },
      axis: { x: 0, y: 1, z: 0 },
      xAxis: { x: 0, y: 0, z: 1 },
    }
    const frame = placeFrame(solveMate(anchor, child)!, child)
    close(frame.axis, { x: 0, y: 0, z: -1 })
    close(frame.xAxis!, { x: 1, y: 0, z: 0 })
  })

  it('applies twist about the anchor axis and gap along it', () => {
    const child: Frame = {
      origin: { x: 0, y: 0, z: 0 },
      axis: { x: 0, y: 0, z: -1 },
      xAxis: { x: 1, y: 0, z: 0 },
    }
    const frame = placeFrame(
      solveMate(anchor, child, { twistDeg: 90, gapMm: 2 })!,
      child,
    )
    close(frame.origin, { x: 10, y: 20, z: 7 })
    close(frame.xAxis!, { x: 0, y: 1, z: 0 })
  })

  it('supports aligned facing (part dropped into a pocket)', () => {
    const child: Frame = {
      origin: { x: 0, y: 0, z: 4 },
      axis: { x: 0, y: 0, z: 1 },
    }
    const frame = placeFrame(
      solveMate(anchor, child, { facing: 'aligned' })!,
      child,
    )
    close(frame.axis, { x: 0, y: 0, z: 1 })
    close(frame.origin, anchor.origin)
  })

  it('survives the Transform3D round trip the render job goes through', () => {
    const child: Frame = {
      origin: { x: 4, y: -2, z: 7 },
      axis: { x: 0.3, y: -0.5, z: 0.81 },
      xAxis: { x: 1, y: 0.6, z: 0 },
    }
    const tilted: Frame = {
      origin: { x: -12, y: 8, z: 30 },
      axis: { x: 0.2, y: 0.9, z: -0.4 },
      xAxis: { x: 1, y: 0, z: 0.5 },
    }
    const solved = solveMate(tilted, child, { twistDeg: 37 })!
    const viaEuler = toRigid(toTransform3D(solved))
    const probe = { x: 9, y: 9, z: -9 }
    close(applyRigid(viaEuler, probe), applyRigid(solved, probe), 1e-4)
  })

  it('refuses a degenerate axis rather than inventing a pose', () => {
    expect(
      solveMate(anchor, {
        origin: { x: 0, y: 0, z: 0 },
        axis: { x: 0, y: 0, z: 0 },
      }),
    ).toBeNull()
  })
})
