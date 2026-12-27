// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    coreFields: 'Core Fields',
    typeSpecificFields: 'Type-Specific Fields',
    customAttributes: 'Custom Attributes',
    relationships: 'Relationships',
    sourceFiles: 'Source Files',
    emptyValue: '(empty)',
    addedAction: '+ Added',
    removedAction: '− Removed',
    changedAction: '✎',
    qty: 'qty',
    findHash: 'find#',
    ref: 'ref',
    refDesignator: 'ref designator',
    item: 'item',
    loadFailed: 'Failed to load history.',
    added: 'Added',
    modified: 'Modified',
    deleted: 'Deleted',
    noHistoryTitle: 'No Version History Available',
    noHistoryDescription:
      'This item is not associated with a design and does not have version history. Assign this item to a design to enable version tracking.',
    versionHistory: 'Version History',
    timeline: 'Timeline of changes to this item',
    onBranch: '(on {{branch}})',
    revision: 'Revision {{revision}}',
    fromRev: 'from Rev {{revision}}',
    phase: 'Phase: {{from}} → {{to}}',
    fieldsChanged_one: '{{count}} field changed',
    fieldsChanged_other: '{{count}} fields changed',
    noHistory: 'No version history found for this item.',
    relationshipChange: '{{type}}: {{from}} → {{to}}',
  },
  'zh-CN': {
    coreFields: '核心字段',
    typeSpecificFields: '类型特定字段',
    customAttributes: '自定义属性',
    relationships: '关系',
    sourceFiles: '源文件',
    emptyValue: '（空）',
    addedAction: '+ 已添加',
    removedAction: '− 已移除',
    changedAction: '✎',
    qty: '数量',
    findHash: '查找编号',
    ref: '元件位号',
    refDesignator: '元件位号',
    item: '对象',
    loadFailed: '加载历史失败。',
    added: '新增',
    modified: '修改',
    deleted: '删除',
    noHistoryTitle: '无版本历史',
    noHistoryDescription:
      '此对象未关联设计空间，因此没有版本历史。将此对象分配到设计空间以启用版本追踪。',
    versionHistory: '版本历史',
    timeline: '此对象的变更时间线',
    onBranch: '（在 {{branch}} 上）',
    revision: '修订 {{revision}}',
    fromRev: '来自修订 {{revision}}',
    phase: '阶段：{{from}} → {{to}}',
    fieldsChanged_one: '已更改 {{count}} 个字段',
    fieldsChanged_other: '已更改 {{count}} 个字段',
    noHistory: '未找到此对象的版本历史。',
    relationshipChange: '{{type}}：{{from}} → {{to}}',
  },
} as const

export const itemHistoryTab_i18n_namespace = bundle(
  'items.historyTab',
  messages,
)

declare global {
  interface I18nResources {
    'items.historyTab': typeof messages.en
  }
}
