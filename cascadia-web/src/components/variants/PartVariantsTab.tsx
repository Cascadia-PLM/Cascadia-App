// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useQuery } from '@tanstack/react-query'
import { AlertTriangle, Info } from 'lucide-react'
import { MakesEditor } from './MakesEditor'
import { partVariantsTab_i18n_namespace } from './PartVariantsTab.i18n'
import { OptionModelEditor } from './OptionModelEditor'
import { PartConfigurator } from './PartConfigurator'
import type { Design } from '@cascadia/commons/types/design'
import type { Part } from '@cascadia/commons/items/types/part'
import type { Make, OptionModel } from '@cascadia/commons/types/variants'
import { common_i18n_namespace } from '@/i18n/common.i18n'
import { Slot } from '@/ui/slot-registry'
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Input,
} from '@/components/ui'
import { apiFetch } from '@/api/client'
import { entityQuery, partVariantLintQuery, useResourceMutation } from '@/query'
import { useAlertDialog } from '@/hooks/useAlertDialog'

const EMPTY_MODEL: OptionModel = { families: [], constraints: [] }

/**
 * The Variants tab of the part page. Appears once the part declares option
 * families (see `PartDetail`), and holds the option model, the named makes,
 * and the lint findings over both.
 *
 * Saves go through `PUT /api/v1/parts/:id`, the same route as any other part
 * field, so they need the edit lock the page holds in edit mode; the editors
 * are read-only otherwise. The server refuses a model change that strands a
 * conditioned BOM line, so a bad save comes back as a message, not as
 * inconsistent data.
 */
export function PartVariantsTab({
  part,
  branchId,
  isEditing,
}: {
  part: Part
  branchId?: string
  isEditing: boolean
}) {
  const { t } = useTranslation(partVariantsTab_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  const { alert } = useAlertDialog()
  const partId = part.id!

  const [model, setModel] = useState<OptionModel>(
    part.optionModel ?? EMPTY_MODEL,
  )
  const [makes, setMakes] = useState<Array<Make>>(part.makes ?? [])
  const [productFamilyCode, setProductFamilyCode] = useState(
    part.productFamilyCode ?? '',
  )
  const [variantCode, setVariantCode] = useState(part.variantCode ?? '')
  const [dirty, setDirty] = useState(false)
  const [selections, setSelections] = useState<Record<string, string>>({})
  const { data: design } = useQuery(
    entityQuery<Design>(
      'designs',
      part.designId,
      'design',
      Boolean(part.designId),
    ),
  )

  // Re-seed from the server when the part reloads (a save elsewhere, a
  // context switch) and there is nothing unsaved here.
  useEffect(() => {
    if (!dirty) {
      setModel(part.optionModel ?? EMPTY_MODEL)
      setMakes(part.makes ?? [])
      setProductFamilyCode(part.productFamilyCode ?? '')
      setVariantCode(part.variantCode ?? '')
    }
  }, [
    part.optionModel,
    part.makes,
    part.productFamilyCode,
    part.variantCode,
    dirty,
  ])

  useEffect(() => {
    if (!isEditing) setDirty(false)
  }, [isEditing])

  const lint = useQuery(partVariantLintQuery(partId, branchId))

  const save = useResourceMutation({
    mutationFn: () =>
      apiFetch(`/api/v1/parts/${partId}`, {
        method: 'PUT',
        body: JSON.stringify({
          optionModel:
            model.families.length > 0 || model.constraints.length > 0
              ? model
              : null,
          makes: makes.length > 0 ? makes : null,
          productFamilyCode: productFamilyCode.trim() || null,
          variantCode: variantCode.trim() || null,
        }),
      }),
    invalidates: ['parts'],
    onSuccess: () => setDirty(false),
    onError: (error: Error) =>
      alert({
        title: t('saveFailed'),
        description: error.message,
        variant: 'destructive',
      }),
  })

  const errors = (lint.data ?? []).filter((f) => f.severity === 'error')
  const warnings = (lint.data ?? []).filter((f) => f.severity === 'warning')

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
      <div className="lg:col-span-2 space-y-6">
        <Card>
          <CardHeader>
            <div className="flex items-start justify-between gap-4">
              <div>
                <CardTitle>{t('productFamily')}</CardTitle>
                <CardDescription>
                  {t('productFamilyDescription')}
                </CardDescription>
              </div>
              {isEditing && (
                <Button
                  type="button"
                  size="sm"
                  disabled={!dirty || save.isPending}
                  onClick={() => save.mutate()}
                >
                  {save.isPending ? t('saving') : t('saveVariantData')}
                </Button>
              )}
            </div>
          </CardHeader>
          <CardContent className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-xs text-fg-muted">{t('familyCode')}</label>
              <Input
                className="mt-1 flex h-9 w-full rounded-md border border-border-strong bg-transparent px-3 py-1 text-sm font-mono shadow-sm"
                placeholder="P3001"
                value={productFamilyCode}
                disabled={!isEditing}
                onChange={(event) => {
                  setProductFamilyCode(event.target.value.toUpperCase())
                  setDirty(true)
                }}
              />
            </div>
            <div>
              <label className="text-xs text-fg-muted">
                {t('variantCode')}
              </label>
              <Input
                className="mt-1 flex h-9 w-full rounded-md border border-border-strong bg-transparent px-3 py-1 text-sm font-mono shadow-sm"
                placeholder="V1"
                value={variantCode}
                disabled={!isEditing}
                onChange={(event) => {
                  setVariantCode(event.target.value.toUpperCase())
                  setDirty(true)
                }}
              />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>{t('configure')}</CardTitle>
            <CardDescription>{t('configureDescription')}</CardDescription>
          </CardHeader>
          <CardContent>
            <PartConfigurator
              partId={partId}
              model={model}
              selections={selections}
              onSelectionsChange={setSelections}
              branchId={branchId}
              makes={makes}
              onSaveAsMake={
                isEditing
                  ? (make) => {
                      setMakes([...makes, make])
                      setDirty(true)
                    }
                  : undefined
              }
              renderActions={({ valid }) => (
                <Slot
                  name="part-configuration-actions"
                  props={{
                    part: { id: partId, itemNumber: part.itemNumber ?? '' },
                    design: design && {
                      id: design.id,
                      code: design.code,
                      name: design.name,
                    },
                    selections,
                    makes,
                    valid,
                  }}
                />
              )}
            />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div className="flex items-start justify-between gap-4">
              <div>
                <CardTitle>{t('optionModel')}</CardTitle>
                <CardDescription>{t('optionModelDescription')}</CardDescription>
              </div>
              {isEditing && (
                <Button
                  type="button"
                  size="sm"
                  disabled={!dirty || save.isPending}
                  onClick={() => save.mutate()}
                >
                  {save.isPending ? t('saving') : t('saveVariantData')}
                </Button>
              )}
            </div>
          </CardHeader>
          <CardContent>
            <OptionModelEditor
              value={model}
              isEditing={isEditing}
              onChange={(next) => {
                setModel(next)
                setDirty(true)
              }}
            />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>{t('executionsTitle')}</CardTitle>
            <CardDescription>{t('executionsDescription')}</CardDescription>
          </CardHeader>
          <CardContent>
            <MakesEditor
              model={model}
              value={makes}
              isEditing={isEditing}
              onLoad={(make) => setSelections({ ...make.selections })}
              onChange={(next) => {
                setMakes(next)
                setDirty(true)
              }}
              itemNumber={part.itemNumber ?? ''}
              revision={part.revision}
            />
          </CardContent>
        </Card>
      </div>

      <div className="space-y-6">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              {t('checks')}
              {lint.data && (
                <Badge
                  variant={
                    errors.length > 0
                      ? 'destructive'
                      : warnings.length > 0
                        ? 'warning'
                        : 'success'
                  }
                >
                  {errors.length > 0
                    ? t(
                        errors.length === 1
                          ? 'errorCount_one'
                          : 'errorCount_other',
                        { count: errors.length },
                      )
                    : warnings.length > 0
                      ? t(
                          warnings.length === 1
                            ? 'warningCount_one'
                            : 'warningCount_other',
                          { count: warnings.length },
                        )
                      : t('clean')}
                </Badge>
              )}
            </CardTitle>
            <CardDescription>{t('checksDescription')}</CardDescription>
          </CardHeader>
          <CardContent>
            {lint.isPending ? (
              <p className="text-sm text-fg-muted">{t('checking')}</p>
            ) : (lint.data ?? []).length === 0 ? (
              <p className="text-sm text-fg-muted">{t('nothingToReport')}</p>
            ) : (
              <ul className="space-y-2">
                {(lint.data ?? []).map((finding, i) => (
                  <li key={i} className="flex gap-2 text-sm">
                    {finding.severity === 'error' ? (
                      <AlertTriangle className="h-4 w-4 mt-0.5 flex-shrink-0 text-danger-fg" />
                    ) : (
                      <Info className="h-4 w-4 mt-0.5 flex-shrink-0 text-warning-fg" />
                    )}
                    <span>{finding.message}</span>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
