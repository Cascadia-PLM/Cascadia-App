// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { useMemo, useState } from 'react'
import {
  AlertTriangle,
  CheckCircle2,
  Filter,
  GitBranch,
  XCircle,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import {
  getBomSummary,
  getImportConfig,
  getValidationSummary,
  validateBomStructure,
} from '@cascadia/commons/import'
import { validationPreviewStep_i18n_namespace } from './ValidationPreviewStep.i18n'
import type {
  BomDetectionResult,
  BomRelationship,
  ImportItemType,
  ValidatedRow,
} from '@cascadia/commons/import'
import { Badge, Button } from '@/components/ui'
import { cn } from '@/utils'
import { common_i18n_namespace } from '@/i18n/common.i18n'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/Table'

interface ValidationPreviewStepProps {
  itemType?: ImportItemType
  validatedRows: Array<ValidatedRow>
  bomFormat: BomDetectionResult | null
  bomRelationships: Array<BomRelationship>
}

type FilterType = 'all' | 'valid' | 'invalid'

/** The most rows the preview table renders; the counts cover the whole sheet. */
const PREVIEW_ROW_LIMIT = 200

/**
 * Step 4: Review validation results before import.
 */
export function ValidationPreviewStep({
  itemType = 'Part',
  validatedRows,
  bomFormat,
  bomRelationships,
}: ValidationPreviewStepProps) {
  const { t } = useTranslation(validationPreviewStep_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  const config = getImportConfig(itemType)
  const [filter, setFilter] = useState<FilterType>('all')

  const summary = useMemo(
    () => getValidationSummary(validatedRows),
    [validatedRows],
  )

  // BOM validation (only for item types that support BOM)
  const bomValidation = useMemo(
    () =>
      config.supportsBom && bomRelationships.length > 0
        ? validateBomStructure(bomRelationships)
        : null,
    [bomRelationships, config.supportsBom],
  )

  const bomSummary = useMemo(
    () =>
      config.supportsBom && bomRelationships.length > 0
        ? getBomSummary(bomRelationships)
        : null,
    [bomRelationships, config.supportsBom],
  )

  const filteredRows = useMemo(() => {
    switch (filter) {
      case 'valid':
        return validatedRows.filter((r) => r.isValid)
      case 'invalid':
        return validatedRows.filter((r) => !r.isValid)
      default:
        return validatedRows
    }
  }, [validatedRows, filter])

  // A sheet has no row limit, so the table shows a sample: every row is
  // validated and counted above, but a DOM row per sheet row freezes the tab
  // long before an import gets large.
  const shownRows = filteredRows.slice(0, PREVIEW_ROW_LIMIT)

  // Get the columns to display (from mapped data keys)
  const displayColumns = useMemo(() => {
    if (validatedRows.length === 0) return []
    const allKeys = new Set<string>()
    for (const row of validatedRows) {
      Object.keys(row.mappedData).forEach((k) => allKeys.add(k))
    }
    // Prioritize common fields
    const priority = [
      'itemNumber',
      'name',
      'description',
      'partType',
      'material',
    ]
    const sorted = [...allKeys].sort((a, b) => {
      const aIdx = priority.indexOf(a)
      const bIdx = priority.indexOf(b)
      if (aIdx >= 0 && bIdx >= 0) return aIdx - bIdx
      if (aIdx >= 0) return -1
      if (bIdx >= 0) return 1
      return a.localeCompare(b)
    })
    return sorted.slice(0, 5) // Show max 5 columns
  }, [validatedRows])

  return (
    <div className="space-y-6">
      <div className="text-center mb-6">
        <h3 className="text-lg font-semibold text-fg">{t('heading')}</h3>
        <p className="text-sm text-fg-secondary mt-1">{t('subheading')}</p>
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-3 gap-4">
        <div className="p-4 rounded-lg bg-surface-muted">
          <div className="text-3xl font-bold text-fg">{summary.totalRows}</div>
          <div className="text-sm text-fg-secondary">{t('totalRows')}</div>
        </div>
        <div className="p-4 rounded-lg bg-success-soft">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-5 w-5 text-success-fg" />
            <span className="text-3xl font-bold text-success-fg">
              {summary.validRows}
            </span>
          </div>
          <div className="text-sm text-success-fg">{t('valid')}</div>
        </div>
        <div className="p-4 rounded-lg bg-danger-soft">
          <div className="flex items-center gap-2">
            <XCircle className="h-5 w-5 text-danger-fg" />
            <span className="text-3xl font-bold text-danger-fg">
              {summary.invalidRows}
            </span>
          </div>
          <div className="text-sm text-danger-fg">{t('invalid')}</div>
        </div>
      </div>

      {/* BOM Detection Info */}
      {bomFormat && bomFormat.format !== 'flat' && (
        <div className="p-4 rounded-lg bg-accent-soft border border-accent">
          <div className="flex items-start gap-3">
            <GitBranch className="h-5 w-5 text-accent-fg mt-0.5" />
            <div>
              <p className="font-medium text-accent-fg">
                {t('bomStructureDetected')}
              </p>
              <p className="text-sm text-accent-fg mt-1">
                {t('format')}{' '}
                {bomFormat.format === 'level-based'
                  ? t('formatLevelBased')
                  : t('formatParentChild')}
              </p>
              {bomSummary && (
                <p className="text-sm text-accent-fg">
                  {t('bomRelationshipsCreated', {
                    count: bomSummary.totalRelationships,
                  })}
                  {bomSummary.externalParentCount > 0 && (
                    <span className="ml-1">
                      {t('bomWithExistingParents', {
                        count: bomSummary.externalParentCount,
                      })}
                    </span>
                  )}
                </p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* BOM Validation Errors */}
      {bomValidation && bomValidation.errors.length > 0 && (
        <div className="p-4 rounded-lg bg-danger-soft border border-danger-border">
          <div className="flex items-start gap-3">
            <XCircle className="h-5 w-5 text-danger-fg mt-0.5" />
            <div>
              <p className="font-medium text-danger-fg">
                {t('bomStructureErrors')}
              </p>
              <ul className="list-disc list-inside mt-2 text-sm text-danger-fg">
                {bomValidation.errors.map((error, i) => (
                  <li key={i}>
                    {error.message}
                    {error.itemNumber && <span> ({error.itemNumber})</span>}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      )}

      {/* BOM Validation Warnings */}
      {bomValidation && bomValidation.warnings.length > 0 && (
        <div className="p-4 rounded-lg bg-warning-soft border border-warning-border">
          <div className="flex items-start gap-3">
            <AlertTriangle className="h-5 w-5 text-warning-fg mt-0.5" />
            <div>
              <p className="font-medium text-warning-fg">{t('bomWarnings')}</p>
              <ul className="list-disc list-inside mt-2 text-sm text-warning-fg">
                {bomValidation.warnings.map((warning, i) => (
                  <li key={i}>{warning.message}</li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      )}

      {/* Error Summary */}
      {summary.invalidRows > 0 && (
        <div className="p-4 rounded-lg bg-warning-soft border border-warning-border">
          <div className="flex items-start gap-3">
            <AlertTriangle className="h-5 w-5 text-warning-fg mt-0.5" />
            <div>
              <p className="font-medium text-warning-fg">
                {t('rowsHaveErrors', { count: summary.invalidRows })}
              </p>
              <div className="mt-2 text-sm text-warning-fg">
                <p>{t('commonIssues')}</p>
                <ul className="list-disc list-inside mt-1">
                  {Object.entries(summary.errorsByField)
                    .sort((a, b) => b[1] - a[1])
                    .slice(0, 3)
                    .map(([field, count]) => (
                      <li key={field}>{t('fieldErrors', { field, count })}</li>
                    ))}
                </ul>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Filter Buttons */}
      <div className="flex items-center gap-2">
        <Filter className="h-4 w-4 text-fg-subtle" />
        <span className="text-sm text-fg-secondary mr-2">{t('show')}</span>
        <div className="flex gap-1">
          <Button
            variant={filter === 'all' ? 'default' : 'outline'}
            size="sm"
            onClick={() => setFilter('all')}
          >
            {t('allFilter', { count: summary.totalRows })}
          </Button>
          <Button
            variant={filter === 'valid' ? 'default' : 'outline'}
            size="sm"
            onClick={() => setFilter('valid')}
          >
            {t('validFilter', { count: summary.validRows })}
          </Button>
          <Button
            variant={filter === 'invalid' ? 'default' : 'outline'}
            size="sm"
            onClick={() => setFilter('invalid')}
          >
            {t('invalidFilter', { count: summary.invalidRows })}
          </Button>
        </div>
      </div>

      {/* Data Preview Table */}
      <div className="border rounded-lg overflow-hidden">
        <div className="overflow-x-auto max-h-[300px] overflow-y-auto">
          <Table scrollContainer={false}>
            <TableHeader className="sticky top-0">
              <TableRow>
                <TableHead className="w-16">{tc('row')}</TableHead>
                <TableHead className="w-20">{tc('status')}</TableHead>
                {displayColumns.map((col) => (
                  <TableHead key={col}>{col}</TableHead>
                ))}
                <TableHead>{t('issues')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {shownRows.map((row) => (
                <TableRow
                  key={row.rowNumber}
                  className={cn(
                    'hover:bg-surface-muted',
                    !row.isValid && 'bg-danger-soft/50',
                  )}
                >
                  <TableCell className="text-fg-muted">
                    {row.rowNumber}
                  </TableCell>
                  <TableCell>
                    {row.isValid ? (
                      <Badge variant="success">
                        <CheckCircle2 className="h-3 w-3 mr-1" />
                        {t('valid')}
                      </Badge>
                    ) : (
                      <Badge variant="destructive">
                        <XCircle className="h-3 w-3 mr-1" />
                        {t('errorBadge')}
                      </Badge>
                    )}
                  </TableCell>
                  {displayColumns.map((col) => (
                    <TableCell
                      key={col}
                      className="text-fg-secondary max-w-[150px] truncate"
                    >
                      {row.mappedData[col] !== undefined
                        ? String(row.mappedData[col])
                        : '-'}
                    </TableCell>
                  ))}
                  <TableCell>
                    <div className="flex flex-col gap-1">
                      {row.errors.map((error, i) => (
                        <span key={i} className="text-xs text-danger-fg">
                          {error.field}: {error.message}
                        </span>
                      ))}
                      {row.warnings.map((warning, i) => (
                        <span key={i} className="text-xs text-warning-fg">
                          {warning.field}: {warning.message}
                        </span>
                      ))}
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </div>

      {/* Pagination info */}
      <div className="text-sm text-fg-muted text-center">
        {shownRows.length < filteredRows.length
          ? t('showingFirst', {
              shown: shownRows.length.toLocaleString(),
              total: filteredRows.length.toLocaleString(),
            })
          : t('showingRows', {
              shown: filteredRows.length.toLocaleString(),
              total: summary.totalRows.toLocaleString(),
            })}
      </div>

      {/* Info about what will be imported */}
      {summary.invalidRows > 0 && summary.validRows > 0 && (
        <div className="text-sm text-fg-muted text-center">
          {t('willImport', {
            valid: summary.validRows,
            invalid: summary.invalidRows,
            itemType:
              summary.validRows !== 1
                ? config.pluralLabel.toLowerCase()
                : config.singularLabel.toLowerCase(),
          })}
        </div>
      )}
    </div>
  )
}
