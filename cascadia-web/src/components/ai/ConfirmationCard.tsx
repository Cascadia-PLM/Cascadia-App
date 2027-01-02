// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * ConfirmationCard - Confirmation UI for AI write operations
 *
 * Displays a card with operation details and Confirm/Cancel buttons.
 * Used in the chat UI when AI requests confirmation for write operations.
 */

import { AlertTriangle, Check, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { confirmationCard_i18n_namespace } from './ConfirmationCard.i18n'
import { Button } from '@/components/ui/Button'
import { cn } from '@/utils'
import { common_i18n_namespace } from '@/i18n/common.i18n'

export interface ConfirmationDetails {
  action: string
  itemType?: string
  itemName?: string
  designName?: string
  changeOrderNumber?: string
  additionalInfo?: Array<string>
}

interface ConfirmationCardProps {
  /** The confirmation message to display */
  message: string
  /** Structured details about the operation */
  details?: ConfirmationDetails
  /** Called when user clicks Confirm */
  onConfirm: () => void
  /** Called when user clicks Cancel */
  onCancel: () => void
  /** Whether the buttons should be disabled (e.g., during processing) */
  disabled?: boolean
  /** Whether this confirmation has already been responded to */
  responded?: boolean
  /** The response that was given (only shown if responded is true) */
  response?: ConfirmationResponse
}

/**
 * Where a card stands once the user has answered it. `expired` is the
 * server refusing the approval: the preview outlived its window, so nothing
 * was approved and the assistant has to be asked again.
 */
export type ConfirmationResponse = 'confirmed' | 'cancelled' | 'expired'

/**
 * Get icon color based on action type
 */
function getActionColor(action: string): string {
  switch (action) {
    case 'delete':
      return 'text-danger-fg'
    case 'transition':
      return 'text-warning-fg'
    default:
      return 'text-accent-fg'
  }
}

export function ConfirmationCard({
  message,
  details,
  onConfirm,
  onCancel,
  disabled = false,
  responded = false,
  response,
}: ConfirmationCardProps) {
  const { t } = useTranslation(confirmationCard_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)

  const getActionLabel = (action: string): string => {
    switch (action) {
      case 'create':
        return tc('create')
      case 'update':
        return tc('update')
      case 'delete':
        return tc('delete')
      case 'transition':
        return t('actionTransition')
      case 'relationship':
        return t('actionRelationship')
      default:
        return action.charAt(0).toUpperCase() + action.slice(1)
    }
  }

  if (responded && response === 'expired') {
    return (
      <div className="rounded-lg border border-warning-border bg-warning-soft p-3 mt-2">
        <div className="flex items-center gap-2 text-sm text-warning-fg">
          <AlertTriangle className="h-4 w-4 flex-shrink-0" />
          <span>{t('expiredMessage')}</span>
        </div>
      </div>
    )
  }

  // If already responded, show a static card with the result
  if (responded) {
    return (
      <div
        className={cn(
          'rounded-lg border p-3 mt-2',
          response === 'confirmed'
            ? 'border-success-border bg-success-soft'
            : 'border-border-strong bg-surface-muted',
        )}
      >
        <div className="flex items-center gap-2 text-sm">
          {response === 'confirmed' ? (
            <>
              <Check className="h-4 w-4 text-success-fg" />
              <span className="text-success-fg">{tc('confirmed')}</span>
            </>
          ) : (
            <>
              <X className="h-4 w-4 text-fg-subtle" />
              <span className="text-fg-muted">{tc('cancelled')}</span>
            </>
          )}
          {details && (
            <span className="text-fg-muted">
              - {getActionLabel(details.action)}{' '}
              {details.itemType && details.itemType}{' '}
              {details.itemName && `"${details.itemName}"`}
            </span>
          )}
        </div>
      </div>
    )
  }

  return (
    <div className="rounded-lg border border-warning-border bg-warning-soft p-3 mt-2">
      {/* Header */}
      <div className="flex items-start gap-2 mb-2">
        <AlertTriangle
          className={cn(
            'h-5 w-5 mt-0.5',
            details ? getActionColor(details.action) : 'text-warning-fg',
          )}
        />
        <div className="flex-1">
          <p className="font-medium text-fg text-sm">{t('confirmAction')}</p>
          <p className="text-fg-secondary text-sm mt-1">{message}</p>
        </div>
      </div>

      {/* Details */}
      {details && (
        <div className="ml-7 mb-3 text-xs text-fg-secondary space-y-1">
          {details.itemType && (
            <div>
              <span className="font-medium">{t('typeLabel')}</span>{' '}
              {details.itemType}
            </div>
          )}
          {details.itemName && (
            <div>
              <span className="font-medium">{t('nameLabel')}</span>{' '}
              {details.itemName}
            </div>
          )}
          {details.designName && (
            <div>
              <span className="font-medium">{t('designLabel')}</span>{' '}
              {details.designName}
            </div>
          )}
          {details.changeOrderNumber && (
            <div>
              <span className="font-medium">{t('changeOrderLabel')}</span>{' '}
              {details.changeOrderNumber}
            </div>
          )}
          {details.additionalInfo && details.additionalInfo.length > 0 && (
            <ul className="list-disc list-inside mt-1">
              {details.additionalInfo.map((info, index) => (
                <li key={index}>{info}</li>
              ))}
            </ul>
          )}
        </div>
      )}

      {/* Buttons */}
      <div className="flex gap-2 ml-7">
        <Button
          variant="default"
          size="sm"
          onClick={onConfirm}
          disabled={disabled}
          className="bg-accent hover:bg-accent-hover text-white"
        >
          <Check className="h-3.5 w-3.5 mr-1" />
          {tc('confirm')}
        </Button>
        <Button
          variant="outline"
          size="sm"
          onClick={onCancel}
          disabled={disabled}
        >
          <X className="h-3.5 w-3.5 mr-1" />
          {tc('cancel')}
        </Button>
      </div>
    </div>
  )
}

/**
 * Type guard for checking if a tool result contains confirmation data
 */
export function isConfirmationResult(result: unknown): result is {
  requiresConfirmation: true
  confirmationToken?: string
  confirmationMessage?: string
  confirmationDetails?: ConfirmationDetails
} {
  return (
    typeof result === 'object' &&
    result !== null &&
    'requiresConfirmation' in result &&
    (result as any).requiresConfirmation === true
  )
}

/**
 * Type guard for checking if a tool result suggests creating an ECO
 */
export function isSuggestChangeOrderResult(result: unknown): result is {
  suggestCreateChangeOrder: true
  suggestChangeOrderMessage?: string
} {
  return (
    typeof result === 'object' &&
    result !== null &&
    'suggestCreateChangeOrder' in result &&
    (result as any).suggestCreateChangeOrder === true
  )
}
