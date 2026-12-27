// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { CheckCircle2, Circle, Loader2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { setup_i18n_namespace } from '../setup.i18n'
import type { SetupProgressState } from '../hooks/useSetupStatus'
import type { WizardStepInfo } from '../hooks/useSetupProgress'
import { Button, Card, CardContent } from '@/components/ui'

interface SummaryStepProps {
  /** The steps this deployment's wizard runs, in order. */
  steps: ReadonlyArray<WizardStepInfo>
  progress: SetupProgressState
  onFinish: () => void
  finishing: boolean
}

export function SummaryStep({
  steps,
  progress,
  onFinish,
  finishing,
}: SummaryStepProps) {
  const { t } = useTranslation(setup_i18n_namespace)
  const items = steps.flatMap((step) =>
    step.progressKey === null
      ? []
      : [{ key: step.progressKey, label: step.label }],
  )
  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-semibold text-fg">
          {t('summaryTitle')}
        </h2>
        <p className="text-sm text-fg-secondary">
          {t('summaryDescription')}
        </p>
      </div>

      <Card>
        <CardContent className="pt-6">
          <ul className="space-y-3">
            {items.map((item) => {
              const done = progress[item.key] === true
              return (
                <li key={item.key} className="flex items-center gap-3">
                  {done ? (
                    <CheckCircle2 className="w-5 h-5 text-success-fg" />
                  ) : (
                    <Circle className="w-5 h-5 text-fg-subtle" />
                  )}
                  <span className="text-sm text-fg">{item.label}</span>
                  <span className="text-xs text-fg-muted ml-auto">
                    {done ? t('done') : t('skipped')}
                  </span>
                </li>
              )
            })}
          </ul>
        </CardContent>
      </Card>

      <div>
        <Button onClick={onFinish} disabled={finishing}>
          {finishing ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : null}
          {finishing ? t('saving') : t('finish')}
        </Button>
      </div>
    </div>
  )
}
