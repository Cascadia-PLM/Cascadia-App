// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { CheckCircle2, Copy, Loader2, XCircle } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { cloneDesignDialog_i18n_namespace } from './CloneDesignDialog.i18n'
import { common_i18n_namespace } from '@/i18n/common.i18n'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/Dialog'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { Textarea } from '@/components/ui/Textarea'
import { Label } from '@/components/ui/Label'
import { Checkbox } from '@/components/ui/Checkbox'
import { Progress } from '@/components/ui/Progress'
import { apiFetch } from '@/api/client'
import { jobStatusQuery } from '@/query'

interface CloneDesignDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  sourceDesignId: string
  sourceDesignCode: string
  sourceDesignName: string
}

type CloneStatus = 'idle' | 'submitting' | 'cloning' | 'completed' | 'failed'

interface CloneResult {
  designId: string
  designCode: string
  itemsCloned: number
  relationshipsCloned: number
  relationshipsLeftOut?: Array<string>
  derivedFromCreated: number
  filesReferenced: number
}

export function CloneDesignDialog({
  open,
  onOpenChange,
  sourceDesignId,
  sourceDesignCode,
  sourceDesignName,
}: CloneDesignDialogProps) {
  const { t } = useTranslation(cloneDesignDialog_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  const navigate = useNavigate()
  const [code, setCode] = useState('')
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [phase, setPhase] = useState<
    'idle' | 'submitting' | 'cloning' | 'failed'
  >('idle')
  const [jobId, setJobId] = useState<string | null>(null)
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [suffixItemNumbers, setSuffixItemNumbers] = useState(false)

  // The clone runs on a worker, so the dialog watches the job it started.
  // `refetchInterval` returning false at a terminal status is what used to be
  // a `setInterval` plus a `clearInterval` in three branches.
  const { data: job } = useQuery({
    ...jobStatusQuery<CloneResult>(jobId, phase === 'cloning'),
    refetchInterval: (query) => {
      const jobStatus = query.state.data?.status
      return jobStatus === 'completed' || jobStatus === 'failed' ? false : 1000
    },
  })

  const status: CloneStatus =
    job?.status === 'completed'
      ? 'completed'
      : job?.status === 'failed'
        ? 'failed'
        : phase
  const progress = job?.progress ?? 0
  const progressMessage = job?.progressMessage ?? ''
  const result = job?.result ?? null
  const error =
    submitError ??
    (job?.status === 'failed' ? (job.error ?? t('cloneFailed')) : null)

  // Reset form when dialog opens
  useEffect(() => {
    if (open) {
      setCode(`${sourceDesignCode}-COPY`)
      setName(`${sourceDesignName} (Copy)`)
      setDescription('')
      setPhase('idle')
      setJobId(null)
      setSubmitError(null)
      setSuffixItemNumbers(false)
    }
  }, [open, sourceDesignCode, sourceDesignName])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setPhase('submitting')
    setSubmitError(null)

    try {
      const response = await apiFetch(
        `/api/v1/designs/${sourceDesignId}/clone`,
        {
          method: 'POST',
          body: JSON.stringify({
            code: code.toUpperCase(),
            name,
            description: description || undefined,
            suffixItemNumbers: suffixItemNumbers || undefined,
          }),
        },
      )

      const { data } = response as { data: { jobId: string } }
      setJobId(data.jobId)
      setPhase('cloning')
    } catch (err) {
      setPhase('failed')
      setSubmitError((err as Error).message || t('startFailed'))
    }
  }

  // Back to the form. The failed job has to be let go of as well, or the
  // derived status would keep reporting its failure.
  const handleTryAgain = () => {
    setPhase('idle')
    setJobId(null)
    setSubmitError(null)
  }

  const handleNavigateToNewDesign = () => {
    if (result?.designId) {
      onOpenChange(false)
      navigate({ to: '/designs/$id', params: { id: result.designId } })
    }
  }

  const handleClose = () => {
    if (status === 'cloning') {
      // Don't close while cloning is in progress
      return
    }
    onOpenChange(false)
  }

  const isFormDisabled = status !== 'idle'

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Copy className="h-5 w-5" />
            {t('title')}
          </DialogTitle>
          <DialogDescription>
            {t('description', { code: sourceDesignCode })}
          </DialogDescription>
        </DialogHeader>

        {status === 'idle' || status === 'submitting' ? (
          <form onSubmit={handleSubmit}>
            <div className="space-y-4 py-4">
              <div className="space-y-2">
                <Label htmlFor="code">{t('designCode')}</Label>
                <Input
                  id="code"
                  value={code}
                  onChange={(e) => setCode(e.target.value.toUpperCase())}
                  placeholder={t('codePlaceholder')}
                  required
                  disabled={isFormDisabled}
                  pattern="[A-Z0-9\-]+"
                  title={t('codeTitle')}
                />
                <p className="text-xs text-fg-muted">{t('codeHelp')}</p>
              </div>

              <div className="space-y-2">
                <Label htmlFor="name">{tc('name')}</Label>
                <Input
                  id="name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={t('namePlaceholder')}
                  required
                  disabled={isFormDisabled}
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="description">{t('descriptionLabel')}</Label>
                <Textarea
                  id="description"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder={t('descriptionPlaceholder')}
                  rows={3}
                  disabled={isFormDisabled}
                />
              </div>

              <div className="flex items-center space-x-2">
                <Checkbox
                  id="suffixItemNumbers"
                  checked={suffixItemNumbers}
                  onCheckedChange={(checked) =>
                    setSuffixItemNumbers(checked as boolean)
                  }
                  disabled={isFormDisabled}
                />
                <Label
                  htmlFor="suffixItemNumbers"
                  className="text-sm font-normal cursor-pointer"
                >
                  {t('suffixItemNumbers')}
                </Label>
              </div>
              {suffixItemNumbers && code && (
                <p className="text-xs text-fg-muted ml-6">
                  e.g., PN-000001-{code}
                </p>
              )}

              {error && (
                <div className="flex items-center gap-2 text-sm text-danger-fg bg-danger-soft p-3 rounded-lg">
                  <XCircle className="h-4 w-4" />
                  {error}
                </div>
              )}
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={handleClose}
                disabled={status === 'submitting'}
              >
                {tc('cancel')}
              </Button>
              <Button type="submit" disabled={status === 'submitting'}>
                {status === 'submitting' ? (
                  <>
                    <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                    {t('starting')}
                  </>
                ) : (
                  t('cloneDesign')
                )}
              </Button>
            </DialogFooter>
          </form>
        ) : status === 'cloning' ? (
          <div className="py-8 space-y-4">
            <div className="flex items-center justify-center">
              <Loader2 className="h-8 w-8 animate-spin text-accent-fg" />
            </div>
            <div className="text-center">
              <p className="font-medium text-fg">{t('cloning')}</p>
              <p className="text-sm text-fg-muted mt-1">
                {progressMessage || t('pleaseWait')}
              </p>
            </div>
            <Progress value={progress} className="h-2" />
            <p className="text-center text-sm text-fg-muted">{progress}%</p>
          </div>
        ) : status === 'completed' && result ? (
          <div className="py-8 space-y-4">
            <div className="flex items-center justify-center">
              <CheckCircle2 className="h-12 w-12 text-success-fg" />
            </div>
            <div className="text-center">
              <p className="font-medium text-lg text-fg">{t('complete')}</p>
              <p className="text-sm text-fg-muted mt-1">
                {t('createdWithCode', { code: result.designCode })}
              </p>
            </div>
            <div className="bg-surface-muted rounded-lg p-4 text-sm space-y-1">
              <div className="flex justify-between">
                <span className="text-fg-muted">{t('itemsCloned')}</span>
                <span className="font-medium text-fg">
                  {result.itemsCloned}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-fg-muted">
                  {t('relationshipsCloned')}
                </span>
                <span className="font-medium text-fg">
                  {result.relationshipsCloned}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-fg-muted">{t('linksCreated')}</span>
                <span className="font-medium text-fg">
                  {result.derivedFromCreated}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-fg-muted">{t('fileReferences')}</span>
                <span className="font-medium text-fg">
                  {result.filesReferenced}
                </span>
              </div>
              {result.relationshipsLeftOut?.length ? (
                <div className="border-t border-border pt-2">
                  <p className="text-fg-muted">Relationships not cloned:</p>
                  <ul className="mt-1 max-h-32 space-y-1 overflow-y-auto font-medium text-fg">
                    {result.relationshipsLeftOut.map((line, index) => (
                      <li key={index}>{line}</li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </div>
            <DialogFooter className="sm:justify-center">
              <Button onClick={handleNavigateToNewDesign}>
                {t('goToNewDesign')}
              </Button>
            </DialogFooter>
          </div>
        ) : status === 'failed' ? (
          <div className="py-8 space-y-4">
            <div className="flex items-center justify-center">
              <XCircle className="h-12 w-12 text-danger-fg" />
            </div>
            <div className="text-center">
              <p className="font-medium text-lg text-fg">{t('failed')}</p>
              <p className="text-sm text-danger-fg mt-1">{error}</p>
            </div>
            <DialogFooter className="sm:justify-center">
              <Button variant="outline" onClick={handleTryAgain}>
                {tc('tryAgain')}
              </Button>
              <Button onClick={handleClose}>{tc('close')}</Button>
            </DialogFooter>
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  )
}
