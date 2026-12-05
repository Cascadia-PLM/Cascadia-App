// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import type { ComponentType } from 'react'
import type { FeatureModuleId } from '@cascadia/commons/modules/feature-modules'

/**
 * Steps a module package adds to the first-time setup wizard.
 *
 * Core's own steps — organization, users, AI providers, programs — are
 * written out in the wizard. A module that has something worth setting up on
 * day one registers a step here; they run after core's, before the summary.
 * The step brings its own copy, because core has no basis for describing a
 * feature it does not ship.
 */
export interface SetupStepProps {
  /** Mark the step done and move on. */
  onCompleted: () => void
}

export interface SetupStepDef {
  /**
   * What the URL calls the step (`/setup?step=tools`), and the flag it is
   * remembered under in the wizard's saved progress. Unique.
   */
  id: string
  /** The sidebar and summary label. */
  label: string
  /** Steps run in ascending order; ties keep registration order. */
  order: number
  /** The feature module the step belongs to: left out when that is off. */
  module?: FeatureModuleId
  component: ComponentType<SetupStepProps>
}

/** Ids core's own steps hold; a module step may not take one. */
const CORE_STEP_IDS = ['org', 'users', 'ai', 'programs', 'summary']

const steps = new Map<string, SetupStepDef>()

/** Add a step. Throws on an id already taken. */
export function registerSetupStep(step: SetupStepDef): void {
  if (steps.has(step.id) || CORE_STEP_IDS.includes(step.id)) {
    throw new Error(`Setup step "${step.id}" is already registered`)
  }
  steps.set(step.id, step)
}

/** Every registered step, ordered. The caller filters by enabled module. */
export function getSetupSteps(): Array<SetupStepDef> {
  return [...steps.values()].sort((a, b) => a.order - b.order)
}

/** Drop everything. Tests only. */
export function clearSetupSteps(): void {
  steps.clear()
}
