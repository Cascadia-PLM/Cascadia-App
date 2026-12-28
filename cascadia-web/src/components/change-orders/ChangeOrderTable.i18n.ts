// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    coNumber: 'CO Number',
    deviation: 'Deviation',
    emptyMessage: 'No change orders found',
    emptyDescription: 'Create your first change order to get started',
    openMenu: 'Open menu',
    viewDetails: 'View details',
  },
  'zh-CN': {
    coNumber: '变更单编号',
    deviation: '偏差',
    emptyMessage: '未找到工程变更单',
    emptyDescription: '创建你的第一个工程变更单以开始',
    openMenu: '打开菜单',
    viewDetails: '查看详情',
  },
} as const

export const changeOrderTable_i18n_namespace = bundle(
  'changeOrders.changeOrderTable',
  messages,
)

declare global {
  interface I18nResources {
    'changeOrders.changeOrderTable': typeof messages.en
  }
}
