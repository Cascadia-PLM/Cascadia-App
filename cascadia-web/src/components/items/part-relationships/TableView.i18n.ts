// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    fixed: 'Fixed',
    findNumber: 'Find #',
    itemNumber: 'Item Number',
    filterItemNumber: 'Filter item number...',
    revision: 'Revision',
    execution: 'Execution',
    filterName: 'Filter name...',
    state: 'State',
    qty: 'Qty',
    refDesignator: 'Ref Designator',
    filterRefDes: 'Filter ref des...',
    option: 'Option',
    editRelationship: 'Edit relationship',
    removeRelationship: 'Remove relationship',
    noRelationships: 'No relationships yet',
    addFirst: 'Add First Relationship',
    showBomAs: 'Show BOM as',
    allLines: 'All lines (150 %)',
    fixedLines: 'Fixed lines only',
    emptyMessage: 'No relationships',
    emptyDescription: 'Add items to this relationship type',
    fixedLabel: 'fixed',
  },
  'zh-CN': {
    fixed: '固定',
    findNumber: '查找编号',
    itemNumber: '对象编号',
    filterItemNumber: '筛选对象编号...',
    revision: '修订',
    execution: '执行版本',
    filterName: '筛选名称...',
    state: '状态',
    qty: '数量',
    refDesignator: '元件位号',
    filterRefDes: '筛选元件位号...',
    option: '选项',
    editRelationship: '编辑关系',
    removeRelationship: '移除关系',
    noRelationships: '暂无关系',
    addFirst: '添加第一条关系',
    showBomAs: '显示物料清单为',
    allLines: '全部行（150 %）',
    fixedLines: '仅固定行',
    emptyMessage: '暂无关系',
    emptyDescription: '向此关系类型添加对象',
    fixedLabel: '固定',
  },
} as const

export const relationshipTableView_i18n_namespace = bundle(
  'items.relationshipTableView',
  messages,
)

declare global {
  interface I18nResources {
    'items.relationshipTableView': typeof messages.en
  }
}
