// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    loadFailed: 'Failed to load design structure.',
    untitledDesign: 'Untitled Design',
    affectedCount: '{{count}} affected',
    selectedCount_one: '{{count}} selected',
    selectedCount_other: '{{count}} selected',
    addSelectedToEco: 'Add Selected to ECO',
    filterOne: '{{count}} filter',
    filterMany: '{{count}} filters',
    resultOne: '{{count}} result',
    resultMany: '{{count}} results',
    filtersBadge: '{{filters}} active ({{results}})',
    clearFilters: 'Clear Filters',
    addParts: 'Add Parts',
    showAffected: 'Show Affected',
    noItemsMatchFilters: 'No items match the current filters.',
    noBomStructure: 'No BOM structure found in this design.',
    otherItems: 'Other Items (not in the BOM tree)',
  },
  'zh-CN': {
    loadFailed: '加载设计结构失败。',
    untitledDesign: '未命名设计空间',
    affectedCount: '{{count}} 个受影响',
    selectedCount_one: '已选 {{count}} 项',
    selectedCount_other: '已选 {{count}} 项',
    addSelectedToEco: '将所选添加到工程变更单',
    filterOne: '{{count}} 个筛选',
    filterMany: '{{count}} 个筛选',
    resultOne: '{{count}} 个结果',
    resultMany: '{{count}} 个结果',
    filtersBadge: '已启用 {{filters}}（{{results}}）',
    clearFilters: '清除筛选',
    addParts: '添加零件',
    showAffected: '显示受影响项',
    noItemsMatchFilters: '没有对象符合当前筛选条件。',
    noBomStructure: '此设计空间中未找到物料清单结构。',
    otherItems: '其他对象（不在物料清单树中）',
  },
} as const

export const changeOrderDesignStructureTree_i18n_namespace = bundle(
  'changeOrders.changeOrderDesignStructureTree',
  messages,
)

declare global {
  interface I18nResources {
    'changeOrders.changeOrderDesignStructureTree': typeof messages.en
  }
}
