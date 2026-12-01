// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Give a wasm-converted GLB the part structure the viewer and the BOM need.
 *
 * The OCCT `RWGltf_CafWriter` path writes the XCAF assembly tree, but leaves
 * each node as the raw CAD name and carries no PLM identity — and those names
 * legitimately repeat (`Body001` x N). The Python structured writer instead
 * gave every leaf a unique instance key plus metadata
 * (`cascadia-workers-cad/src/cad_converter/gltf_writer.py`):
 *
 * - `node.name = nodeKey` and
 *   `node.extras = { cascadiaNodeKey, cascadiaPartName, cascadiaPath }`, which
 *   the viewer's `CADModel.tsx` reads back out of three.js `userData` for
 *   picking/highlighting; and
 * - a `cadMetadata.nodes` manifest row per leaf, which
 *   `CadModelNodeService.listNodes` serves at `/api/v1/files/:id/cad-nodes`
 *   for the assembly part tree and BOM matching.
 *
 * This module reproduces both by post-processing the GLB on the Node side: it
 * walks the scene graph, assigns `baseKey` / `baseKey#2` / `baseKey#3` keys with
 * the Python writer's scheme (base key = instance path joined by '/'), writes
 * `extras`, and rebuilds the GLB JSON chunk. The BIN chunk is copied verbatim,
 * and the JSON chunk is padded with spaces to its 4-byte boundary as the GLB
 * spec requires.
 */

const GLB_MAGIC = 0x46546c67
const GLB_JSON_CHUNK = 0x4e4f534a
const GLB_VERSION = 2

/** A glTF node, restricted to what this walk needs. */
interface GltfNode {
  name?: string
  mesh?: number
  children?: Array<number>
  extras?: Record<string, unknown>
}

interface GltfAccessor {
  count?: number
}

interface GltfPrimitive {
  indices?: number
  attributes?: Record<string, unknown>
}

interface GltfMesh {
  primitives?: Array<GltfPrimitive>
}

interface GltfJson {
  scene?: number
  scenes?: Array<{ nodes?: Array<number> }>
  nodes?: Array<GltfNode>
  meshes?: Array<GltfMesh>
  materials?: Array<unknown>
  accessors?: Array<GltfAccessor>
  [key: string]: unknown
}

export interface CadNodeManifestEntry {
  /** Unique instance key: the instance path joined with '/', `#2` on repeats. */
  nodeKey: string
  /** The part's authored name (the leaf node's own name). */
  name: string
  /** Instance path from the scene root down to the leaf. */
  path: Array<string>
  polygonCount: number
}

export interface GlbNodeStats {
  polygonCount: number
  meshes: number
  nodes: number
  materials: number
  hasColors: boolean
}

export interface GlbNodeRewriteResult {
  /** The rewritten GLB (JSON chunk rebuilt, BIN chunk unchanged). */
  glb: Buffer
  nodes: Array<CadNodeManifestEntry>
  stats: GlbNodeStats
  /** JSON chunk payload sizes, before and after, for the job log. */
  jsonBytesBefore: number
  jsonBytesAfter: number
}

/**
 * Count a mesh's triangles from its primitives' accessors.
 *
 * GLB primitives are indexed (usually) or non-indexed; either way the triangle
 * count is the relevant accessor's element count / 3.
 */
function meshPolygonCount(
  gltf: GltfJson,
  meshes: Array<GltfMesh>,
  meshIndex: number,
): number {
  const mesh = meshes[meshIndex]
  let triangles = 0
  for (const primitive of mesh?.primitives ?? []) {
    const position = primitive.attributes?.POSITION
    const accessorIndex =
      typeof primitive.indices === 'number'
        ? primitive.indices
        : typeof position === 'number'
          ? position
          : undefined
    const count =
      accessorIndex === undefined
        ? 0
        : (gltf.accessors?.[accessorIndex]?.count ?? 0)
    triangles += Math.floor(count / 3)
  }
  return triangles
}

function readGlbChunks(glb: Buffer): {
  json: GltfJson
  jsonBytes: number
  remainder: Buffer
} {
  if (glb.length < 20 || glb.readUInt32LE(0) !== GLB_MAGIC) {
    throw new Error('Not a GLB: bad magic')
  }
  if (glb.readUInt32LE(4) !== GLB_VERSION) {
    throw new Error(`Unsupported GLB version: ${glb.readUInt32LE(4)}`)
  }
  const jsonLength = glb.readUInt32LE(12)
  if (glb.readUInt32LE(16) !== GLB_JSON_CHUNK) {
    throw new Error('GLB first chunk is not JSON')
  }
  const jsonEnd = 20 + jsonLength
  if (jsonEnd > glb.length) {
    throw new Error('Truncated GLB JSON chunk')
  }
  const json = JSON.parse(
    glb.subarray(20, jsonEnd).toString('utf8'),
  ) as GltfJson
  // Everything after the JSON chunk is left byte-identical: normally exactly
  // one BIN chunk, whose header and payload this rewrite must not touch.
  return { json, jsonBytes: jsonLength, remainder: glb.subarray(jsonEnd) }
}

function uniqueNodeKey(path: Array<string>, seen: Map<string, number>): string {
  const baseKey = path.join('/')
  const count = seen.get(baseKey) ?? 0
  seen.set(baseKey, count + 1)
  return count === 0 ? baseKey : `${baseKey}#${count + 1}`
}

/**
 * Rewrite `glb` so every mesh-bearing leaf has a unique `cascadiaNodeKey` and
 * return the manifest that belongs on the vault row.
 *
 * A node with a mesh is a selectable part. Nodes without one are grouping
 * nodes (the scene root, XCAF sub-assemblies) and appear only in paths.
 */
export function rewriteGlbNodeKeys(glb: Buffer): GlbNodeRewriteResult {
  const { json, jsonBytes, remainder } = readGlbChunks(glb)
  const nodes = json.nodes ?? []
  const meshes = json.meshes ?? []
  const sceneIndex = json.scene ?? 0
  const roots = json.scenes?.[sceneIndex]?.nodes ?? []

  const manifest: Array<CadNodeManifestEntry> = []
  const seenKeys = new Map<string, number>()
  const visited = new Set<number>()

  const walk = (nodeIndex: number, parentPath: Array<string>): void => {
    if (visited.has(nodeIndex)) return
    visited.add(nodeIndex)
    const node = nodes[nodeIndex]
    if (!node) return
    const name = node.name ?? `node_${nodeIndex}`
    const path = [...parentPath, name]

    if (typeof node.mesh === 'number') {
      const nodeKey = uniqueNodeKey(path, seenKeys)
      const polygonCount = meshPolygonCount(json, meshes, node.mesh)
      // Mirror the Python structured writer: the node's name is the key, the
      // viewer reads the same key from extras (three.js copies extras into
      // `userData`), and the manifest uses the leaf's authored name.
      node.name = nodeKey
      node.extras = {
        ...node.extras,
        cascadiaNodeKey: nodeKey,
        cascadiaPartName: name,
        cascadiaPath: path,
      }
      manifest.push({ nodeKey, name, path, polygonCount })
    }

    for (const child of node.children ?? []) {
      walk(child, path)
    }
  }

  for (const root of roots) walk(root, [])

  // A GLB with no scene list (a single-mesh writer) still has nodes; treat any
  // node not reachable from a scene as a root so structure is never silently
  // dropped.
  if (roots.length === 0) {
    for (const [index] of nodes.entries()) {
      if (!visited.has(index)) walk(index, [])
    }
  }

  let polygonCount = 0
  for (const entry of manifest) polygonCount += entry.polygonCount
  const materials = json.materials?.length ?? 0
  const stats: GlbNodeStats = {
    polygonCount,
    meshes: meshes.length,
    nodes: nodes.length,
    materials,
    hasColors: materials > 0,
  }

  const jsonText = JSON.stringify(json)
  const jsonRaw = Buffer.from(jsonText, 'utf8')
  // The GLB JSON chunk is padded with spaces (0x20) to a 4-byte boundary.
  const paddedLength = Math.ceil(jsonRaw.length / 4) * 4
  const jsonChunk = Buffer.alloc(8 + paddedLength, 0x20)
  jsonChunk.writeUInt32LE(paddedLength, 0)
  jsonChunk.writeUInt32LE(GLB_JSON_CHUNK, 4)
  jsonRaw.copy(jsonChunk, 8)

  const header = Buffer.alloc(12)
  header.writeUInt32LE(GLB_MAGIC, 0)
  header.writeUInt32LE(GLB_VERSION, 4)
  header.writeUInt32LE(12 + jsonChunk.length + remainder.length, 8)

  return {
    glb: Buffer.concat([header, jsonChunk, remainder]),
    nodes: manifest,
    stats,
    jsonBytesBefore: jsonBytes,
    jsonBytesAfter: paddedLength,
  }
}
