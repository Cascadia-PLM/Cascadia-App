// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { queryOptions } from '@tanstack/react-query'
import type {
  WorkInstructionOperation,
  WorkInstructionWithSteps,
} from '@/items/types/work-instruction'
import type { ResolvedAssemblyModels } from '@cascadia/commons/items/work-instruction-assembly'
import { qk } from '@/query/keys'
import { entityQuery, entitySubQuery } from '@/query/options/entities'
import { apiFetch } from '@/api/client'

/**
 * One work instruction template, steps included.
 *
 * `GET /api/v1/work-instructions/:id` returns the item with its steps already
 * joined; operations come from a separate endpoint, so the detail and
 * presentation routes read both and merge them.
 */
export function workInstructionDetailQuery(id: string) {
  return entityQuery<WorkInstructionWithSteps>(
    'work-instructions',
    id,
    'workInstruction',
  )
}

/** The operations a work instruction groups its steps into. */
export function workInstructionOperationsQuery(id: string) {
  return entitySubQuery<WorkInstructionOperation>(
    'work-instructions',
    id,
    'operations',
    'operations',
  )
}

/**
 * Count of change alerts still awaiting review on a template.
 *
 * Drives the badge on the Alerts tab, so it has to move when a part this
 * template references changes — which it now does, because a part write
 * reaches `items` and this key sits under the work instruction.
 */
export function workInstructionAlertCountQuery(id: string) {
  return queryOptions({
    queryKey: qk.sub('work-instructions', id, 'alert-count'),
    queryFn: async (): Promise<number> => {
      const result = await apiFetch<{
        data: { counts?: { pending?: number } }
      }>(`/api/v1/work-instructions/${id}/alerts`)
      return result.data.counts?.pending ?? 0
    },
  })
}

/** One parametric block's resolved value, or why it has none. */
export interface ResolvedParametricValue {
  value: string | null
  available: boolean
}

/**
 * Parametric block values resolved against the parts they reference, keyed
 * by block id. Enabled only when the template actually has parametric
 * blocks — the presenter skips the request entirely otherwise.
 */
export function workInstructionResolvedParametricsQuery(
  id: string,
  enabled = true,
) {
  return queryOptions({
    queryKey: qk.sub('work-instructions', id, 'resolve-parametric'),
    queryFn: async (): Promise<Record<string, ResolvedParametricValue>> => {
      const result = await apiFetch<{
        data: { resolved?: Record<string, ResolvedParametricValue> }
      }>(`/api/v1/work-instructions/${id}/resolve-parametric`)
      return result.data.resolved ?? {}
    },
    enabled: enabled && Boolean(id),
  })
}

/**
 * The model each part in the template's assembly steps currently shows, keyed
 * by the part id the block stores; `null` for a part with none to show.
 *
 * Keyed beneath the work instruction, so saving a step — which is how a part
 * gets into an assembly block — refetches it. Enabled only when the template
 * has assembly blocks.
 */
export function workInstructionResolvedModelsQuery(id: string, enabled = true) {
  return queryOptions({
    queryKey: qk.sub('work-instructions', id, 'resolve-models'),
    queryFn: async (): Promise<ResolvedAssemblyModels> => {
      const result = await apiFetch<{
        data: { models?: ResolvedAssemblyModels }
      }>(`/api/v1/work-instructions/${id}/resolve-models`)
      return result.data.models ?? {}
    },
    enabled: enabled && Boolean(id),
  })
}

/** A part attached to a work instruction, as the attachments endpoint lists it. */
export interface WorkInstructionAttachedPart {
  id: string
  partId: string
  isOutput: boolean
  part?: {
    id: string
    itemNumber: string
    name?: string | null
    revision: string
  }
}

/**
 * The parts attached to a work instruction. The same key the attachment panel
 * reads, so attaching a part there offers it to the assembly block editor
 * without a second fetch.
 */
export function workInstructionAttachedPartsQuery(id: string) {
  return entitySubQuery<WorkInstructionAttachedPart>(
    'work-instructions',
    id,
    'parts',
    'attachments',
  )
}

/** One change alert plus the panel's pending/total counters. */
export interface WorkInstructionAlerts<T> {
  alerts: Array<T>
  counts: { pending: number; total: number }
}

/**
 * The change alerts raised against this template, optionally filtered by
 * status. Keyed beneath the work instruction alongside the badge's count
 * query, so acknowledging an alert refreshes both.
 */
export function workInstructionAlertsQuery<T>(id: string, status?: string) {
  return queryOptions({
    queryKey: qk.sub('work-instructions', id, 'alerts', status ?? undefined),
    queryFn: async (): Promise<WorkInstructionAlerts<T>> => {
      const suffix = status ? `?status=${status}` : ''
      const result = await apiFetch<{
        data: {
          alerts?: Array<T>
          counts?: { pending: number; total: number }
        }
      }>(`/api/v1/work-instructions/${id}/alerts${suffix}`)
      return {
        alerts: result.data.alerts ?? [],
        counts: result.data.counts ?? { pending: 0, total: 0 },
      }
    },
  })
}

/** Which work-order travelers have instantiated this template. */
export function workInstructionUsageQuery<T>(id: string) {
  return queryOptions({
    queryKey: qk.sub('work-instructions', id, 'usage'),
    queryFn: async (): Promise<Array<T>> => {
      const result = await apiFetch<{ data: { usage?: Array<T> } }>(
        `/api/v1/work-instructions/${id}/usage`,
      )
      return result.data.usage ?? []
    },
  })
}

/**
 * The work instruction templates attached to one part.
 *
 * Keyed beneath the *part*, not the template: it is the part's attachment
 * list, so detaching a template — or any write that reaches `parts` — has to
 * restage it. Generic in the row type for the same reason
 * `workInstructionUsageQuery` is: the shape the panel renders is a component
 * type, and the query layer has no business importing from `components/`.
 */
export function partWorkInstructionsQuery<T>(partId: string) {
  return entitySubQuery<T>(
    'parts',
    partId,
    'work-instructions',
    'workInstructions',
  )
}
