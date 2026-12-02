// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { AssemblyStepViewer } from './AssemblyStepViewer'
import { StepText } from './step-text'
import type { ReactNode } from 'react'
import type { StepContentBlock } from '@cascadia/commons/items/types/work-instruction'
import type { ResolvedAssemblyModels } from '@cascadia/commons/items/work-instruction-assembly'
import { cn } from '@/utils'

/**
 * One step content block, read-only — the single rendering every surface
 * that shows a step uses: the template's own page, presentation mode, and the
 * traveler runner.
 *
 * Those three each had a copy of this switch, and the copies had drifted: an
 * image that rendered nowhere because all three pointed at a route that does
 * not exist, parametric values resolved in two views and not the third, two
 * different strings for "no value". A new block type would have been a fourth
 * place to forget. What legitimately differs between the surfaces is passed
 * in: how big to draw (`size`), and what a data field is — a description of
 * what will be asked while reading, an input while executing.
 */

/** A parametric block's value resolved against current part data. */
export interface ResolvedStepValue {
  value: string | null
  available: boolean
}

export interface StepBlockViewProps {
  block: StepContentBlock
  /** `presentation`: full-screen, read from a distance. `compact`: inline in a page. */
  size?: 'presentation' | 'compact'
  /** Parametric values keyed `${partId}.${attributePath}`. */
  resolvedValues?: Record<string, ResolvedStepValue>
  /** Assembly models keyed by part id, from a resolve-models endpoint. */
  models?: ResolvedAssemblyModels
  /** True while `models` is first being fetched. */
  modelsPending?: boolean
  /** Replaces the default data-field chip — the runner renders an input. */
  renderDataField?: (block: StepContentBlock) => ReactNode
}

const FIELD_TYPE_LABELS: Record<string, string> = {
  text: 'Text',
  numeric: 'Numeric',
  checkbox: 'Checkbox',
  passFail: 'Pass/Fail',
}

/** The URL a step image is drawn from: inline, type taken from the extension. */
export function stepImageUrl(fileId: string): string {
  return `/api/v1/files/${fileId}/content`
}

export function StepBlockView({
  block,
  size = 'presentation',
  resolvedValues,
  models,
  modelsPending = false,
  renderDataField,
}: StepBlockViewProps) {
  const large = size === 'presentation'

  if (block.type === 'text') {
    return (
      <StepText
        content={block.content}
        className={cn(
          'leading-relaxed text-slate-700',
          large ? 'text-xl dark:text-white' : 'text-sm dark:text-slate-300',
        )}
      />
    )
  }

  if (block.type === 'image') {
    if (!block.fileId) {
      return large ? (
        <div className="flex h-40 w-full items-center justify-center rounded-lg bg-slate-100 dark:bg-slate-800">
          <p className="text-slate-500">
            No image has been added to this step.
          </p>
        </div>
      ) : null
    }
    return (
      <figure className={cn('flex flex-col', large && 'items-center')}>
        <img
          src={stepImageUrl(block.fileId)}
          alt={block.alt || block.caption || 'Step image'}
          className={
            large
              ? 'max-h-[50vh] max-w-full rounded-lg shadow-lg'
              : 'max-h-64 max-w-md rounded-md border border-slate-200 dark:border-slate-700'
          }
        />
        {block.caption && (
          <figcaption
            className={cn(
              'text-slate-500 dark:text-slate-400',
              large ? 'mt-4 text-lg' : 'mt-1 text-xs',
            )}
          >
            {block.caption}
          </figcaption>
        )}
      </figure>
    )
  }

  if (block.type === 'parametric') {
    const resolved =
      block.partId && block.attributePath
        ? resolvedValues?.[`${block.partId}.${block.attributePath}`]
        : undefined
    const liveValue = resolved?.available ? resolved.value : null
    const live = liveValue !== null
    const value = liveValue ?? block.fallbackValue ?? '—'
    // Authors write the label with or without its colon; show exactly one.
    const label = block.label?.trim().replace(/:$/, '')
    // The unit belongs to the live value. A fallback is prose of the author's
    // own ("See drawing"), and "See drawing kg" is not what they meant.
    const showUnit = Boolean(block.unit) && (live || !resolvedValues)

    return (
      <div
        className={cn(
          'inline-flex items-center border border-sky-200 bg-sky-50 dark:border-sky-700 dark:bg-sky-900/30',
          large
            ? 'gap-2 rounded-md px-3 py-1.5'
            : 'gap-1.5 rounded px-2 py-0.5 text-xs',
        )}
      >
        {label && (
          <span
            className={cn(
              'font-medium text-sky-700 dark:text-sky-300',
              large && 'text-sm',
            )}
          >
            {label}:
          </span>
        )}
        <span
          className={cn(
            'text-sky-900 dark:text-sky-100',
            large && 'text-lg font-semibold',
          )}
        >
          {value}
        </span>
        {showUnit && (
          <span
            className={cn('text-sky-600 dark:text-sky-400', large && 'text-sm')}
          >
            {block.unit}
          </span>
        )}
      </div>
    )
  }

  if (block.type === 'assembly') {
    return (
      <AssemblyStepViewer
        view={block.assembly ?? { parts: [] }}
        models={models}
        modelsPending={modelsPending}
        caption={block.caption}
        className={large ? 'h-[55vh] min-h-[360px]' : 'h-[340px]'}
      />
    )
  }

  if (renderDataField) return <>{renderDataField(block)}</>

  const fieldType = block.fieldType || 'text'
  return (
    <div
      className={cn(
        'inline-flex items-center border border-emerald-200 bg-emerald-50 dark:border-emerald-700 dark:bg-emerald-900/30',
        large
          ? 'gap-2 rounded-md px-3 py-1.5'
          : 'gap-1.5 rounded px-2 py-0.5 text-xs',
      )}
    >
      <span
        className={cn(
          'font-medium text-emerald-700 dark:text-emerald-300',
          large && 'text-sm',
        )}
      >
        {block.fieldLabel || 'Data Field'}
      </span>
      <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-xs text-emerald-600 dark:bg-emerald-800 dark:text-emerald-300">
        {FIELD_TYPE_LABELS[fieldType] ?? fieldType}
      </span>
      {block.fieldRequired && <span className="text-xs text-red-500">*</span>}
    </div>
  )
}
