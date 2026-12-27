// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    removeTitle: 'Remove Relationship',
    removeDescription: 'Are you sure you want to remove this relationship?',
    removeFailed: 'Failed to remove relationship',
    relationships: 'Relationships',
    relationshipCount_one: '{{count}} relationship',
    relationshipCount_other: '{{count}} relationships',
    typeCount_one: '{{count}} type',
    typeCount_other: '{{count}} types',
    addRelationship: 'Add Relationship',
    bomStructure: 'BOM Structure',
    graphView: 'Graph View',
    tableView: 'Table View',
    whereUsed: 'Where Used',
  },
  'zh-CN': {
    removeTitle: '移除关系',
    removeDescription: '确定要移除此关系吗？',
    removeFailed: '移除关系失败',
    relationships: '关系',
    relationshipCount_one: '{{count}} 条关系',
    relationshipCount_other: '{{count}} 条关系',
    typeCount_one: '{{count}} 种类型',
    typeCount_other: '{{count}} 种类型',
    addRelationship: '添加关系',
    bomStructure: '物料清单结构',
    graphView: '图谱视图',
    tableView: '表格视图',
    whereUsed: '查询使用处',
  },
} as const

export const partRelationshipsPanel_i18n_namespace = bundle(
  'items.partRelationshipsPanel',
  messages,
)

declare global {
  interface I18nResources {
    'items.partRelationshipsPanel': typeof messages.en
  }
}
