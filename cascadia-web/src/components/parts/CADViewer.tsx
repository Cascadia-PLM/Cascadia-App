// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import {
  Suspense,
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import {
  ContactShadows,
  Environment,
  GizmoHelper,
  GizmoViewcube,
  Grid,
  Lightformer,
  OrthographicCamera,
  PerspectiveCamera,
  TrackballControls,
} from '@react-three/drei'
import * as THREE from 'three'
import { AlertTriangle, Loader2 } from 'lucide-react'
import { BACKGROUND_PRESETS } from './CADViewerTypes'
import { CADModel } from './CADModel'
import type {
  BackgroundPreset,
  EnvironmentConfig,
  MaterialPreset,
  ProjectionMode,
  RenderMode,
  StandardView,
} from './CADViewerTypes'
import type { CADModelStats } from './CADModel'
import type { ThreeEvent } from '@react-three/fiber'
import { ErrorBoundary } from '@/components/ErrorBoundary'

export type { CADModelStats }

export interface CADViewerHandle {
  /** Reset the camera to fit the model in view */
  resetView: () => void
  /** Snap camera to a standard view */
  setView: (view: StandardView) => void
  /** Render the current view to a PNG download */
  snapshot: () => void
}

/** The volume the camera frames: a model's extents and where they sit. */
interface ModelBounds {
  size: THREE.Vector3
  center: THREE.Vector3
}

/** What the PNG snapshot needs from the R3F root. */
interface RenderCaptureTarget {
  gl: THREE.WebGLRenderer
  scene: THREE.Scene
  camera: THREE.Camera
}

/** Canvas pixels the orthographic camera has to fit its frustum to. */
interface ViewportSize {
  width: number
  height: number
}

/** Which side of a comparison a model occupies. */
export type CADCompareSlot = 'A' | 'B'

/**
 * One model in a comparison, with the tint it is drawn in.
 *
 * A comparison is symmetric: neither side is "the model" and the other "the
 * overlay". Both name a file explicitly, so each side can come from any
 * version of the part — released revision, historical revision, or an
 * in-work ECO/workspace branch — and each carries its own color, opacity and
 * visibility.
 */
export interface CADCompareLayer {
  /** Vault file id of the model this layer draws. */
  fileId: string
  /** URL to fetch it from */
  fileUrl: string
  /** File type/extension (stl, obj, glb, gltf) */
  fileType: string
  /** File name, for the legend */
  fileName: string
  /** Which version this file came from, for the legend */
  versionLabel: string
  /** Tint applied to every surface of this layer */
  color: string
  /** Layer opacity, 0..1 */
  opacity: number
  /** Whether this layer is rendered at all */
  visible: boolean
}

/** The two sides of a comparison; either may be unset while being picked. */
export interface CADComparison {
  a: CADCompareLayer | null
  b: CADCompareLayer | null
}

/**
 * Default tints for the two sides. Distinct in hue and in lightness, so the
 * pair still reads apart for the ~8% of men with red-green color vision
 * deficiency, and against both viewer backgrounds.
 */
export const COMPARE_SLOT_COLORS: Record<CADCompareSlot, string> = {
  A: '#3b82f6',
  B: '#f97316',
}

/** Opacity a comparison layer starts at — translucent enough to see through. */
export const DEFAULT_COMPARE_OPACITY = 0.6

interface CADViewerProps {
  /** URL to the CAD file to display */
  fileUrl: string
  /** File type/extension (stl, obj, etc.) */
  fileType: string
  /** Optional file name for display */
  fileName?: string
  /** How the model is drawn: shaded, shaded + feature edges, or wireframe */
  renderMode?: RenderMode
  /** Camera projection */
  projection?: ProjectionMode
  /** Whether to show grid */
  showGrid?: boolean
  /** Background preset */
  backgroundPreset?: BackgroundPreset
  /** Material preset */
  materialPreset?: MaterialPreset
  /** Whether the file has embedded colors (e.g. glTF with per-material colors) */
  hasEmbeddedColors?: boolean
  /**
   * Two models overlaid for version comparison, replacing the single model
   * named by `fileUrl` while set. Both render in their native part
   * coordinates, so two versions of the same part align without any
   * registration step, and each is tinted per its own layer so differences
   * read as distinct colors.
   */
  comparison?: CADComparison | null
  /** Two-point distance measurement mode; camera controls are paused while on. */
  measureEnabled?: boolean
  /** Instance paths hidden in the model; ancestors and subtrees follow. */
  hiddenPaths?: Array<Array<string>>
  /** Instance path of the only visible part; its ancestors stay visible too. */
  soloPath?: Array<string> | null
  /**
   * The part of the assembly drawn as selected, by glTF node key.
   *
   * Selection is the caller's state, not the viewer's: the part number it
   * resolves to is shown outside the canvas and drives navigation, so the
   * viewer would only be holding it on someone else's behalf. Hover is the
   * opposite and stays here — nothing above the canvas acts on it.
   */
  selectedNodeKey?: string | null
  /**
   * Called when a part is picked, by left- or right-click, with the node key —
   * or with null when the click landed on nothing.
   *
   * Supplying it is what makes the model interactive. Without it R3F has no
   * handlers to raycast against, so a viewer showing a model nobody can take
   * apart does no picking work at all.
   */
  onNodeSelect?: (nodeKey: string | null) => void
  /** Loading callback — fires for the model on side A */
  onLoad?: (stats: CADModelStats) => void
  /** Error callback — fires for the model on side A */
  onError?: (error: Error) => void
  /** A comparison layer failed to load (the other side keeps rendering) */
  onComparisonError?: (error: Error) => void
}

/** What one side of the viewer is doing right now. */
interface SlotState {
  status: 'idle' | 'loading' | 'loaded' | 'failed'
  bounds: ModelBounds | null
  message: string | null
}

const IDLE_SLOT: SlotState = { status: 'idle', bounds: null, message: null }
const LOADING_SLOT: SlotState = {
  status: 'loading',
  bounds: null,
  message: null,
}

/**
 * Polygon count above which pointer-move hover picking is turned off.
 *
 * R3F raycasts the whole model on every pointer move for objects that carry a
 * handler, and that cost is paid while TrackballControls is processing the
 * same event — on a million-triangle assembly it makes orbiting feel heavy.
 * Selection still works through click/context-menu raycasts (one per click);
 * only the continuous hover highlight is dropped on models this large.
 */
const HOVER_MAX_POLYGONS = 400_000

/** A model to draw, resolved from either the single-model or compare props. */
interface RenderLayer {
  slot: CADCompareSlot
  fileUrl: string
  fileType: string
  fileName: string
  /** Legend caption naming the version, empty outside comparison */
  versionLabel: string
  hasEmbeddedColors: boolean
  tint: { color: string; opacity: number } | null
  visible: boolean
}

/**
 * 3D CAD Model Viewer Component
 * Supports STL and OBJ file formats with trackball controls
 * (full, unconstrained rotation for model interrogation)
 */
export const CADViewer = forwardRef<CADViewerHandle, CADViewerProps>(
  function CADViewer(
    {
      fileUrl,
      fileType,
      fileName,
      renderMode = 'shaded',
      projection = 'perspective',
      showGrid = false,
      backgroundPreset = 'dark',
      materialPreset = 'default',
      hasEmbeddedColors = false,
      comparison = null,
      measureEnabled = false,
      hiddenPaths,
      soloPath = null,
      selectedNodeKey = null,
      onNodeSelect,
      onLoad,
      onError,
      onComparisonError,
    },
    ref,
  ) {
    const [slotA, setSlotA] = useState<SlotState>(LOADING_SLOT)
    const [slotB, setSlotB] = useState<SlotState>(IDLE_SLOT)
    const [hoveredNodeKey, setHoveredNodeKey] = useState<string | null>(null)
    // True while a pointer button is down on the canvas: TrackballControls is
    // orbiting, and the hover raycast is suppressed for the duration.
    const [isNavigating, setIsNavigating] = useState(false)
    const [isLargeModel, setIsLargeModel] = useState(false)
    const [measurePairs, setMeasurePairs] = useState<Array<MeasurePair>>([])
    const [pendingPick, setPendingPick] = useState<MeasurePick | null>(null)
    const [measureKind, setMeasureKind] = useState<MeasureKind>('points')
    const pendingPickRef = useRef<MeasurePick | null>(null)
    const measureKindRef = useRef<MeasureKind>('points')
    pendingPickRef.current = pendingPick
    measureKindRef.current = measureKind
    const [hoverPick, setHoverPick] = useState<MeasurePick | null>(null)
    const controlsRef = useRef<any>(null)
    // Either camera type may be the default, so the active one is held as the
    // base class; `setCamera` is handed to both drei camera components.
    const cameraRef = useRef<THREE.Camera | null>(null)
    const setCamera = useCallback((camera: THREE.Camera | null) => {
      cameraRef.current = camera
    }, [])
    /** Renderer/scene/camera from the R3F root, captured for PNG snapshots. */
    const captureRef = useRef<RenderCaptureTarget | null>(null)

    /**
     * Orient the camera from a click on the view cube.
     *
     * drei's `GizmoHelper` tween derives its orbit radius from the *world
     * origin* (`mainCamera.position.distanceTo(target)` with an internal
     * target of (0,0,0)), while it orbits around the control's real target.
     * CAD models render in their native coordinates, far from the origin, so
     * every click re-measured a distance that the previous click had enlarged
     * — the view crept outwards a little per press. This does the same job
     * around the target the controls actually orbit.
     */
    const handleViewCubeClick = useCallback(
      (event: ThreeEvent<MouseEvent>): null => {
        event.stopPropagation()
        const camera = cameraRef.current
        const controls = controlsRef.current
        if (!camera || !controls) return null

        // The cube's local axes ARE the model's world axes: its rotation is
        // display-only (set from the inverse camera), so the clicked face
        // normal — or the edge/corner cube's local position — is the world
        // direction to look from. Transforming it by the cube's matrix would
        // apply that display rotation and give a reflected, non-idempotent
        // view (each press landed somewhere different).
        const direction = new THREE.Vector3()
        if (event.object.position.lengthSq() > 0) {
          direction.copy(event.object.position)
        } else if (event.face) {
          direction.copy(event.face.normal)
        }
        if (direction.lengthSq() === 0) return null
        direction.normalize()

        const target = controls.target as THREE.Vector3
        const distance = camera.position.distanceTo(target)
        camera.position.copy(target).addScaledVector(direction, distance)
        // Looking straight down/up needs a horizontal up vector, or lookAt is
        // degenerate and the view rolls.
        if (Math.abs(direction.y) > 0.99) {
          camera.up.set(0, 0, direction.y > 0 ? -1 : 1)
        } else {
          camera.up.set(0, 1, 0)
        }
        camera.lookAt(target)
        controls.update()
        return null
      },
      [],
    )

    const clearMeasurements = useCallback(() => {
      pendingPickRef.current = null
      setPendingPick(null)
      setMeasurePairs([])
      setHoverPick(null)
    }, [])

    const handleMeasurePick = useCallback((pick: MeasurePick) => {
      const pending = pendingPickRef.current
      if (!pending) {
        pendingPickRef.current = pick
        setPendingPick(pick)
        return
      }
      // A second pick completes a pair; the next click starts a new line.
      pendingPickRef.current = null
      setPendingPick(null)
      const kind = measureKindRef.current
      setMeasurePairs((previous) => [
        ...previous,
        { start: pending, end: pick, kind },
      ])
    }, [])

    const changeMeasureKind = useCallback(
      (kind: MeasureKind) => {
        setMeasureKind(kind)
        measureKindRef.current = kind
        clearMeasurements()
      },
      [clearMeasurements],
    )

    useEffect(() => {
      if (!measureEnabled) clearMeasurements()
    }, [measureEnabled, clearMeasurements])

    useEffect(() => {
      if (!measureEnabled) return
      const onKeyDown = (event: KeyboardEvent) => {
        if (event.key === 'Escape') clearMeasurements()
      }
      window.addEventListener('keydown', onKeyDown)
      return () => window.removeEventListener('keydown', onKeyDown)
    }, [measureEnabled, clearMeasurements])

    const isComparing = comparison !== null

    // Picking is off while comparing. Two translucent shells of two different
    // revisions overlap everywhere, so "the part under the pointer" has two
    // answers and the highlight would light both — and neither side is the
    // assembly whose BOM the node keys were resolved against.
    const selectable =
      onNodeSelect !== undefined && !isComparing && !measureEnabled

    // Hover stays off while dragging and on models too large to raycast every
    // pointer move; selection by click is unaffected.
    const hoverEnabled = selectable && !isNavigating && !isLargeModel
    useEffect(() => {
      if (!hoverEnabled) setHoveredNodeKey(null)
    }, [hoverEnabled])

    // Both sides of a comparison are ordinary layers; outside one, the single
    // model occupies side A. Keeping it on the same slot is what lets the
    // loaded geometry survive opening the compare panel: the <CADModel>
    // keeps its key and its file URL, so nothing reloads.
    const layers: Array<RenderLayer> = []
    if (comparison) {
      const sides: Array<[CADCompareSlot, CADCompareLayer | null]> = [
        ['A', comparison.a],
        ['B', comparison.b],
      ]
      for (const [slot, layer] of sides) {
        if (!layer) continue
        layers.push({
          slot,
          fileUrl: layer.fileUrl,
          fileType: layer.fileType,
          fileName: layer.fileName,
          versionLabel: layer.versionLabel,
          // The tint replaces every material anyway, embedded colors included
          hasEmbeddedColors: false,
          tint: { color: layer.color, opacity: layer.opacity },
          visible: layer.visible,
        })
      }
    } else {
      layers.push({
        slot: 'A',
        fileUrl,
        fileType,
        fileName: fileName ?? '',
        versionLabel: '',
        hasEmbeddedColors,
        tint: null,
        visible: true,
      })
    }

    const layerA = layers.find((l) => l.slot === 'A') ?? null
    const layerB = layers.find((l) => l.slot === 'B') ?? null
    const urlA = layerA?.fileUrl ?? null
    const urlB = layerB?.fileUrl ?? null

    // A new file on a side starts that side's own load cycle
    useEffect(() => {
      setSlotA(urlA === null ? IDLE_SLOT : LOADING_SLOT)
    }, [urlA])
    useEffect(() => {
      setSlotB(urlB === null ? IDLE_SLOT : LOADING_SLOT)
    }, [urlB])

    // What the camera frames: every loaded layer at once, so no model can sit
    // outside the view. Memoized because its identity re-triggers the
    // auto-fit — and deliberately independent of visibility, so hiding a side
    // does not yank the camera.
    const boundsA = slotA.bounds
    const boundsB = slotB.bounds
    const modelBounds = useMemo(
      () => unionBounds(boundsA, boundsB),
      [boundsA, boundsB],
    )

    // Set camera to a standard view
    const setView = (view: StandardView) => {
      if (!cameraRef.current || !modelBounds) return
      applyStandardView(
        cameraRef.current,
        controlsRef.current,
        modelBounds,
        view,
      )
    }

    // Reset camera view to fit model
    const resetView = () => {
      setView('iso')
    }

    // Render the current view to a PNG download.
    const snapshot = useCallback(() => {
      const capture = captureRef.current
      if (!capture) return
      // Draw and read in the same task: the canvas is not created with
      // `preserveDrawingBuffer`, so the framebuffer copy must follow the draw
      // before the browser clears it at the end of the frame.
      capture.gl.render(capture.scene, capture.camera)
      const dataUrl = capture.gl.domElement.toDataURL('image/png')
      const link = document.createElement('a')
      link.href = dataUrl
      link.download = 'cad-model.png'
      document.body.appendChild(link)
      link.click()
      link.remove()
    }, [])

    // Expose resetView and setView via ref
    useImperativeHandle(
      ref,
      () => ({
        resetView,
        setView,
        snapshot,
      }),
      [modelBounds, snapshot],
    )

    const setSlot = (slot: CADCompareSlot, state: SlotState) => {
      if (slot === 'A') setSlotA(state)
      else setSlotB(state)
    }

    const handleLayerLoad = (slot: CADCompareSlot, stats: CADModelStats) => {
      setSlot(slot, {
        status: 'loaded',
        bounds: boundsFromStats(stats),
        message: null,
      })
      // Side A is the model the toolbar reports on, comparing or not
      if (slot === 'A') {
        setIsLargeModel(stats.polygonCount > HOVER_MAX_POLYGONS)
        onLoad?.(stats)
      }
    }

    const handleLayerError = (
      slot: CADCompareSlot,
      layer: RenderLayer,
      err: Error,
    ) => {
      setSlot(slot, {
        status: 'failed',
        bounds: null,
        message: `Failed to load ${layer.fileType.toUpperCase()} file: ${err.message}`,
      })
      // One callback per failure: a comparison layer failing is a comparison
      // problem even when it is side A, and reporting it as both produces two
      // toasts for one dead model.
      if (isComparing) onComparisonError?.(err)
      else onError?.(err)
    }

    // Outside a comparison there is nothing else on screen, so a failed load
    // takes the whole viewer. While comparing it must not: one side failing
    // leaves the other side worth looking at, and the legend says which died.
    if (!isComparing && slotA.status === 'failed') {
      return (
        <div className="flex items-center justify-center h-full bg-slate-100 dark:bg-slate-800 rounded-lg">
          <div className="text-center p-8">
            <p className="text-red-500 dark:text-red-400 font-medium mb-2">
              Error Loading Model
            </p>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              {slotA.message}
            </p>
          </div>
        </div>
      )
    }

    // Calculate dynamic zoom limits based on model size
    const size = modelBounds?.size
    const maxDim = size ? Math.max(size.x, size.y, size.z) : 100
    const minZoomDistance = Math.max(0.1, maxDim * 0.01)
    const maxZoomDistance = Math.max(1000, maxDim * 10)
    const initialCameraDistance = size ? getOptimalCameraDistance(size) : 5

    // Depth-buffer precision. A perspective depth buffer resolves surfaces
    // only down to distance^2 / (near * 2^24), so a fixed tiny near plane is
    // what makes near-coincident CAD faces z-fight: at near = 0.01 a 1200 mm
    // assembly viewed from its fit distance could not separate two surfaces
    // less than ~22 mm apart, and every plate sitting on a frame speckled.
    // The error grows as the square of model size, which is why small parts
    // always looked clean and assemblies did not. Scaling near with the model
    // brings that same case to ~0.2 mm. Nothing reachable is clipped:
    // TrackballControls already stops zooming in at maxDim * 0.01 below.
    // The second term only binds for sub-millimetre models, where the 1000
    // floor under maxZoomDistance would otherwise stretch the ratio again.
    const cameraFar = maxZoomDistance + maxDim
    const cameraNear = Math.max(maxDim / 1000, cameraFar / 1e6)

    const bgConfig = BACKGROUND_PRESETS[backgroundPreset]

    // Calculate grid cell size based on model bounds
    const gridCellSize = size
      ? Math.pow(10, Math.floor(Math.log10(maxDim / 5)))
      : 1

    // Ground plane for the grid and contact shadows — just below the model,
    // which sits wherever its native coordinates put it rather than at the
    // origin, so this is measured down from the bounding-box center.
    const groundY = modelBounds
      ? modelBounds.center.y - modelBounds.size.y / 2 - 0.01
      : 0

    const slotState = (slot: CADCompareSlot) => (slot === 'A' ? slotA : slotB)
    // The blocking spinner belongs to the first paint only. While comparing,
    // a side still loading gets a pill instead, so the side that is ready
    // stays on screen.
    const showBlockingSpinner = !isComparing && slotA.status === 'loading'
    const pendingLayers = layers.filter(
      (l) => slotState(l.slot).status === 'loading',
    )
    const failedLayers = layers.filter(
      (l) => slotState(l.slot).status === 'failed',
    )

    // Metres are the glTF convention and what the wasm converter writes; the
    // readout states that explicitly and gives millimetres alongside.
    const hasMeasurements = measurePairs.length > 0

    return (
      <div className="relative w-full h-full rounded-lg overflow-hidden">
        {showBlockingSpinner && (
          <div className="absolute inset-0 flex items-center justify-center z-10 bg-slate-50/80 dark:bg-slate-900/80 backdrop-blur-sm">
            <div className="text-center">
              <Loader2 className="h-8 w-8 animate-spin text-blue-500 mx-auto mb-2" />
              <p className="text-sm text-slate-600 dark:text-slate-400">
                Loading {fileType.toUpperCase()} model...
              </p>
            </div>
          </div>
        )}

        {/* The R3F tree can throw during render, and R3F re-throws
            canvas-side errors out here into the DOM tree. <Suspense> above
            catches suspension, not errors, so without a boundary of its own
            the nearest catcher is the one in __root — which replaces the
            entire page with "Something went wrong". Keep the blast radius on
            the viewer: a scene that cannot draw should cost the preview, not
            the part's Details tab. */}
        <ErrorBoundary
          fallback={
            <div className="absolute inset-0 flex items-center justify-center bg-slate-50 dark:bg-slate-900">
              <div className="text-center px-4">
                <AlertTriangle className="h-8 w-8 text-amber-500 mx-auto mb-2" />
                <p className="text-sm text-slate-600 dark:text-slate-400">
                  3D preview unavailable
                </p>
              </div>
            </div>
          }
        >
          <Canvas
            shadows
            // Cap the drawing-buffer resolution: the default is the browser's
            // device pixel ratio, which on a 150-200% Windows display costs
            // 2.25-4x the fragments for no visible gain on a 3D viewport.
            dpr={[1, 1.5]}
            gl={{ powerPreference: 'high-performance' }}
            // A click or right-click that hit no geometry. R3F reports these
            // here rather than on any object, which is the only place the
            // "clicked the background" case can be caught — and it has to be
            // caught, or a right-click on empty space would open the context
            // menu still pointing at whatever was selected before it.
            onPointerMissed={selectable ? () => onNodeSelect(null) : undefined}
          >
            {projection === 'orthographic' ? (
              <OrthographicCamera
                ref={setCamera}
                makeDefault
                position={[0, 0, initialCameraDistance]}
                near={cameraNear}
                far={cameraFar}
                zoom={1}
              />
            ) : (
              <PerspectiveCamera
                ref={setCamera}
                makeDefault
                position={[0, 0, initialCameraDistance]}
                fov={50}
                near={cameraNear}
                far={cameraFar}
              />
            )}

            {/* Capture target for the PNG snapshot button */}
            <RenderCapture target={captureRef} />

            {/* Drag state for the hover raycast suppression. */}
            <NavigationTracker onChange={setIsNavigating} />
            <CameraOrbitGuard />

            {/* Scene Background */}
            <SceneBackground
              topColor={bgConfig.topColor}
              bottomColor={bgConfig.bottomColor}
            />

            {/* Lighting */}
            <ambientLight intensity={0.5} />
            <ModelShadowLight bounds={modelBounds} />
            <directionalLight position={[-10, -10, -5]} intensity={0.3} />

            {/* Environment for reflections */}
            <SceneEnvironment config={bgConfig.environment} />

            {/* Models. Geometry is deliberately never recentered: every layer
              renders in the part's native coordinates, which is exactly what
              lets two versions overlay and align without a registration step.
              The camera aims at the union of their bounding boxes instead —
              see CameraAutoFit. Keyed by slot, not by URL, so changing which
              file a side shows reloads that side in place. */}
            <Suspense fallback={null}>
              {layers.map((layer) => (
                <CADModel
                  key={layer.slot}
                  fileUrl={layer.fileUrl}
                  fileType={layer.fileType}
                  renderMode={renderMode}
                  materialPreset={materialPreset}
                  hasEmbeddedColors={layer.hasEmbeddedColors}
                  tint={layer.tint}
                  visible={layer.visible}
                  hiddenPaths={hiddenPaths}
                  soloPath={soloPath}
                  renderOrder={layer.slot === 'A' ? 0 : 1}
                  selectedNodeKey={selectable ? selectedNodeKey : null}
                  hoveredNodeKey={hoverEnabled ? hoveredNodeKey : null}
                  onNodePointerMove={
                    hoverEnabled ? (key) => setHoveredNodeKey(key) : undefined
                  }
                  onNodePointerOut={
                    hoverEnabled ? () => setHoveredNodeKey(null) : undefined
                  }
                  onNodeClick={selectable ? onNodeSelect : undefined}
                  onNodeContextMenu={selectable ? onNodeSelect : undefined}
                  onLoad={(stats) => handleLayerLoad(layer.slot, stats)}
                  onError={(err) => handleLayerError(layer.slot, layer, err)}
                />
              ))}
            </Suspense>

            {/* Grid */}
            {showGrid && (
              <Grid
                position={[0, groundY, 0]}
                args={[100, 100]}
                cellSize={gridCellSize}
                cellThickness={0.5}
                cellColor="#94a3b8"
                sectionSize={gridCellSize * 10}
                sectionThickness={1}
                sectionColor="#64748b"
                fadeDistance={maxDim * 5}
                fadeStrength={1}
                infiniteGrid
              />
            )}

            {/* Contact shadows for studio mode */}
            {bgConfig.contactShadows && modelBounds && (
              <ContactShadows
                position={[modelBounds.center.x, groundY, modelBounds.center.z]}
                opacity={0.4}
                scale={maxDim * 3}
                blur={2}
                far={maxDim * 2}
                frames={1}
              />
            )}

            {/* Orientation Gizmo */}
            <GizmoHelper alignment="top-right" margin={[72, 72]}>
              <GizmoViewcube
                color="#64748b"
                hoverColor="#06b6d4"
                textColor="white"
                strokeColor="#475569"
                onClick={handleViewCubeClick}
              />
            </GizmoHelper>

            {/* Trackball controls: unlimited tumbling (no polar-angle clamp
              like OrbitControls), so models can be rotated freely for
              inspection from any direction. Dynamic zoom limits. */}
            <TrackballControls
              key={projection}
              ref={controlsRef}
              makeDefault
              rotateSpeed={2.5}
              zoomSpeed={1.0}
              panSpeed={0.5}
              staticMoving={false}
              dynamicDampingFactor={0.15}
              minDistance={minZoomDistance}
              maxDistance={maxZoomDistance}
            />

            {/* Auto-fit camera when model loads */}
            {modelBounds && (
              <CameraAutoFit
                bounds={modelBounds}
                controlsRef={controlsRef}
                projection={projection}
              />
            )}

            {measureEnabled && (
              <MeasurePicker
                onPick={handleMeasurePick}
                onHover={setHoverPick}
                hoverFaces={measureKind === 'faces'}
              />
            )}
            {measureEnabled && measureKind === 'faces' && (
              <MeasureFaceHighlights
                pairs={measurePairs}
                pending={pendingPick}
                hover={hoverPick}
              />
            )}
            <MeasureMarkers
              pairs={measurePairs}
              pending={pendingPick}
              maxDim={maxDim}
            />
          </Canvas>
        </ErrorBoundary>

        {/* File name overlay; a color legend while comparing */}
        {isComparing ? (
          <div className="absolute bottom-4 left-4 bg-white/90 dark:bg-slate-900/90 backdrop-blur-sm px-3 py-2 rounded-lg shadow-lg space-y-1 max-w-[min(20rem,calc(100%-2rem))]">
            {layers.map((layer) => (
              <div key={layer.slot} className="flex items-start gap-2">
                <span
                  className="mt-1 inline-block h-2.5 w-2.5 rounded-full shrink-0"
                  style={{
                    backgroundColor: layer.tint?.color,
                    opacity: layer.visible ? 1 : 0.3,
                  }}
                />
                <div className="min-w-0">
                  <p
                    className={`text-xs font-medium truncate ${
                      layer.visible
                        ? 'text-slate-700 dark:text-slate-300'
                        : 'text-slate-400 dark:text-slate-500 line-through'
                    }`}
                  >
                    {layer.versionLabel}
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                    {slotState(layer.slot).status === 'failed'
                      ? 'Failed to load'
                      : layer.fileName}
                  </p>
                </div>
              </div>
            ))}
          </div>
        ) : (
          fileName &&
          !showBlockingSpinner && (
            <div className="absolute bottom-4 left-4 bg-white/90 dark:bg-slate-900/90 backdrop-blur-sm px-3 py-2 rounded-lg shadow-lg">
              <p className="text-xs font-medium text-slate-700 dark:text-slate-300">
                {fileName}
              </p>
            </div>
          )
        )}

        {measureEnabled && (
          <div className="absolute top-16 left-1/2 -translate-x-1/2 z-20 w-[min(34rem,calc(100%-2rem))] space-y-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white/90 dark:bg-slate-900/90 backdrop-blur-sm px-3 py-2 shadow-lg">
            <div className="flex items-center gap-1.5 text-[11px]">
              <span className="font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                Measure
              </span>
              <button
                type="button"
                data-cad-control="measure-points"
                onClick={() => changeMeasureKind('points')}
                className={
                  measureKind === 'points'
                    ? 'rounded bg-slate-900 px-1.5 py-0.5 text-white dark:bg-slate-100 dark:text-slate-900'
                    : 'rounded px-1.5 py-0.5 text-slate-600 hover:bg-slate-200 dark:text-slate-300 dark:hover:bg-slate-700'
                }
              >
                point ↔ point
              </button>
              <button
                type="button"
                data-cad-control="measure-faces"
                onClick={() => changeMeasureKind('faces')}
                className={
                  measureKind === 'faces'
                    ? 'rounded bg-slate-900 px-1.5 py-0.5 text-white dark:bg-slate-100 dark:text-slate-900'
                    : 'rounded px-1.5 py-0.5 text-slate-600 hover:bg-slate-200 dark:text-slate-300 dark:hover:bg-slate-700'
                }
              >
                face ↔ face
              </button>
              <span className="ml-auto tabular-nums text-slate-500 dark:text-slate-400">
                {measurePairs.length} line
                {measurePairs.length === 1 ? '' : 's'}
              </span>
              <button
                type="button"
                data-cad-control="measure-clear"
                onClick={clearMeasurements}
                disabled={!hasMeasurements && !pendingPick}
                className="rounded px-1.5 py-0.5 text-slate-600 hover:bg-slate-200 disabled:opacity-40 dark:text-slate-300 dark:hover:bg-slate-700"
              >
                clear dimensions
              </button>
            </div>
            {pendingPick ? (
              <p className="text-xs text-slate-600 dark:text-slate-400">
                Now click the second{' '}
                {measureKind === 'points' ? 'point' : 'face'} on the model (Esc
                clears).
              </p>
            ) : measurePairs.length === 0 ? (
              <p className="text-xs text-slate-600 dark:text-slate-400">
                Rotate freely; hover a face to preview it, then click two{' '}
                {measureKind === 'points' ? 'points' : 'faces'} on the model;
                each pair stays as its own line. Units: m (mm, glTF metres).
              </p>
            ) : (
              <ul className="max-h-40 space-y-1 overflow-y-auto text-xs tabular-nums">
                {measurePairs.map((pair, index) => {
                  const summary = summarizeMeasurement(pair, fileType)
                  const color =
                    MEASURE_COLORS[index % MEASURE_COLORS.length] ?? '#f97316'
                  return (
                    <li key={index} className="flex items-start gap-2">
                      <span
                        className="mt-1 inline-block h-2 w-2 shrink-0 rounded-full"
                        style={{ backgroundColor: color }}
                      />
                      <span className="shrink-0 text-slate-400">
                        #{index + 1}
                      </span>
                      <span className="min-w-0 text-slate-700 dark:text-slate-300">
                        {summary.primary}
                      </span>
                      <span className="ml-auto shrink-0 text-[11px] text-slate-500 dark:text-slate-400">
                        {summary.secondary}
                      </span>
                    </li>
                  )
                })}
              </ul>
            )}
          </div>
        )}

        {/* Per-layer load status — bottom center, clear of the legend
            (bottom-left) and the compare panel (bottom-right) */}
        {isComparing && pendingLayers.length > 0 && (
          <div className="absolute bottom-4 left-1/2 -translate-x-1/2 flex items-center gap-2 bg-white/90 dark:bg-slate-900/90 backdrop-blur-sm px-3 py-2 rounded-lg shadow-lg">
            <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-500" />
            <p className="text-xs text-slate-600 dark:text-slate-400">
              Loading {pendingLayers.map((l) => l.slot).join(' and ')}…
            </p>
          </div>
        )}
        {isComparing &&
          pendingLayers.length === 0 &&
          failedLayers.length > 0 && (
            <div className="absolute bottom-4 left-1/2 -translate-x-1/2 bg-white/90 dark:bg-slate-900/90 backdrop-blur-sm px-3 py-2 rounded-lg shadow-lg">
              <p className="text-xs font-medium text-red-500 dark:text-red-400">
                {failedLayers.length === 1
                  ? `Side ${failedLayers[0]?.slot} failed to load`
                  : 'Both models failed to load'}
              </p>
            </div>
          )}
      </div>
    )
  },
)

/**
 * Sets the scene background to a vertical gradient
 */
function SceneBackground({
  topColor,
  bottomColor,
}: {
  topColor: string
  bottomColor: string
}) {
  const { scene } = useThree()

  const texture = useMemo(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 2
    canvas.height = 256
    const ctx = canvas.getContext('2d')!
    const gradient = ctx.createLinearGradient(0, 0, 0, 256)
    gradient.addColorStop(0, topColor)
    gradient.addColorStop(1, bottomColor)
    ctx.fillStyle = gradient
    ctx.fillRect(0, 0, 2, 256)
    const tex = new THREE.CanvasTexture(canvas)
    tex.needsUpdate = true
    return tex
  }, [topColor, bottomColor])

  useEffect(() => {
    scene.background = texture
    return () => {
      texture.dispose()
      scene.background = null
    }
  }, [scene, texture])

  return null
}

/**
 * Reflections for the scene, built in-process from a few emissive panels.
 *
 * drei's `<Environment preset="…">` fetches a 1-2 MB HDR from a public CDN
 * (raw.githack.com) through R3F's `useLoader`, which was wrong here twice
 * over. It is a third-party network dependency in an app expected to run
 * air-gapped; and its failure mode was a whole-page crash that outlived the
 * failure. `useLoader` memoizes through suspend-react's module-global cache,
 * which stores a *rejection* as permanently as a result — no lifespan, no
 * retry — so a single unreachable fetch made every subsequent mount of this
 * viewer re-throw the cached error synchronously during render, past
 * `<Suspense>` and into the root error boundary, until the page was reloaded.
 *
 * Passing children and no `files`/`preset` takes drei's `EnvironmentPortal`
 * path instead: the panels below are rendered to a cube map locally, once.
 * Same IBL role for the metallic material presets, no network.
 *
 * Positions are in the environment's own virtual scene, not the model's, so
 * they are independent of a part's native coordinates and scale.
 */
function SceneEnvironment({ config }: { config: EnvironmentConfig }) {
  return (
    <Environment resolution={128}>
      {/* Overhead key — the broad highlight across up-facing surfaces. */}
      <Lightformer
        form="rect"
        intensity={config.intensity * 2}
        color={config.skyColor}
        position={[0, 5, 0]}
        rotation={[Math.PI / 2, 0, 0]}
        scale={[10, 10, 1]}
      />
      {/* Ground bounce, so undersides shade rather than go dead black. */}
      <Lightformer
        form="rect"
        intensity={config.intensity * 0.6}
        color={config.groundColor}
        position={[0, -5, 0]}
        rotation={[-Math.PI / 2, 0, 0]}
        scale={[10, 10, 1]}
      />
      {/* Two side rims, deliberately unequal and offset: matched panels read
          as a flat sheen, differing ones give a stationary model its edges. */}
      <Lightformer
        form="rect"
        intensity={config.intensity * 1.2}
        color={config.rimColor}
        position={[-5, 1, -1]}
        rotation={[0, Math.PI / 2, 0]}
        scale={[6, 6, 1]}
      />
      <Lightformer
        form="rect"
        intensity={config.intensity}
        color={config.rimColor}
        position={[5, 0, 2]}
        rotation={[0, -Math.PI / 2, 0]}
        scale={[6, 6, 1]}
      />
      {/* Front fill, keeping the face toward the camera off pure black. */}
      <Lightformer
        form="rect"
        intensity={config.intensity * 0.5}
        color={config.skyColor}
        position={[0, 0, 6]}
        scale={[8, 8, 1]}
      />
    </Environment>
  )
}

/** The volume a freshly loaded model occupies, in its native coordinates. */
function boundsFromStats(stats: CADModelStats): ModelBounds {
  return { size: stats.boundingBox, center: stats.boundingBoxCenter }
}

/**
 * Smallest volume containing both models, for framing a comparison. Two
 * versions of a part share native coordinates but not extents — a boss added
 * in the newer revision pushes one box past the other. Null until at least
 * one side has loaded; a single loaded side frames itself.
 */
function unionBounds(
  first: ModelBounds | null,
  second: ModelBounds | null,
): ModelBounds | null {
  if (!first) return second
  if (!second) return first

  const box = new THREE.Box3().setFromCenterAndSize(first.center, first.size)
  box.union(new THREE.Box3().setFromCenterAndSize(second.center, second.size))

  const size = new THREE.Vector3()
  const center = new THREE.Vector3()
  box.getSize(size)
  box.getCenter(center)
  return { size, center }
}

/** Calculate optimal camera distance based on model size */
function getOptimalCameraDistance(size: THREE.Vector3): number {
  const maxDimension = Math.max(size.x, size.y, size.z)
  // Use FOV to calculate distance that fits the model with some padding
  const fov = 50 * (Math.PI / 180) // Convert to radians
  const distance = maxDimension / 2 / Math.tan(fov / 2)
  return distance * 1.5 // Add 50% padding for comfortable viewing
}

/** Where the camera sits relative to the model, and which way is up, per view */
function getViewPlacement(
  view: StandardView,
  distance: number,
): { offset: THREE.Vector3; up: THREE.Vector3 } {
  const yUp = new THREE.Vector3(0, 1, 0)

  switch (view) {
    case 'front':
      return { offset: new THREE.Vector3(0, 0, distance), up: yUp }
    case 'back':
      return { offset: new THREE.Vector3(0, 0, -distance), up: yUp }
    case 'left':
      return { offset: new THREE.Vector3(-distance, 0, 0), up: yUp }
    case 'right':
      return { offset: new THREE.Vector3(distance, 0, 0), up: yUp }
    case 'top':
      return {
        offset: new THREE.Vector3(0, distance, 0),
        up: new THREE.Vector3(0, 0, -1),
      }
    case 'bottom':
      return {
        offset: new THREE.Vector3(0, -distance, 0),
        up: new THREE.Vector3(0, 0, 1),
      }
    case 'iso':
      return {
        offset: new THREE.Vector3(distance * 0.5, distance * 0.3, distance),
        up: yUp,
      }
  }
}

/**
 * Frame a model from a standard direction.
 *
 * Every placement is relative to the model's bounding-box center, never the
 * world origin: geometry keeps its native part coordinates, so a part
 * authored far from its origin would otherwise sit outside the frame while
 * the camera stared at empty space.
 */
function applyStandardView(
  camera: THREE.Camera,
  controls: { target: THREE.Vector3; update: () => void } | null,
  bounds: ModelBounds,
  view: StandardView,
  viewport?: ViewportSize,
) {
  const distance = getOptimalCameraDistance(bounds.size)
  const { offset, up } = getViewPlacement(view, distance)

  camera.up.copy(up)
  camera.position.copy(bounds.center).add(offset)
  camera.lookAt(bounds.center)

  // An orthographic camera's fit lives in `zoom`, not distance: its frustum is
  // sized in pixels, so derive zoom from the viewport and the model extent.
  if (camera instanceof THREE.OrthographicCamera && viewport) {
    const maxDimension = Math.max(bounds.size.x, bounds.size.y, bounds.size.z)
    const visibleExtent = Math.max(1e-3, maxDimension * 1.5)
    camera.zoom = Math.min(viewport.width, viewport.height) / visibleExtent
    camera.updateProjectionMatrix()
  }

  if (controls) {
    controls.target.copy(bounds.center)
    controls.update()
  }
}

/** Unit direction the key light shines from, kept off the model's scale. */
const KEY_LIGHT_DIRECTION = new THREE.Vector3(10, 10, 5).normalize()

/**
 * Key light, with its shadow camera fitted to the model.
 *
 * three.js defaults a DirectionalLight's shadow camera to an orthographic box
 * of +/-5 units at near 0.5 / far 500, aimed at a `target` that starts at the
 * world origin and is not in the scene graph. Models here are millimetre-scale
 * and render in native part coordinates, so that frustum both was far too
 * small and pointed at empty space: every mesh sets castShadow/receiveShadow,
 * yet the 2048^2 shadow pass ran each frame over geometry it never covered.
 * Anything that did land inside it acned, because the default bias is zero.
 *
 * Only the light's direction affects shading, so moving it onto the model
 * changes nothing but the shadow frustum.
 */
function ModelShadowLight({ bounds }: { bounds: ModelBounds | null }) {
  const lightRef = useRef<THREE.DirectionalLight>(null)
  const { scene, gl } = useThree()

  // The key light never moves relative to the model and its frustum is refitted
  // once per load, so the 2048^2 shadow map does not need to be re-rendered on
  // every camera move — that pass rasterised a million triangles a second time
  // per frame. A static map costs one render per model instead.
  useEffect(() => {
    gl.shadowMap.autoUpdate = false
    return () => {
      gl.shadowMap.autoUpdate = true
    }
  }, [gl])

  useEffect(() => {
    const light = lightRef.current
    if (!light || !bounds) return

    // Bounding-sphere radius: half the box diagonal, so the frustum covers
    // the model from whatever angle the light ends up on.
    const radius = bounds.size.length() / 2 || 1
    const distance = radius * 4

    light.position
      .copy(bounds.center)
      .addScaledVector(KEY_LIGHT_DIRECTION, distance)

    // The target is a bare Object3D that no one adds to the scene, so its
    // matrixWorld never updates and the shadow camera keeps looking at the
    // origin. Parent it so the renderer maintains it.
    light.target.position.copy(bounds.center)
    scene.add(light.target)

    const cam = light.shadow.camera
    cam.left = -radius
    cam.right = radius
    cam.top = radius
    cam.bottom = -radius
    cam.near = distance - radius
    cam.far = distance + radius
    cam.updateProjectionMatrix()

    // normalBias is in world units, so it has to scale with the model too:
    // a fixed value either does nothing at metre scale or opens visible gaps
    // where parts touch.
    light.shadow.normalBias = radius * 0.01

    // Re-bake the static shadow map for the new model.
    gl.shadowMap.needsUpdate = true

    return () => {
      scene.remove(light.target)
    }
  }, [bounds, scene, gl])

  return (
    <directionalLight
      ref={lightRef}
      position={[10, 10, 5]}
      intensity={1}
      castShadow
      shadow-mapSize-width={2048}
      shadow-mapSize-height={2048}
    />
  )
}

/**
 * Component to auto-fit camera to model bounds whenever a model loads.
 * `bounds` is a fresh object per load, so switching CAD files re-frames.
 */
function CameraAutoFit({
  bounds,
  controlsRef,
  projection,
}: {
  bounds: ModelBounds
  controlsRef: React.RefObject<any>
  /** Re-fit when the default camera swaps between projections. */
  projection: ProjectionMode
}) {
  const { camera, size } = useThree()

  // Re-fit only when what the fit depends on actually changes. The effect's
  // dependencies include object identities (`bounds`, `size`) that can change
  // on unrelated re-renders — e.g. the drag-state update on pointer-up — and
  // re-fitting then yanks the camera back to the ISO view while the user is
  // rotating. Numeric signature in, object churn out.
  const fitKey = [
    projection,
    size.width,
    size.height,
    bounds.center.x,
    bounds.center.y,
    bounds.center.z,
    bounds.size.x,
    bounds.size.y,
    bounds.size.z,
  ].join(':')
  const lastFitRef = useRef<string | null>(null)

  useEffect(() => {
    if (lastFitRef.current === fitKey) return
    lastFitRef.current = fitKey
    applyStandardView(camera, controlsRef.current, bounds, 'iso', size)
    // Tell the orbit-distance guard this change was intentional.
    window.dispatchEvent(new Event('cascadia-cad-refit'))
  }, [bounds, camera, controlsRef, projection, size, fitKey])

  return null
}

/** Keeps the renderer/scene/camera reachable for the PNG snapshot action. */
function RenderCapture({
  target,
}: {
  target: { current: RenderCaptureTarget | null }
}) {
  const { gl, scene, camera } = useThree()

  useEffect(() => {
    target.current = { gl, scene, camera }
  }, [target, gl, scene, camera])

  return null
}

/**
 * Reports when a pointer button is down on the canvas.
 *
 * TrackballControls orbits for the whole drag, and the model's pointer-move
 * handlers would otherwise raycast the entire assembly for every move event
 * delivered during it. The canvas is the listener target rather than the
 * controls because the controls object is created inside this tree and this
 * flag only needs to know "a drag is in progress".
 */
function NavigationTracker({
  onChange,
}: {
  onChange: (navigating: boolean) => void
}) {
  const { gl } = useThree()

  useEffect(() => {
    const canvas = gl.domElement
    const down = (event: PointerEvent) => {
      if (event.button === 0 || event.button === 2) onChange(true)
    }
    const up = () => onChange(false)
    canvas.addEventListener('pointerdown', down, { passive: true })
    window.addEventListener('pointerup', up, { passive: true })
    window.addEventListener('pointercancel', up, { passive: true })
    return () => {
      canvas.removeEventListener('pointerdown', down)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
    }
  }, [gl, onChange])

  return null
}

/**
 * Keeps the orbit radius stable unless something deliberately changed it.
 *
 * drei's `GizmoHelper` computes its tween radius from the world origin while
 * orbiting around the controls target, so on a CAD model (native coordinates,
 * far from the origin) every cube click multiplied the camera distance — the
 * view crept outwards a little per press. Doing the click ourselves fixes the
 * tween; this guard makes the invariant hold whichever code path moves the
 * camera: rotation must not change the distance to the target. Wheel zoom and
 * refits are intentional and are allowed to change it.
 */
function CameraOrbitGuard() {
  const { camera, controls, gl } = useThree()
  const expected = useRef<number | null>(null)
  const zooming = useRef(false)
  const zoomTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    const canvas = gl.domElement
    const onWheel = () => {
      zooming.current = true
      if (zoomTimer.current !== null) clearTimeout(zoomTimer.current)
      zoomTimer.current = setTimeout(() => {
        zooming.current = false
      }, 250)
    }
    const onRefit = () => {
      expected.current = null
    }
    canvas.addEventListener('wheel', onWheel, { passive: true })
    window.addEventListener('cascadia-cad-refit', onRefit)
    return () => {
      canvas.removeEventListener('wheel', onWheel)
      window.removeEventListener('cascadia-cad-refit', onRefit)
      if (zoomTimer.current !== null) clearTimeout(zoomTimer.current)
    }
  }, [gl])

  useFrame(() => {
    const target = (controls as { target?: THREE.Vector3 } | null)?.target
    if (!target) return
    const distance = camera.position.distanceTo(target)
    if (zooming.current || expected.current === null || expected.current <= 0) {
      expected.current = distance
      return
    }
    // 0.5% tolerance keeps sub-pixel damping drift from jittering the camera.
    if (Math.abs(distance - expected.current) / expected.current > 0.005) {
      const direction = camera.position.clone().sub(target).normalize()
      camera.position.copy(target).addScaledVector(direction, expected.current)
      camera.updateMatrixWorld()
    } else {
      expected.current = distance
    }
  })

  return null
}

type MeasureKind = 'points' | 'faces'

interface MeasurePick {
  point: THREE.Vector3
  normal: THREE.Vector3
  /** World-space corners of the picked triangle, for the face highlight. */
  triangle?: Array<THREE.Vector3>
}

interface MeasurePair {
  start: MeasurePick
  end: MeasurePick
  kind: MeasureKind
}

/** The colour of measurement pair `index`, shared by its line and its faces. */
function measureColor(index: number): string {
  return MEASURE_COLORS[index % MEASURE_COLORS.length] ?? '#f97316'
}

/** Distinct line colours, so several measurements stay tellable apart. */
const MEASURE_COLORS = [
  '#f97316',
  '#22d3ee',
  '#a3e635',
  '#f472b6',
  '#facc15',
  '#818cf8',
]

/** Formats a measured distance with explicit units (glTF models are metres). */
function formatMeasuredDistance(metres: number, fileType: string): string {
  if (fileType !== 'glb') {
    return `${metres.toFixed(3)} model units`
  }
  return `${metres.toFixed(3)} m (${(metres * 1000).toFixed(1)} mm)`
}

function formatMillimetres(metres: number): string {
  return `${(metres * 1000).toFixed(1)} mm`
}

/**
 * One line for the measurement list: the primary quantity (direct distance,
 * or face separation / face angle) plus its X/Y/Z components.
 */
function summarizeMeasurement(
  pair: MeasurePair,
  fileType: string,
): { primary: string; secondary: string } {
  const dx = Math.abs(pair.end.point.x - pair.start.point.x)
  const dy = Math.abs(pair.end.point.y - pair.start.point.y)
  const dz = Math.abs(pair.end.point.z - pair.start.point.z)
  const deltas = `ΔX ${formatMillimetres(dx)} · ΔY ${formatMillimetres(
    dy,
  )} · ΔZ ${formatMillimetres(dz)}`

  if (pair.kind === 'points') {
    const distance = pair.start.point.distanceTo(pair.end.point)
    return {
      primary: `distance ${formatMeasuredDistance(distance, fileType)}`,
      secondary: deltas,
    }
  }

  const dot = THREE.MathUtils.clamp(
    Math.abs(pair.start.normal.dot(pair.end.normal)),
    0,
    1,
  )
  const angle = THREE.MathUtils.radToDeg(Math.acos(dot))
  if (angle > 0.5) {
    return {
      primary: `faces not parallel (${angle.toFixed(1)}° angle)`,
      secondary: deltas,
    }
  }
  const separation = Math.abs(
    pair.start.normal.dot(
      new THREE.Vector3().subVectors(pair.end.point, pair.start.point),
    ),
  )
  return {
    primary: `face distance ${formatMeasuredDistance(
      separation,
      fileType,
    )} (±${angle.toFixed(2)}°)`,
    secondary: deltas,
  }
}

/**
 * Two-click point/face picking for the measure tool.
 *
 * The canvas listener is attached to the renderer's own element rather than
 * going through the model's pointer handlers: measurement has to hit any
 * surface at an arbitrary point, not just a named part, and the mesh's own
 * click handler answers with a node key only.
 */
function MeasurePicker({
  onPick,
  onHover,
  hoverFaces,
}: {
  onPick: (pick: MeasurePick) => void
  onHover: (pick: MeasurePick | null) => void
  hoverFaces: boolean
}) {
  const { gl, scene, camera, raycaster } = useThree()

  useEffect(() => {
    const canvas = gl.domElement
    let pressed: { x: number; y: number } | null = null
    let hoverFrame = 0
    let lastHover: { x: number; y: number } | null = null

    const probe = (clientX: number, clientY: number): MeasurePick | null => {
      const rect = canvas.getBoundingClientRect()
      const ndc = new THREE.Vector2(
        ((clientX - rect.left) / rect.width) * 2 - 1,
        -((clientY - rect.top) / rect.height) * 2 + 1,
      )
      raycaster.setFromCamera(ndc, camera)
      const hit = raycaster
        .intersectObjects(scene.children, true)
        .find(
          (candidate) =>
            candidate.object.type === 'Mesh' &&
            candidate.object.visible &&
            candidate.object.userData.cadMeasureMarker !== true,
        )
      if (!hit) return null
      // Face normals are local; the plane measurement needs them in world
      // space, where the positions already are.
      const normal = new THREE.Vector3(0, 1, 0)
      if (hit.face) {
        normal
          .copy(hit.face.normal)
          .applyNormalMatrix(
            new THREE.Matrix3().getNormalMatrix(hit.object.matrixWorld),
          )
          .normalize()
      }
      return { point: hit.point.clone(), normal, triangle: hitTriangle(hit) }
    }

    // A click adds a point; a drag orbits. TrackballControls stays enabled
    // while measuring so the model can be rotated to verify a pick, and the
    // measurements stay in the scene.
    const onPointerDown = (event: PointerEvent) => {
      if (event.button === 0) pressed = { x: event.clientX, y: event.clientY }
    }
    const onPointerUp = (event: PointerEvent) => {
      const start = pressed
      pressed = null
      if (!start || event.button !== 0) return
      if (Math.hypot(event.clientX - start.x, event.clientY - start.y) > 4) {
        return
      }
      const pick = probe(event.clientX, event.clientY)
      if (pick) onPick(pick)
    }
    const onPointerMove = (event: PointerEvent) => {
      // No hover work while dragging: that is an orbit, and a raycast per
      // move on a million-triangle assembly is exactly what this viewer avoids.
      if (!hoverFaces || pressed) return
      lastHover = { x: event.clientX, y: event.clientY }
      if (hoverFrame !== 0) return
      hoverFrame = requestAnimationFrame(() => {
        hoverFrame = 0
        if (!lastHover) return
        onHover(probe(lastHover.x, lastHover.y))
      })
    }
    const onPointerLeave = () => {
      lastHover = null
      onHover(null)
    }

    canvas.addEventListener('pointerdown', onPointerDown)
    canvas.addEventListener('pointerup', onPointerUp)
    canvas.addEventListener('pointermove', onPointerMove)
    canvas.addEventListener('pointerleave', onPointerLeave)
    return () => {
      if (hoverFrame !== 0) cancelAnimationFrame(hoverFrame)
      canvas.removeEventListener('pointerdown', onPointerDown)
      canvas.removeEventListener('pointerup', onPointerUp)
      canvas.removeEventListener('pointermove', onPointerMove)
      canvas.removeEventListener('pointerleave', onPointerLeave)
    }
  }, [gl, scene, camera, raycaster, onPick, onHover, hoverFaces])

  return null
}

/** World-space corners of the triangle a raycast hit. */
function hitTriangle(
  hit: THREE.Intersection,
): Array<THREE.Vector3> | undefined {
  if (!hit.face) return undefined
  const mesh = hit.object as THREE.Mesh
  const position = mesh.geometry.getAttribute('position')
  return [hit.face.a, hit.face.b, hit.face.c].map((index) =>
    new THREE.Vector3()
      .fromBufferAttribute(position, index)
      .applyMatrix4(mesh.matrixWorld),
  )
}

/**
 * Face overlays for face-mode measurements: both the from and to face of every
 * completed pair stay tinted in that pair's line colour, the pending first
 * face takes the colour of the line it will become, and the face under the
 * cursor previews amber.
 */
function MeasureFaceHighlights({
  pairs,
  pending,
  hover,
}: {
  pairs: Array<MeasurePair>
  pending: MeasurePick | null
  hover: MeasurePick | null
}) {
  return (
    <>
      {pairs.map((pair, index) =>
        pair.kind === 'faces' ? (
          <group key={index}>
            <MeasureFaceHighlight
              pick={pair.start}
              color={measureColor(index)}
              opacity={0.28}
            />
            <MeasureFaceHighlight
              pick={pair.end}
              color={measureColor(index)}
              opacity={0.28}
            />
          </group>
        ) : null,
      )}
      {pending && (
        <MeasureFaceHighlight
          pick={pending}
          color={measureColor(pairs.length)}
          opacity={0.22}
        />
      )}
      {hover && (
        <MeasureFaceHighlight pick={hover} color="#f59e0b" opacity={0.35} />
      )}
    </>
  )
}
/**
 * Translucent overlay on the triangle under the cursor (and on the first
 * locked face in face mode), so a face-to-face measurement shows which face
 * is being picked before the click lands.
 */
function MeasureFaceHighlight({
  pick,
  color,
  opacity = 0.35,
}: {
  pick: MeasurePick
  color: string
  opacity?: number
}) {
  const geometry = useMemo(() => {
    if (!pick.triangle) return null
    const surface = new THREE.BufferGeometry()
    surface.setAttribute(
      'position',
      new THREE.Float32BufferAttribute(
        pick.triangle.flatMap((corner) => [corner.x, corner.y, corner.z]),
        3,
      ),
    )
    surface.computeVertexNormals()
    return surface
  }, [pick])
  useEffect(
    () => () => {
      geometry?.dispose()
    },
    [geometry],
  )
  if (!geometry) return null
  return (
    <mesh
      geometry={geometry}
      userData={{ cadMeasureMarker: true }}
      renderOrder={998}
    >
      <meshBasicMaterial
        color={color}
        transparent
        opacity={opacity}
        side={THREE.DoubleSide}
        depthWrite={false}
        polygonOffset
      />
    </mesh>
  )
}
/** Coloured spheres and segments for every measurement pair. */
function MeasureMarkers({
  pairs,
  pending,
  maxDim,
}: {
  pairs: Array<MeasurePair>
  pending: MeasurePick | null
  maxDim: number
}) {
  const lines = useMemo(
    () =>
      pairs.map((pair, index) => {
        const geometry = new THREE.BufferGeometry().setFromPoints([
          pair.start.point,
          pair.end.point,
        ])
        const material = new THREE.LineBasicMaterial({
          color: measureColor(index),
          depthTest: false,
          depthWrite: false,
        })
        const object = new THREE.Line(geometry, material)
        object.userData.cadMeasureMarker = true
        object.renderOrder = 999
        return object
      }),
    [pairs],
  )
  useEffect(
    () => () => {
      for (const line of lines) {
        line.geometry.dispose()
        ;(line.material as THREE.Material).dispose()
      }
    },
    [lines],
  )

  const radius = Math.max(maxDim * 0.004, 0.001)
  const marker = (point: THREE.Vector3, color: string) => (
    <mesh
      position={point}
      userData={{ cadMeasureMarker: true }}
      renderOrder={999}
    >
      <sphereGeometry args={[radius, 16, 16]} />
      <meshBasicMaterial color={color} depthTest={false} depthWrite={false} />
    </mesh>
  )

  return (
    <>
      {pairs.map((pair, index) => {
        const color = measureColor(index)
        const line = lines[index]
        return (
          <group key={index}>
            {marker(pair.start.point, color)}
            {marker(pair.end.point, color)}
            {line && <primitive object={line} />}
          </group>
        )
      })}
      {pending && marker(pending.point, '#f97316')}
    </>
  )
}
