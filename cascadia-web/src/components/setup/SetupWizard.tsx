// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC


import { useEffect, useMemo } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { Loader2, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import cascadiaLogo from '/cascadia-plm-logo-icon.svg'
import { SetupSidebar } from './SetupSidebar'
import { SetupNav } from './SetupNav'
import { OrgInfoStep } from './steps/OrgInfoStep'
import { UsersStep } from './steps/UsersStep'
import { AiKeysStep } from './steps/AiKeysStep'
import { ProgramsStep } from './steps/ProgramsStep'
import { SummaryStep } from './steps/SummaryStep'
import { useSetupStatus } from './hooks/useSetupStatus'
import {
  nextStep as computeNextStep,
  previousStep as computePreviousStep,
  firstIncompleteStep,
  useCompleteSetup,
  useSetProgress,
  useWizardSteps,
} from './hooks/useSetupProgress'
import { setup_i18n_namespace } from './setup.i18n'
import { CORE_STEPS_BEFORE_MODULES } from './strings'
import type { SetupProgressState } from './hooks/useSetupStatus'
import type { WizardStep } from './strings'
import { Button } from '@/components/ui'

interface SetupWizardProps {
  step: WizardStep
}

export function SetupWizard({ step }: SetupWizardProps) {
  const { t } = useTranslation(setup_i18n_namespace)
  const navigate = useNavigate()
  const statusQuery = useSetupStatus()
  const setProgress = useSetProgress()
  const completeSetup = useCompleteSetup()
  // Core's steps and whatever module packages registered, minus the steps
  // of a module this deployment has switched off — so the wizard never has
  // to step over one.
  const steps = useWizardSteps()
  const stepAfter = (current: WizardStep) => computeNextStep(current, steps)
  const stepBefore = (current: WizardStep) =>
    computePreviousStep(current, steps)
  // A step the URL names that is not offered here — unknown, or its module
  // is off — shows the summary.
  const moduleStep = steps.find(
    (candidate) => candidate.id === step && candidate.component,
  )
  const isCoreStep = CORE_STEPS_BEFORE_MODULES.some((s) => s.id === step)

  const progress: SetupProgressState = useMemo(
    () =>
      statusQuery.data?.progress ?? {
        orgInfo: false,
        users: false,
        ai: false,
        programs: false,
        dismissedAt: null,
      },
    [statusQuery.data?.progress],
  )

  // If the URL says ?step=org but the user has already completed it, leave
  // them there — they may be re-running the wizard. But if no step was
  // requested explicitly and the wizard is freshly opened, jump to the
  // first incomplete step. The route handler also picks an initial step
  // when none is provided.
  useEffect(() => {
    // Effect intentionally left blank — initial step selection happens
    // in the route's beforeLoad (see src/routes/setup.tsx).
  }, [])

  const goTo = (next: WizardStep) => {
    void navigate({
      to: '/setup',
      search: { step: next },
      replace: true,
    })
  }

  const markStepCompleted = async (key: string) => {
    if (key === 'dismissedAt') return
    if (progress[key]) return
    const updated: SetupProgressState = { ...progress, [key]: true }
    try {
      await setProgress.mutateAsync(updated)
    } catch {
      // Persistence failed — allow advancing anyway, the wizard is
      // resumable via the same flag on next mount.
    }
  }

  const advanceFrom = async (current: WizardStep) => {
    const key = steps.find((candidate) => candidate.id === current)?.progressKey
    if (key) await markStepCompleted(key)
    goTo(stepAfter(current))
  }

  const handleSkipStep = () => {
    goTo(stepAfter(step))
  }

  const handleBack = () => {
    goTo(stepBefore(step))
  }

  const handleNext = () => {
    void advanceFrom(step)
  }

  const handleSkipWizard = async () => {
    try {
      await completeSetup.mutateAsync('skip')
    } catch {
      // Ignore — at worst the redirect re-fires next session.
    }
    void navigate({ to: '/' })
  }

  const handleFinish = async () => {
    try {
      await completeSetup.mutateAsync('finish')
    } catch {
      // Ignore — at worst the redirect re-fires next session.
    }
    void navigate({ to: '/' })
  }

  if (statusQuery.isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <Loader2 className="w-6 h-6 animate-spin text-fg-muted" />
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-surface flex flex-col">
      <header className="border-b border-border px-6 py-4 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <img src={cascadiaLogo} alt="Cascadia" className="h-7 w-7" />
          <div>
            <h1 className="text-lg font-semibold text-fg">{t('pageTitle')}</h1>
            <p className="text-xs text-fg-muted">{t('pageSubtitle')}</p>
          </div>
        </div>
        <Button
          variant="ghost"
          size="sm"
          onClick={handleSkipWizard}
          disabled={completeSetup.isPending}
        >
          <X className="w-4 h-4 mr-1" />
          {t('skipWizard')}
        </Button>
      </header>

      <div className="flex flex-col md:flex-row flex-1">
        <SetupSidebar
          steps={steps}
          current={step}
          progress={progress}
          onSelect={(s) => goTo(s)}
        />

        <main className="flex-1 p-6 md:p-10 max-w-5xl space-y-8">
          {step === 'org' && (
            <OrgInfoStep onCompleted={() => void advanceFrom('org')} />
          )}
          {step === 'users' && (
            <UsersStep onCompleted={() => void advanceFrom('users')} />
          )}
          {step === 'ai' && (
            <AiKeysStep onCompleted={() => void advanceFrom('ai')} />
          )}
          {step === 'programs' && (
            <ProgramsStep onCompleted={() => void advanceFrom('programs')} />
          )}
          {moduleStep?.component && (
            <moduleStep.component
              onCompleted={() => void advanceFrom(moduleStep.id)}
            />
          )}
          {!isCoreStep && !moduleStep && (
            <SummaryStep
              steps={steps}
              progress={progress}
              onFinish={() => void handleFinish()}
              finishing={completeSetup.isPending}
            />
          )}

          <SetupNav
            current={!isCoreStep && !moduleStep ? 'summary' : step}
            onBack={handleBack}
            onNext={handleNext}
            onSkipStep={handleSkipStep}
            canBack={step !== 'org'}
            canNext={isCoreStep || moduleStep !== undefined}
          />
        </main>
      </div>
    </div>
  )
}

export { firstIncompleteStep }
