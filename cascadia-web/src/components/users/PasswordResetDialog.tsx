// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { passwordResetDialog_i18n_namespace } from './PasswordResetDialog.i18n'
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  FormField,
  Input,
} from '@/components/ui'
import { common_i18n_namespace } from '@/i18n/common.i18n'

interface PasswordResetUser {
  id: string
  email: string
  name: string | null
}

interface PasswordResetDialogProps {
  user: PasswordResetUser | null
  open: boolean
  onClose: () => void
  onSave: (userId: string, password: string) => Promise<void>
}

export function PasswordResetDialog({
  user,
  open,
  onClose,
  onSave,
}: PasswordResetDialogProps) {
  const { t } = useTranslation(passwordResetDialog_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const handleSave = async () => {
    if (!user) return

    if (password.length < 8) {
      setError(t('passwordMinLength'))
      return
    }

    if (password.length > 128) {
      setError(t('passwordMaxLength'))
      return
    }

    if (password !== confirmPassword) {
      setError(t('passwordsMismatch'))
      return
    }

    setIsSubmitting(true)
    setError(null)

    try {
      await onSave(user.id, password)
      setPassword('')
      setConfirmPassword('')
      onClose()
    } catch (saveError) {
      setError(
        saveError instanceof Error ? saveError.message : t('failedReset'),
      )
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleClose = () => {
    setPassword('')
    setConfirmPassword('')
    setError(null)
    onClose()
  }

  if (!user) return null

  return (
    <Dialog open={open} onOpenChange={(nextOpen) => !nextOpen && handleClose()}>
      <DialogContent className="sm:max-w-[425px]">
        <DialogHeader>
          <DialogTitle>{tc('resetPassword')}</DialogTitle>
          <DialogDescription>
            {t('resetDescription', { name: user.name || user.email })}
          </DialogDescription>
        </DialogHeader>

        <div className="py-6 space-y-4">
          <FormField
            label={t('newPassword')}
            required
            helpText={t('passwordHelp')}
          >
            <Input
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder="••••••••"
              autoComplete="new-password"
              minLength={8}
              maxLength={128}
            />
          </FormField>

          <FormField label={t('confirmPassword')} required>
            <Input
              type="password"
              value={confirmPassword}
              onChange={(event) => setConfirmPassword(event.target.value)}
              placeholder="••••••••"
              autoComplete="new-password"
              minLength={8}
              maxLength={128}
            />
          </FormField>

          {error && <div className="text-sm text-danger-fg">{error}</div>}
        </div>

        <DialogFooter>
          <Button
            variant="outline"
            onClick={handleClose}
            disabled={isSubmitting}
          >
            {tc('cancel')}
          </Button>
          <Button onClick={handleSave} disabled={isSubmitting}>
            {isSubmitting ? t('resetting') : tc('resetPassword')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
