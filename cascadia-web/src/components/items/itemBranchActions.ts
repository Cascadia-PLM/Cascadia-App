// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { BRANCH_TYPES } from '@cascadia/commons/versioning/branch-types'
import { itemBranchActions_i18n_namespace } from './itemBranchActions.i18n'
import type { VersionContext } from '@/hooks/useVersionContext'
import type { BranchDetail } from '@/query/options/branches'
import { apiFetch } from '@/api/client'
import { i18n } from '@/i18n'
import { common_i18n_namespace } from '@/i18n/common.i18n'
import { getItemTypeLabel } from '@/items/item-type-ui'

export type ItemDeleteIntent =
  | { kind: 'item' }
  | { kind: 'branch'; branchId: string }
  | {
      kind: 'change-order'
      changeOrderId: string
      itemMasterId: string
    }

export interface ItemBranchActions {
  needsCheckout: boolean
  editButtonLabel: string
  deleteButtonLabel: string
  deleteIntent: ItemDeleteIntent
  deleteTitle: string
  deleteDescription: string
}

/**
 * One policy for the action buttons shared by every version-aware Item page.
 * The server decides whether main is protected for the Item's configured
 * lifecycle; the client only translates that answer and the selected version
 * context into consistent labels and API intent.
 */
export function resolveItemBranchActions({
  itemLabel,
  itemNumber,
  itemMasterId,
  isCreateMode,
  isReleasedFamily,
  isMainProtected,
  existsOnMain,
  context,
  branch,
}: {
  itemLabel: string
  itemNumber?: string
  itemMasterId?: string
  isCreateMode: boolean
  isReleasedFamily: boolean
  isMainProtected: boolean
  existsOnMain?: boolean
  context: VersionContext
  branch?: BranchDetail
}): ItemBranchActions {
  const t = i18n.getFixedT(null, itemBranchActions_i18n_namespace)
  const tc = i18n.getFixedT(null, common_i18n_namespace)
  const translatedItemLabel = getItemTypeLabel(itemLabel)
  const lowerItemLabel = translatedItemLabel.toLowerCase()
  const itemDisplay =
    itemNumber || t('thisItemOfType', { item: lowerItemLabel })
  const needsCheckout =
    !isCreateMode && context.type === 'main' && isMainProtected
  let editButtonLabel: string
  if (!needsCheckout) editButtonLabel = tc('edit')
  else if (isReleasedFamily) editButtonLabel = tc('revise')
  else editButtonLabel = tc('editOnBranch')

  if (
    context.type === 'branch' &&
    context.branchId &&
    branch?.branchType === BRANCH_TYPES.changeOrder &&
    branch.changeOrderItemId &&
    itemMasterId
  ) {
    let suffix: string
    if (existsOnMain === false) {
      suffix = t('ecoExistsOnly', { item: lowerItemLabel })
    } else if (existsOnMain === true) {
      suffix = t('ecoMainKept', { item: translatedItemLabel })
    } else {
      suffix = t('ecoDiscard', { item: lowerItemLabel })
    }
    const description = t('removeEcoDescription', {
      item: itemDisplay,
      branch: branch.name,
    })
    return {
      needsCheckout,
      editButtonLabel,
      deleteButtonLabel: tc('removeFromEco'),
      deleteIntent: {
        kind: 'change-order',
        changeOrderId: branch.changeOrderItemId,
        itemMasterId,
      },
      deleteTitle: t('removeEcoTitle', { item: translatedItemLabel }),
      deleteDescription: `${description} ${suffix}`,
    }
  }

  if (context.type === 'branch' && context.branchId) {
    let suffix: string
    if (existsOnMain === false) {
      suffix = t('branchExistsOnly', { item: lowerItemLabel })
    } else if (existsOnMain === true) {
      suffix = t('branchMainKept', { item: translatedItemLabel })
    } else {
      suffix = t('branchDiscard', { item: lowerItemLabel })
    }
    const description = t('deleteBranchDescription', {
      item: itemDisplay,
      branch: branch?.name ?? t('thisBranch'),
    })
    return {
      needsCheckout,
      editButtonLabel,
      deleteButtonLabel: tc('delete'),
      deleteIntent: { kind: 'branch', branchId: context.branchId },
      deleteTitle: t('deleteBranchTitle', { item: translatedItemLabel }),
      deleteDescription: `${description} ${suffix}`,
    }
  }

  return {
    needsCheckout,
    editButtonLabel,
    deleteButtonLabel: tc('delete'),
    deleteIntent: { kind: 'item' },
    deleteTitle: t('deleteItemTitle', { item: translatedItemLabel }),
    deleteDescription: t('deleteItemDescription', { item: itemDisplay }),
  }
}

/** Execute the delete semantics selected by resolveItemBranchActions. */
export function deleteItemByIntent({
  itemId,
  mainDeletePath,
  intent,
}: {
  itemId: string
  mainDeletePath: string
  intent: ItemDeleteIntent
}): Promise<unknown> {
  if (intent.kind === 'change-order') {
    const query = new URLSearchParams({
      itemMasterId: intent.itemMasterId,
      discardBranchChanges: 'true',
    })
    return apiFetch(
      `/api/v1/change-orders/${intent.changeOrderId}/affected-items?${query}`,
      { method: 'DELETE' },
    )
  }

  if (intent.kind === 'branch') {
    const query = new URLSearchParams({ branchId: intent.branchId })
    return apiFetch(`/api/v1/items/${itemId}?${query}`, { method: 'DELETE' })
  }

  return apiFetch(mainDeletePath, { method: 'DELETE' })
}
