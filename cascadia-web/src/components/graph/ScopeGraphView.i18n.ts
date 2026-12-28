// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    programGraph: 'Program Graph',
    designGraph: 'Design Graph',
    failedToLoadGraph: 'Failed to load graph',
    itemTypes: 'Item Types:',
    showingAllTypes: 'Showing all types',
    selectedTypes: '{{selected}} of {{total}} types selected',
    showingLast: '{{error}} — showing the last version that loaded.',
    loadingGraph: 'Loading graph...',
    nothingToShow: 'Nothing to show',
    nodeCount_one: '{{count}} node',
    nodeCount_other: '{{count}} nodes',
    connectionCount_one: '{{count}} connection',
    connectionCount_other: '{{count}} connections',
    summarySeparator: ', ',
    directionExample: 'a BOM line on an assembly points at the part it uses',
    usageHelp:
      'Click +/− buttons to drill down step by step: program → designs → items → related items (documents, change orders, …). Designs show their top-level items; expand an item to reveal what sits beneath it. The type filter applies when expanding designs. Click a code to open its page.',
  },
  'zh-CN': {
    programGraph: '项目图谱',
    designGraph: '设计空间图谱',
    failedToLoadGraph: '加载图谱失败',
    itemTypes: '对象类型：',
    showingAllTypes: '显示全部类型',
    selectedTypes: '已选择 {{total}} 种类型中的 {{selected}} 种',
    showingLast: '{{error}} — 显示上次成功加载的版本。',
    loadingGraph: '正在加载图谱...',
    nothingToShow: '没有可显示的内容',
    nodeCount_one: '{{count}} 个节点',
    nodeCount_other: '{{count}} 个节点',
    connectionCount_one: '{{count}} 条连接',
    connectionCount_other: '{{count}} 条连接',
    summarySeparator: '，',
    directionExample: '装配上的物料清单行指向它所使用的零件',
    usageHelp:
      '点击 +/− 按钮逐步下钻：项目 → 设计空间 → 对象 → 相关对象（文档、工程变更单等）。设计空间显示其顶级对象；展开对象可查看其下内容。类型筛选器在展开设计空间时生效。点击编码可打开其页面。',
  },
} as const

export const scopeGraphView_i18n_namespace = bundle(
  'graph.scopeGraphView',
  messages,
)

declare global {
  interface I18nResources {
    'graph.scopeGraphView': typeof messages.en
  }
}
