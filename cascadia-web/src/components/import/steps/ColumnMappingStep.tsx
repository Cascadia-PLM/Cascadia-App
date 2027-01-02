// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { useCallback, useMemo } from 'react'
import { AlertTriangle, ArrowRight, Check, Info, Sparkles } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import {
  BOM_FIELDS,
  checkRequiredFieldsMapped,
  getAllFieldsForItemType,
  getFieldsForType,
  getImportConfig,
  getUnmappedColumns,
  updateMapping,
} from '@cascadia/commons/import'
import { assert } from '@cascadia/commons/types/assert'
import { columnMappingStep_i18n_namespace } from './ColumnMappingStep.i18n'
import type {
  ColumnMapping,
  ImportItemType,
  ParsedFile,
} from '@cascadia/commons/import'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/Select'
import { Badge } from '@/components/ui'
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

interface ColumnMappingStepProps {
  itemType?: ImportItemType
  parsedFile: ParsedFile
  mappings: Array<ColumnMapping>
  onMappingsChange: (mappings: Array<ColumnMapping>) => void
}

function formatEnumValues(values: Array<string> | undefined): string {
  assert(
    values !== undefined,
    'An import enum field config always declares its allowed values.',
  )
  return values.join(', ')
}

/**
 * Step 3: Map source columns to target fields.
 */
export function ColumnMappingStep({
  itemType = 'Part',
  parsedFile,
  mappings,
  onMappingsChange,
}: ColumnMappingStepProps) {
  const { t } = useTranslation(columnMappingStep_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  const config = getImportConfig(itemType)
  const itemFields = getFieldsForType(itemType)

  // Check required fields
  const { allMapped, missingFields } = useMemo(
    () => checkRequiredFieldsMapped(mappings, itemType),
    [mappings, itemType],
  )

  // Count auto-detected vs manual mappings
  const stats = useMemo(() => {
    const autoDetected = mappings.filter(
      (m) => m.targetField && m.confidence > 0.5,
    ).length
    const totalMapped = mappings.filter((m) => m.targetField).length
    return { autoDetected, totalMapped }
  }, [mappings])

  // Get unmapped columns that will become custom attributes
  const unmappedForAttributes = useMemo(
    () => getUnmappedColumns(mappings),
    [mappings],
  )

  const handleMappingChange = useCallback(
    (sourceIndex: number, targetField: string | null) => {
      const newMappings = updateMapping(
        mappings,
        sourceIndex,
        targetField === 'skip' ? null : targetField,
      )
      onMappingsChange(newMappings)
    },
    [mappings, onMappingsChange],
  )

  // Get available fields that aren't already mapped (separate item and BOM fields)
  const getAvailableFields = useCallback(
    (currentMapping: ColumnMapping) => {
      const usedFields = new Set(
        mappings
          .filter(
            (m) =>
              m.sourceIndex !== currentMapping.sourceIndex && m.targetField,
          )
          .map((m) => m.targetField),
      )
      const availableItemFields = itemFields.filter(
        (f) =>
          !usedFields.has(f.field) || f.field === currentMapping.targetField,
      )
      // Only include BOM fields for Parts
      const availableBomFields = config.supportsBom
        ? BOM_FIELDS.filter(
            (f) =>
              !usedFields.has(f.field) ||
              f.field === currentMapping.targetField,
          )
        : []
      return { itemFields: availableItemFields, bomFields: availableBomFields }
    },
    [mappings, itemFields, config.supportsBom],
  )

  return (
    <div className="space-y-6">
      <div className="text-center mb-6">
        <h3 className="text-lg font-semibold text-fg">{t('heading')}</h3>
        <p className="text-sm text-fg-secondary mt-1">{t('subheading')}</p>
      </div>

      {/* Stats */}
      <div className="flex items-center justify-center gap-6 text-sm">
        <div className="flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-accent-fg" />
          <span className="text-fg-secondary">
            {t('autoDetected', { count: stats.autoDetected })}
          </span>
        </div>
        <div className="flex items-center gap-2">
          <Check className="h-4 w-4 text-success-fg" />
          <span className="text-fg-secondary">
            {t('mapped', { count: stats.totalMapped })}
          </span>
        </div>
      </div>

      {/* Required fields warning */}
      {!allMapped && (
        <div className="p-3 rounded-lg bg-warning-soft border border-warning-border">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 text-warning-fg" />
            <span className="text-sm text-warning-fg">
              {t('requiredNotMapped', { fields: missingFields.join(', ') })}
            </span>
          </div>
        </div>
      )}

      {/* Custom attributes info */}
      {unmappedForAttributes.length > 0 && (
        <div className="p-3 rounded-lg bg-accent-soft border border-accent">
          <div className="flex items-start gap-2">
            <Info className="h-4 w-4 text-accent-fg mt-0.5" />
            <div>
              <span className="text-sm text-accent-fg">
                {t('unmappedWillBecome', {
                  count: unmappedForAttributes.length,
                })}
              </span>
              <div className="flex flex-wrap gap-1 mt-2">
                {unmappedForAttributes.map(({ sourceColumn, attributeKey }) => (
                  <Badge
                    key={sourceColumn}
                    variant="plain"
                    className="text-xs bg-accent-soft text-accent-fg"
                  >
                    {sourceColumn} → {attributeKey}
                  </Badge>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Mapping Table */}
      <div className="border rounded-lg max-h-[40vh] overflow-y-auto">
        <Table scrollContainer={false}>
          <TableHeader className="sticky top-0 z-10">
            <TableRow>
              <TableHead className="w-1/3">{t('sourceColumn')}</TableHead>
              <TableHead className="w-10"></TableHead>
              <TableHead className="w-1/3">{t('targetField')}</TableHead>
              <TableHead>{t('sampleData')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {mappings.map((mapping) => {
              const { itemFields: availableItemFields, bomFields } =
                getAvailableFields(mapping)
              const allFieldsForType = getAllFieldsForItemType(itemType)
              const fieldConfig = allFieldsForType.find(
                (f) => f.field === mapping.targetField,
              )
              // Get sample value from first non-empty row
              const sampleValue = parsedFile.rows
                .slice(0, 5)
                .map((row) => row[mapping.sourceColumn])
                .find((v) => v !== undefined && v !== '')

              return (
                <TableRow key={mapping.sourceIndex}>
                  <TableCell>
                    <div className="flex items-center gap-2">
                      <span className="font-medium text-fg">
                        {mapping.sourceColumn}
                      </span>
                      {mapping.confidence >= 0.8 && mapping.targetField && (
                        <Badge variant="secondary" className="text-xs">
                          <Sparkles className="h-3 w-3 mr-1" />
                          {t('autoBadge')}
                        </Badge>
                      )}
                    </div>
                  </TableCell>
                  <TableCell>
                    <ArrowRight className="h-4 w-4 text-fg-subtle" />
                  </TableCell>
                  <TableCell>
                    <Select
                      value={mapping.targetField || 'skip'}
                      onValueChange={(val) =>
                        handleMappingChange(mapping.sourceIndex, val)
                      }
                    >
                      <SelectTrigger
                        aria-label={t('targetFieldAria')}
                        className={cn(
                          'w-full',
                          !mapping.targetField && 'text-fg-subtle',
                        )}
                      >
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="skip">
                          <span className="text-fg-subtle">
                            {t('skipColumn')}
                          </span>
                        </SelectItem>
                        <SelectGroup>
                          <SelectLabel>
                            {t('fieldsLabel', {
                              itemType: config.singularLabel,
                            })}
                          </SelectLabel>
                          {availableItemFields.map((field) => (
                            <SelectItem key={field.field} value={field.field}>
                              <div className="flex items-center gap-2">
                                <span>{field.label}</span>
                                {field.required && (
                                  <Badge
                                    variant="destructive"
                                    className="text-xs"
                                  >
                                    {tc('required')}
                                  </Badge>
                                )}
                                {field.autoGenerate && (
                                  <Badge variant="outline" className="text-xs">
                                    {t('autoBadge')}
                                  </Badge>
                                )}
                              </div>
                            </SelectItem>
                          ))}
                        </SelectGroup>
                        {config.supportsBom && bomFields.length > 0 && (
                          <SelectGroup>
                            <SelectLabel>{t('bomFields')}</SelectLabel>
                            {bomFields.map((field) => (
                              <SelectItem key={field.field} value={field.field}>
                                <div className="flex items-center gap-2">
                                  <span>{field.label}</span>
                                </div>
                              </SelectItem>
                            ))}
                          </SelectGroup>
                        )}
                      </SelectContent>
                    </Select>
                  </TableCell>
                  <TableCell>
                    <span className="text-sm text-fg-muted truncate block max-w-[200px]">
                      {sampleValue !== undefined ? String(sampleValue) : '-'}
                    </span>
                    {fieldConfig?.type === 'enum' &&
                      sampleValue !== undefined && (
                        <span className="text-xs text-fg-subtle">
                          {t('expected', {
                            values: formatEnumValues(fieldConfig.enumValues),
                          })}
                        </span>
                      )}
                  </TableCell>
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
      </div>

      {/* Field Legend */}
      <div className="text-sm text-fg-secondary">
        <p className="font-medium mb-2">{t('fieldTypes')}</p>
        <div className="flex flex-wrap gap-4">
          <div className="flex items-center gap-2">
            <Badge variant="destructive" className="text-xs">
              {tc('required')}
            </Badge>
            <span>{t('mustBeMapped')}</span>
          </div>
          <div className="flex items-center gap-2">
            <Badge variant="outline" className="text-xs">
              {t('autoBadge')}
            </Badge>
            <span>{t('autoGenerated')}</span>
          </div>
        </div>
      </div>
    </div>
  )
}
