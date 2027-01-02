// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { useState } from 'react'
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronUp,
  RefreshCw,
  X,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { formatConflictName } from './conflict-name'
import { mergeConflictDialog_i18n_namespace } from './MergeConflictDialog.i18n'
import type {
  FieldConflict,
  MergeConflict,
} from '@cascadia/commons/services/types/conflicts'
import {
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui'
import { common_i18n_namespace } from '@/i18n/common.i18n'

export type ConflictResolution = 'keep_ours' | 'keep_theirs' | 'skip'
export type FieldResolution = 'ours' | 'theirs'

/** The answer for one item: one for the whole of it, or one per conflict. */
export interface ResolvedConflict {
  itemId: string
  itemNumber: string
  resolution?: ConflictResolution
  fieldResolutions?: Record<string, FieldResolution> // fieldName -> resolution
}

// Extended conflict type that can include field-level details
export interface ExtendedMergeConflict extends Omit<
  MergeConflict,
  'conflictType'
> {
  fieldConflicts?: Array<FieldConflict>
  /** The only answers that settle it, when not every one does. */
  settledBy?: Array<ConflictResolution>
  conflictType?:
    | 'checkout'
    | 'concurrent_modification'
    | 'field_conflict'
    | 'no_changes'
    | 'branch_not_found'
}

// Helper to format values for display
function formatValue(
  value: unknown,
  labels: { empty: string; yes: string; no: string },
): string {
  if (value === null || value === undefined) return labels.empty
  if (typeof value === 'boolean') return value ? labels.yes : labels.no
  if (typeof value === 'object') return JSON.stringify(value)
  return String(value)
}

interface MergeConflictDialogProps {
  onClose: () => void
  conflicts: Array<ExtendedMergeConflict>
  changeOrderNumber: string
  onResolve: (resolutions: Array<ResolvedConflict>) => void
  isResolving?: boolean
}

// Per-field resolution component
function FieldConflictResolver({
  conflict,
  fieldResolutions,
  onFieldResolutionChange,
  disabled,
}: {
  conflict: ExtendedMergeConflict
  fieldResolutions: Record<string, FieldResolution>
  onFieldResolutionChange: (
    fieldName: string,
    resolution: FieldResolution,
  ) => void
  disabled: boolean
}) {
  const { t } = useTranslation(mergeConflictDialog_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  const valueLabels = {
    empty: t('emptyValue'),
    yes: tc('yes'),
    no: tc('no'),
  }
  const [expanded, setExpanded] = useState(true)

  if (!conflict.fieldConflicts || conflict.fieldConflicts.length === 0) {
    return null
  }

  return (
    <div className="mt-3 border border-border-strong rounded-lg overflow-hidden">
      <button
        className="w-full flex items-center justify-between px-3 py-2 bg-surface-muted hover:bg-surface-strong"
        onClick={() => setExpanded(!expanded)}
      >
        <span className="text-sm font-medium text-fg-secondary">
          {t('fieldConflictCount', {
            count: conflict.fieldConflicts.length,
          })}
        </span>
        {expanded ? (
          <ChevronUp className="h-4 w-4 text-fg-muted" />
        ) : (
          <ChevronDown className="h-4 w-4 text-fg-muted" />
        )}
      </button>

      {expanded && (
        <div className="divide-y divide-border">
          {conflict.fieldConflicts.map((fc, idx) => {
            const resolution = fieldResolutions[fc.fieldName]

            return (
              <div key={idx} className="p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-medium text-sm text-fg-secondary">
                    {formatConflictName(fc.fieldName)}
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      className={`px-2 py-1 text-xs rounded ${
                        resolution === 'ours'
                          ? 'bg-accent text-white'
                          : 'bg-surface-strong text-fg-secondary hover:bg-surface-stronger'
                      }`}
                      onClick={() =>
                        onFieldResolutionChange(fc.fieldName, 'ours')
                      }
                      disabled={disabled}
                    >
                      {t('ours')}
                    </button>
                    <button
                      className={`px-2 py-1 text-xs rounded ${
                        resolution === 'theirs'
                          ? 'bg-warning text-white'
                          : 'bg-surface-strong text-fg-secondary hover:bg-surface-stronger'
                      }`}
                      onClick={() =>
                        onFieldResolutionChange(fc.fieldName, 'theirs')
                      }
                      disabled={disabled}
                    >
                      {t('theirs')}
                    </button>
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-2 text-xs">
                  <div>
                    <span className="text-fg-muted">{t('base')}:</span>
                    <p className="text-fg-secondary break-words">
                      {formatValue(fc.baseValue, valueLabels)}
                    </p>
                  </div>
                  <div>
                    <span className="text-accent-fg">{t('ours')}:</span>
                    <p
                      className={`break-words ${resolution === 'ours' ? 'font-bold text-accent-fg' : 'text-accent-fg/70'}`}
                    >
                      {formatValue(fc.ourValue, valueLabels)}
                    </p>
                  </div>
                  <div>
                    <span className="text-warning-fg">{t('theirs')}:</span>
                    <p
                      className={`break-words ${resolution === 'theirs' ? 'font-bold text-warning-fg' : 'text-warning-fg/70'}`}
                    >
                      {formatValue(fc.theirValue, valueLabels)}
                    </p>
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

/**
 * Rendered while it is open and no longer, so that it asks everything anew the
 * next time: an answer belongs to the conflicts it was given for.
 */
export function MergeConflictDialog({
  onClose,
  conflicts,
  changeOrderNumber,
  onResolve,
  isResolving = false,
}: MergeConflictDialogProps) {
  const { t } = useTranslation(mergeConflictDialog_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  const resolutionLabels: Record<ConflictResolution, string> = {
    keep_ours: t('resolutionKeepOurs'),
    keep_theirs: t('resolutionKeepTheirs'),
    skip: t('resolutionSkip'),
  }
  // Track item-level resolution for each conflict
  const [resolutions, setResolutions] = useState<
    Map<string, ConflictResolution>
  >(new Map())
  // Track field-level resolutions: itemId -> { fieldName -> resolution }
  const [fieldResolutions, setFieldResolutions] = useState<
    Map<string, Record<string, FieldResolution>>
  >(new Map())

  // Filter to resolvable conflicts (concurrent modification and field conflicts)
  const resolvableConflictTypes = ['concurrent_modification', 'field_conflict']
  const resolvableConflicts = conflicts.filter(
    (c) => c.conflictType && resolvableConflictTypes.includes(c.conflictType),
  )
  const otherConflicts = conflicts.filter(
    (c) => !c.conflictType || !resolvableConflictTypes.includes(c.conflictType),
  )

  const setResolution = (itemId: string, resolution: ConflictResolution) => {
    const newResolutions = new Map(resolutions)
    newResolutions.set(itemId, resolution)
    setResolutions(newResolutions)
  }

  const setFieldResolution = (
    itemId: string,
    fieldName: string,
    resolution: FieldResolution,
  ) => {
    const newFieldResolutions = new Map(fieldResolutions)
    const existing = newFieldResolutions.get(itemId) || {}
    newFieldResolutions.set(itemId, { ...existing, [fieldName]: resolution })
    setFieldResolutions(newFieldResolutions)
  }

  // Check if all conflicts are resolved
  // For conflicts with field-level details, we need either:
  // 1. An item-level resolution (keep_ours/keep_theirs/skip)
  // 2. OR all field conflicts resolved individually
  const allResolved = resolvableConflicts.every((c) => {
    const itemResolution = resolutions.get(c.itemId)
    if (itemResolution) return true

    // If there are field conflicts and no item-level resolution,
    // check if all fields are resolved
    if (c.fieldConflicts && c.fieldConflicts.length > 0) {
      const itemFieldRes = fieldResolutions.get(c.itemId) || {}
      return c.fieldConflicts.every((fc) =>
        fc.fieldName in itemFieldRes ? itemFieldRes[fc.fieldName] : false,
      )
    }

    return false
  })

  const handleResolve = () => {
    const resolvedConflicts: Array<ResolvedConflict> = resolvableConflicts.map(
      (conflict) => {
        const itemResolution = resolutions.get(conflict.itemId)

        return {
          itemId: conflict.itemId,
          itemNumber: conflict.itemNumber,
          // Only an answer somebody gave. A choice for the whole item made up
          // here would settle what has come up since the list was loaded, and
          // answers given one by one are hidden behind one for the whole item.
          ...(itemResolution
            ? { resolution: itemResolution }
            : { fieldResolutions: fieldResolutions.get(conflict.itemId) }),
        }
      },
    )
    onResolve(resolvedConflicts)
  }

  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent className="max-w-3xl max-h-[80vh] overflow-y-auto auto-hide-scroll">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <AlertTriangle className="h-5 w-5 text-warning-fg" />
            {t('mergeConflicts')}
          </DialogTitle>
          <DialogDescription>
            {t('mergeConflictsDescription', { changeOrderNumber })}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-4">
          {/* Other conflicts (checkout, no changes, etc.) - shown as blockers */}
          {otherConflicts.length > 0 && (
            <div className="space-y-2">
              <h4 className="text-sm font-medium text-danger-fg">
                {t('blockingIssues')}
              </h4>
              {otherConflicts.map((conflict, index) => (
                <div
                  key={`other-${index}`}
                  className="flex items-center gap-2 p-3 rounded-md border border-danger-border bg-danger-soft"
                >
                  <X className="h-4 w-4 text-danger-fg" />
                  <span className="text-sm">
                    {conflict.itemNumber && (
                      <span className="font-mono font-medium">
                        {conflict.itemNumber}:{' '}
                      </span>
                    )}
                    {conflict.reason}
                  </span>
                </div>
              ))}
            </div>
          )}

          {/* Resolvable conflicts */}
          {resolvableConflicts.length > 0 && (
            <div className="space-y-3">
              <h4 className="text-sm font-medium text-fg-secondary">
                {t('concurrentModifications')}
              </h4>
              {resolvableConflicts.map((conflict) => {
                const currentResolution = resolutions.get(conflict.itemId)
                const { settledBy } = conflict
                const cannot = (resolution: ConflictResolution) =>
                  settledBy !== undefined && !settledBy.includes(resolution)

                return (
                  <div
                    key={conflict.itemId}
                    className="p-4 rounded-md border border-border-strong bg-surface-muted space-y-3"
                  >
                    <div className="flex items-center justify-between">
                      <div>
                        <span className="font-mono font-medium text-fg-secondary">
                          {conflict.itemNumber}
                        </span>
                        <p className="text-sm text-fg-muted mt-1">
                          {conflict.reason}
                        </p>
                      </div>
                      {currentResolution && (
                        <Badge variant="outline">
                          {resolutionLabels[currentResolution]}
                        </Badge>
                      )}
                    </div>

                    {/* Item-level resolution buttons */}
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        size="sm"
                        variant={
                          currentResolution === 'keep_ours'
                            ? 'default'
                            : 'outline'
                        }
                        onClick={() =>
                          setResolution(conflict.itemId, 'keep_ours')
                        }
                        disabled={isResolving || cannot('keep_ours')}
                      >
                        <Check className="h-4 w-4 mr-1" />
                        {t('keepEcoChanges')}
                      </Button>
                      <Button
                        size="sm"
                        variant={
                          currentResolution === 'keep_theirs'
                            ? 'default'
                            : 'outline'
                        }
                        onClick={() =>
                          setResolution(conflict.itemId, 'keep_theirs')
                        }
                        disabled={isResolving || cannot('keep_theirs')}
                      >
                        <RefreshCw className="h-4 w-4 mr-1" />
                        {t('keepMainVersion')}
                      </Button>
                      <Button
                        size="sm"
                        variant={
                          currentResolution === 'skip' ? 'secondary' : 'ghost'
                        }
                        onClick={() => setResolution(conflict.itemId, 'skip')}
                        disabled={isResolving}
                      >
                        <X className="h-4 w-4 mr-1" />
                        {t('skipItem')}
                      </Button>
                    </div>

                    {/* Per-field resolution (when field conflicts exist and no item-level resolution) */}
                    {conflict.fieldConflicts &&
                      conflict.fieldConflicts.length > 0 &&
                      !currentResolution && (
                        <FieldConflictResolver
                          conflict={conflict}
                          fieldResolutions={
                            fieldResolutions.get(conflict.itemId) || {}
                          }
                          onFieldResolutionChange={(fieldName, resolution) =>
                            setFieldResolution(
                              conflict.itemId,
                              fieldName,
                              resolution,
                            )
                          }
                          disabled={isResolving || settledBy !== undefined}
                        />
                      )}
                  </div>
                )
              })}
            </div>
          )}

          {conflicts.length === 0 && (
            <p className="text-center text-fg-muted py-4">
              {t('noConflictsToResolve')}
            </p>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={isResolving}>
            {tc('cancel')}
          </Button>
          {resolvableConflicts.length > 0 && otherConflicts.length === 0 && (
            <Button
              onClick={handleResolve}
              disabled={!allResolved || isResolving}
            >
              {isResolving
                ? t('resolving')
                : t('resolveCount', { count: resolvableConflicts.length })}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
