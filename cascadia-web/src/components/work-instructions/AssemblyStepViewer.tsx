// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { OrbitControls } from '@react-three/drei'
import * as THREE from 'three'
import {
  AlertTriangle,
  Loader2,
  Maximize,
  Pause,
  Play,
  Repeat,
  RotateCcw,
} from 'lucide-react'
import { approachStartOffset } from '@cascadia/commons/items/work-instruction-assembly'
import { useAssemblyGeometries } from './assembly-geometry'
import type { AssemblyGeometryState } from './assembly-geometry'
import type {
  AssemblyStepPart,
  AssemblyStepView,
} from '@cascadia/commons/items/types/work-instruction'
import type {
  ResolvedAssemblyModel,
  ResolvedAssemblyModels,
} from '@cascadia/commons/items/work-instruction-assembly'
import { ErrorBoundary } from '@/components/ErrorBoundary'
import { cn } from '@/utils'

/**
 * An assembly step, drawn: the parts already in place as muted context, and
 * the parts this step adds travelling in along their approach direction.
 *
 * Coordinates. A block's transforms are in the frame of the assembly being
 * built — CAD convention, Z-up, millimetres — and its rotations are Euler
 * angles applied X, then Y, then Z about the fixed axes (R = Rz·Ry·Rx), which
 * three.js spells `new Euler(x, y, z, 'ZYX')`. The whole assembly sits under
 * one group rotated −90° about X, so CAD's +Z is the screen's up; that is the
 * same rotation the CAD converter puts at the root of a GLB, so a part looks
 * the way round here that it does on its own page.
 *
 * Cost. Each distinct model is loaded once (see `assembly-geometry`) and drawn
 * as at most two `InstancedMesh`es — its installed instances and its arriving
 * ones — so a hundred fasteners are two draw calls. The canvas renders on
 * demand: a paused step costs nothing per frame.
 */
export interface AssemblyStepViewerProps {
  /** The block's `assembly`: which parts, where, and which are arriving. */
  view: AssemblyStepView
  /**
   * `partId` → model, from a resolve-models endpoint. `undefined`, or a part
   * missing from the map, while that is still being fetched; `null` for a part
   * with no model to show.
   */
  models: ResolvedAssemblyModels | undefined
  /** True while `models` is being fetched for the first time. */
  modelsPending?: boolean
  /** Shown under the view. */
  caption?: string
  /** Start the animation once the models are in. Ignored — off — when the
   * viewer asks for reduced motion. Default true. */
  autoPlay?: boolean
  /** Sizes the viewport; give it a height. Default `h-[420px]`. */
  className?: string
}

const DEG = Math.PI / 180
/** CAD Z-up → screen Y-up. */
const ASSEMBLY_TO_WORLD = new THREE.Matrix4().makeRotationX(-Math.PI / 2)
const ROOT_ROTATION: [number, number, number] = [-Math.PI / 2, 0, 0]

/** One pass of the animation, and the pause on the finished state before it loops. */
const TRAVEL_MS = 2400
const HOLD_MS = 1100
/** The share of the pass over which a part with no approach fades up to size. */
const APPEAR_SPAN = 0.25

const COLORS = {
  installed: '#9aa5b4',
  adding: '#f59e0b',
} as const

function easeInOut(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2
}

function finalMatrix(part: AssemblyStepPart): THREE.Matrix4 {
  const { translation: t, rotation: r } = part.transform
  return new THREE.Matrix4().compose(
    new THREE.Vector3(t.x, t.y, t.z),
    new THREE.Quaternion().setFromEuler(
      new THREE.Euler(r.x * DEG, r.y * DEG, r.z * DEG, 'ZYX'),
    ),
    new THREE.Vector3(1, 1, 1),
  )
}

/** Where one instance is at the end of the step, and how it gets there. */
interface Instance {
  key: string
  matrix: THREE.Matrix4
  /** Final → start, in the assembly frame; null when the part does not travel. */
  startOffset: THREE.Vector3 | null
  /** An arriving part with no approach: it grows into place instead. */
  appears: boolean
}

interface InstanceGroup {
  id: string
  geometry: THREE.BufferGeometry
  role: 'installed' | 'adding'
  instances: Array<Instance>
}

interface Bounds {
  center: THREE.Vector3
  radius: number
}

interface LegendRow {
  name: string
  count: number
}

function tally(names: Array<string>): Array<LegendRow> {
  const counts = new Map<string, number>()
  for (const name of names) counts.set(name, (counts.get(name) ?? 0) + 1)
  return [...counts].map(([name, count]) => ({ name, count }))
}

/**
 * Sort a view's parts into what can be drawn now, what is still loading and
 * what never will be, and work out the volume the camera has to frame.
 */
function layOut(
  view: AssemblyStepView,
  models: ResolvedAssemblyModels | undefined,
  modelsPending: boolean,
  geometries: ReadonlyMap<string, AssemblyGeometryState>,
) {
  const groups = new Map<string, InstanceGroup>()
  const missing: Array<string> = []
  let loading = 0
  const box = new THREE.Box3()
  const scratch = new THREE.Box3()

  for (const part of view.parts) {
    const label = part.name || 'Unnamed part'
    const model = models?.[part.partId]
    if (model === undefined) {
      if (modelsPending) loading += 1
      else missing.push(label)
      continue
    }
    if (model === null) {
      missing.push(label)
      continue
    }
    const state = geometries.get(model.fileId)
    if (!state || state.status === 'loading') {
      loading += 1
      continue
    }
    if (state.status === 'failed') {
      missing.push(label)
      continue
    }

    const offset = approachStartOffset(part)
    const instance: Instance = {
      key: part.key,
      matrix: finalMatrix(part),
      startOffset: offset
        ? new THREE.Vector3(offset.x, offset.y, offset.z)
        : null,
      appears: part.role === 'adding' && offset === null,
    }

    const id = `${model.fileId}:${part.role}`
    const group = groups.get(id)
    if (group) group.instances.push(instance)
    else {
      groups.set(id, {
        id,
        geometry: state.geometry,
        role: part.role,
        instances: [instance],
      })
    }

    // Frame the journey, not only the destination: the start position is in
    // the box too, so an arriving part is on screen from the first frame.
    const local = state.geometry.boundingBox
    if (local) {
      scratch.copy(local).applyMatrix4(instance.matrix)
      box.union(scratch)
      if (instance.startOffset) {
        box.union(scratch.translate(instance.startOffset))
      }
    }
  }

  let bounds: Bounds | null = null
  if (!box.isEmpty()) {
    box.applyMatrix4(ASSEMBLY_TO_WORLD)
    const sphere = box.getBoundingSphere(new THREE.Sphere())
    bounds = { center: sphere.center, radius: Math.max(sphere.radius, 1e-3) }
  }

  return { groups: [...groups.values()], missing, loading, bounds }
}

/** Every instance of one model in one role, as a single instanced draw. */
function PartInstances({
  group,
  progressRef,
}: {
  group: InstanceGroup
  progressRef: React.RefObject<number>
}) {
  const meshRef = useRef<THREE.InstancedMesh>(null)
  const appliedRef = useRef<number | null>(null)
  const moves = group.role === 'adding'

  const place = useCallback(
    (progress: number) => {
      const mesh = meshRef.current
      if (!mesh) return
      const eased = easeInOut(progress)
      const matrix = new THREE.Matrix4()
      const shift = new THREE.Matrix4()

      group.instances.forEach((instance, index) => {
        matrix.copy(instance.matrix)
        if (instance.startOffset) {
          const remaining = 1 - eased
          shift.makeTranslation(
            instance.startOffset.x * remaining,
            instance.startOffset.y * remaining,
            instance.startOffset.z * remaining,
          )
          matrix.premultiply(shift)
        } else if (instance.appears) {
          const scale = Math.max(
            1e-4,
            easeInOut(Math.min(1, progress / APPEAR_SPAN)),
          )
          matrix.multiply(shift.makeScale(scale, scale, scale))
        }
        mesh.setMatrixAt(index, matrix)
      })

      mesh.instanceMatrix.needsUpdate = true
      appliedRef.current = progress
    },
    [group],
  )

  useLayoutEffect(() => {
    place(progressRef.current)
  }, [place, progressRef])

  useFrame(() => {
    if (moves && appliedRef.current !== progressRef.current) {
      place(progressRef.current)
    }
  })

  return (
    <instancedMesh
      // The instance count is fixed at construction, so a step that gains or
      // loses a part needs a new mesh rather than a resized one.
      key={`${group.id}:${group.instances.length}`}
      ref={meshRef}
      args={[group.geometry, undefined, group.instances.length]}
      // Instances move; the mesh's own bounding sphere does not follow them.
      frustumCulled={false}
    >
      <meshStandardMaterial
        color={COLORS[group.role]}
        roughness={moves ? 0.45 : 0.8}
        metalness={0.1}
        emissive={moves ? COLORS.adding : '#000000'}
        emissiveIntensity={moves ? 0.18 : 0}
      />
    </instancedMesh>
  )
}

/** Aim the camera at the assembly, and keep its clip planes scaled to it. */
function CameraRig({ bounds, fitToken }: { bounds: Bounds; fitToken: number }) {
  const camera = useThree((state) => state.camera)
  const controls = useThree((state) => state.controls) as {
    target: THREE.Vector3
    update: () => void
  } | null
  const invalidate = useThree((state) => state.invalidate)
  const aspect = useThree((state) =>
    state.size.height > 0 ? state.size.width / state.size.height : 1,
  )

  // Re-fit when the framed volume or the viewport's shape changes, or the
  // user asks — not on every render, which would fight the orbit controls.
  const { x, y, z } = bounds.center
  const { radius } = bounds
  useEffect(() => {
    if (!(camera instanceof THREE.PerspectiveCamera)) return
    const center = new THREE.Vector3(x, y, z)
    // Fit the bounding sphere inside whichever of the two view angles is the
    // narrower, so a tall, thin viewport does not crop the sides.
    const vertical = (camera.fov * DEG) / 2
    const horizontal = Math.atan(Math.tan(vertical) * aspect)
    const distance = (radius / Math.sin(Math.min(vertical, horizontal))) * 1.15
    // The same three-quarter view the part page opens on.
    const direction = new THREE.Vector3(0.5, 0.3, 1).normalize()

    camera.position.copy(center).addScaledVector(direction, distance)
    camera.near = Math.max(radius / 500, 1e-3)
    camera.far = distance + radius * 20
    camera.up.set(0, 1, 0)
    camera.lookAt(center)
    camera.updateProjectionMatrix()

    if (controls) {
      controls.target.copy(center)
      controls.update()
    }
    invalidate()
  }, [camera, controls, invalidate, x, y, z, radius, aspect, fitToken])

  return null
}

/** Hands the canvas's render-on-demand trigger to the DOM side. */
function InvalidateBridge({
  invalidateRef,
}: {
  invalidateRef: React.RefObject<(() => void) | null>
}) {
  const invalidate = useThree((state) => state.invalidate)
  useEffect(() => {
    invalidateRef.current = invalidate
    return () => {
      invalidateRef.current = null
    }
  }, [invalidate, invalidateRef])
  return null
}

/**
 * The canvas contents. Memoised on purpose: the scrubber re-renders the
 * viewer every frame while playing, and none of that should reach three.js —
 * progress travels by ref and is applied in `useFrame`.
 */
const AssemblyScene = memo(function AssemblyScene({
  groups,
  bounds,
  fitToken,
  progressRef,
  invalidateRef,
}: {
  groups: Array<InstanceGroup>
  bounds: Bounds
  fitToken: number
  progressRef: React.RefObject<number>
  invalidateRef: React.RefObject<(() => void) | null>
}) {
  return (
    <Canvas
      frameloop="demand"
      camera={{ fov: 40, position: [0, 0, 10] }}
      gl={{ antialias: true }}
    >
      <InvalidateBridge invalidateRef={invalidateRef} />
      <ambientLight intensity={0.7} />
      <hemisphereLight args={['#ffffff', '#64748b', 0.6]} />
      <directionalLight position={[6, 10, 8]} intensity={1.4} />
      <directionalLight position={[-8, 4, -6]} intensity={0.5} />

      <group rotation={ROOT_ROTATION}>
        {groups.map((group) => (
          <PartInstances
            key={group.id}
            group={group}
            progressRef={progressRef}
          />
        ))}
      </group>

      <OrbitControls
        makeDefault
        enableDamping
        dampingFactor={0.12}
        minDistance={bounds.radius * 0.05}
        maxDistance={bounds.radius * 20}
      />
      <CameraRig bounds={bounds} fitToken={fitToken} />
    </Canvas>
  )
})

function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(
    () =>
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  )
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return
    const query = window.matchMedia('(prefers-reduced-motion: reduce)')
    const onChange = () => setReduced(query.matches)
    query.addEventListener('change', onChange)
    return () => query.removeEventListener('change', onChange)
  }, [])
  return reduced
}

function LegendList({
  rows,
  swatch,
}: {
  rows: Array<LegendRow>
  swatch: React.ReactNode
}) {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1">
      {rows.map((row) => (
        <li key={row.name} className="flex items-center gap-1.5">
          {swatch}
          <span>
            {row.name}
            {row.count > 1 && (
              <span className="text-slate-500 dark:text-slate-400">
                {' '}
                × {row.count}
              </span>
            )}
          </span>
        </li>
      ))}
    </ul>
  )
}

/**
 * Whether the element is on screen, or near enough to be about to be.
 *
 * A page can list many assembly steps at once — the template's Steps tab
 * shows every step — and each viewer is a WebGL context, of which a browser
 * allows only a handful before it starts discarding the oldest. So a viewer
 * holds a canvas only while it can be seen.
 */
function useInView(ref: React.RefObject<Element | null>): boolean {
  const [inView, setInView] = useState(
    () => typeof IntersectionObserver === 'undefined',
  )
  useEffect(() => {
    const element = ref.current
    if (!element || typeof IntersectionObserver === 'undefined') return
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries.at(-1)
        if (entry) setInView(entry.isIntersecting)
      },
      { rootMargin: '200px' },
    )
    observer.observe(element)
    return () => observer.disconnect()
  }, [ref])
  return inView
}

const NO_MODELS: Array<ResolvedAssemblyModel> = []

export function AssemblyStepViewer({
  view,
  models,
  modelsPending = false,
  caption,
  autoPlay = true,
  className,
}: AssemblyStepViewerProps) {
  const reducedMotion = usePrefersReducedMotion()
  const viewportRef = useRef<HTMLDivElement>(null)
  const inView = useInView(viewportRef)

  const wantedModels = useMemo(() => {
    if (!models) return NO_MODELS
    const wanted = new Map<string, ResolvedAssemblyModel>()
    for (const part of view.parts) {
      const model = models[part.partId]
      if (model) wanted.set(model.fileId, model)
    }
    return [...wanted.values()]
  }, [models, view.parts])
  const geometries = useAssemblyGeometries(wantedModels)

  const { groups, missing, loading, bounds } = useMemo(
    () => layOut(view, models, modelsPending, geometries),
    [view, models, modelsPending, geometries],
  )

  const adding = view.parts.filter((part) => part.role === 'adding')
  const installedCount = view.parts.length - adding.length
  const hasMotion = adding.length > 0
  const ready = loading === 0 && groups.length > 0

  // Progress lives in a ref for three.js and in state for the scrubber; the
  // two are only ever written together, by `seek`.
  const progressRef = useRef(1)
  const invalidateRef = useRef<(() => void) | null>(null)
  const [progress, setProgress] = useState(1)
  const [playing, setPlaying] = useState(false)
  const [loop, setLoop] = useState(true)
  const loopRef = useRef(loop)
  loopRef.current = loop
  const [fitToken, setFitToken] = useState(0)

  const seek = useCallback((value: number) => {
    progressRef.current = value
    setProgress(value)
    invalidateRef.current?.()
  }, [])

  // Start once, when everything the step shows has loaded. Reduced motion
  // leaves the finished state on screen and the scrubber in the user's hands.
  const startedRef = useRef(false)
  useEffect(() => {
    if (startedRef.current || !ready || !hasMotion || !inView) return
    startedRef.current = true
    if (autoPlay && !reducedMotion) {
      seek(0)
      setPlaying(true)
    }
  }, [ready, hasMotion, inView, autoPlay, reducedMotion, seek])

  useEffect(() => {
    if (reducedMotion) setPlaying(false)
  }, [reducedMotion])

  useEffect(() => {
    // Scrolled away, the canvas is gone; hold the clock until it is back.
    if (!playing || !inView) return
    let frame = 0
    let last = performance.now()
    let held = 0

    const tick = (now: number) => {
      const elapsed = now - last
      last = now
      const current = progressRef.current

      if (current >= 1) {
        held += elapsed
        if (held >= HOLD_MS) {
          if (!loopRef.current) {
            setPlaying(false)
            return
          }
          held = 0
          seek(0)
        }
      } else {
        seek(Math.min(1, current + elapsed / TRAVEL_MS))
      }
      frame = requestAnimationFrame(tick)
    }

    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [playing, inView, seek])

  const togglePlay = () => {
    if (playing) {
      setPlaying(false)
      return
    }
    if (progressRef.current >= 1) seek(0)
    setPlaying(true)
  }

  const replay = () => {
    seek(0)
    if (!reducedMotion) setPlaying(true)
  }

  const controlButton =
    'inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-700 hover:bg-slate-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 dark:text-slate-200 dark:hover:bg-slate-700'

  const addingLegend = tally(adding.map((part) => part.name || 'Unnamed part'))
  const missingLegend = tally(missing)

  return (
    <figure
      className="w-full"
      // Pages that turn the page on a keypress leave keys pressed in here alone.
      data-step-interactive
    >
      <div
        className={cn(
          'relative w-full overflow-hidden rounded-lg border border-slate-200 bg-gradient-to-b from-slate-50 to-slate-200 dark:border-slate-700 dark:from-slate-800 dark:to-slate-900',
          className ?? 'h-[420px]',
        )}
        ref={viewportRef}
        role="group"
        aria-label={caption || 'Assembly step 3D view'}
      >
        {view.parts.length === 0 ? (
          <div className="flex h-full items-center justify-center p-6 text-sm text-slate-500 dark:text-slate-400">
            No parts in this assembly step yet.
          </div>
        ) : !inView ? null : bounds && groups.length > 0 ? (
          <ErrorBoundary
            fallback={
              <div className="flex h-full items-center justify-center p-6 text-center">
                <div>
                  <AlertTriangle className="mx-auto mb-2 h-8 w-8 text-amber-500" />
                  <p className="text-sm text-slate-600 dark:text-slate-400">
                    3D view unavailable
                  </p>
                </div>
              </div>
            }
          >
            <AssemblyScene
              groups={groups}
              bounds={bounds}
              fitToken={fitToken}
              progressRef={progressRef}
              invalidateRef={invalidateRef}
            />
          </ErrorBoundary>
        ) : loading > 0 ? null : (
          <div className="flex h-full items-center justify-center p-6 text-center text-sm text-slate-500 dark:text-slate-400">
            None of the parts in this step has a 3D model to show.
          </div>
        )}

        {loading > 0 && (
          <div
            role="status"
            className={cn(
              'pointer-events-none absolute flex items-center gap-2 text-sm text-slate-600 dark:text-slate-300',
              groups.length > 0
                ? 'left-3 top-3 rounded-md bg-white/80 px-2 py-1 dark:bg-slate-900/80'
                : 'inset-0 justify-center',
            )}
          >
            <Loader2 className="h-4 w-4 animate-spin" />
            Loading {loading} {loading === 1 ? 'model' : 'models'}…
          </div>
        )}

        {groups.length > 0 && (
          <div className="absolute inset-x-2 bottom-2 flex items-center gap-1 rounded-md bg-white/85 px-1.5 py-1 shadow-sm backdrop-blur-sm dark:bg-slate-900/85">
            {hasMotion && (
              <>
                {!reducedMotion && (
                  <button
                    type="button"
                    className={controlButton}
                    onClick={togglePlay}
                    aria-label={playing ? 'Pause animation' : 'Play animation'}
                    title={playing ? 'Pause' : 'Play'}
                  >
                    {playing ? (
                      <Pause className="h-4 w-4" />
                    ) : (
                      <Play className="h-4 w-4" />
                    )}
                  </button>
                )}
                <button
                  type="button"
                  className={controlButton}
                  onClick={replay}
                  aria-label={
                    reducedMotion ? 'Show the starting position' : 'Replay'
                  }
                  title={reducedMotion ? 'Starting position' : 'Replay'}
                >
                  <RotateCcw className="h-4 w-4" />
                </button>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.001}
                  value={progress}
                  onChange={(event) => {
                    setPlaying(false)
                    seek(Number(event.target.value))
                  }}
                  aria-label="Animation position"
                  aria-valuetext={`${Math.round(progress * 100)}% installed`}
                  className="mx-1 h-1.5 min-w-0 flex-1 cursor-pointer accent-amber-500"
                />
                {!reducedMotion && (
                  <button
                    type="button"
                    className={cn(
                      controlButton,
                      loop &&
                        'bg-amber-100 text-amber-700 hover:bg-amber-200 dark:bg-amber-900/40 dark:text-amber-300 dark:hover:bg-amber-900/60',
                    )}
                    onClick={() => setLoop((value) => !value)}
                    aria-pressed={loop}
                    aria-label="Loop animation"
                    title={loop ? 'Looping' : 'Play once'}
                  >
                    <Repeat className="h-4 w-4" />
                  </button>
                )}
              </>
            )}
            {!hasMotion && <span className="flex-1" />}
            <button
              type="button"
              className={controlButton}
              onClick={() => setFitToken((token) => token + 1)}
              aria-label="Fit to view"
              title="Fit to view"
            >
              <Maximize className="h-4 w-4" />
            </button>
          </div>
        )}
      </div>

      {view.parts.length > 0 && (
        <div className="mt-2 space-y-1 text-sm text-slate-700 dark:text-slate-300">
          {addingLegend.length > 0 && (
            <div className="flex flex-wrap items-baseline gap-x-2">
              <span className="font-medium">Adding:</span>
              <LegendList
                rows={addingLegend}
                swatch={
                  <span
                    aria-hidden
                    className="inline-block h-2.5 w-2.5 rounded-sm"
                    style={{ backgroundColor: COLORS.adding }}
                  />
                }
              />
            </div>
          )}
          {installedCount > 0 && (
            <div className="flex items-center gap-1.5 text-slate-500 dark:text-slate-400">
              <span
                aria-hidden
                className="inline-block h-2.5 w-2.5 rounded-sm"
                style={{ backgroundColor: COLORS.installed }}
              />
              Already in place: {installedCount}{' '}
              {installedCount === 1 ? 'part' : 'parts'}
            </div>
          )}
          {missingLegend.length > 0 && (
            <div className="flex flex-wrap items-baseline gap-x-2 text-amber-700 dark:text-amber-400">
              <span className="font-medium">No 3D model:</span>
              <LegendList
                rows={missingLegend}
                swatch={<AlertTriangle aria-hidden className="h-3.5 w-3.5" />}
              />
            </div>
          )}
          {reducedMotion && hasMotion && groups.length > 0 && (
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Animation is off because your system asks for reduced motion. Drag
              the slider to see the parts go in.
            </p>
          )}
        </div>
      )}

      {caption && (
        <figcaption className="mt-2 text-center text-slate-500 dark:text-slate-400">
          {caption}
        </figcaption>
      )}
    </figure>
  )
}
