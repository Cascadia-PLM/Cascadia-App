// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    validationError: 'Validation Error',
    selectChangeOrderError: 'Please select a change order',
    dialogTitle: 'Merge to Existing Change Order',
    dialogDescription_one:
      'Merge {{count}} item from workspace {{workspaceName}} into an existing change order.',
    dialogDescription_other:
      'Merge {{count}} items from workspace {{workspaceName}} into an existing change order.',
    loadingChangeOrders: 'Loading change orders...',
    noEditableChangeOrders:
      'No editable change orders found for this design. Change orders cannot accept items once their scope is locked.',
    considerConvert:
      'Consider converting this workspace to a new change order instead.',
    selectChangeOrderLabel: 'Select Change Order *',
    selectChangeOrderAria: 'Select Change Order',
    chooseChangeOrder: 'Choose a change order',
    selectChangeOrder: 'Select change order',
    availableChangeOrders: 'Available change orders',
    deleteWorkspaceAfterMerge: 'Delete workspace after merge',
    mergeToChangeOrder: 'Merge to Change Order',
    mergedTitle: 'Workspace merged into the change order',
    mergedDescription_one: 'Added {{count}} item to {{target}}',
    mergedDescription_other: 'Added {{count}} items to {{target}}',
    mergedDescriptionSkipped_one:
      'Added {{count}} item to {{target}} ({{skipped}} already present)',
    mergedDescriptionSkipped_other:
      'Added {{count}} items to {{target}} ({{skipped}} already present)',
    mergeFailed: 'Failed to merge the workspace into the change order',
    ecoFallback: 'ECO',
  },
  'zh-CN': {
    validationError: '验证错误',
    selectChangeOrderError: '请选择工程变更单',
    dialogTitle: '合并到现有工程变更单',
    dialogDescription_one:
      '将工作区 {{workspaceName}} 中的 {{count}} 个对象合并到现有工程变更单。',
    dialogDescription_other:
      '将工作区 {{workspaceName}} 中的 {{count}} 个对象合并到现有工程变更单。',
    loadingChangeOrders: '正在加载工程变更单...',
    noEditableChangeOrders:
      '此设计空间没有可编辑的工程变更单。工程变更单的范围锁定后无法再接收对象。',
    considerConvert: '考虑将此工作区转换为新的工程变更单。',
    selectChangeOrderLabel: '选择工程变更单 *',
    selectChangeOrderAria: '选择工程变更单',
    chooseChangeOrder: '选择一个工程变更单',
    selectChangeOrder: '选择工程变更单',
    availableChangeOrders: '可用的工程变更单',
    deleteWorkspaceAfterMerge: '合并后删除工作区',
    mergeToChangeOrder: '合并到工程变更单',
    mergedTitle: '工作区已合并到工程变更单',
    mergedDescription_one: '已向 {{target}} 添加 {{count}} 个对象',
    mergedDescription_other: '已向 {{target}} 添加 {{count}} 个对象',
    mergedDescriptionSkipped_one:
      '已向 {{target}} 添加 {{count}} 个对象（{{skipped}} 个已存在）',
    mergedDescriptionSkipped_other:
      '已向 {{target}} 添加 {{count}} 个对象（{{skipped}} 个已存在）',
    mergeFailed: '将工作区合并到工程变更单失败',
    ecoFallback: '工程变更单',
  },
} as const

export const mergeToChangeOrderDialog_i18n_namespace = bundle(
  'workspaces.mergeToChangeOrderDialog',
  messages,
)

declare global {
  interface I18nResources {
    'workspaces.mergeToChangeOrderDialog': typeof messages.en
  }
}
