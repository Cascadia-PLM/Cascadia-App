// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    updatedTitle: 'Software updated',
    updatedDescription: '{{itemNumber}} has been updated successfully',
    removedFromEcoTitle: 'Software removed from ECO',
    removedFromEcoDescription: '{{itemNumber}} is no longer an affected item',
    branchDeletionTitle: 'Branch deletion recorded',
    branchDeletedDescription: '{{itemNumber}} has been deleted on this branch',
    deletedTitle: 'Software deleted',
    deletedDescription: '{{itemNumber}} has been deleted',
  },
  'zh-CN': {
    updatedTitle: '软件已更新',
    updatedDescription: '{{itemNumber}} 已成功更新',
    removedFromEcoTitle: '软件已从工程变更单移除',
    removedFromEcoDescription: '{{itemNumber}} 不再是受影响对象',
    branchDeletionTitle: '已记录分支删除',
    branchDeletedDescription: '{{itemNumber}} 已在此分支上删除',
    deletedTitle: '软件已删除',
    deletedDescription: '{{itemNumber}} 已删除',
  },
} as const

export const softwareDetailRoute_i18n_namespace = bundle(
  'software.detailRoute',
  messages,
)

declare global {
  interface I18nResources {
    'software.detailRoute': typeof messages.en
  }
}
