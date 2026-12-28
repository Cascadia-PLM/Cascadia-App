// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    filterByItemNumber: 'Filter by item number...',
    filterByName: 'Filter by name...',
    filterByRev: 'Filter by rev...',
    fromDesign: 'From {{design}}',
    addChild: 'Add Child',
    addToEco: 'Add to ECO',
  },
  'zh-CN': {
    filterByItemNumber: '按对象编号筛选...',
    filterByName: '按名称筛选...',
    filterByRev: '按修订筛选...',
    fromDesign: '来自 {{design}}',
    addChild: '添加子项',
    addToEco: '添加到工程变更单',
  },
} as const

export const changeOrderTreeTable_i18n_namespace = bundle(
  'changeOrders.changeOrderTreeTable',
  messages,
)

declare global {
  interface I18nResources {
    'changeOrders.changeOrderTreeTable': typeof messages.en
  }
}
