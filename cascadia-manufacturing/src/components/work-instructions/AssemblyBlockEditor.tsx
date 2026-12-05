// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Boxes, ChevronDown, ChevronRight, Plus, Trash2 } from 'lucide-react'
import { normalizeVec3 } from '@cascadia/commons/items/work-instruction-assembly'
import { AssemblyStepViewer } from './AssemblyStepViewer'
import type {
  AssemblyStepPart,
  AssemblyStepVec3,
  StepContentBlock,
} from '@/items/types/work-instruction'
import { Button, Input } from '@/components/ui'
import { cn } from '@/utils'
import {
  workInstructionAttachedPartsQuery,
  workInstructionResolvedModelsQuery,
} from '@/query/manufacturing-queries'

/**
 * Authoring an assembly step block: which parts the step shows, where each
 * one sits, which of them the step puts in, and the direction they go in from.
 *
 * A block is a list of *instances* — four of the same bolt are four rows —
 * each placed by a transform in the frame of the assembly being built (Z-up,
 * millimetres, rotations in degrees applied X then Y then Z). Parts come from
 * the instruction's attached parts: a step can only show what the procedure
 * has said it applies to.
 *
 * The preview resolves models from the saved step, so a part added a moment
 * ago is listed as loading until the step's save lands and the resolution
 * refetches — the same save every other block edit rides.
 */
interface AssemblyBlockEditorProps {
  block: StepContentBlock
  workInstructionId: string
  onUpdate: (block: StepContentBlock) => void
  onDelete: () => void
}

/** Where a new arriving part comes from until the author says otherwise: lowered in from above. */
const DEFAULT_APPROACH: AssemblyStepVec3 = { x: 0, y: 0, z: -1 }
const DEFAULT_DISTANCE_MM = 100

const AXIS_PRESETS: Array<{ label: string; vector: AssemblyStepVec3 }> = [
  { label: '+X', vector: { x: 1, y: 0, z: 0 } },
  { label: '−X', vector: { x: -1, y: 0, z: 0 } },
  { label: '+Y', vector: { x: 0, y: 1, z: 0 } },
  { label: '−Y', vector: { x: 0, y: -1, z: 0 } },
  { label: '+Z', vector: { x: 0, y: 0, z: 1 } },
  { label: '−Z', vector: { x: 0, y: 0, z: -1 } },
]

const AXES = ['x', 'y', 'z'] as const

function round(value: number): number {
  return Math.round(value * 1e6) / 1e6
}

function sameDirection(a: AssemblyStepVec3, b: AssemblyStepVec3): boolean {
  return (
    Math.abs(a.x - b.x) < 1e-6 &&
    Math.abs(a.y - b.y) < 1e-6 &&
    Math.abs(a.z - b.z) < 1e-6
  )
}

/**
 * A number typed as text. The field holds whatever is being typed — "-",
 * "1." — and reports a value only once it parses, on blur or Enter, so a
 * half-typed number never reaches the block.
 */
function NumberField({
  label,
  value,
  onCommit,
  min,
  suffix,
}: {
  label: string
  value: number
  onCommit: (value: number) => void
  min?: number
  suffix?: string
}) {
  const [text, setText] = useState(String(value))
  useEffect(() => {
    setText(String(value))
  }, [value])

  const commit = () => {
    const parsed = Number(text)
    if (text.trim() === '' || !Number.isFinite(parsed)) {
      setText(String(value))
      return
    }
    const next = min !== undefined ? Math.max(min, parsed) : parsed
    if (next !== value) onCommit(next)
    else setText(String(value))
  }

  return (
    <label className="flex items-center gap-1 text-xs text-slate-600 dark:text-slate-400">
      <span className="w-4 shrink-0 font-medium uppercase">{label}</span>
      <Input
        inputMode="decimal"
        value={text}
        onChange={(event) => setText(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === 'Enter') event.currentTarget.blur()
        }}
        className="h-8 px-2 text-xs tabular-nums"
        aria-label={suffix ? `${label} (${suffix})` : label}
      />
    </label>
  )
}

function Vec3Fields({
  legend,
  unit,
  value,
  onChange,
}: {
  legend: string
  unit: string
  value: AssemblyStepVec3
  onChange: (value: AssemblyStepVec3) => void
}) {
  return (
    <fieldset>
      <legend className="mb-1 text-xs font-medium text-slate-600 dark:text-slate-400">
        {legend} <span className="font-normal">({unit})</span>
      </legend>
      <div className="grid grid-cols-3 gap-2">
        {AXES.map((axis) => (
          <NumberField
            key={axis}
            label={axis}
            suffix={`${legend} ${unit}`}
            value={value[axis]}
            onCommit={(next) => onChange({ ...value, [axis]: next })}
          />
        ))}
      </div>
    </fieldset>
  )
}

function PartRow({
  part,
  index,
  onChange,
  onRemove,
}: {
  part: AssemblyStepPart
  index: number
  onChange: (part: AssemblyStepPart) => void
  onRemove: () => void
}) {
  const [open, setOpen] = useState(false)
  const adding = part.role === 'adding'

  const setRole = (role: AssemblyStepPart['role']) => {
    if (role === part.role) return
    if (role === 'installed') {
      // An installed part does not travel; keeping a stale approach on it
      // would bring the motion back unasked if it is ever switched again.
      const { approach: _approach, distance: _distance, ...rest } = part
      onChange({ ...rest, role })
    } else {
      onChange({
        ...part,
        role,
        approach: DEFAULT_APPROACH,
        distance: DEFAULT_DISTANCE_MM,
      })
    }
  }

  const setApproach = (vector: AssemblyStepVec3 | null) => {
    if (!vector) {
      const { approach: _approach, distance: _distance, ...rest } = part
      onChange(rest)
      return
    }
    // Stored as a unit vector, which is what the field is documented to be.
    const unit = normalizeVec3(vector)
    if (!unit) return
    onChange({
      ...part,
      approach: { x: round(unit.x), y: round(unit.y), z: round(unit.z) },
      distance: part.distance ?? DEFAULT_DISTANCE_MM,
    })
  }

  return (
    <li className="rounded-md border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900">
      <div className="flex items-center gap-2 px-2 py-1.5">
        <button
          type="button"
          className="flex min-w-0 flex-1 items-center gap-1.5 text-left text-sm"
          onClick={() => setOpen((value) => !value)}
          aria-expanded={open}
        >
          {open ? (
            <ChevronDown className="h-4 w-4 shrink-0 text-slate-500" />
          ) : (
            <ChevronRight className="h-4 w-4 shrink-0 text-slate-500" />
          )}
          <span className="w-5 shrink-0 text-xs tabular-nums text-slate-400">
            {index + 1}
          </span>
          <span className="truncate font-medium text-slate-800 dark:text-slate-200">
            {part.name || 'Unnamed part'}
          </span>
        </button>

        <div
          className="flex shrink-0 overflow-hidden rounded-md border border-slate-300 text-xs dark:border-slate-600"
          role="group"
          aria-label={`Role of ${part.name || 'part'}`}
        >
          {(['installed', 'adding'] as const).map((role) => (
            <button
              key={role}
              type="button"
              aria-pressed={part.role === role}
              onClick={() => setRole(role)}
              className={cn(
                'px-2 py-1',
                part.role === role
                  ? role === 'adding'
                    ? 'bg-amber-500 font-medium text-white'
                    : 'bg-slate-500 font-medium text-white'
                  : 'bg-white text-slate-600 hover:bg-slate-100 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700',
              )}
            >
              {role === 'adding' ? 'Adding' : 'In place'}
            </button>
          ))}
        </div>

        <Button
          variant="ghost"
          size="icon"
          className="h-7 w-7 shrink-0"
          onClick={onRemove}
          aria-label={`Remove ${part.name || 'part'} from this step`}
        >
          <Trash2 className="h-4 w-4 text-red-500" />
        </Button>
      </div>

      {open && (
        <div className="space-y-3 border-t border-slate-200 p-3 dark:border-slate-700">
          <div className="grid gap-3 md:grid-cols-2">
            <Vec3Fields
              legend="Position"
              unit="mm"
              value={part.transform.translation}
              onChange={(translation) =>
                onChange({
                  ...part,
                  transform: { ...part.transform, translation },
                })
              }
            />
            <Vec3Fields
              legend="Rotation"
              unit="° about X, then Y, then Z"
              value={part.transform.rotation}
              onChange={(rotation) =>
                onChange({
                  ...part,
                  transform: { ...part.transform, rotation },
                })
              }
            />
          </div>

          {adding && (
            <div className="space-y-2">
              <div>
                <p className="mb-1 text-xs font-medium text-slate-600 dark:text-slate-400">
                  Goes in along
                </p>
                <div className="flex flex-wrap gap-1">
                  {AXIS_PRESETS.map((preset) => {
                    const active =
                      part.approach !== undefined &&
                      sameDirection(part.approach, preset.vector)
                    return (
                      <button
                        key={preset.label}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setApproach(preset.vector)}
                        className={cn(
                          'rounded border px-2 py-1 text-xs tabular-nums',
                          active
                            ? 'border-amber-500 bg-amber-100 font-medium text-amber-800 dark:bg-amber-900/40 dark:text-amber-200'
                            : 'border-slate-300 text-slate-600 hover:bg-slate-100 dark:border-slate-600 dark:text-slate-300 dark:hover:bg-slate-800',
                        )}
                      >
                        {preset.label}
                      </button>
                    )
                  })}
                  <button
                    type="button"
                    aria-pressed={part.approach === undefined}
                    onClick={() => setApproach(null)}
                    className={cn(
                      'rounded border px-2 py-1 text-xs',
                      part.approach === undefined
                        ? 'border-amber-500 bg-amber-100 font-medium text-amber-800 dark:bg-amber-900/40 dark:text-amber-200'
                        : 'border-slate-300 text-slate-600 hover:bg-slate-100 dark:border-slate-600 dark:text-slate-300 dark:hover:bg-slate-800',
                    )}
                    title="The part appears in place instead of travelling"
                  >
                    No travel
                  </button>
                </div>
              </div>

              {part.approach && (
                <div className="grid gap-3 md:grid-cols-2">
                  <Vec3Fields
                    legend="Direction"
                    unit="unit vector, assembly frame"
                    value={part.approach}
                    onChange={setApproach}
                  />
                  <fieldset>
                    <legend className="mb-1 text-xs font-medium text-slate-600 dark:text-slate-400">
                      Starts this far back{' '}
                      <span className="font-normal">(mm)</span>
                    </legend>
                    <div className="grid grid-cols-3 gap-2">
                      <NumberField
                        label="d"
                        suffix="approach distance mm"
                        min={0}
                        value={part.distance ?? 0}
                        onCommit={(distance) => onChange({ ...part, distance })}
                      />
                    </div>
                  </fieldset>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </li>
  )
}

export function AssemblyBlockEditor({
  block,
  workInstructionId,
  onUpdate,
  onDelete,
}: AssemblyBlockEditorProps) {
  const parts = block.assembly?.parts ?? []

  const { data: attachedParts = [] } = useQuery(
    workInstructionAttachedPartsQuery(workInstructionId),
  )
  const modelsQuery = useQuery(
    workInstructionResolvedModelsQuery(workInstructionId, parts.length > 0),
  )

  const [partToAdd, setPartToAdd] = useState('')
  const [caption, setCaption] = useState(block.caption ?? '')
  useEffect(() => {
    setCaption(block.caption ?? '')
  }, [block.id])

  const setParts = (next: Array<AssemblyStepPart>) =>
    onUpdate({ ...block, assembly: { parts: next } })

  const addPart = () => {
    const attachment = attachedParts.find((a) => a.partId === partToAdd)
    if (!attachment) return
    setParts([
      ...parts,
      {
        key: crypto.randomUUID(),
        partId: attachment.partId,
        name:
          attachment.part?.name ||
          attachment.part?.itemNumber ||
          'Unnamed part',
        transform: {
          translation: { x: 0, y: 0, z: 0 },
          rotation: { x: 0, y: 0, z: 0 },
        },
        role: 'adding',
        approach: DEFAULT_APPROACH,
        distance: DEFAULT_DISTANCE_MM,
      },
    ])
  }

  return (
    <div className="group relative rounded-lg border border-amber-200 bg-amber-50/60 p-4 dark:border-amber-800 dark:bg-amber-900/10">
      <div className="mb-3 flex items-center gap-2">
        <Boxes className="h-4 w-4 text-amber-600 dark:text-amber-400" />
        <span className="text-sm font-medium text-amber-800 dark:text-amber-300">
          3D Assembly Step
        </span>
      </div>

      <AssemblyStepViewer
        view={{ parts }}
        models={modelsQuery.data}
        // The endpoint answers for every part the saved step names, so a part
        // absent from the map is one the save has not reached yet: loading,
        // not missing — unless the resolution itself failed.
        modelsPending={!modelsQuery.isError}
        autoPlay={false}
        className="h-[320px]"
      />

      <Input
        placeholder="Caption (optional)"
        className="mt-3"
        value={caption}
        onChange={(event) => setCaption(event.target.value)}
        onBlur={() => {
          if (caption !== (block.caption ?? '')) {
            onUpdate({ ...block, caption: caption || undefined })
          }
        }}
      />

      <div className="mt-4">
        <p className="mb-2 text-xs font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">
          Parts in this step ({parts.length})
        </p>
        {parts.length > 0 && (
          <ul className="mb-3 space-y-1.5">
            {parts.map((part, index) => (
              <PartRow
                key={part.key}
                part={part}
                index={index}
                onChange={(next) =>
                  setParts(parts.map((p) => (p.key === part.key ? next : p)))
                }
                onRemove={() =>
                  setParts(parts.filter((p) => p.key !== part.key))
                }
              />
            ))}
          </ul>
        )}

        {attachedParts.length === 0 ? (
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Attach parts to this work instruction (Parts tab) to place them in
            the step.
          </p>
        ) : (
          <div className="flex gap-2">
            <select
              className="min-w-0 flex-1 rounded border bg-white px-3 py-2 text-sm dark:border-slate-600 dark:bg-slate-800"
              value={partToAdd}
              onChange={(event) => setPartToAdd(event.target.value)}
              aria-label="Attached part to add"
            >
              <option value="">Choose an attached part…</option>
              {attachedParts.map((attachment) => (
                <option key={attachment.partId} value={attachment.partId}>
                  {attachment.part?.itemNumber ?? attachment.partId}
                  {attachment.part?.name ? ` — ${attachment.part.name}` : ''}
                </option>
              ))}
            </select>
            <Button
              variant="outline"
              size="sm"
              className="h-auto"
              onClick={addPart}
              disabled={!partToAdd}
            >
              <Plus className="mr-2 h-4 w-4" />
              Add part
            </Button>
          </div>
        )}
      </div>

      <Button
        variant="ghost"
        size="icon"
        className="absolute right-2 top-2 h-6 w-6 opacity-0 transition-opacity focus-visible:opacity-100 group-hover:opacity-100"
        onClick={onDelete}
        aria-label="Delete assembly block"
      >
        <Trash2 className="h-4 w-4 text-red-500" />
      </Button>
    </div>
  )
}
