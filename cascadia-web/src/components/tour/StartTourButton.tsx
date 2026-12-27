// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { HelpCircle } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { startTourButton_i18n_namespace } from './StartTourButton.i18n'
import { useTour } from '@/tour'

export function StartTourButton() {
  const { t } = useTranslation(startTourButton_i18n_namespace)
  const { startTour, isTourActive } = useTour()

  return (
    <button
      onClick={startTour}
      disabled={isTourActive}
      className="p-2 rounded-lg hover:bg-surface-muted transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
      aria-label={t('startGuidedTour')}
      title={t('startGuidedTour')}
    >
      <HelpCircle className="w-5 h-5 text-fg-secondary" />
    </button>
  )
}
