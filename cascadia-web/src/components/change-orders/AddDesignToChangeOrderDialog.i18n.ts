// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    addFailed: 'Failed to add designs to the change order',
    partialDescription:
      'Added {{success}} design(s). {{failed}} failed to add.',
    title: 'Add Designs to Change Order',
    description:
      'Select designs to associate with this ECO{{number}}. ECO branches will be created when you check out items from these designs.',
    numberSuffix: ' ({{number}})',
    noDesignsAvailable:
      'No designs available to add. All designs may already be associated with this change order.',
    addCount: 'Add ({{count}})',
    partialSuccess: 'Partial Success',
    searchDesigns: 'Search Designs',
    searchByCodeOrName: 'Search by code or name...',
    loadingDesigns: 'Loading designs...',
    noDesignsMatchSearch: 'No designs match your search.',
  },
  'zh-CN': {
    addFailed: '向工程变更单添加设计空间失败',
    partialDescription:
      '已添加 {{success}} 个设计空间，{{failed}} 个添加失败。',
    title: '向工程变更单添加设计空间',
    description:
      '选择要关联到此工程变更单的设计空间{{number}}。从这些设计空间检出对象时将创建工程变更单分支。',
    numberSuffix: '（{{number}}）',
    noDesignsAvailable:
      '没有可添加的设计空间。所有设计空间可能已关联到此工程变更单。',
    addCount: '添加（{{count}}）',
    partialSuccess: '部分成功',
    searchDesigns: '搜索设计空间',
    searchByCodeOrName: '按编码或名称搜索...',
    loadingDesigns: '正在加载设计空间...',
    noDesignsMatchSearch: '没有符合搜索条件的设计空间。',
  },
} as const

export const addDesignToChangeOrderDialog_i18n_namespace = bundle(
  'changeOrders.addDesignToChangeOrderDialog',
  messages,
)

declare global {
  interface I18nResources {
    'changeOrders.addDesignToChangeOrderDialog': typeof messages.en
  }
}
