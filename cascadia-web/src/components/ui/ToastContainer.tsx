// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { AlertTriangle, CheckCircle2, Info, X, XCircle } from 'lucide-react'
import type { ToastVariant } from '@/hooks/useToast'
import { useToast } from '@/hooks/useToast'
import { cn } from '@/utils'

const variantStyles: Record<ToastVariant, string> = {
  default: 'bg-surface border-border-strong',
  success: 'bg-success-soft border-success-border',
  warning: 'bg-warning-soft border-warning-border',
  destructive: 'bg-danger-soft border-danger-border',
}

const variantIcons: Record<ToastVariant, React.ReactNode> = {
  default: <Info className="h-5 w-5 text-fg-muted" />,
  success: <CheckCircle2 className="h-5 w-5 text-success-fg" />,
  warning: <AlertTriangle className="h-5 w-5 text-warning-fg" />,
  destructive: <XCircle className="h-5 w-5 text-danger-fg" />,
}

/**
 * Container component that renders all active toast notifications.
 * Should be placed in your root layout.
 */
export function ToastContainer() {
  const { toasts, removeToast } = useToast()

  if (toasts.length === 0) {
    return null
  }

  return (
    <div className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 max-w-sm pointer-events-none">
      {toasts.map((toast) => (
        <div
          key={toast.id}
          className={cn(
            'p-4 rounded-lg shadow-lg border pointer-events-auto',
            'animate-in slide-in-from-right-full duration-300',
            variantStyles[toast.variant],
          )}
          role="alert"
          aria-live="polite"
        >
          <div className="flex items-start gap-3">
            <div className="flex-shrink-0 mt-0.5">
              {variantIcons[toast.variant]}
            </div>
            <div className="flex-1 min-w-0">
              <p className="font-medium text-sm text-fg">{toast.title}</p>
              {toast.description && (
                <p className="text-sm text-fg-secondary mt-1">
                  {toast.description}
                </p>
              )}
              {toast.action && (
                <button
                  type="button"
                  onClick={toast.action.onClick}
                  className="text-sm font-medium text-accent-fg mt-2 hover:underline focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 rounded"
                >
                  {toast.action.label}
                </button>
              )}
            </div>
            <button
              type="button"
              onClick={() => removeToast(toast.id)}
              className="flex-shrink-0 text-fg-muted hover:text-fg focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 rounded"
              aria-label="Dismiss notification"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      ))}
    </div>
  )
}
