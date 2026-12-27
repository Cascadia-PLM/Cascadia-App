// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import type { SetupMessageKey } from './setup.i18n'

export type CoreWizardStepId = 'org' | 'users' | 'ai' | 'programs' | 'summary'

/** One of the wizard's code-defined steps. */
export interface CoreWizardStep {
  id: CoreWizardStepId
  /** i18next key in the `setup` namespace. */
  labelKey: SetupMessageKey
  /** The flag in the saved progress; null for the summary, which has none. */
  progressKey: string | null
}

/**
 * A core step id, or the id of a step a module package registered
 * (`ui/setup-steps.ts`).
 */
export type WizardStep = string

/** Core's steps ahead of the modules'; the summary always closes. */
export const CORE_STEPS_BEFORE_MODULES: ReadonlyArray<CoreWizardStep> = [
  { id: 'org', labelKey: 'orgLabel', progressKey: 'orgInfo' },
  { id: 'users', labelKey: 'usersLabel', progressKey: 'users' },
  { id: 'ai', labelKey: 'aiLabel', progressKey: 'ai' },
  { id: 'programs', labelKey: 'programsLabel', progressKey: 'programs' },
]

export const CORE_SUMMARY_STEP: CoreWizardStep = {
  id: 'summary',
  labelKey: 'summaryLabel',
  progressKey: null,
}
