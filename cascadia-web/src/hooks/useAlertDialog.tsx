// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { createContext, useContext, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { ReactNode } from 'react'
import { common_i18n_namespace } from '@/i18n/common.i18n'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/AlertDialog'

interface AlertOptions {
  title: string
  description: string
  actionLabel?: string
  cancelLabel?: string
  variant?: 'default' | 'destructive'
}

interface ConfirmOptions extends AlertOptions {
  onConfirm: () => void | Promise<void>
}

interface AlertDialogContextValue {
  alert: (options: AlertOptions) => void
  confirm: (options: ConfirmOptions) => void
}

const AlertDialogContext = createContext<AlertDialogContextValue | null>(null)

interface AlertDialogState {
  open: boolean
  title: string
  description: string
  actionLabel: string
  cancelLabel?: string
  variant: 'default' | 'destructive'
  onConfirm?: () => void | Promise<void>
}

export function AlertDialogProvider({ children }: { children: ReactNode }) {
  const { t } = useTranslation(common_i18n_namespace)
  const [state, setState] = useState<AlertDialogState>({
    open: false,
    title: '',
    description: '',
    actionLabel: '',
    variant: 'default',
  })

  const alert = (options: AlertOptions) => {
    setState({
      open: true,
      title: options.title,
      description: options.description,
      actionLabel: options.actionLabel || t('ok'),
      variant: options.variant || 'default',
    })
  }

  const confirm = (options: ConfirmOptions) => {
    setState({
      open: true,
      title: options.title,
      description: options.description,
      actionLabel: options.actionLabel || t('confirm'),
      cancelLabel: options.cancelLabel || t('cancel'),
      variant: options.variant || 'default',
      onConfirm: options.onConfirm,
    })
  }

  const handleAction = async () => {
    const { onConfirm } = state
    // Close BEFORE running onConfirm: a failing onConfirm reports through
    // alert(), and closing afterwards dismissed that error dialog in the same
    // breath it opened — every confirmed action that failed looked like it
    // had silently succeeded.
    setState((prev) => ({ ...prev, open: false, onConfirm: undefined }))
    if (onConfirm) {
      await onConfirm()
    }
  }

  const handleCancel = () => {
    setState((prev) => ({ ...prev, open: false }))
  }

  return (
    <AlertDialogContext.Provider value={{ alert, confirm }}>
      {children}
      <AlertDialog
        open={state.open}
        onOpenChange={(open) => setState((prev) => ({ ...prev, open }))}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{state.title}</AlertDialogTitle>
            <AlertDialogDescription>{state.description}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            {state.cancelLabel && (
              <AlertDialogCancel onClick={handleCancel}>
                {state.cancelLabel}
              </AlertDialogCancel>
            )}
            <AlertDialogAction
              onClick={handleAction}
              className={
                state.variant === 'destructive'
                  ? 'bg-danger hover:bg-danger-hover focus:ring-danger'
                  : undefined
              }
            >
              {state.actionLabel}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </AlertDialogContext.Provider>
  )
}

export function useAlertDialog() {
  const context = useContext(AlertDialogContext)
  if (!context) {
    throw new Error('useAlertDialog must be used within AlertDialogProvider')
  }
  return context
}
