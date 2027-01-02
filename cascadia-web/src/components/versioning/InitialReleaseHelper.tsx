// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { ArrowRight, FileText, Info, Rocket } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { initialReleaseHelper_i18n_namespace } from './InitialReleaseHelper.i18n'
import type { DesignStatus } from '@/query/options/branches'
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui'
import { designStatusQuery } from '@/query/options/branches'

interface InitialReleaseHelperProps {
  designId: string
  /**
   * Optional: Pass pre-fetched status to avoid additional API call
   */
  status?: DesignStatus
  /**
   * Called when user clicks to create initial release ECO
   */
  onCreateChangeOrder?: () => void
  className?: string
}

/**
 * Helper component shown on design page when in pre-release phase.
 * Guides user to create an ECO for initial release.
 */
export function InitialReleaseHelper({
  designId,
  status: initialStatus,
  onCreateChangeOrder: onCreateChangeOrder,
  className,
}: InitialReleaseHelperProps) {
  const { t } = useTranslation(initialReleaseHelper_i18n_namespace)
  // A caller that already holds the status passes it in rather than paying for
  // a second request.
  const { data: fetchedStatus, isLoading: loading } = useQuery(
    designStatusQuery(designId, !initialStatus),
  )

  const status = initialStatus ?? fetchedStatus

  if (loading) {
    return <div className="h-32 animate-pulse bg-surface-strong rounded-lg" />
  }

  // Only show in pre-release phase
  if (!status || status.protection.phase !== 'pre-release') {
    return null
  }

  const { draftItemCount, totalItemCount } = status.protection

  return (
    <Card className={`border-accent bg-accent-soft ${className ?? ''}`}>
      <CardHeader className="pb-3">
        <div className="flex items-center gap-2">
          <Info className="h-5 w-5 text-accent-fg" />
          <CardTitle className="text-lg text-accent-fg">
            {t('preReleasePhase')}
          </CardTitle>
          <Badge variant="warning" className="ml-2">
            {t('draftItems', { count: draftItemCount })}
          </Badge>
        </div>
        <CardDescription className="text-accent-fg">
          {t('description')}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-4 text-sm text-accent-fg">
            <div className="flex items-center gap-1">
              <FileText className="h-4 w-4" />
              <span>{t('totalItems', { count: totalItemCount })}</span>
            </div>
            {draftItemCount > 0 && (
              <div className="flex items-center gap-1">
                <Rocket className="h-4 w-4" />
                <span>{t('readyForRelease', { count: draftItemCount })}</span>
              </div>
            )}
          </div>

          <div className="flex items-center gap-2">
            {onCreateChangeOrder ? (
              <Button onClick={onCreateChangeOrder} variant="default">
                <Rocket className="h-4 w-4 mr-2" />
                {t('createInitialReleaseEco')}
              </Button>
            ) : (
              <Link to="/change-orders/new">
                <Button variant="default">
                  <Rocket className="h-4 w-4 mr-2" />
                  {t('createInitialReleaseEco')}
                  <ArrowRight className="h-4 w-4 ml-2" />
                </Button>
              </Link>
            )}
          </div>
        </div>

        {/* Guidance steps */}
        <div className="mt-4 pt-4 border-t border-accent">
          <p className="text-sm font-medium text-accent-fg mb-2">
            {t('stepsTitle')}
          </p>
          <ol className="list-decimal list-inside text-sm text-accent-fg space-y-1">
            <li>{t('stepCreateEco')}</li>
            <li>{t('stepAddItems')}</li>
            <li>{t('stepSubmit')}</li>
            <li>{t('stepReceiveRevisions')}</li>
          </ol>
        </div>
      </CardContent>
    </Card>
  )
}
