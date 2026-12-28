// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    itemNumber: 'Item Number',
    rev: 'Rev',
    variants: 'Variants',
    material: 'Material',
    state: 'State',
    cost: 'Cost',
    filterPlaceholder: 'Filter...',
    configurable: 'Configurable',
    notConfigurable: 'Not configurable',
    manufacture: 'Manufacture',
    purchase: 'Purchase',
    software: 'Software',
    phantom: 'Phantom',
    any: 'Any',
    emptyMessage: 'No parts found',
    emptyDescription: 'Create your first part to get started',
  },
  'zh-CN': {
    itemNumber: '对象编号',
    rev: '修订',
    variants: '变体',
    material: '材料',
    state: '状态',
    cost: '成本',
    filterPlaceholder: '筛选...',
    configurable: '可配置',
    notConfigurable: '不可配置',
    manufacture: '自制',
    purchase: '采购',
    software: '软件',
    phantom: '虚拟件',
    any: '任意',
    emptyMessage: '未找到零件',
    emptyDescription: '创建您的第一个零件以开始使用',
  },
} as const

export const partTable_i18n_namespace = bundle('parts.table', messages)

declare global {
  interface I18nResources {
    'parts.table': typeof messages.en
  }
}
