// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    newItem: '(New)',
    initialRevision: 'Initial Revision',
    defaultWithRevision: 'Default ({{revision}})',
    lifecycleDefault: 'Lifecycle default',
    initialRevisionFor: 'Initial revision for {{itemNumber}}',
    affectedItemFallback: 'affected item',
    leaveBlankHint: 'Leave blank to use the lifecycle default',
    defaultLabel: 'Default',
    failedRemoveAffected: 'Failed to remove affected item',
    failedSetInitialRevision: 'Failed to set initial revision',
    restrictedNotice:
      'This change order affects designs outside your programs. Those entries are not shown, and it cannot be submitted or released from here. Ask your administrator for access to the other programs this change order touches.',
    importedBaselineRevisions: 'Imported baseline revisions',
    importedBaselineHelp:
      "In Table View, an administrator may enter the existing formal revision for each item's first release. Leave it blank to use the lifecycle default. The values lock when the ECO leaves its initial state.",
    treeView: 'Tree View',
    graphView: 'Graph View',
    tableView: 'Table View',
    designCount_one: '{{count}} design',
    designCount_other: '{{count}} designs',
    affectedItemCount_one: '{{count}} affected item',
    affectedItemCount_other: '{{count}} affected items',
    summaryCounts: '{{designs}}, {{items}}',
    addDesign: 'Add Design',
    noDesignsAffected: 'No designs are affected by this ECO yet.',
    loadingStructureGraph: 'Loading structure graph...',
    noDesignsAdded: 'No designs added to this ECO yet',
    addDesignHint: 'Add a design to see the BOM structure graph',
    affectedItemsGraph: 'Affected Items Graph',
    graphSubtitle_one: '{{count}} item ({{affected}} affected)',
    graphSubtitle_other: '{{count}} items ({{affected}} affected)',
    showingBom_one: 'Showing BOM structure with {{count}} item',
    showingBom_other: 'Showing BOM structure with {{count}} items',
    affectedCount: '{{count}} affected',
    greyedNotice: '• Greyed items are not in ECO',
    graphHelp:
      'Use mouse wheel to zoom, drag to pan. Click item numbers to navigate.',
    emptyMessage: 'No affected items yet',
    emptyDescription:
      'Use the Tree View to browse designs and add items to this change order',
  },
  'zh-CN': {
    newItem: '（新建）',
    initialRevision: '初始修订',
    defaultWithRevision: '默认（{{revision}}）',
    lifecycleDefault: '生命周期默认',
    initialRevisionFor: '{{itemNumber}} 的初始修订',
    affectedItemFallback: '受影响对象',
    leaveBlankHint: '留空以使用生命周期默认值',
    defaultLabel: '默认',
    failedRemoveAffected: '移除受影响对象失败',
    failedSetInitialRevision: '设置初始修订失败',
    restrictedNotice:
      '此工程变更单影响你所在项目之外的设计空间。这些条目不会显示，也无法在此提交或发布。请联系管理员获取此工程变更单涉及的其他项目的访问权限。',
    importedBaselineRevisions: '导入的基线修订',
    importedBaselineHelp:
      '在表格视图中，管理员可以为每个对象的首次发布输入现有正式修订。留空以使用生命周期默认值。工程变更单离开初始状态后，这些值将锁定。',
    treeView: '树视图',
    graphView: '图谱视图',
    tableView: '表格视图',
    designCount_one: '{{count}} 个设计空间',
    designCount_other: '{{count}} 个设计空间',
    affectedItemCount_one: '{{count}} 个受影响对象',
    affectedItemCount_other: '{{count}} 个受影响对象',
    summaryCounts: '{{designs}}，{{items}}',
    addDesign: '添加设计空间',
    noDesignsAffected: '此工程变更单尚未影响任何设计空间。',
    loadingStructureGraph: '正在加载结构图谱...',
    noDesignsAdded: '尚未向此工程变更单添加设计空间',
    addDesignHint: '添加设计空间以查看物料清单结构图谱',
    affectedItemsGraph: '受影响对象图谱',
    graphSubtitle_one: '{{count}} 个对象（{{affected}} 个受影响）',
    graphSubtitle_other: '{{count}} 个对象（{{affected}} 个受影响）',
    showingBom_one: '显示包含 {{count}} 个对象的物料清单结构',
    showingBom_other: '显示包含 {{count}} 个对象的物料清单结构',
    affectedCount: '受影响 {{count}} 个',
    greyedNotice: '• 灰色对象不在工程变更单中',
    graphHelp: '使用鼠标滚轮缩放，拖动平移。点击对象编号进行导航。',
    emptyMessage: '尚无受影响对象',
    emptyDescription: '使用树视图浏览设计空间并向此工程变更单添加对象',
  },
} as const

export const changeOrderAffectedItemsPanel_i18n_namespace = bundle(
  'changeOrders.changeOrderAffectedItemsPanel',
  messages,
)

declare global {
  interface I18nResources {
    'changeOrders.changeOrderAffectedItemsPanel': typeof messages.en
  }
}
