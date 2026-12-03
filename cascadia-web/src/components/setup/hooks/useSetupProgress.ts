// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { useMemo } from 'react'
import { CORE_STEPS_BEFORE_MODULES, strings } from '../strings'
import type { ComponentType } from 'react'
import type { CoreWizardStep, WizardStep } from '../strings'
import type { SetupStepProps } from '@/ui/setup-steps'
import type { SetupProgressState } from '@/query/options/setup'
import { isModuleOn, useFeatureModules } from '@/hooks/useFeatureModules'
import { useResourceMutation } from '@/query'
import { apiFetch } from '@/api/client'
import { getSetupSteps } from '@/ui/setup-steps'

/** One step of the wizard as it runs on this deployment. */
export interface WizardStepInfo {
  id: WizardStep
  label: string
  /** The flag in the saved progress; null for the summary, which has none. */
  progressKey: string | null
  /** What renders the step, for one a module package registered. */
  component?: ComponentType<SetupStepProps>
}

const CORE_PROGRESS_KEYS: Record<CoreWizardStep, string | null> = {
  org: 'orgInfo',
  users: 'users',
  ai: 'ai',
  programs: 'programs',
  summary: null,
}

function coreStep(id: CoreWizardStep): WizardStepInfo {
  return {
    id,
    label: strings.steps[id].label,
    progressKey: CORE_PROGRESS_KEYS[id],
  }
}

/**
 * The wizard's steps in order: core's, then each module package's — minus
 * those of a module this deployment has switched off — then the summary.
 */
export function useWizardSteps(): Array<WizardStepInfo> {
  const enabled = useFeatureModules()
  return useMemo(
    () => [
      ...CORE_STEPS_BEFORE_MODULES.map(coreStep),
      ...getSetupSteps()
        .filter((step) => isModuleOn(enabled, step.module))
        .map((step) => ({
          id: step.id,
          label: step.label,
          progressKey: step.id,
          component: step.component,
        })),
      coreStep('summary'),
    ],
    [enabled],
  )
}

export function firstIncompleteStep(
  progress: SetupProgressState,
  steps: ReadonlyArray<WizardStepInfo>,
): WizardStep {
  const pending = steps.find(
    (step) => step.progressKey !== null && progress[step.progressKey] !== true,
  )
  return pending?.id ?? 'summary'
}

export function nextStep(
  current: WizardStep,
  steps: ReadonlyArray<WizardStepInfo>,
): WizardStep {
  const idx = steps.findIndex((step) => step.id === current)
  return steps[idx + 1]?.id ?? 'summary'
}

export function previousStep(
  current: WizardStep,
  steps: ReadonlyArray<WizardStepInfo>,
): WizardStep {
  const idx = steps.findIndex((step) => step.id === current)
  return steps[Math.max(idx - 1, 0)]?.id ?? 'org'
}

export function useSetProgress() {
  return useResourceMutation({
    mutationFn: async (progress: SetupProgressState) => {
      await apiFetch('/api/v1/setup/progress', {
        method: 'POST',
        body: JSON.stringify(progress),
      })
      return progress
    },
    invalidates: ['setup'],
  })
}

export function useCompleteSetup() {
  return useResourceMutation({
    mutationFn: async (mode: 'finish' | 'skip') => {
      const path =
        mode === 'finish' ? '/api/v1/setup/complete' : '/api/v1/setup/skip'
      await apiFetch(path, { method: 'POST' })
    },
    // `setup` fans out to `auth` — finishing the wizard changes whether the
    // root route still redirects here.
    invalidates: ['setup'],
  })
}
