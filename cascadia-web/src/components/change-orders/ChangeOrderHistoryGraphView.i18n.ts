// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    loadFailed:
      'Failed to load the change order history graph. Please try again.',
    noHistory: 'No history data available',
    noEcoBranches: 'No ECO Branches',
    noEcoBranchesDescription:
      'This ECO has not been submitted yet. ECO branches are created when the ECO is submitted for review.',
    changeOrderBranch: 'Change-order branch',
    parentEdge: 'parent',
    mergeEdge: 'merge',
    designSelection: 'Design Selection',
    designSelectionDescription:
      'This ECO affects multiple designs. Select a design to view its branch history.',
    branchHistory: 'Branch History: {{design}}',
    commitCount_one: '{{count}} commit',
    commitCount_other: '{{count}} commits',
  },
  'zh-CN': {
    loadFailed: '加载工程变更单历史图谱失败。请重试。',
    noHistory: '暂无历史数据',
    noEcoBranches: '无工程变更单分支',
    noEcoBranchesDescription:
      '此工程变更单尚未提交。工程变更单提交评审时将创建工程变更单分支。',
    changeOrderBranch: '工程变更单分支',
    parentEdge: '父提交',
    mergeEdge: '合并',
    designSelection: '选择设计空间',
    designSelectionDescription:
      '此工程变更单影响多个设计空间。选择一个设计空间以查看其分支历史。',
    branchHistory: '分支历史：{{design}}',
    commitCount_one: '{{count}} 个提交',
    commitCount_other: '{{count}} 个提交',
  },
} as const

export const changeOrderHistoryGraphView_i18n_namespace = bundle(
  'changeOrders.changeOrderHistoryGraphView',
  messages,
)

declare global {
  interface I18nResources {
    'changeOrders.changeOrderHistoryGraphView': typeof messages.en
  }
}
