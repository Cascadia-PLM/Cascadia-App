// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    updatedTitle: 'Document updated',
    updatedDescription: '{{itemNumber}} has been updated successfully',
    removedFromEcoTitle: 'Document removed from ECO',
    removedFromEcoDescription: '{{itemNumber}} is no longer an affected item',
    branchDeletionRecorded: 'Branch deletion recorded',
    deletedTitle: 'Document deleted',
    deletedOnBranchDescription:
      '{{itemNumber}} has been deleted on this branch',
    deletedDescription: '{{itemNumber}} has been deleted',
  },
  'zh-CN': {
    updatedTitle: '文档已更新',
    updatedDescription: '{{itemNumber}} 已成功更新',
    removedFromEcoTitle: '文档已从工程变更单移除',
    removedFromEcoDescription: '{{itemNumber}} 不再是受影响对象',
    branchDeletionRecorded: '已记录分支删除',
    deletedTitle: '文档已删除',
    deletedOnBranchDescription: '{{itemNumber}} 已在此分支上删除',
    deletedDescription: '{{itemNumber}} 已删除',
  },
} as const

export const documentDetailRoute_i18n_namespace = bundle(
  'routes.documentDetail',
  messages,
)

declare global {
  interface I18nResources {
    'routes.documentDetail': typeof messages.en
  }
}
