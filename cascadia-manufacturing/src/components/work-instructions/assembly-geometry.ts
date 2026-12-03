// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Part geometry for the assembly step viewer: one merged, material-free
 * `BufferGeometry` per model file, in the part's own CAD frame.
 *
 * This is deliberately not `CADModel`. That component answers "show me this
 * file" — it keeps the glTF scene graph, the embedded materials and the part
 * nodes a pointer can pick. An assembly step asks the opposite question: draw
 * the same part forty times, in one of two flat colours, as cheaply as
 * possible. That wants a single geometry an `InstancedMesh` can share, so the
 * scene graph is flattened and its materials thrown away at load.
 *
 * What the two do share is the frame. The CAD converter writes a GLB whose
 * vertex data is in native part coordinates (Z-up, millimetres) under a root
 * node that rotates it to glTF's Y-up. Flattening applies that rotation, so it
 * is undone here: every geometry this module returns is Z-up, which is the
 * frame an assembly step's transforms are written in. STL and OBJ carry no
 * such node and are taken as they are.
 */

import { useEffect, useMemo, useState } from 'react'
import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js'
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import type { ResolvedAssemblyModel } from '@cascadia/commons/items/work-instruction-assembly'

/** glTF is Y-up; +90° about X takes it back to the CAD frame's Z-up. */
const Y_UP_TO_Z_UP = new THREE.Matrix4().makeRotationX(Math.PI / 2)

/** How long an unreferenced geometry is kept, so stepping through an
 * instruction does not reload the parts two consecutive steps share. */
const RELEASE_DELAY_MS = 30_000

function disposeObject(root: THREE.Object3D) {
  root.traverse((child) => {
    if (!(child instanceof THREE.Mesh)) return
    const geometry = child.geometry as THREE.BufferGeometry
    geometry.dispose()
    const materials = (
      Array.isArray(child.material) ? child.material : [child.material]
    ) as Array<THREE.Material>
    for (const material of materials) {
      for (const value of Object.values(material)) {
        if (value instanceof THREE.Texture) value.dispose()
      }
      material.dispose()
    }
  })
}

/**
 * Every mesh under `root` as one geometry, in `root`'s frame.
 *
 * Only positions and normals survive: attributes have to match across meshes
 * for a merge, and the viewer draws flat colours, so UVs and vertex colours
 * would be dead weight in every instance.
 */
function flatten(root: THREE.Object3D): THREE.BufferGeometry {
  root.updateMatrixWorld(true)

  const pieces: Array<THREE.BufferGeometry> = []
  root.traverse((child) => {
    if (!(child instanceof THREE.Mesh)) return
    const source = child.geometry as THREE.BufferGeometry
    if (!source.hasAttribute('position')) return

    const piece = source.index ? source.toNonIndexed() : source.clone()
    for (const name of Object.keys(piece.attributes)) {
      if (name !== 'position' && name !== 'normal') piece.deleteAttribute(name)
    }
    if (!piece.hasAttribute('normal')) piece.computeVertexNormals()
    piece.applyMatrix4(child.matrixWorld)
    pieces.push(piece)
  })

  if (pieces.length === 0) throw new Error('The model contains no geometry')

  const merged = pieces.length === 1 ? pieces[0] : mergeGeometries(pieces)
  if (!merged) throw new Error('The model could not be merged into one body')
  if (pieces.length > 1) for (const piece of pieces) piece.dispose()
  return merged
}

async function loadGeometry(
  model: ResolvedAssemblyModel,
): Promise<THREE.BufferGeometry> {
  const url = `/api/v1/files/${model.fileId}/download`
  const type = model.fileType.toLowerCase()
  let geometry: THREE.BufferGeometry

  if (type === 'glb' || type === 'gltf') {
    const gltf = await new GLTFLoader().loadAsync(url)
    try {
      geometry = flatten(gltf.scene)
    } finally {
      disposeObject(gltf.scene)
    }
    geometry.applyMatrix4(Y_UP_TO_Z_UP)
  } else if (type === 'stl') {
    geometry = await new STLLoader().loadAsync(url)
    if (!geometry.hasAttribute('normal')) geometry.computeVertexNormals()
  } else if (type === 'obj') {
    const object = await new OBJLoader().loadAsync(url)
    try {
      geometry = flatten(object)
    } finally {
      disposeObject(object)
    }
  } else {
    throw new Error(`Unsupported model type: ${type || 'unknown'}`)
  }

  geometry.computeBoundingBox()
  return geometry
}

interface CacheEntry {
  promise: Promise<THREE.BufferGeometry>
  refs: number
  releaseTimer?: ReturnType<typeof setTimeout>
}

/**
 * Loaded geometries by vault file id, shared by every viewer on the page and
 * reference-counted. A file id names immutable bytes — a new version of a
 * model is a new id — so an entry never goes stale; it only becomes unused.
 */
const cache = new Map<string, CacheEntry>()

function acquire(model: ResolvedAssemblyModel): Promise<THREE.BufferGeometry> {
  const existing = cache.get(model.fileId)
  if (existing) {
    existing.refs += 1
    if (existing.releaseTimer) {
      clearTimeout(existing.releaseTimer)
      existing.releaseTimer = undefined
    }
    return existing.promise
  }

  const entry: CacheEntry = { promise: loadGeometry(model), refs: 1 }
  cache.set(model.fileId, entry)
  // A failed load must not be remembered: the next viewer gets a fresh try.
  entry.promise.catch(() => {
    if (cache.get(model.fileId) === entry) cache.delete(model.fileId)
  })
  return entry.promise
}

function release(fileId: string) {
  const entry = cache.get(fileId)
  if (!entry) return
  entry.refs -= 1
  if (entry.refs > 0) return

  entry.releaseTimer = setTimeout(() => {
    if (entry.refs > 0 || cache.get(fileId) !== entry) return
    cache.delete(fileId)
    entry.promise.then(
      (geometry) => geometry.dispose(),
      () => undefined,
    )
  }, RELEASE_DELAY_MS)
}

export type AssemblyGeometryState =
  | { status: 'loading' }
  | { status: 'ready'; geometry: THREE.BufferGeometry }
  | { status: 'failed'; message: string }

const LOADING: AssemblyGeometryState = { status: 'loading' }

/**
 * The geometry of each distinct model, by file id, loading each file once
 * however many viewers and instances draw it.
 *
 * A file absent from the result has not been asked for yet; treat it as
 * loading.
 */
export function useAssemblyGeometries(
  models: ReadonlyArray<ResolvedAssemblyModel>,
): ReadonlyMap<string, AssemblyGeometryState> {
  // The effect depends on *which* files, not on the array's identity — the
  // caller derives it from a query result and a block on every render.
  const signature = useMemo(
    () =>
      [...new Map(models.map((m) => [m.fileId, m.fileType])).entries()]
        .map(([fileId, fileType]) => `${fileId}:${fileType}`)
        .sort()
        .join('|'),
    [models],
  )

  const [states, setStates] = useState<
    ReadonlyMap<string, AssemblyGeometryState>
  >(new Map())

  useEffect(() => {
    if (signature === '') {
      setStates(new Map())
      return
    }

    const wanted = signature.split('|').map((entry) => {
      const [fileId = '', fileType = ''] = entry.split(':')
      return { fileId, fileName: '', fileType }
    })

    let cancelled = false
    // Carry over what is already loaded, so adding one part to a step does
    // not blank the others while it loads.
    setStates((previous) => {
      const next = new Map<string, AssemblyGeometryState>()
      for (const { fileId } of wanted) {
        next.set(fileId, previous.get(fileId) ?? LOADING)
      }
      return next
    })

    for (const model of wanted) {
      acquire(model).then(
        (geometry) => {
          if (cancelled) return
          setStates((previous) =>
            new Map(previous).set(model.fileId, { status: 'ready', geometry }),
          )
        },
        (error: unknown) => {
          if (cancelled) return
          setStates((previous) =>
            new Map(previous).set(model.fileId, {
              status: 'failed',
              message: error instanceof Error ? error.message : String(error),
            }),
          )
        },
      )
    }

    return () => {
      cancelled = true
      for (const { fileId } of wanted) release(fileId)
    }
  }, [signature])

  return states
}
