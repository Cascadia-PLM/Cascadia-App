// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    updatedTitle: 'Part updated',
    updatedDescription: '{{number}} has been updated successfully',
    removedFromEcoTitle: 'Part removed from ECO',
    removedFromEcoDescription: '{{number}} is no longer an affected item',
    branchDeletionTitle: 'Branch deletion recorded',
    deletedTitle: 'Part deleted',
    deletedOnBranch: '{{number}} has been deleted on this branch',
    deletedDescription: '{{number}} has been deleted',
  },
  'zh-CN': {
    updatedTitle: '零件已更新',
    updatedDescription: '{{number}} 更新成功',
    removedFromEcoTitle: '零件已从工程变更单移除',
    removedFromEcoDescription: '{{number}} 不再是受影响对象',
    branchDeletionTitle: '已记录分支删除',
    deletedTitle: '零件已删除',
    deletedOnBranch: '{{number}} 已在此分支上删除',
    deletedDescription: '{{number}} 已删除',
  },
} as const

export const partDetailRoute_i18n_namespace = bundle(
  'routes.partDetail',
  messages,
)

declare global {
  interface I18nResources {
    'routes.partDetail': typeof messages.en
  }
}
