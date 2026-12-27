// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { ArrowLeft, ArrowRight } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { setup_i18n_namespace } from './setup.i18n'
import type { WizardStep } from './strings'
import { common_i18n_namespace } from '@/i18n/common.i18n'
import { Button } from '@/components/ui'

interface SetupNavProps {
  current: WizardStep
  onBack?: () => void
  onNext?: () => void
  onSkipStep?: () => void
  canBack: boolean
  canNext: boolean
}

export function SetupNav({
  current,
  onBack,
  onNext,
  onSkipStep,
  canBack,
  canNext,
}: SetupNavProps) {
  const { t } = useTranslation(setup_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  if (current === 'summary') return null

  return (
    <div className="flex items-center justify-between border-t border-border pt-6">
      <Button
        variant="ghost"
        onClick={onSkipStep}
        disabled={!onSkipStep}
        size="sm"
      >
        {t('skipStep')}
      </Button>
      <div className="flex items-center gap-2">
        <Button
          variant="outline"
          onClick={onBack}
          disabled={!canBack}
          size="sm"
        >
          <ArrowLeft className="w-4 h-4 mr-1" />
          {tc('back')}
        </Button>
        <Button onClick={onNext} disabled={!canNext} size="sm">
          {tc('next')}
          <ArrowRight className="w-4 h-4 ml-1" />
        </Button>
      </div>
    </div>
  )
}
