// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    pullInFailed: 'Failed to pull in reference',
    failedToPullIn: 'Failed to pull in',
    loadFailed:
      'Failed to load structure. The API endpoint may not be implemented yet.',
    loadHint:
      'This feature requires the structure API endpoint to be implemented.',
    designStructure: 'Design Structure',
    bomHierarchy: 'Bill of Materials hierarchy',
    historical: '(viewing historical state)',
    filterPlaceholder: 'Filter by item number or name...',
    exportCsv: 'Export CSV',
    addPart: 'Add Part',
    selectedCount_one: '{{count}} selected',
    selectedCount_other: '{{count}} selected',
    pullInSelected: 'Pull In Selected',
    noMatch: 'No items match the filter.',
    noBom:
      'No BOM structure found. Add parent-child relationships between parts to build the design structure.',
    nonStructureItems: 'Non-Structure Items',
    nonStructureDescription:
      'Items in this design but not in the BOM hierarchy (documents, other items, and removed parts)',
    noItemsMatch: 'No items match the filter',
    adjustFilters: 'Try adjusting your search or filters',
    item: 'Item',
    revision: 'Revision',
    state: 'State',
    filterItem: 'Filter item...',
    filterName: 'Filter name...',
    pullInSelectedTitle: 'Pull In Selected Items',
    pullInSelectedDescription_one:
      'Convert {{count}} external item into usage copies in this design.',
    pullInSelectedDescription_other:
      'Convert {{count}} external items into usage copies in this design.',
    chainsToProcess_one: '{{count}} chain to process:',
    chainsToProcess_other: '{{count}} chains to process:',
    ancestorCount_one: '+{{count}} ancestor',
    ancestorCount_other: '+{{count}} ancestors',
    completed: '{{done}} / {{total}} completed',
    failedCount_one: '{{count}} item failed:',
    failedCount_other: '{{count}} items failed:',
    suffixItemNumbers: 'Suffix item numbers with design code',
    example: 'e.g., {{value}}',
    pullingInProgress: 'Pulling in... ({{done}}/{{total}})',
    pullInCount_one: 'Pull In {{count}} Item',
    pullInCount_other: 'Pull In {{count}} Items',
    pullInAsUsageCopy: 'Pull In as Usage Copy',
    usageCopyDescription:
      'Convert {{item}} into a usage copy in this design. Its BOM children will remain as references to their source design.',
    usageCopyWithAncestors_one:
      'Convert {{item}} into a usage copy. {{count}} ancestor will also be pulled in.',
    usageCopyWithAncestors_other:
      'Convert {{item}} into a usage copy. {{count}} ancestors will also be pulled in.',
    itemsToPullIn: 'Items to pull in:',
    target: 'target',
    pullingIn: 'Pulling in...',
    pullIn: 'Pull In',
  },
  'zh-CN': {
    pullInFailed: '拉入引用失败',
    failedToPullIn: '拉入失败',
    // TODO useless error message
    loadFailed: '加载结构失败。该 API 端点可能尚未实现。',
    loadHint: '此功能需要实现结构 API 端点。',
    designStructure: '设计结构',
    bomHierarchy: '物料清单层级',
    historical: '（历史状态查看中）',
    filterPlaceholder: '按对象编号或名称筛选...',
    exportCsv: '导出 CSV',
    addPart: '添加零件',
    selectedCount_one: '已选 {{count}} 项',
    selectedCount_other: '已选 {{count}} 项',
    pullInSelected: '拉入所选',
    noMatch: '没有符合筛选条件的对象。',
    noBom: '未找到物料清单结构。在零件之间添加父子关系以构建设计结构。',
    nonStructureItems: '非结构对象',
    nonStructureDescription:
      '属于此设计空间但不在物料清单层级中的对象（文档、其他对象和已移除的零件）',
    noItemsMatch: '没有符合筛选条件的对象',
    adjustFilters: '请尝试调整搜索或筛选条件',
    item: '对象',
    revision: '修订',
    state: '状态',
    filterItem: '筛选对象...',
    filterName: '筛选名称...',
    pullInSelectedTitle: '拉入所选对象',
    pullInSelectedDescription_one:
      '将此设计空间中的 {{count}} 个外部对象转换为用法副本。',
    pullInSelectedDescription_other:
      '将此设计空间中的 {{count}} 个外部对象转换为用法副本。',
    chainsToProcess_one: '待处理 {{count}} 条链：',
    chainsToProcess_other: '待处理 {{count}} 条链：',
    ancestorCount_one: '+{{count}} 个祖先',
    ancestorCount_other: '+{{count}} 个祖先',
    completed: '已完成 {{done}} / {{total}}',
    failedCount_one: '{{count}} 个对象失败：',
    failedCount_other: '{{count}} 个对象失败：',
    suffixItemNumbers: '在对象编号后附加设计空间编码',
    example: '例如：{{value}}',
    pullingInProgress: '拉入中...（{{done}}/{{total}}）',
    pullInCount_one: '拉入 {{count}} 个对象',
    pullInCount_other: '拉入 {{count}} 个对象',
    pullInAsUsageCopy: '拉入为用法副本',
    usageCopyDescription:
      '将 {{item}} 转换为此设计空间中的用法副本。其物料清单子项将保留为对其源设计空间的引用。',
    usageCopyWithAncestors_one:
      '将 {{item}} 转换为用法副本。{{count}} 个祖先也将被拉入。',
    usageCopyWithAncestors_other:
      '将 {{item}} 转换为用法副本。{{count}} 个祖先也将被拉入。',
    itemsToPullIn: '待拉入对象：',
    target: '目标',
    pullingIn: '拉入中...',
    pullIn: '拉入',
  },
} as const

export const structureTab_i18n_namespace = bundle(
  'designs.structureTab',
  messages,
)

declare global {
  interface I18nResources {
    'designs.structureTab': typeof messages.en
  }
}
