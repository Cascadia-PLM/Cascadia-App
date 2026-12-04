// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { rewriteConverterGlb } from './glb-nodes'

/**
 * Build a minimal but spec-shaped GLB: 12-byte header, one JSON chunk padded
 * with spaces, one BIN chunk.
 */
function buildGlb(json: unknown, bin: Buffer): Buffer {
  const jsonRaw = Buffer.from(JSON.stringify(json), 'utf8')
  const padded = Math.ceil(jsonRaw.length / 4) * 4
  const jsonChunk = Buffer.alloc(8 + padded, 0x20)
  jsonChunk.writeUInt32LE(padded, 0)
  jsonChunk.writeUInt32LE(0x4e4f534a, 4)
  jsonRaw.copy(jsonChunk, 8)

  const binChunk = Buffer.alloc(8 + bin.length)
  binChunk.writeUInt32LE(bin.length, 0)
  binChunk.writeUInt32LE(0x004e4942, 4)
  bin.copy(binChunk, 8)

  const header = Buffer.alloc(12)
  header.writeUInt32LE(0x46546c67, 0)
  header.writeUInt32LE(2, 4)
  header.writeUInt32LE(12 + jsonChunk.length + binChunk.length, 8)
  return Buffer.concat([header, jsonChunk, binChunk])
}

function readJson(glb: Buffer): Record<string, unknown> {
  const jsonLength = glb.readUInt32LE(12)
  expect(glb.readUInt32LE(16)).toBe(0x4e4f534a)
  return JSON.parse(
    glb.subarray(20, 20 + jsonLength).toString('utf8'),
  ) as Record<string, unknown>
}

function readBinary(glb: Buffer): Buffer {
  const jsonLength = glb.readUInt32LE(12)
  const binStart = 20 + jsonLength
  const binLength = glb.readUInt32LE(binStart)
  return glb.subarray(binStart + 8, binStart + 8 + binLength)
}

describe('rewriteConverterGlb', () => {
  const bin = Buffer.from([1, 2, 3, 4])

  const json = {
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [
      { name: 'GearTank', children: [1, 2] },
      { name: 'Body001', mesh: 0 },
      { name: 'Body001', mesh: 1 },
    ],
    meshes: [
      { primitives: [{ indices: 0 }] },
      { primitives: [{ indices: 1 }] },
    ],
    materials: [{ name: 'mat_0' }],
    accessors: [{ count: 6 }, { count: 9 }],
  }

  it('assigns unique node keys, writes extras and a manifest', () => {
    const rewritten = rewriteConverterGlb(buildGlb(json, bin))
    const gltf = readJson(rewritten.glb) as {
      nodes: Array<{ name: string; extras?: Record<string, unknown> }>
    }

    expect(rewritten.nodes).toHaveLength(2)
    expect(rewritten.nodes.map((node) => node.nodeKey)).toEqual([
      'GearTank/Body001',
      'GearTank/Body001#2',
    ])
    expect(new Set(rewritten.nodes.map((node) => node.nodeKey)).size).toBe(2)
    expect(rewritten.nodes[0]?.path).toEqual(['GearTank', 'Body001'])
    expect(rewritten.nodes[0]?.name).toBe('Body001')
    expect(rewritten.nodes.map((node) => node.polygonCount)).toEqual([2, 3])

    // Node names are keys and extras carry the same key plus the part/path.
    expect(gltf.nodes[1]?.name).toBe('GearTank/Body001')
    expect(gltf.nodes[1]?.extras?.cascadiaNodeKey).toBe('GearTank/Body001')
    expect(gltf.nodes[1]?.extras?.cascadiaPartName).toBe('Body001')
    expect(gltf.nodes[2]?.extras?.cascadiaNodeKey).toBe('GearTank/Body001#2')

    expect(rewritten.stats.polygonCount).toBe(5)
    expect(rewritten.stats.hasColors).toBe(true)
  })

  it('puts the scene under one root that reads as Y-up millimetres', () => {
    // The converter writes metres on the CAD's own axes (Z up). A point it
    // puts at (1, 2, 3) has to reach the viewer where the Python writer
    // would have put it: millimetres, with CAD +Z as world +Y.
    const placed = {
      ...json,
      nodes: [
        { name: 'GearTank', children: [1, 2] },
        { name: 'Body001', mesh: 0, translation: [1, 2, 3] },
        { name: 'Body001', mesh: 1 },
      ],
    }
    const rewritten = rewriteConverterGlb(buildGlb(placed, bin))
    const gltf = readJson(rewritten.glb) as {
      scenes: Array<{ nodes: Array<number> }>
      nodes: Array<{
        children?: Array<number>
        rotation?: [number, number, number, number]
        scale?: [number, number, number]
        translation?: [number, number, number]
      }>
    }

    // One root, holding what the scene held before.
    const [frameIndex, ...others] = gltf.scenes[0]?.nodes ?? []
    expect(others).toEqual([])
    const frame = gltf.nodes[frameIndex ?? -1]
    expect(frame?.children).toEqual([0])

    // Where the part's origin ends up in the world: scaled, then rotated by
    // the frame's quaternion (v' = v + 2w(q x v) + 2 q x (q x v)).
    const [sx, sy, sz] = frame?.scale ?? [1, 1, 1]
    const [qx, qy, qz, qw] = frame?.rotation ?? [0, 0, 0, 1]
    const [tx, ty, tz] = gltf.nodes[1]?.translation ?? [0, 0, 0]
    const v = [tx * sx, ty * sy, tz * sz] as const
    const cross = (
      a: readonly [number, number, number],
      b: readonly [number, number, number],
    ) =>
      [
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
      ] as const
    const q = [qx, qy, qz] as const
    const qv = cross(q, v)
    const qqv = cross(q, qv)
    const world = v.map((c, i) => c + 2 * qw * (qv[i] ?? 0) + 2 * (qqv[i] ?? 0))

    expect(world[0]).toBeCloseTo(1000, 6)
    expect(world[1]).toBeCloseTo(3000, 6)
    expect(world[2]).toBeCloseTo(-2000, 6)

    // The frame is not part of the assembly: no path or key mentions it.
    expect(rewritten.nodes.map((node) => node.path)).toEqual([
      ['GearTank', 'Body001'],
      ['GearTank', 'Body001'],
    ])
  })

  it('rebuilds a valid, 4-byte-padded JSON chunk and preserves the BIN chunk', () => {
    const rewritten = rewriteConverterGlb(buildGlb(json, bin))
    const jsonLength = rewritten.glb.readUInt32LE(12)
    expect(jsonLength % 4).toBe(0)
    expect(rewritten.glb.readUInt32LE(8)).toBe(rewritten.glb.length)
    expect(readBinary(rewritten.glb)).toEqual(bin)
    expect(rewritten.jsonBytesAfter).toBe(jsonLength)
  })
})
