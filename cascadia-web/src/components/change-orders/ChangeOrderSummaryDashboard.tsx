// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { useState } from 'react'
import { Link } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import {
  AlertCircle,
  Box,
  CheckCircle2,
  GitBranch,
  Package,
  Plus,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { AddDesignToChangeOrderDialog } from './AddDesignToChangeOrderDialog'
import { changeOrderSummaryDashboard_i18n_namespace } from './ChangeOrderSummaryDashboard.i18n'
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui'
import { changeOrderSummaryQuery, useInvalidateResources } from '@/query'
import { useLifecyclePhases } from '@/hooks/useLifecyclePhases'
import { common_i18n_namespace } from '@/i18n/common.i18n'

interface ChangeOrderSummaryDashboardProps {
  changeOrderId: string
}

export function ChangeOrderSummaryDashboard({
  changeOrderId,
}: ChangeOrderSummaryDashboardProps) {
  const { t } = useTranslation(changeOrderSummaryDashboard_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  const invalidate = useInvalidateResources()
  const {
    data: summary,
    isLoading,
    isError,
  } = useQuery(changeOrderSummaryQuery(changeOrderId))
  const [addDesignDialogOpen, setAddDesignDialogOpen] = useState(false)

  const handleDesignAdded = async () => {
    await invalidate('change-orders')
  }

  // Editable while the change order's flow has not ended (non-final state
  // of its Driving workflow)
  const { data: coLifecycle } = useLifecyclePhases('ChangeOrder')
  const coState = summary?.changeOrder.state
  const isEditable =
    Boolean(coState) &&
    !(coLifecycle?.states.find((st) => st.id === coState)?.isFinal ?? false)

  if (isLoading) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>{t('summaryTitle')}</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="animate-pulse space-y-4">
            <div className="grid grid-cols-3 gap-4">
              {[1, 2, 3].map((i) => (
                <div key={i} className="h-20 bg-surface-muted rounded-lg" />
              ))}
            </div>
            <div className="h-32 bg-surface-muted rounded-lg" />
          </div>
        </CardContent>
      </Card>
    )
  }

  if (isError || !summary) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>{t('summaryTitle')}</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="flex items-center gap-2 text-fg-muted">
            <AlertCircle className="h-5 w-5" />
            <span>{isError ? t('unableToLoad') : t('noSummary')}</span>
          </div>
        </CardContent>
      </Card>
    )
  }

  return (
    <div className="space-y-6">
      {/* Stats Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <Card>
          <CardHeader className="pb-3">
            <CardDescription className="flex items-center gap-2">
              <Box className="h-4 w-4" />
              {t('designsAffected')}
            </CardDescription>
            <CardTitle className="text-3xl">{summary.designs.length}</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-3">
            <CardDescription className="flex items-center gap-2">
              <Package className="h-4 w-4" />
              {t('totalItems')}
            </CardDescription>
            <CardTitle className="text-3xl">
              {summary.totalItemsAffected}
            </CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-3">
            <CardDescription className="flex items-center gap-2">
              {summary.canSubmit || summary.canRelease ? (
                <CheckCircle2 className="h-4 w-4 text-success-fg" />
              ) : (
                <AlertCircle className="h-4 w-4 text-warning-fg" />
              )}
              {tc('status')}
            </CardDescription>
            <CardTitle className="text-xl">
              {summary.changeOrder.state}
            </CardTitle>
          </CardHeader>
        </Card>
      </div>

      {/* Validation Issues */}
      {summary.validationIssues && summary.validationIssues.length > 0 && (
        <Card className="border-warning-border">
          <CardHeader className="pb-3">
            <CardTitle className="text-base flex items-center gap-2 text-warning-fg">
              <AlertCircle className="h-5 w-5" />
              {t('validationIssues')}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="space-y-1 text-sm">
              {summary.validationIssues.map((issue, index) => (
                <li key={index} className="text-fg-secondary">
                  • {issue}
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}

      {/* Designs Table */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between space-y-0">
          <div>
            <CardTitle>{t('affectedDesigns')}</CardTitle>
            <CardDescription>{t('affectedDesignsDescription')}</CardDescription>
          </div>
          {isEditable && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => setAddDesignDialogOpen(true)}
            >
              <Plus className="h-4 w-4 mr-1" />
              {t('addDesign')}
            </Button>
          )}
        </CardHeader>
        <CardContent>
          {summary.designs.length > 0 ? (
            <div className="space-y-3">
              {summary.designs.map((design) => (
                <div
                  key={design.designId}
                  className="flex items-center justify-between p-4 rounded-lg border border-border-strong"
                >
                  <div className="flex items-center gap-4">
                    <Box className="h-5 w-5 text-fg-subtle" />
                    <div>
                      <Link
                        to="/designs/$id"
                        params={{ id: design.designId }}
                        className="font-medium text-accent-fg hover:underline"
                      >
                        {design.designCode}
                      </Link>
                      <p className="text-sm text-fg-muted">
                        {design.designName}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-4">
                    {design.branch?.name && (
                      <div className="flex items-center gap-2 text-sm text-fg-muted">
                        <GitBranch className="h-4 w-4" />
                        {design.branch.name}
                      </div>
                    )}
                    <div className="text-sm text-fg-muted">
                      {t('itemCount', { count: design.itemsAffected })}
                    </div>
                    {design.hasCheckedOutItems && (
                      <Badge variant="warning">{tc('checkedOut')}</Badge>
                    )}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="text-center py-8 text-fg-muted">
              <Package className="h-12 w-12 mx-auto mb-3 opacity-50" />
              <p className="font-medium">{t('noDesignsYet')}</p>
              <p className="text-sm mt-1">{t('checkoutHint')}</p>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Add Design Dialog */}
      <AddDesignToChangeOrderDialog
        open={addDesignDialogOpen}
        onOpenChange={setAddDesignDialogOpen}
        changeOrderId={changeOrderId}
        changeOrderNumber={summary.changeOrder.itemNumber}
        existingDesignIds={summary.designs.map((d) => d.designId)}
        onSuccess={handleDesignAdded}
      />
    </div>
  )
}
