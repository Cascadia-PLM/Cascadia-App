// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Mate solver: turn "this interface meets that interface" into a transform.
 *
 * The assembly planner used to be asked for a translation and three Euler
 * angles per child, working from bounding-box sizes. A language model is good
 * at deciding *which* feature meets which and bad at composing rotations in
 * its head, and the result was parts that floated near each other at
 * plausible-looking angles. With interface frames (where a feature is in its
 * part's coordinates, and which way it faces) the arithmetic is exact and
 * belongs here: the model names the mate, this computes the placement.
 *
 * Conventions, shared with the render worker and `assembly-script.ts`:
 * a `Transform3D` is rotateX, then rotateY, then rotateZ about the GLOBAL
 * axes through the origin (degrees), then a translation. As a matrix that is
 * R = Rz · Ry · Rx, and a point maps to R·p + t.
 */

import type { Transform3D } from './types'

export interface Vec3 {
  x: number
  y: number
  z: number
}

/** A feature's pose: a point on it, the direction it faces, and optionally an in-plane reference. */
export interface Frame {
  origin: Vec3
  axis: Vec3
  xAxis?: Vec3 | null
}

/** Row-major 3×3 rotation. */
export type Mat3 = [
  [number, number, number],
  [number, number, number],
  [number, number, number],
]

export interface RigidTransform {
  rotation: Mat3
  translation: Vec3
}

export interface MateOptions {
  /**
   * `opposed` (default): the two features face each other, as two mating
   * faces do, or a shaft entering a bore. `aligned`: they face the same way,
   * as a part dropped into a pocket that opens the same direction it does.
   */
  facing?: 'opposed' | 'aligned'
  /** Extra rotation about the mate axis, after any xAxis alignment. Degrees. */
  twistDeg?: number
  /** Separation along the anchor's axis; 0 is contact. Millimetres. */
  gapMm?: number
}

const DEG = Math.PI / 180

export const IDENTITY: Mat3 = [
  [1, 0, 0],
  [0, 1, 0],
  [0, 0, 1],
]

function dot(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z
}

function cross(a: Vec3, b: Vec3): Vec3 {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  }
}

function scale(a: Vec3, k: number): Vec3 {
  return { x: a.x * k, y: a.y * k, z: a.z * k }
}

function add(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z }
}

function sub(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z }
}

function norm(a: Vec3): number {
  return Math.sqrt(dot(a, a))
}

/** Unit vector, or null for a zero (or non-finite) one. */
export function unit(a: Vec3): Vec3 | null {
  const n = norm(a)
  if (!Number.isFinite(n) || n < 1e-9) return null
  return scale(a, 1 / n)
}

export function applyRotation(r: Mat3, v: Vec3): Vec3 {
  return {
    x: r[0][0] * v.x + r[0][1] * v.y + r[0][2] * v.z,
    y: r[1][0] * v.x + r[1][1] * v.y + r[1][2] * v.z,
    z: r[2][0] * v.x + r[2][1] * v.y + r[2][2] * v.z,
  }
}

export function multiply(a: Mat3, b: Mat3): Mat3 {
  const cell = (i: 0 | 1 | 2, j: 0 | 1 | 2) =>
    a[i][0] * b[0][j] + a[i][1] * b[1][j] + a[i][2] * b[2][j]
  return [
    [cell(0, 0), cell(0, 1), cell(0, 2)],
    [cell(1, 0), cell(1, 1), cell(1, 2)],
    [cell(2, 0), cell(2, 1), cell(2, 2)],
  ]
}

/** Rotation by `angle` radians about a unit `axis` (Rodrigues). */
export function axisAngle(axis: Vec3, angle: number): Mat3 {
  const c = Math.cos(angle)
  const s = Math.sin(angle)
  const t = 1 - c
  const { x, y, z } = axis
  return [
    [t * x * x + c, t * x * y - s * z, t * x * z + s * y],
    [t * x * y + s * z, t * y * y + c, t * y * z - s * x],
    [t * x * z - s * y, t * y * z + s * x, t * z * z + c],
  ]
}

/** Any unit vector perpendicular to `v`. */
function perpendicular(v: Vec3): Vec3 {
  const helper =
    Math.abs(v.x) < 0.9 ? { x: 1, y: 0, z: 0 } : { x: 0, y: 1, z: 0 }
  return unit(cross(v, helper)) ?? { x: 0, y: 0, z: 1 }
}

/** The smallest rotation taking unit `from` onto unit `to`. */
export function rotationBetween(from: Vec3, to: Vec3, hint?: Vec3): Mat3 {
  const c = Math.max(-1, Math.min(1, dot(from, to)))
  if (c > 1 - 1e-12) return IDENTITY
  if (c < -1 + 1e-12) {
    // Antiparallel: a half turn about any perpendicular. Prefer the caller's
    // in-plane reference so the result is the flip a person would expect.
    let axis = hint ? unit(sub(hint, scale(from, dot(hint, from)))) : null
    axis ??= perpendicular(from)
    return axisAngle(axis, Math.PI)
  }
  const axis = unit(cross(from, to))
  if (!axis) return IDENTITY
  return axisAngle(axis, Math.acos(c))
}

/** Transform3D rotation (degrees, X then Y then Z about global axes) → matrix. */
export function eulerToMatrix(rotation: Vec3): Mat3 {
  const rx = axisAngle({ x: 1, y: 0, z: 0 }, rotation.x * DEG)
  const ry = axisAngle({ x: 0, y: 1, z: 0 }, rotation.y * DEG)
  const rz = axisAngle({ x: 0, y: 0, z: 1 }, rotation.z * DEG)
  return multiply(rz, multiply(ry, rx))
}

/** Inverse of `eulerToMatrix`, in degrees. At gimbal lock Z is taken as 0. */
export function matrixToEuler(r: Mat3): Vec3 {
  const sy = -r[2][0]
  if (Math.abs(sy) > 1 - 1e-9) {
    const y = sy > 0 ? 90 : -90
    // R = Rz·Ry·Rx with cos(y)=0: only x∓z is determined; fix z = 0.
    const x = Math.atan2(sy > 0 ? r[0][1] : -r[0][1], r[1][1]) / DEG
    return clean({ x, y, z: 0 })
  }
  return clean({
    x: Math.atan2(r[2][1], r[2][2]) / DEG,
    y: Math.asin(sy) / DEG,
    z: Math.atan2(r[1][0], r[0][0]) / DEG,
  })
}

function clean(v: Vec3): Vec3 {
  const tidy = (n: number) => {
    const rounded = Math.round(n * 1e6) / 1e6
    return Object.is(rounded, -0) ? 0 : rounded
  }
  return { x: tidy(v.x), y: tidy(v.y), z: tidy(v.z) }
}

export function toRigid(transform: Transform3D): RigidTransform {
  return {
    rotation: eulerToMatrix(transform.rotation),
    translation: { ...transform.translation },
  }
}

export function toTransform3D(rigid: RigidTransform): Transform3D {
  return {
    translation: clean(rigid.translation),
    rotation: matrixToEuler(rigid.rotation),
  }
}

export function applyRigid(rigid: RigidTransform, point: Vec3): Vec3 {
  return add(applyRotation(rigid.rotation, point), rigid.translation)
}

/** A frame given in a part's coordinates, moved to where the part was placed. */
export function placeFrame(rigid: RigidTransform, frame: Frame): Frame {
  return {
    origin: applyRigid(rigid, frame.origin),
    axis: applyRotation(rigid.rotation, frame.axis),
    xAxis: frame.xAxis ? applyRotation(rigid.rotation, frame.xAxis) : null,
  }
}

/**
 * Place a child so that its `childFrame` (in the child's own coordinates)
 * meets `anchorFrame` (already in assembly coordinates).
 *
 * The origins coincide (offset by `gapMm` along the anchor's axis) and the
 * axes are opposed or aligned. Rotation about the mate axis is fixed by the
 * two frames' `xAxis` when both have one — the child's reference direction
 * is brought onto the anchor's — and otherwise left as the smallest rotation
 * that aligns the axes; `twistDeg` then turns the child further about it.
 *
 * Returns null when either axis is degenerate.
 */
export function solveMate(
  anchorFrame: Frame,
  childFrame: Frame,
  options: MateOptions = {},
): RigidTransform | null {
  const anchorAxis = unit(anchorFrame.axis)
  const childAxis = unit(childFrame.axis)
  if (!anchorAxis || !childAxis) return null

  const target =
    options.facing === 'aligned' ? anchorAxis : scale(anchorAxis, -1)

  const childX = childFrame.xAxis ? unit(childFrame.xAxis) : null
  let rotation = rotationBetween(childAxis, target, childX ?? undefined)

  // Resolve the spin about the mate axis from the in-plane references.
  const anchorX = anchorFrame.xAxis ? unit(anchorFrame.xAxis) : null
  if (anchorX && childX) {
    const inPlane = (v: Vec3) => unit(sub(v, scale(target, dot(v, target))))
    const want = inPlane(anchorX)
    const have = inPlane(applyRotation(rotation, childX))
    if (want && have) {
      const angle = Math.atan2(dot(cross(have, want), target), dot(have, want))
      rotation = multiply(axisAngle(target, angle), rotation)
    }
  }

  if (options.twistDeg) {
    // About the anchor's own axis, so a positive twist reads the same way
    // whichever way the child faces.
    rotation = multiply(axisAngle(anchorAxis, options.twistDeg * DEG), rotation)
  }

  const meet = add(anchorFrame.origin, scale(anchorAxis, options.gapMm ?? 0))
  const translation = sub(meet, applyRotation(rotation, childFrame.origin))
  return { rotation, translation }
}
