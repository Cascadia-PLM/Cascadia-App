// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC


import { CheckCircle2, Circle } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { setup_i18n_namespace } from './setup.i18n'
import type { WizardStep } from './strings'
import type { SetupProgressState } from './hooks/useSetupStatus'
import type { WizardStepInfo } from './hooks/useSetupProgress'
import { cn } from '@/utils'

interface SetupSidebarProps {
  /** The steps this deployment's wizard runs, in order. */
  steps: ReadonlyArray<WizardStepInfo>
  current: WizardStep
  progress: SetupProgressState
  onSelect: (step: WizardStep) => void
}

export function SetupSidebar({
  steps,
  current,
  progress,
  onSelect,
}: SetupSidebarProps) {
  const { t } = useTranslation(setup_i18n_namespace)
  return (
    <nav className="w-full md:w-72 shrink-0 border-r border-border p-6 bg-surface-muted">
      <h2 className="text-xs font-semibold text-fg-muted uppercase tracking-wider mb-4">
        {t('setupSteps')}
      </h2>
      <ol className="space-y-1">
        {steps.map((step, index) => {
          const completed =
            step.progressKey !== null && progress[step.progressKey] === true
          const isActive = step.id === current
          return (
            <li key={step.id}>
              <button
                type="button"
                onClick={() => onSelect(step.id)}
                className={cn(
                  'w-full flex items-center gap-3 px-3 py-2 rounded text-left text-sm transition-colors',
                  isActive
                    ? 'bg-surface shadow-sm text-fg font-medium'
                    : 'text-fg-secondary hover:bg-surface/60',
                )}
              >
                {completed ? (
                  <CheckCircle2 className="w-4 h-4 text-success-fg shrink-0" />
                ) : (
                  <Circle
                    className={cn(
                      'w-4 h-4 shrink-0',
                      isActive ? 'text-fg' : 'text-fg-subtle',
                    )}
                  />
                )}
                <span className="flex-1">
                  <span className="text-xs text-fg-muted mr-2">
                    {index + 1}.
                  </span>
                  {step.label}
                </span>
              </button>
            </li>
          )
        })}
      </ol>
    </nav>
  )
}
