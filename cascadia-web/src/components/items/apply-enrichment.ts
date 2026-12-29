// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * How a create form takes in enrichment suggestions. Shared by the Part and
 * Tool forms so the two cannot drift on the one rule that matters: a
 * suggestion fills what the user has not touched, and never what they have.
 */

import { applyEnrichment_i18n_namespace } from './apply-enrichment.i18n'
import type { EnrichmentSources } from './enrichment-sources'
import type { EnrichmentResult } from './useDropEnrichment'
import { i18n } from '@/i18n'
import { common_i18n_namespace } from '@/i18n/common.i18n'

/**
 * Suggested attributes under the existing ones (existing keys win), plus the
 * source link as provenance — unless a usable `link` is already there.
 * Attributes can hold any JSON, and a structured value is not a link.
 */
export function mergeEnrichmentAttributes(
  prev: Record<string, unknown>,
  result: EnrichmentResult,
): Record<string, unknown> {
  const merged: Record<string, unknown> = { ...result.attributes, ...prev }
  if (result.link && (typeof merged.link !== 'string' || !merged.link.trim())) {
    merged.link = result.link
  }
  return merged
}

/**
 * Suggested field values into the fields that are still empty or at their
 * create-form default. Anything the user has typed stays.
 */
export function fillEmptyFields<T extends object>(
  prev: T,
  defaults: T,
  fields: Record<string, unknown>,
): T {
  const prevRecord = prev as unknown as Record<string, unknown>
  const defaultRecord = defaults as unknown as Record<string, unknown>
  const next: Record<string, unknown> = { ...prevRecord }
  for (const [key, value] of Object.entries(fields)) {
    const current = prevRecord[key]
    if (
      current === undefined ||
      current === null ||
      current === '' ||
      current === defaultRecord[key]
    ) {
      next[key] = value
    }
  }
  return next as unknown as T
}

export interface EnrichmentNotice {
  variant: 'success' | 'info'
  title: string
  description: string
}

/** The toast a form shows once suggestions have been merged. */
export function describeEnrichment(
  result: EnrichmentResult,
  sources: EnrichmentSources,
): EnrichmentNotice {
  const t = i18n.getFixedT(null, applyEnrichment_i18n_namespace)
  const tc = i18n.getFixedT(null, common_i18n_namespace)

  let source: string
  if (sources.images.length > 1) source = t('sourceImages')
  else if (sources.images.length === 1) source = t('sourceImage')
  else source = t('sourceLink')

  const linkSaved = result.link ? t('linkSavedSuffix') : ''

  if (!result.aiEnabled) {
    return {
      variant: 'info',
      title: result.link ? t('linkSavedTitle') : t('aiDisconnectedTitle'),
      description: t('aiDisconnectedDescription', { source, linkSaved }),
    }
  }

  if (result.extractionFailed) {
    const textOnly = sources.images.length > 0 ? t('textOnlyModel') : ''
    return {
      variant: 'info',
      title: t('couldNotReadTitle', { source }),
      description: t('couldNotReadDescription', { textOnly, linkSaved }),
    }
  }

  const fieldCount = Object.keys(result.fields).length
  const attrCount = Object.keys(result.attributes).length
  const capCount = Object.keys(result.capabilities ?? {}).length
  const warning = result.warning
    ? t('warningText', { warning: result.warning })
    : ''

  if (fieldCount + attrCount + capCount === 0) {
    return {
      variant: 'info',
      title: t('nothingFoundTitle', { source }),
      description: t('nothingFoundDescription', {
        source,
        warning,
        linkSaved,
      }),
    }
  }

  const filled: Array<string> = [
    t('fieldCount', { count: fieldCount }),
    t('attributeCount', { count: attrCount }),
  ]
  if (capCount > 0) {
    filled.push(t('capabilityCount', { count: capCount }))
  }
  const truncated = result.attributesTruncated ? t('truncatedAttributes') : ''

  return {
    variant: 'success',
    title: t('detailsAddedTitle'),
    description: t('detailsAddedDescription', {
      filled: filled.join(tc('listSeparator')),
      source,
      truncated,
      warning,
    }),
  }
}
