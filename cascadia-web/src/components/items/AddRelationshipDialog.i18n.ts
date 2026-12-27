// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    partiallyAdded: 'Partially added',
    nothingAdded: 'Nothing added',
    addedOf: 'Added {{created}} of {{total}}',
    alreadyLinked: '{{count}} already linked',
    failed: '{{count}} failed',
    failedOne: 'Failed to add relationship',
    failedMany: 'Failed to add relationships',
    title: 'Add {{type}}',
    description:
      'Search for items to add as {{type}}. Pick as many as you need — they are added together.',
    itemType: 'Item Type',
    searchPlaceholder: 'Search by item number or name...',
    selectHint:
      'Click to select. Shift+click for a range, Ctrl/Cmd+click to add one at a time.',
    selectAll: 'Select all',
    noItems: 'No items found',
    bomHelp:
      'Every BOM line needs a decimal quantity (e.g. 4 or 2.5). Reference designator and find number are optional.',
    genericHelp: 'Quantity, reference designator and find number are optional.',
    item: 'Item',
    qty: 'Qty',
    refDes: 'Ref Des',
    findNumber: 'Find #',
    execution: 'Execution',
    quantityFor: 'Quantity for {{item}}',
    refDesFor: 'Reference designator for {{item}}',
    findFor: 'Find number for {{item}}',
    executionFor: 'Execution for {{item}}',
    removeItem: 'Remove {{item}}',
    addRelationships_one: 'Add {{count}} Relationship',
    addRelationships_other: 'Add {{count}} Relationships',
    addRelationship: 'Add Relationship',
  },
  'zh-CN': {
    partiallyAdded: '部分添加成功',
    nothingAdded: '未添加任何项',
    addedOf: '已添加 {{created}} / {{total}}',
    alreadyLinked: '{{count}} 个已关联',
    failed: '{{count}} 个失败',
    failedOne: '添加关系失败',
    failedMany: '添加关系失败',
    title: '添加 {{type}}',
    description: '搜索要添加为 {{type}} 的对象。可选取多个 — 它们将一起添加。',
    itemType: '对象类型',
    searchPlaceholder: '按对象编号或名称搜索...',
    selectHint:
      '点击选择。按住 Shift 点击选择范围，按住 Ctrl/Cmd 点击逐个添加。',
    selectAll: '全选',
    noItems: '未找到对象',
    bomHelp:
      '物料清单行需要填写数量（例如 4 或 2.5）',
    genericHelp: '数量、元件位号和查找编号为可选项。',
    item: '对象',
    qty: '数量',
    refDes: '元件位号',
    findNumber: '查找编号',
    execution: '执行版本',
    quantityFor: '{{item}} 的数量',
    refDesFor: '{{item}} 的元件位号',
    findFor: '{{item}} 的查找编号',
    executionFor: '{{item}} 的执行版本',
    removeItem: '移除 {{item}}',
    addRelationships_one: '添加 {{count}} 条关系',
    addRelationships_other: '添加 {{count}} 条关系',
    addRelationship: '添加关系',
  },
} as const

export const addRelationshipDialog_i18n_namespace = bundle(
  'items.addRelationshipDialog',
  messages,
)

declare global {
  interface I18nResources {
    'items.addRelationshipDialog': typeof messages.en
  }
}
