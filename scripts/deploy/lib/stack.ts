// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * What a deployment runs, decided from three independent choices.
 *
 *   Features    which optional modules are switched off
 *   Containers  which services run — derived here, never asked for directly
 *   Data        which datasets are seeded
 *
 * The choices are independent to the operator and not to the software: a
 * module can need another, a feature can need a worker, a dataset can need a
 * module. Every such rule lives in `resolveStack`, so the prompts, the
 * non-interactive path and whatever generator runs afterwards all get the
 * same answer, and a combination the server would refuse at boot is refused
 * here instead, before anything is written.
 *
 * Pure: no prompt, no file, no import of the application. The module list is
 * handed in by the caller, which reads it from the application's own
 * definitions — so a module added there is offered here with no edit.
 */

export type CadConverter = 'node' | 'python' | 'multi' | 'off'

export const CAD_CONVERTERS: ReadonlyArray<CadConverter> = [
  'node',
  'python',
  'multi',
  'off',
]

/** A switchable module, as the application declares it. */
export interface ModuleInfo {
  id: string
  label: string
  description: string
  requires: ReadonlyArray<string>
}

/** The module whose screens are useless without its own workers. */
export const DESIGN_ENGINE_MODULE_ID = 'design-engine'

export const DEMO_SETS = ['robot-arm', 'freecad', 'standard-library'] as const

/** Every dataset `scripts/seed-datasets.mjs` knows. */
export const DATASETS: ReadonlyArray<{
  id: string
  label: string
  /** A module that must be on for the dataset to be of any use. */
  needsModule?: string
}> = [
  {
    id: 'admin',
    label: 'First administrator, roles, a program and the standard library',
  },
  { id: 'catalog', label: 'Component catalog (fasteners, raw stock)' },
  {
    id: 'tools',
    label: 'Manufacturing tool library',
    needsModule: 'manufacturing',
  },
  { id: 'demo:robot-arm', label: 'Demo: TDJ-25 robot arm' },
  { id: 'demo:freecad', label: 'Demo: FreeCAD/KiCad cart and catamaran' },
  { id: 'demo:standard-library', label: 'Demo: standard-library components' },
]

export interface StackChoices {
  /** Module ids switched off. Everything else is on. */
  disabledModules: Array<string>
  /** RabbitMQ and the jobs worker. Off means no background work at all. */
  jobs: boolean
  cadConverter: CadConverter
  /** Dataset ids, from `DATASETS`. */
  datasets: Array<string>
  /** Image tag of the app, jobs worker and Python converter. */
  imageVersion: string
}

export interface StackContext {
  modules: ReadonlyArray<ModuleInfo>
  /** Whether this topology runs its own Postgres container. */
  bundledDatabase: boolean
  pgAdmin: boolean
  /**
   * Whether the jobs worker being deployed can convert CAD itself (the OCCT
   * WebAssembly converter). Until it can, `node` and `multi` would leave
   * every upload unconverted, so they are refused rather than offered.
   */
  nodeConverterAvailable: boolean
}

export interface ResolvedStack {
  /** Compose profiles, in the order the compose file lists them. */
  profiles: Array<string>
  /** `CASCADIA_DISABLED_MODULES`, in declaration order. */
  disabledModules: Array<string>
  /** `CASCADIA_SEED`, `admin` first. */
  datasets: Array<string>
  /** Reasons this combination cannot be deployed. Empty means it can. */
  problems: Array<string>
  /** Things the operator should know that do not stop the install. */
  notes: Array<string>
}

/** The converter to offer first, given what the worker can do. */
export function defaultCadConverter(
  context: Pick<StackContext, 'nodeConverterAvailable'>,
): CadConverter {
  return context.nodeConverterAvailable ? 'node' : 'python'
}

export function resolveStack(
  choices: StackChoices,
  context: StackContext,
): ResolvedStack {
  const problems: Array<string> = []
  const notes: Array<string> = []
  const known = new Map(context.modules.map((mod) => [mod.id, mod]))
  const off = new Set(choices.disabledModules)

  // Features.
  const unknown = [...off].filter((id) => !known.has(id))
  if (unknown.length > 0) {
    problems.push(
      `Unknown module(s): ${unknown.join(', ')}. Known: ${[...known.keys()].join(', ')}. The server refuses to start on a name it does not know.`,
    )
  }
  for (const mod of context.modules) {
    if (off.has(mod.id)) continue
    for (const required of mod.requires) {
      if (off.has(required)) {
        problems.push(
          `${mod.label} needs ${known.get(required)?.label ?? required}: switch ${mod.id} off too, or leave ${required} on.`,
        )
      }
    }
  }

  // Containers.
  const designEngine =
    known.has(DESIGN_ENGINE_MODULE_ID) && !off.has(DESIGN_ENGINE_MODULE_ID)
  if (designEngine && !choices.jobs) {
    problems.push(
      'The design engine needs background jobs: turn jobs on, or switch design-engine off.',
    )
  }
  if (choices.cadConverter !== 'off' && !choices.jobs) {
    problems.push(
      `CAD conversion (${choices.cadConverter}) needs background jobs: turn jobs on, or set the converter to off.`,
    )
  }
  const usesNode =
    choices.cadConverter === 'node' || choices.cadConverter === 'multi'
  if (usesNode && !context.nodeConverterAvailable) {
    problems.push(
      `This release's jobs worker has no built-in CAD converter, so "${choices.cadConverter}" would convert nothing: use python, or off.`,
    )
  }
  const usesPython =
    choices.cadConverter === 'python' || choices.cadConverter === 'multi'
  if (!choices.jobs) {
    notes.push(
      'No background jobs: imports, notifications and CAD previews are unavailable, and the app answers 503 where one is needed.',
    )
  }
  if (designEngine) {
    notes.push(
      'The design engine also needs an AI provider key, entered in the app under Administration after first sign-in.',
    )
  }

  const profiles = [
    context.bundledDatabase ? 'postgres' : null,
    choices.jobs ? 'jobs' : null,
    usesPython ? 'cad-python' : null,
    designEngine ? 'design-engine' : null,
    context.pgAdmin ? 'tools' : null,
    choices.datasets.some((id) => id.startsWith('demo')) ? 'demo-data' : null,
  ].filter((profile): profile is string => profile !== null)

  // Data.
  const datasetIds = new Set(DATASETS.map((dataset) => dataset.id))
  for (const id of choices.datasets) {
    if (!datasetIds.has(id)) {
      problems.push(
        `Unknown dataset "${id}". Known: ${[...datasetIds].join(', ')}.`,
      )
      continue
    }
    const needs = DATASETS.find((dataset) => dataset.id === id)?.needsModule
    if (needs && off.has(needs)) {
      problems.push(
        `Dataset "${id}" needs the ${needs} module, which is switched off.`,
      )
    }
  }
  const datasets = [...new Set(choices.datasets)].sort(
    (a, b) => Number(b === 'admin') - Number(a === 'admin'),
  )
  if (!datasets.includes('admin')) {
    notes.push(
      'No "admin" dataset: nobody can sign in until an administrator exists. Run the seed with `admin` unless this database already has one.',
    )
  }

  return {
    profiles,
    disabledModules: context.modules
      .map((mod) => mod.id)
      .filter((id) => off.has(id)),
    datasets,
    problems,
    notes,
  }
}

/** Named starting points, each a complete set of choices. */
export function presets(
  context: Pick<StackContext, 'modules' | 'nodeConverterAvailable'>,
): Array<{
  id: string
  label: string
  choices: Omit<StackChoices, 'imageVersion'>
}> {
  const converter = defaultCadConverter(context)
  return [
    {
      id: 'engineering',
      label:
        'Engineering PLM — parts, documents, change orders. Every optional module off.',
      choices: {
        disabledModules: context.modules.map((mod) => mod.id),
        jobs: true,
        cadConverter: converter,
        datasets: ['admin'],
      },
    },
    {
      id: 'standard',
      label:
        'Standard — Manufacturing, Requirements and System Architecture on; design engine off.',
      choices: {
        disabledModules: context.modules
          .map((mod) => mod.id)
          .filter((id) => id === DESIGN_ENGINE_MODULE_ID),
        jobs: true,
        cadConverter: converter,
        datasets: ['admin'],
      },
    },
    {
      id: 'full',
      label:
        'Full — everything, including the design engine and its five workers (built from source).',
      choices: {
        disabledModules: [],
        jobs: true,
        cadConverter: converter,
        datasets: ['admin'],
      },
    },
    {
      id: 'demo',
      label: 'Demo — Standard, seeded with the three demo datasets.',
      choices: {
        disabledModules: context.modules
          .map((mod) => mod.id)
          .filter((id) => id === DESIGN_ENGINE_MODULE_ID),
        jobs: true,
        cadConverter: converter,
        datasets: ['admin', ...DEMO_SETS.map((set) => `demo:${set}`)],
      },
    },
  ]
}
