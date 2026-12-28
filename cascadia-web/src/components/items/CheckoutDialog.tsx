// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC
import { useTranslation } from 'react-i18next'

import { useMemo, useState } from 'react'
import { useQueries, useQuery } from '@tanstack/react-query'
import { AlertTriangle, GitBranch, Loader2, Lock, Plus } from 'lucide-react'
import { BRANCH_TYPES } from '@cascadia/commons/versioning/branch-types'
import { checkoutDialog_i18n_namespace } from './CheckoutDialog.i18n'
import type { CheckoutStatus } from '@cascadia/commons/services/types/checkout'
import { common_i18n_namespace } from '@/i18n/common.i18n'
import {
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/Select'
import { apiFetch } from '@/api/client'
import { useErrorHandler } from '@/hooks/useErrorHandler'
import { CreateWorkspaceDialog } from '@/components/workspaces/CreateWorkspaceDialog'
import { useInvalidateResources } from '@/query'
import { designBranchesQuery } from '@/query/options/designs'
import { itemCheckoutQuery } from '@/query/options/checkout'

interface Branch {
  id: string
  name: string
  branchType: 'main' | 'eco' | 'workspace' | 'release'
  isArchived: boolean
  isLocked: boolean
  changeOrderItemId?: string | null
}

interface CheckoutDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  itemId: string
  itemNumber: string
  designId: string
  /**
   * `currentItemId` is the row the branch now tracks for this item — the
   * revision working copy the checkout minted for a released item, or the
   * shared base row when no copy was needed. When it differs from `itemId`,
   * edits belong on that row's page: saves addressed to the row the dialog
   * was opened from would target the released version and be refused.
   */
  onCheckoutComplete?: (branchId: string, currentItemId?: string) => void
}

export function CheckoutDialog({
  open,
  onOpenChange,
  itemId,
  itemNumber,
  designId,
  onCheckoutComplete,
}: CheckoutDialogProps) {
  const { t } = useTranslation(checkoutDialog_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  const { handleError, showSuccess } = useErrorHandler()
  const invalidate = useInvalidateResources()
  const [selectedBranchId, setSelectedBranchId] = useState<string>('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [checkoutOption, setCheckoutOption] = useState<
    'existing' | 'new-eco' | 'workspace' | 'new-workspace'
  >('existing')
  const [createWorkspaceDialogOpen, setCreateWorkspaceDialogOpen] =
    useState(false)

  const { data: allBranches, isLoading: loading } = useQuery({
    ...designBranchesQuery<Branch>(designId),
    enabled: open && Boolean(designId),
  })

  const branches = useMemo(
    () =>
      (allBranches ?? []).filter(
        (b) => !b.isArchived && !b.isLocked && b.branchType !== 'main',
      ),
    [allBranches],
  )

  // Checkout status per branch, so the picker can flag the ones already locked
  const statusResults = useQueries({
    queries: branches.map((branch) => ({
      ...itemCheckoutQuery(itemId, branch.id),
      enabled: open && Boolean(itemId),
    })),
  })

  const branchStatuses = useMemo(() => {
    const statuses = new Map<string, CheckoutStatus>()
    branches.forEach((branch, index) => {
      const status = statusResults[index]?.data
      if (status) statuses.set(branch.id, status)
    })
    return statuses
  }, [branches, statusResults])

  // Get the selected branch's checkout status
  const selectedBranchStatus = selectedBranchId
    ? branchStatuses.get(selectedBranchId)
    : undefined

  // Group branches by type
  const changeOrderBranches = branches.filter(
    (b) => b.branchType === BRANCH_TYPES.changeOrder,
  )
  const workspaceBranches = branches.filter((b) => b.branchType === 'workspace')

  // Handle checkout
  const handleCheckout = async () => {
    if (!selectedBranchId) {
      return
    }

    setIsSubmitting(true)
    try {
      const result = await apiFetch<{
        data: { branchItem: { currentItemId: string | null } }
      }>(`/api/v1/items/${itemId}/checkout`, {
        method: 'POST',
        body: JSON.stringify({ branchId: selectedBranchId }),
      })

      const branch = branches.find((b) => b.id === selectedBranchId)
      showSuccess(
        t('checkedOut'),
        t('checkedOutDescription', {
          item: itemNumber,
          branch: branch?.name || t('branch'),
        }),
      )

      await invalidate('branch-items')
      onOpenChange(false)
      onCheckoutComplete?.(
        selectedBranchId,
        result.data.branchItem.currentItemId ?? undefined,
      )
    } catch (error) {
      handleError(error, { title: t('checkoutFailed') })
    } finally {
      setIsSubmitting(false)
    }
  }

  // Get display for selected branch
  const getSelectedBranchDisplay = () => {
    if (!selectedBranchId) return t('selectBranch')
    const branch = branches.find((b) => b.id === selectedBranchId)
    return branch?.name || t('unknownBranch')
  }

  // Handle workspace creation and automatic checkout
  const handleWorkspaceCreated = async (
    workspaceId: string,
    workspaceName: string,
  ) => {
    setCreateWorkspaceDialogOpen(false)

    // Automatically select the new workspace and check out
    setSelectedBranchId(workspaceId)
    setIsSubmitting(true)
    try {
      const result = await apiFetch<{
        data: { branchItem: { currentItemId: string | null } }
      }>(`/api/v1/items/${itemId}/checkout`, {
        method: 'POST',
        body: JSON.stringify({ branchId: workspaceId }),
      })

      showSuccess(
        t('workspaceCreated'),
        t('workspaceCreatedDescription', {
          item: itemNumber,
          workspace: workspaceName,
        }),
      )

      await invalidate('workspaces', 'branch-items')
      onOpenChange(false)
      onCheckoutComplete?.(
        workspaceId,
        result.data.branchItem.currentItemId ?? undefined,
      )
    } catch (error) {
      handleError(error, { title: t('checkoutFailed') })
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <GitBranch className="h-5 w-5" />
            {t('title')}
          </DialogTitle>
          <DialogDescription>
            {t('description', { item: itemNumber })}
          </DialogDescription>
        </DialogHeader>

        <div className="py-4 space-y-4">
          {loading ? (
            <div className="flex items-center justify-center py-8">
              <Loader2 className="h-6 w-6 animate-spin text-fg-subtle" />
              <span className="ml-2 text-fg-muted">{t('loadingBranches')}</span>
            </div>
          ) : (
            <>
              {/* Checkout options */}
              <div className="space-y-3">
                <label className="text-sm font-medium text-fg-secondary">
                  {t('checkoutTo')}
                </label>

                {/* Option: Existing ECO */}
                {changeOrderBranches.length > 0 && (
                  <div
                    data-testid="checkout-option-eco"
                    className={`p-3 border rounded-lg cursor-pointer transition-colors ${
                      checkoutOption === 'existing'
                        ? 'border-accent bg-accent-soft'
                        : 'border-border-strong hover:border-border-strong'
                    }`}
                    onClick={() => setCheckoutOption('existing')}
                  >
                    <div className="flex items-center gap-2 mb-2">
                      <Badge variant="outline" className="text-xs">
                        ECO
                      </Badge>
                      <span className="font-medium text-sm text-fg">
                        {t('existingChangeOrder')}
                      </span>
                    </div>
                    {checkoutOption === 'existing' && (
                      <Select
                        value={selectedBranchId}
                        onValueChange={setSelectedBranchId}
                      >
                        <SelectTrigger
                          aria-label={t('workspace')}
                          className="w-full mt-2"
                          data-testid="checkout-eco-branch-select"
                        >
                          <SelectValue
                            placeholder={t('selectChangeOrderBranch')}
                          >
                            {getSelectedBranchDisplay()}
                          </SelectValue>
                        </SelectTrigger>
                        <SelectContent>
                          <SelectGroup>
                            <SelectLabel>{t('activeChangeOrders')}</SelectLabel>
                            {changeOrderBranches.map((branch) => {
                              const status = branchStatuses.get(branch.id)
                              return (
                                <SelectItem
                                  key={branch.id}
                                  value={branch.id}
                                  data-testid="checkout-eco-branch-option"
                                >
                                  <div className="flex items-center gap-2">
                                    <span>{branch.name}</span>
                                    {status?.isCheckedOut && (
                                      <Badge
                                        variant="warning"
                                        className="text-xs px-1 py-0"
                                      >
                                        <Lock className="w-3 h-3 mr-1" />
                                        {tc('locked')}
                                      </Badge>
                                    )}
                                  </div>
                                </SelectItem>
                              )
                            })}
                          </SelectGroup>
                        </SelectContent>
                      </Select>
                    )}
                  </div>
                )}

                {/* Option: Existing Workspace */}
                {workspaceBranches.length > 0 && (
                  <div
                    className={`p-3 border rounded-lg cursor-pointer transition-colors ${
                      checkoutOption === 'workspace'
                        ? 'border-accent bg-accent-soft'
                        : 'border-border-strong hover:border-border-strong'
                    }`}
                    onClick={() => setCheckoutOption('workspace')}
                  >
                    <div className="flex items-center gap-2 mb-2">
                      <Badge variant="secondary" className="text-xs">
                        WS
                      </Badge>
                      <span className="font-medium text-sm text-fg">
                        {t('myWorkspace')}
                      </span>
                    </div>
                    <p className="text-xs text-fg-muted">{t('sandbox')}</p>
                    {checkoutOption === 'workspace' &&
                      workspaceBranches.length > 0 && (
                        <Select
                          value={selectedBranchId}
                          onValueChange={setSelectedBranchId}
                        >
                          <SelectTrigger
                            aria-label={t('workspace')}
                            className="w-full mt-2"
                          >
                            <SelectValue placeholder={t('selectWorkspace')}>
                              {getSelectedBranchDisplay()}
                            </SelectValue>
                          </SelectTrigger>
                          <SelectContent>
                            <SelectGroup>
                              <SelectLabel>{tc('workspaces')}</SelectLabel>
                              {workspaceBranches.map((branch) => {
                                const status = branchStatuses.get(branch.id)
                                return (
                                  <SelectItem key={branch.id} value={branch.id}>
                                    <div className="flex items-center gap-2">
                                      <span>{branch.name}</span>
                                      {status?.isCheckedOut && (
                                        <Badge
                                          variant="warning"
                                          className="text-xs px-1 py-0"
                                        >
                                          <Lock className="w-3 h-3 mr-1" />
                                          Locked
                                        </Badge>
                                      )}
                                    </div>
                                  </SelectItem>
                                )
                              })}
                            </SelectGroup>
                          </SelectContent>
                        </Select>
                      )}
                  </div>
                )}

                {/* Option: Create New Workspace */}
                <div
                  className={`p-3 border rounded-lg cursor-pointer transition-colors ${
                    checkoutOption === 'new-workspace'
                      ? 'border-accent bg-accent-soft'
                      : 'border-border-strong hover:border-border-strong'
                  }`}
                  onClick={() => {
                    setCheckoutOption('new-workspace')
                    setCreateWorkspaceDialogOpen(true)
                  }}
                >
                  <div className="flex items-center gap-2">
                    <Plus className="h-4 w-4 text-accent-fg" />
                    <span className="font-medium text-sm text-fg">
                      {t('createNewWorkspace')}
                    </span>
                  </div>
                  <p className="text-xs text-fg-muted mt-1">
                    {t('createNewWorkspaceHelp')}
                  </p>
                </div>

                {/* Warning when selected branch has existing checkout */}
                {selectedBranchId && selectedBranchStatus?.isCheckedOut && (
                  <div className="p-3 bg-warning-soft border border-warning-border rounded-lg">
                    <div className="flex items-start gap-2">
                      <AlertTriangle className="h-4 w-4 text-warning-fg mt-0.5 flex-shrink-0" />
                      <div className="text-sm">
                        <p className="font-medium text-warning-fg">
                          {t('alreadyCheckedOut')}
                        </p>
                        <p className="text-warning-fg mt-1">
                          {t('alreadyCheckedOutDescription', {
                            user:
                              selectedBranchStatus.checkedOutBy?.name ||
                              selectedBranchStatus.checkedOutBy?.email ||
                              t('anotherUser'),
                          })}
                        </p>
                      </div>
                    </div>
                  </div>
                )}

                {/* No branches available */}
                {changeOrderBranches.length === 0 &&
                  workspaceBranches.length === 0 && (
                    <div className="p-4 bg-warning-soft border border-warning-border rounded-lg">
                      <p className="text-sm text-warning-fg">
                        {t('noBranches')}
                      </p>
                    </div>
                  )}
              </div>
            </>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {tc('cancel')}
          </Button>
          <Button
            data-testid="checkout-confirm"
            onClick={handleCheckout}
            disabled={
              !selectedBranchId ||
              isSubmitting ||
              loading ||
              checkoutOption === 'new-workspace'
            }
          >
            {isSubmitting ? (
              <>
                <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                {t('checkingOut')}
              </>
            ) : (
              <>
                <GitBranch className="h-4 w-4 mr-2" />
                {t('checkOut')}
              </>
            )}
          </Button>
        </DialogFooter>
      </DialogContent>

      {/* Create Workspace Dialog (nested) */}
      <CreateWorkspaceDialog
        open={createWorkspaceDialogOpen}
        onOpenChange={setCreateWorkspaceDialogOpen}
        designId={designId}
        onSuccess={handleWorkspaceCreated}
      />
    </Dialog>
  )
}
