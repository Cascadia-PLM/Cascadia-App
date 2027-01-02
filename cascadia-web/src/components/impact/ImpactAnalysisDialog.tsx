// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { useCallback, useState } from 'react'
import { useNavigate } from '@tanstack/react-router'
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Cog,
  Factory,
  FileText,
  FlaskConical,
  Loader2,
  Search,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { impactAnalysisDialog_i18n_namespace } from './ImpactAnalysisDialog.i18n'
import { ImpactSummaryCards } from './ImpactSummaryCards'
import { ImpactResultsTable } from './ImpactResultsTable'
import type {
  ChangeType,
  ImpactAnalysisResult,
  ImpactDirection,
} from '@cascadia/commons/services/types/impact-analysis'
import type { ThreadDomain } from '@cascadia/commons/thread/types'
import { useThreadDomainEnabled } from '@/hooks/useFeatureModules'
import { apiFetch } from '@/api/client'
import { cn } from '@/utils'
import { common_i18n_namespace } from '@/i18n/common.i18n'
import {
  Button,
  Checkbox,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Label,
} from '@/components/ui'

interface ImpactAnalysisDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  itemId: string
  itemNumber: string
  itemName?: string | null
}

type WizardStep = 'configure' | 'analyzing' | 'results'

type ChangeTypeDescriptionKey =
  | 'changeTypeRevisionDescription'
  | 'changeTypeObsolescenceDescription'
  | 'changeTypeBomRemovalDescription'
  | 'changeTypeSpecificationDescription'

type ChangeTypeLocalLabelKey =
  | 'changeTypeObsolescenceLabel'
  | 'changeTypeBomRemovalLabel'
  | 'changeTypeSpecificationLabel'

type ImpactCommonLabelKey =
  | 'downstream'
  | 'upstream'
  | 'bothDirections'
  | 'requirements'
  | 'engineeringDomain'
  | 'manufacturing'
  | 'validation'

type DirectionDescriptionKey =
  | 'directionDownstreamDescription'
  | 'directionUpstreamDescription'
  | 'directionBothDescription'

type ChangeTypeOption = {
  value: ChangeType
  descriptionKey: ChangeTypeDescriptionKey
} & (
  | { labelKey: 'revision'; labelIsCommon: true }
  | { labelKey: ChangeTypeLocalLabelKey; labelIsCommon: false }
)

const changeTypeOptions: Array<ChangeTypeOption> = [
  {
    value: 'revision',
    labelKey: 'revision',
    labelIsCommon: true,
    descriptionKey: 'changeTypeRevisionDescription',
  },
  {
    value: 'obsolescence',
    labelKey: 'changeTypeObsolescenceLabel',
    labelIsCommon: false,
    descriptionKey: 'changeTypeObsolescenceDescription',
  },
  {
    value: 'bom_removal',
    labelKey: 'changeTypeBomRemovalLabel',
    labelIsCommon: false,
    descriptionKey: 'changeTypeBomRemovalDescription',
  },
  {
    value: 'specification_change',
    labelKey: 'changeTypeSpecificationLabel',
    labelIsCommon: false,
    descriptionKey: 'changeTypeSpecificationDescription',
  },
]

const directionOptions: Array<{
  value: ImpactDirection
  labelKey: ImpactCommonLabelKey
  descriptionKey: DirectionDescriptionKey
}> = [
  {
    value: 'downstream',
    labelKey: 'downstream',
    descriptionKey: 'directionDownstreamDescription',
  },
  {
    value: 'upstream',
    labelKey: 'upstream',
    descriptionKey: 'directionUpstreamDescription',
  },
  {
    value: 'both',
    labelKey: 'bothDirections',
    descriptionKey: 'directionBothDescription',
  },
]

const domainOptions: Array<{
  value: ThreadDomain
  labelKey: ImpactCommonLabelKey
  Icon: typeof Cog
}> = [
  { value: 'requirements', labelKey: 'requirements', Icon: FileText },
  { value: 'engineering', labelKey: 'engineeringDomain', Icon: Cog },
  { value: 'manufacturing', labelKey: 'manufacturing', Icon: Factory },
  { value: 'validation', labelKey: 'validation', Icon: FlaskConical },
]

/**
 * Wizard-style dialog for running impact analysis on an item.
 */
export function ImpactAnalysisDialog({
  open,
  onOpenChange,
  itemId,
  itemNumber,
  itemName,
}: ImpactAnalysisDialogProps) {
  const { t } = useTranslation(impactAnalysisDialog_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  const navigate = useNavigate()
  const domainEnabled = useThreadDomainEnabled()

  // Wizard state
  const [step, setStep] = useState<WizardStep>('configure')

  // Configuration
  const [changeType, setChangeType] = useState<ChangeType>('revision')
  const [direction, setDirection] = useState<ImpactDirection>('both')
  const [maxDepth, setMaxDepth] = useState(5)
  const [includeDomains, setIncludeDomains] = useState<Array<ThreadDomain>>([
    'requirements',
    'engineering',
    'manufacturing',
    'validation',
  ])

  // Results
  const [result, setResult] = useState<ImpactAnalysisResult | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [selectedItemIds, setSelectedItemIds] = useState<Array<string>>([])

  // Toggle domain selection
  const toggleDomain = (domain: ThreadDomain) => {
    if (includeDomains.includes(domain)) {
      setIncludeDomains(includeDomains.filter((d) => d !== domain))
    } else {
      setIncludeDomains([...includeDomains, domain])
    }
  }

  // Run analysis
  const runAnalysis = useCallback(async () => {
    setStep('analyzing')
    setError(null)
    setResult(null)

    try {
      const response = await apiFetch<{ data: ImpactAnalysisResult }>(
        `/api/v1/items/${itemId}/impact-analysis`,
        {
          method: 'POST',
          body: JSON.stringify({
            changeType,
            direction,
            maxDepth,
            includeDomains: includeDomains.filter(domainEnabled),
          }),
        },
      )

      setResult(response.data)
      setStep('results')
    } catch (err) {
      setError(err instanceof Error ? err.message : t('analysisFailed'))
      setStep('configure')
    }
  }, [
    itemId,
    changeType,
    direction,
    maxDepth,
    includeDomains,
    domainEnabled,
    t,
  ])

  // Create ECO from selection
  const createChangeOrderFromSelection = useCallback(async () => {
    if (selectedItemIds.length === 0) return

    // Navigate to ECO creation with pre-selected items
    // The query param will be picked up by the ECO form
    const affectedIds = selectedItemIds.join(',')
    await navigate({
      to: '/change-orders/new',
      search: { affectedItems: affectedIds, sourceItem: itemId },
    } as any)

    onOpenChange(false)
  }, [selectedItemIds, itemId, navigate, onOpenChange])

  // Reset dialog state when closed
  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) {
      setStep('configure')
      setResult(null)
      setError(null)
      setSelectedItemIds([])
    }
    onOpenChange(nextOpen)
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent
        className={cn(
          'overflow-y-auto',
          step === 'results'
            ? '!w-[95vw] !max-w-[95vw] h-[95vh] max-h-[95vh]'
            : 'max-w-2xl max-h-[90vh]',
        )}
      >
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Search className="h-5 w-5" />
            {t('dialogTitle')}
          </DialogTitle>
          <DialogDescription>
            {t('dialogDescription', {
              itemNumber: itemName ? `${itemNumber} (${itemName})` : itemNumber,
            })}
          </DialogDescription>
        </DialogHeader>

        {/* Configure Step */}
        {step === 'configure' && (
          <div className="space-y-6 py-4">
            {/* Change Type */}
            <div className="space-y-3">
              <Label className="text-sm font-medium">
                {t('changeTypeQuestion')}
              </Label>
              <div className="grid grid-cols-2 gap-3">
                {changeTypeOptions.map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    onClick={() => setChangeType(option.value)}
                    className={cn(
                      'flex flex-col items-start p-3 rounded-lg border text-left transition-colors',
                      changeType === option.value
                        ? 'border-accent bg-accent-soft'
                        : 'border-border-strong hover:border-border-strong',
                    )}
                  >
                    <div className="flex items-center gap-2">
                      {changeType === option.value ? (
                        <CheckCircle2 className="h-4 w-4 text-accent-fg" />
                      ) : (
                        <div className="h-4 w-4 rounded-full border-2 border-border-strong" />
                      )}
                      <span className="font-medium text-sm text-fg">
                        {option.labelIsCommon
                          ? tc(option.labelKey)
                          : t(option.labelKey)}
                      </span>
                    </div>
                    <span className="text-xs text-fg-muted mt-1 ml-6">
                      {t(option.descriptionKey)}
                    </span>
                  </button>
                ))}
              </div>
            </div>

            {/* Direction */}
            <div className="space-y-3">
              <Label className="text-sm font-medium">
                {t('directionQuestion')}
              </Label>
              <div className="grid grid-cols-3 gap-3">
                {directionOptions.map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    onClick={() => setDirection(option.value)}
                    className={cn(
                      'flex flex-col items-start p-3 rounded-lg border text-left transition-colors',
                      direction === option.value
                        ? 'border-accent bg-accent-soft'
                        : 'border-border-strong hover:border-border-strong',
                    )}
                  >
                    <div className="flex items-center gap-2">
                      {direction === option.value ? (
                        <CheckCircle2 className="h-4 w-4 text-accent-fg" />
                      ) : (
                        <div className="h-4 w-4 rounded-full border-2 border-border-strong" />
                      )}
                      <span className="font-medium text-sm text-fg">
                        {tc(option.labelKey)}
                      </span>
                    </div>
                    <span className="text-xs text-fg-muted mt-1 ml-6">
                      {t(option.descriptionKey)}
                    </span>
                  </button>
                ))}
              </div>
            </div>

            {/* Max Depth */}
            <div className="space-y-3">
              <div className="flex justify-between">
                <Label className="text-sm font-medium">
                  {t('maximumDepth')}
                </Label>
                <span className="text-sm text-fg-muted">
                  {t('levelsCount', { count: maxDepth })}
                </span>
              </div>
              <input
                type="range"
                value={maxDepth}
                onChange={(e) => setMaxDepth(parseInt(e.target.value, 10))}
                min={1}
                max={10}
                step={1}
                className="w-full h-2 bg-surface-strong rounded-lg appearance-none cursor-pointer accent-accent"
              />
              <div className="flex justify-between text-xs text-fg-subtle">
                <span>{t('rangeDirect')}</span>
                <span>{t('rangeFull')}</span>
              </div>
            </div>

            {/* Domains */}
            <div className="space-y-3">
              <Label className="text-sm font-medium">
                {t('includeDomains')}
              </Label>
              <div className="flex flex-wrap gap-3">
                {domainOptions
                  .filter(({ value }) => domainEnabled(value))
                  .map(({ value, labelKey, Icon }) => (
                    <label
                      key={value}
                      className={cn(
                        'flex items-center gap-2 px-3 py-2 rounded-lg border cursor-pointer transition-colors',
                        includeDomains.includes(value)
                          ? 'border-accent bg-accent-soft'
                          : 'border-border-strong hover:border-border-strong',
                      )}
                    >
                      <Checkbox
                        checked={includeDomains.includes(value)}
                        onCheckedChange={() => toggleDomain(value)}
                      />
                      <Icon className="h-4 w-4 text-fg-secondary" />
                      <span className="text-sm text-fg">{tc(labelKey)}</span>
                    </label>
                  ))}
              </div>
              {includeDomains.length === 0 && (
                <p className="text-sm text-warning-fg flex items-center gap-1">
                  <AlertCircle className="h-4 w-4" />
                  {t('selectAtLeastOneDomain')}
                </p>
              )}
            </div>

            {/* Error */}
            {error && (
              <div className="p-3 rounded-lg bg-danger-soft text-danger-fg text-sm flex items-center gap-2">
                <AlertCircle className="h-4 w-4" />
                {error}
              </div>
            )}
          </div>
        )}

        {/* Analyzing Step */}
        {step === 'analyzing' && (
          <div className="py-12 flex flex-col items-center justify-center gap-4">
            <Loader2 className="h-8 w-8 animate-spin text-accent-fg" />
            <p className="text-fg-secondary">{t('analyzingImpact')}</p>
            <p className="text-sm text-fg-muted">
              {t('traversingDepth', { depth: maxDepth })}
            </p>
          </div>
        )}

        {/* Results Step */}
        {step === 'results' && result && (
          <div className="space-y-6 py-4 w-full max-w-full min-w-0 overflow-x-hidden">
            {/* Summary */}
            <ImpactSummaryCards result={result} />

            {/* Detailed Results */}
            {result.impactedItems.length > 0 && (
              <div className="space-y-3 w-full max-w-full min-w-0">
                <h3 className="text-lg font-medium text-fg">
                  {t('impactedItems')}
                </h3>
                <ImpactResultsTable
                  items={result.impactedItems}
                  onSelectionChange={setSelectedItemIds}
                />
              </div>
            )}
          </div>
        )}

        <DialogFooter>
          {step === 'configure' && (
            <>
              <Button variant="outline" onClick={() => handleOpenChange(false)}>
                {tc('cancel')}
              </Button>
              <Button
                onClick={runAnalysis}
                disabled={includeDomains.length === 0}
              >
                <Search className="h-4 w-4 mr-2" />
                {t('analyzeImpact')}
              </Button>
            </>
          )}

          {step === 'analyzing' && (
            <Button variant="outline" onClick={() => setStep('configure')}>
              {tc('cancel')}
            </Button>
          )}

          {step === 'results' && (
            <>
              <Button
                variant="outline"
                onClick={() => setStep('configure')}
                className="mr-auto"
              >
                <ArrowLeft className="h-4 w-4 mr-2" />
                {t('reconfigure')}
              </Button>
              <Button variant="outline" onClick={() => handleOpenChange(false)}>
                {tc('close')}
              </Button>
              {result && result.impactedItems.length > 0 && (
                <Button
                  onClick={createChangeOrderFromSelection}
                  disabled={selectedItemIds.length === 0}
                >
                  {t('createEco')}
                  {selectedItemIds.length > 0 && (
                    <span className="ml-1">({selectedItemIds.length})</span>
                  )}
                  <ArrowRight className="h-4 w-4 ml-2" />
                </Button>
              )}
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
