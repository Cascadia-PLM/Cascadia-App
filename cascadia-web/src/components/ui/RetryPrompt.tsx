// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { AlertCircle, RefreshCw } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { retryPrompt_i18n_namespace } from './RetryPrompt.i18n'
import { common_i18n_namespace } from '@/i18n/common.i18n'
import { Button } from '@/components/ui/Button'
import { cn } from '@/utils'

interface RetryPromptProps {
  /** Error message to display */
  message: string
  /** Called when the retry button is clicked */
  onRetry: () => void
  /** Whether a retry is currently in progress */
  retrying?: boolean
  /** Additional CSS classes */
  className?: string
}

/**
 * A component that displays an error message with a retry button.
 * Used when auto-retries are exhausted but the error is still retryable.
 *
 * @example
 * ```tsx
 * function MyComponent() {
 *   const { error, canRetry, retry, retrying } = useRetryableFetch('/api/v1/data')
 *
 *   if (error && canRetry) {
 *     return <RetryPrompt message={error.message} onRetry={retry} retrying={retrying} />
 *   }
 * }
 * ```
 */
export function RetryPrompt({
  message,
  onRetry,
  retrying = false,
  className,
}: RetryPromptProps) {
  const { t } = useTranslation(retryPrompt_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  return (
    <div
      className={cn(
        'flex items-center gap-3 p-4 rounded-lg',
        'bg-danger-soft border border-danger-border',
        className,
      )}
      role="alert"
    >
      <AlertCircle className="h-5 w-5 text-danger-fg flex-shrink-0" />
      <p className="text-sm text-danger-fg flex-1">{message}</p>
      <Button
        size="sm"
        variant="outline"
        onClick={onRetry}
        disabled={retrying}
        className="flex-shrink-0"
      >
        {retrying ? (
          <>
            <RefreshCw className="h-4 w-4 mr-2 animate-spin" />
            {t('retrying')}
          </>
        ) : (
          <>
            <RefreshCw className="h-4 w-4 mr-2" />
            {tc('retry')}
          </>
        )}
      </Button>
    </div>
  )
}

/**
 * A more compact inline version of RetryPrompt.
 */
export function RetryPromptInline({
  message,
  onRetry,
  retrying = false,
  className,
}: RetryPromptProps) {
  const { t: tc } = useTranslation(common_i18n_namespace)
  return (
    <div
      className={cn(
        'flex items-center gap-2 text-sm text-danger-fg',
        className,
      )}
      role="alert"
    >
      <AlertCircle className="h-4 w-4 flex-shrink-0" />
      <span className="flex-1">{message}</span>
      <button
        type="button"
        onClick={onRetry}
        disabled={retrying}
        className="inline-flex items-center font-medium hover:underline focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 rounded disabled:opacity-50"
      >
        {retrying ? (
          <RefreshCw className="h-3 w-3 animate-spin" />
        ) : (
          tc('retry')
        )}
      </button>
    </div>
  )
}
